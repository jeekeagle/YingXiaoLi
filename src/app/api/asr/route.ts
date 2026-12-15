// ---------------------------------------------------------------------------
// 语音转文字（ASR）
//
// 学生的口头表达往往比打字更接近真实课堂：说一句「我觉得这个价定高了，因为…」
// 比敲 40 个字自然。这里只做一件事——把浏览器录的一段音频换成文字，
// 剩下的（要不要用这句、怎么改）交回学生手里，不做自动提交。
//
// 没有可用的识别端点时如实说没配，不假装识别成功。
// ---------------------------------------------------------------------------

import { NextResponse } from 'next/server'
import { invokeAsr } from '@/core/runtime/model-router'

/** 一段课堂发言，8MB 足够（约 1 分钟 opus） */
const MAX_BYTES = 8 * 1024 * 1024
const ALLOWED_MIME: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
}

export async function POST(request: Request) {
  let form: FormData | null = null
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: '请求格式不对：需要 multipart/form-data' }, { status: 400 })
  }

  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: '没有收到音频' }, { status: 400 })
  if (file.size === 0) return NextResponse.json({ error: '这段录音是空的，再说一次试试' }, { status: 400 })
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: '录音太长了，请控制在 1 分钟以内' }, { status: 413 })
  }

  const mimeType = (file.type || 'audio/webm').split(';')[0].trim().toLowerCase()
  const ext = ALLOWED_MIME[mimeType]
  if (!ext) {
    return NextResponse.json({ error: `浏览器给的格式（${mimeType}）识别不了，请换 Chrome / Edge 再试` }, { status: 415 })
  }

  const data = new Uint8Array(await file.arrayBuffer())
  try {
    const result = await invokeAsr({ data, filename: `answer.${ext}`, mimeType }, { language: 'zh' })
    return NextResponse.json({
      text: result.data.text,
      degraded: result.degraded,
      endpoint: result.endpointName,
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : '识别失败'
    // 最常见的两种：没配 ASR 端点 / 端点配了但密钥不对
    const hint = /未配置可用的模型能力/.test(reason)
      ? '管理员还没有配置语音识别模型，先打字吧——文字和语音在教学记录里等价'
      : `这次没听清：${reason}。可以直接打字，或者说一遍再试`
    return NextResponse.json({ error: hint }, { status: 503 })
  }
}
