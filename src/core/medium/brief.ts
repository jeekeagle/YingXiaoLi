// ---------------------------------------------------------------------------
// 教学简报（lesson_brief）的契约与收口
//
// 旧版只有 title / summary / task 三个字段，渲染出来就是三段文字。
// 新版是一页纸结构化简报：导语、情境、关键观察、关键数字、角色立场、
// 思考问题、任务与步骤。模型给内容，这里收口成固定结构——
// 界面（BriefView）只管排版，不再猜字段。
//
// 旧简报（库里已有的三字段产物）由 normalizeBriefContent 兜底：
// 有标题、摘要或任务就能渲染，缺的区块直接不显示，不报错。
// ---------------------------------------------------------------------------

import { z } from 'zod'
import { runAgent } from '../runtime/agent-runner'
import type { ChatMessage, InvokeResult, ResolvedAgent } from '../types'

export const briefContract = z.object({
  title: z.string().trim().min(1).max(120),
  kicker: z.string().trim().max(60).optional().default(''),
  summary: z.string().trim().min(1).max(1500),
  context: z.string().trim().max(2000).optional().default(''),
  keyPoints: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(60),
        detail: z.string().trim().min(1).max(400),
      }),
    )
    .min(1)
    .max(6),
  numbers: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(40),
        value: z.string().trim().min(1).max(40),
        note: z.string().trim().max(120).optional(),
      }),
    )
    .max(4)
    .optional()
    .default([]),
  voices: z
    .array(
      z.object({
        role: z.string().trim().min(1).max(40),
        view: z.string().trim().min(1).max(240),
      }),
    )
    .max(4)
    .optional()
    .default([]),
  questions: z.array(z.string().trim().min(1).max(200)).min(1).max(5),
  task: z.string().trim().min(1).max(800),
  steps: z.array(z.string().trim().min(1).max(160)).max(5).optional().default([]),
})

export type BriefData = z.infer<typeof briefContract>

export async function generateBrief(agent: ResolvedAgent, source: unknown, style: string,
  invoke: (messages: ChatMessage[], params: ResolvedAgent['params']) => Promise<InvokeResult>) {
  const result = await runAgent(agent, { source, style, medium: '教学简报' }, invoke)
  const brief = briefContract.safeParse(result.data)
  if (!brief.success) throw new Error('模型未返回有效的教学简报，本次不保存。')
  return { brief: brief.data, calls: result.calls, contractResult: result.result }
}

// ---------------------------------------------------------------------------
// 展示用收口：兼容旧三字段简报与任意不完整数据
// ---------------------------------------------------------------------------

export interface BriefContent {
  title: string
  kicker: string
  summary: string
  context: string
  keyPoints: { title: string; detail: string }[]
  numbers: { label: string; value: string; note: string }[]
  voices: { role: string; view: string }[]
  questions: string[]
  task: string
  steps: string[]
}

const str = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export function normalizeBriefContent(raw: unknown): BriefContent | null {
  if (!raw || typeof raw !== 'object') return null
  const source = raw as Record<string, unknown>

  const title = str(source.title, 120)
  const summary = str(source.summary, 1500)
  const task = str(source.task, 800)
  // 三样都没有就不像一份简报，交给调用方走通用 JSON 渲染
  if (!title && !summary && !task) return null

  const keyPoints = (Array.isArray(source.keyPoints) ? source.keyPoints : [])
    .slice(0, 6)
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as Record<string, unknown>
      const pointTitle = str(item.title, 60)
      const detail = str(item.detail, 400)
      if (!pointTitle && !detail) return null
      return { title: pointTitle || detail.slice(0, 16), detail }
    })
    .filter((item): item is { title: string; detail: string } => item !== null)

  const numbers = (Array.isArray(source.numbers) ? source.numbers : [])
    .slice(0, 4)
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as Record<string, unknown>
      const label = str(item.label, 40)
      const value = str(item.value, 40)
      if (!label && !value) return null
      return { label, value, note: str(item.note, 120) }
    })
    .filter((item): item is { label: string; value: string; note: string } => item !== null)

  const voices = (Array.isArray(source.voices) ? source.voices : [])
    .slice(0, 4)
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as Record<string, unknown>
      const role = str(item.role, 40)
      const view = str(item.view, 240)
      if (!role && !view) return null
      return { role: role || '角色', view }
    })
    .filter((item): item is { role: string; view: string } => item !== null)

  const questions = (Array.isArray(source.questions) ? source.questions : [])
    .map((entry) => str(entry, 200))
    .filter(Boolean)
    .slice(0, 5)

  const steps = (Array.isArray(source.steps) ? source.steps : [])
    .map((entry) => str(entry, 160))
    .filter(Boolean)
    .slice(0, 5)

  return {
    title: title || '课堂简报',
    kicker: str(source.kicker, 60),
    summary,
    context: str(source.context, 2000),
    keyPoints,
    numbers,
    voices,
    questions,
    task,
    steps,
  }
}
