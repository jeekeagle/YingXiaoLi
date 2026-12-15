// ---------------------------------------------------------------------------
// 模型能力配置：llm / tts / asr / image / video
//
// 设计要点：
// 1. 一份配置结构覆盖所有能力，回退链逻辑只写一次。
// 2. 密钥优先用 `env:变量名` 引用环境变量，避免密钥落库；
//    本机自建场景可直接写内联值，两者都由 resolveCredential 统一解析。
// 3. 数据库无记录时退回环境变量内置配置，系统开箱可用。
// ---------------------------------------------------------------------------

import { eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import type {
  FallbackKind,
  ModelCapabilityConfig,
  ModelCapabilityKey,
  ModelEndpoint,
} from '../types'

export const CAPABILITY_KEYS: ModelCapabilityKey[] = ['llm', 'tts', 'asr', 'image', 'video']

export const CAPABILITY_LABELS: Record<ModelCapabilityKey, string> = {
  llm: '语言模型（LLM）',
  tts: '语音合成（TTS）',
  asr: '语音识别（ASR）',
  image: '文生图',
  video: '视频生成',
}

export const CAPABILITY_HINTS: Record<ModelCapabilityKey, string> = {
  llm: '所有智能体推理走这里；OpenAI 兼容的 /chat/completions 接口。',
  tts: '讲稿逐句配音；OpenAI 兼容的 /audio/speech 接口。',
  asr: '学生语音作答转文字；OpenAI 兼容的 /audio/transcriptions 接口。',
  image: '情境图、图表等视觉介质；OpenAI 兼容的 /images/generations 接口。',
  video: '动态情境短片；留空则该能力不参与介质生成。',
}

export const FALLBACK_LABELS: Record<FallbackKind, string> = {
  platform_sdk: '平台内置模型',
  mock: '确定性模拟（明确标注演示态）',
  none: '不兜底，直接报错',
}

/** `env:NAME` → process.env.NAME；其余按字面密钥处理 */
export function resolveCredential(apiKey?: string): string | undefined {
  if (!apiKey) return undefined
  const trimmed = apiKey.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith('env:')) {
    const value = process.env[trimmed.slice(4)]
    return value && value.trim() ? value : undefined
  }
  return trimmed
}

/**
 * 规范化端点列表：补默认值、按 priority 升序、剔除无地址或模型名的脏数据。
 * 前端提交与数据库读取都走这里，保证运行期不会拿到半截配置。
 */
export function normalizeEndpoints(raw: unknown): ModelEndpoint[] {
  if (!Array.isArray(raw)) return []
  const list: ModelEndpoint[] = []
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return
    const row = item as Record<string, unknown>
    const baseUrl = typeof row.baseUrl === 'string' ? row.baseUrl.trim() : ''
    const model = typeof row.model === 'string' ? row.model.trim() : ''
    if (!baseUrl || !model) return
    list.push({
      name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : `端点 ${index + 1}`,
      baseUrl,
      model,
      apiKey: typeof row.apiKey === 'string' ? row.apiKey.trim() : '',
      enabled: row.enabled !== false,
      priority: typeof row.priority === 'number' && Number.isFinite(row.priority) ? row.priority : index,
      extra: row.extra && typeof row.extra === 'object' ? (row.extra as Record<string, unknown>) : undefined,
    })
  })
  return list.sort((a, b) => a.priority - b.priority)
}

/** 环境变量内置配置：YXL_LLM_BASE_URL / YXL_LLM_MODEL / YXL_LLM_API_KEY 等 */
function builtinConfig(capability: ModelCapabilityKey): ModelCapabilityConfig {
  const prefix = `YXL_${capability.toUpperCase()}`
  const baseUrl = process.env[`${prefix}_BASE_URL`]?.trim() ?? ''
  const model = process.env[`${prefix}_MODEL`]?.trim() ?? ''
  const apiKey = process.env[`${prefix}_API_KEY`]?.trim() ?? ''
  const endpoints: ModelEndpoint[] =
    baseUrl && model
      ? [{ name: `环境变量 ${capability}`, baseUrl, model, apiKey, enabled: true, priority: 0 }]
      : []
  return {
    capability,
    endpoints,
    fallback: 'none',
    params: {},
  }
}

export interface LoadedCapability extends ModelCapabilityConfig {
  /** db 数据库配置 / env 环境变量内置 */
  source: 'db' | 'env'
}

export async function loadCapabilityConfig(capability: ModelCapabilityKey): Promise<LoadedCapability> {
  const db = await getDb()
  const [row] = await db
    .select()
    .from(schema.modelCapabilities)
    .where(eq(schema.modelCapabilities.capability, capability))
    .limit(1)
  if (!row) return { ...builtinConfig(capability), source: 'env' }
  return {
    capability,
    endpoints: normalizeEndpoints(row.endpoints),
    fallback: (row.fallback as FallbackKind) ?? 'none',
    params: (row.params ?? {}) as ModelCapabilityConfig['params'],
    source: 'db',
  }
}

export async function loadAllCapabilities(): Promise<Record<ModelCapabilityKey, LoadedCapability>> {
  const entries = await Promise.all(
    CAPABILITY_KEYS.map(async (key) => [key, await loadCapabilityConfig(key)] as const),
  )
  return Object.fromEntries(entries) as Record<ModelCapabilityKey, LoadedCapability>
}

export async function saveCapabilityConfig(config: ModelCapabilityConfig): Promise<void> {
  const db = await getDb()
  const endpoints = normalizeEndpoints(config.endpoints)
  await db
    .insert(schema.modelCapabilities)
    .values({
      id: newId(),
      capability: config.capability,
      endpoints,
      fallback: config.fallback,
      params: config.params ?? {},
    })
    .onConflictDoUpdate({
      target: schema.modelCapabilities.capability,
      set: {
        endpoints,
        fallback: config.fallback,
        params: config.params ?? {},
        updated_at: new Date(),
      },
    })
}

/** 供界面/日志使用的脱敏视图：密钥只显示引用名或末四位 */
export function maskCredential(apiKey?: string): string {
  if (!apiKey) return '未配置'
  if (apiKey.startsWith('env:')) return apiKey
  if (apiKey.length <= 8) return '****'
  return `${apiKey.slice(0, 3)}****${apiKey.slice(-4)}`
}

/** 校验端点地址：只允许 https，且不带凭据、查询串或锚点（防 SSRF 与误配） */
export function validateEndpointUrl(baseUrl: string): string | null {
  try {
    const url = new URL(baseUrl)
    if (url.protocol !== 'https:') return '端点地址必须使用 https'
    if (url.username || url.password) return '端点地址不能包含账号密码'
    if (url.search || url.hash) return '端点地址不能包含查询串或锚点'
    return null
  } catch {
    return '端点地址不是合法 URL'
  }
}
