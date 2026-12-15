'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { denyUnless } from '@/core/auth/guard'
import { CAPABILITY_KEYS, saveCapabilityConfig, validateEndpointUrl } from '@/core/runtime/model-capability'
import { probeCapability } from '@/core/runtime/model-router'
import type { FallbackKind, ModelCapabilityKey } from '@/core/types'

export interface ModelFormState {
  status: 'idle' | 'ok' | 'error'
  message: string
  probe?: { ok: boolean; endpointName?: string; attempts: number; degraded: boolean; error?: string; durationMs: number }
}

const endpointSchema = z.object({
  name: z.string().trim().min(1, '端点名称不能为空').max(64),
  baseUrl: z.string().trim().min(1, '端点地址不能为空').max(300),
  model: z.string().trim().min(1, '模型名不能为空').max(120),
  apiKey: z.string().trim().max(400).default(''),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(99).default(0),
})

const payloadSchema = z.object({
  capability: z.enum(CAPABILITY_KEYS as [ModelCapabilityKey, ...ModelCapabilityKey[]]),
  fallback: z.enum(['platform_sdk', 'mock', 'none']),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(64).max(32000).optional(),
  concurrency: z.number().int().min(1).max(64).optional(),
  endpoints: z.array(endpointSchema).max(8),
  token: z.string().default(''),
})

export async function saveModels(_previous: ModelFormState, form: FormData): Promise<ModelFormState> {
  const denied = await denyUnless('settings.manage_platform')
  if (denied) return { status: 'error', message: denied }

  let parsed
  try {
    const raw = String(form.get('payload') ?? '{}')
    parsed = payloadSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      return { status: 'error', message: first ? `${first.path.join('.')}：${first.message}` : '配置格式不正确' }
    }
  } catch {
    return { status: 'error', message: '配置内容无法解析' }
  }

  const value = parsed.data
  for (const endpoint of value.endpoints) {
    const error = validateEndpointUrl(endpoint.baseUrl)
    if (error) return { status: 'error', message: `${endpoint.name}：${error}` }
  }
  if (value.capability !== 'video' && value.endpoints.length === 0 && value.fallback === 'none') {
    return { status: 'error', message: '至少保留一个端点，或选择一种兜底方式' }
  }

  await saveCapabilityConfig({
    capability: value.capability,
    endpoints: value.endpoints.map((endpoint, index) => ({ ...endpoint, priority: endpoint.priority ?? index })),
    fallback: value.fallback as FallbackKind,
    params: { temperature: value.temperature, maxTokens: value.maxTokens, concurrency: value.concurrency },
  })
  revalidatePath('/ops/models')
  return { status: 'ok', message: `${value.capability.toUpperCase()} 配置已保存` }
}

export async function testCapability(_previous: ModelFormState, form: FormData): Promise<ModelFormState> {
  const denied = await denyUnless('settings.manage_platform')
  if (denied) return { status: 'error', message: denied }
  const capability = form.get('capability')
  const result = payloadSchema.shape.capability.safeParse(capability)
  if (!result.success) return { status: 'error', message: '未知的模型能力' }
  const probe = await probeCapability(result.data)
  return {
    status: probe.ok ? 'ok' : 'error',
    message: probe.ok ? `连通正常（${probe.endpointName}，${probe.durationMs}ms）` : probe.error ?? '调用失败',
    probe,
  }
}
