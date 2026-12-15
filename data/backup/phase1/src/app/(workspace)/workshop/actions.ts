'use server'

import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { generateMedium, MediumError, type GenerateMediumOutput } from '@/core/medium/service'

const request = z.object({
  source: z.string().regex(/^(theory|case):[0-9a-f-]{36}$/i),
  medium: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/i),
  style: z.string().min(1).max(128),
  agent: z.string().regex(/^[a-z0-9_-]{1,128}:\d{1,8}$/i),
})

export type MediumResult =
  | { error: string }
  | {
      id: string
      mediumKey: string
      mediumName: string
      title: string
      container: 'html' | 'json' | 'audio'
      html?: string
      brief?: { title: string; summary: string; task: string }
      json?: unknown
      retries?: number
    }

export async function createMedium(_previous: MediumResult, form: FormData): Promise<MediumResult> {
  // 配置了 YXL_WORKSHOP_TOKEN 就必须带对口令；未配置时视为本机单用户使用，直接放行。
  const token = process.env.YXL_WORKSHOP_TOKEN
  if (token && token.length >= 16) {
    const submitted = form.get('access')
    if (
      typeof submitted !== 'string' ||
      submitted.length > 256 ||
      Buffer.byteLength(submitted) !== Buffer.byteLength(token) ||
      !timingSafeEqual(Buffer.from(submitted), Buffer.from(token))
    ) {
      return { error: '教师访问码不正确。' }
    }
  }

  const input = request.safeParse({
    source: form.get('source'),
    medium: form.get('medium'),
    style: form.get('style'),
    agent: form.get('agent'),
  })
  if (!input.success) return { error: '请选择有效的教学资料、介质、生成器和风格。' }

  const [agentKey, version] = input.data.agent.split(':')

  try {
    const result: GenerateMediumOutput = await generateMedium({
      source: input.data.source,
      mediumKey: input.data.medium,
      styleKey: input.data.style,
      agentKey,
      agentVersion: Number(version),
    })
    return {
      id: result.id,
      mediumKey: result.mediumKey,
      mediumName: result.mediumName,
      title: result.title,
      container: result.container,
      html: result.html,
      brief: result.brief,
      json: result.json,
      retries: result.retries,
    }
  } catch (error) {
    if (error instanceof MediumError) return { error: error.message }
    const message = error instanceof Error ? error.message : ''
    // 只把「模型侧 / 门禁侧」的真实原因透出去，其余一律收成一句可执行的话
    if (/模型能力 llm|未配置可用的模型能力|未返回有效|未通过门禁|端点全部失败/.test(message)) return { error: message }
    return { error: '生成或保存未完成，请检查备课资产与数据库。' }
  }
}
