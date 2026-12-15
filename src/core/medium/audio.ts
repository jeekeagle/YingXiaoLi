// ---------------------------------------------------------------------------
// 讲稿配音：把逐句讲稿送进 TTS，落成一组可播放的音频片段
//
// 为什么按句切、不整篇合成：
//   1. 一段十几句的讲稿整篇合成，一旦第 12 句出问题，前面 11 句得重来；
//   2. 课堂上要能跳到某一句重听，整段音频做不到；
//   3. 句子时长是后续做字幕对齐的最小单位。
//
// 合成结果写进 medium_instances.content.audio，音频文件落在 data/audio/<id>/，
// 由 /media/[id]/audio/[seg] 读出来播放——不把二进制塞进数据库。
// ---------------------------------------------------------------------------

import fs from 'node:fs/promises'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { invokeTts } from '../runtime/model-router'

export interface AudioSegment {
  index: number
  text: string
  file: string
  mimeType: string
  bytes: number
  /** 所属章节标题（听书解读才有；讲稿/播客为空） */
  chapter?: string
  /** 本章的演绎指令，供人工配音参考，也用于界面上按章重听 */
  styleInstruction?: string
  /** true = 该片段走的是模拟音频，界面必须标注 */
  degraded: boolean
}

export interface AudioScript {
  synthesizedAt: string
  voice: string
  /** 整份讲稿里只要有一句是模拟的，这里就是 true */
  degraded: boolean
  segments: AudioSegment[]
  failures: { index: number; text: string; reason: string }[]
}

export const AUDIO_ROOT = process.env.YXL_AUDIO_DIR || path.join(process.cwd(), 'data', 'audio')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 可以配音的介质：容器是 audio 的都算（讲稿、双人播客、听书解读），不写死具体 key */
export const AUDIO_MEDIUM_KEYS = ['audio_script', 'podcast_script', 'audiobook_script'] as const

export function isSafeInstanceId(id: string): boolean {
  return UUID.test(id)
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3'
  if (mimeType.includes('wav')) return 'wav'
  if (mimeType.includes('ogg')) return 'ogg'
  if (mimeType.includes('aac')) return 'aac'
  return 'bin'
}

export function segmentFileName(index: number, mimeType: string): string {
  return `seg-${String(index + 1).padStart(3, '0')}.${extensionFor(mimeType)}`
}

export interface ScriptContent {
  title?: string
  lines?: { text?: string; emphasis?: string; speaker?: string }[]
  /** 听书解读用的是章节制：每章一组句子 + 一条演绎指令 */
  chapters?: { id?: string; title?: string; sentences?: string[]; styleInstruction?: string; styleTag?: string }[]
  question?: string
  audio?: AudioScript
  [key: string]: unknown
}

/**
 * 把介质内容摊平成可朗读的句子序列。
 * 讲稿/播客是 content.lines；听书解读是 content.chapters[].sentences。
 * 两种形态都归一成同一张表，后面合成与播放就不用关心来源形态。
 */
export function flattenScriptLines(content: ScriptContent): { text: string; chapter?: string; styleInstruction?: string }[] {
  const fromLines = (content.lines ?? [])
    .map((line) => ({ text: typeof line.text === 'string' ? line.text.trim() : '' }))
    .filter((line) => line.text)
  if (fromLines.length) return fromLines

  const fromChapters: { text: string; chapter?: string; styleInstruction?: string }[] = []
  for (const chapter of content.chapters ?? []) {
    const title = typeof chapter.title === 'string' ? chapter.title : undefined
    const styleInstruction = typeof chapter.styleInstruction === 'string' ? chapter.styleInstruction : undefined
    for (const sentence of chapter.sentences ?? []) {
      const text = typeof sentence === 'string' ? sentence.trim() : ''
      if (text) fromChapters.push({ text, chapter: title, styleInstruction })
    }
  }
  return fromChapters
}

export interface SynthesizeResult {
  ok: boolean
  error?: string
  script?: AudioScript
  warnings: string[]
}

export async function synthesizeScript(instanceId: string): Promise<SynthesizeResult> {
  if (!isSafeInstanceId(instanceId)) return { ok: false, error: '介质标识不合法', warnings: [] }

  const db = await getDb()
  const [instance] = await db.select().from(schema.mediumInstances).where(eq(schema.mediumInstances.id, instanceId)).limit(1)
  if (!instance) return { ok: false, error: '介质不存在', warnings: [] }
  if (!AUDIO_MEDIUM_KEYS.includes(instance.medium_key as (typeof AUDIO_MEDIUM_KEYS)[number])) {
    return { ok: false, error: '只有讲稿、双人播客与听书解读可以合成语音', warnings: [] }
  }

  const content = (instance.content ?? {}) as ScriptContent
  const lines = flattenScriptLines(content)
  if (!lines.length) return { ok: false, error: '这份讲稿还没有可朗读的句子', warnings: [] }

  const dir = path.join(AUDIO_ROOT, instanceId)
  await fs.mkdir(dir, { recursive: true })

  const warnings: string[] = []
  const segments: AudioSegment[] = []
  const failures: AudioScript['failures'] = []

  // 顺序合成：TTS 端点通常有并发限制，讲稿只有十几句，稳一点比快一点重要
  for (const [index, line] of lines.entries()) {
    try {
      const result = await invokeTts(line.text)
      const mimeType = result.data.mimeType || 'audio/mpeg'
      const file = segmentFileName(index, mimeType)
      const buffer = Buffer.from(result.data.audio)
      await fs.writeFile(path.join(dir, file), buffer)
      segments.push({
        index, text: line.text, file, mimeType, bytes: buffer.byteLength,
        chapter: line.chapter, styleInstruction: line.styleInstruction,
        degraded: result.degraded,
      })
      if (result.degraded) warnings.push(`第 ${index + 1} 句走的是模拟音频（${result.endpointName}）`)
    } catch (error) {
      const reason = error instanceof Error ? error.message : '合成失败'
      failures.push({ index, text: line.text, reason })
      warnings.push(`第 ${index + 1} 句没能合成：${reason}`)
    }
  }

  if (!segments.length) {
    return { ok: false, error: `全部 ${lines.length} 句都没能合成。检查管理端 → 模型能力里的 TTS 配置。`, warnings }
  }

  const script: AudioScript = {
    synthesizedAt: new Date().toISOString(),
    voice: 'default',
    degraded: segments.some((segment) => segment.degraded),
    segments,
    failures,
  }

  await db
    .update(schema.mediumInstances)
    .set({ content: { ...content, audio: script }, updated_at: new Date() })
    .where(eq(schema.mediumInstances.id, instanceId))

  return { ok: true, script, warnings }
}

export async function readSegment(instanceId: string, index: number): Promise<{ data: Buffer; mimeType: string } | null> {
  if (!isSafeInstanceId(instanceId) || !Number.isInteger(index) || index < 0) return null
  const db = await getDb()
  const [instance] = await db.select().from(schema.mediumInstances).where(eq(schema.mediumInstances.id, instanceId)).limit(1)
  if (!instance) return null
  const script = ((instance.content ?? {}) as ScriptContent).audio
  const segment = script?.segments.find((item) => item.index === index)
  if (!segment) return null
  try {
    const data = await fs.readFile(path.join(AUDIO_ROOT, instanceId, segment.file))
    return { data, mimeType: segment.mimeType }
  } catch {
    return null
  }
}
