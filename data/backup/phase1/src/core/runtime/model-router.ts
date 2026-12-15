// ---------------------------------------------------------------------------
// 统一模型路由：五类能力共用一条回退链
//
// 链的语义（与设计文档一致）：
//   端点按 priority 升序逐个尝试 → 单个端点失败不影响下一个 →
//   全部失败后按 fallback 决定兜底方式（平台内置 / 确定性模拟 / 直接报错）。
// 任何一次调用都返回 endpointAttempts 与 degraded，供调用日志与界面标注。
// ---------------------------------------------------------------------------

import type {
  ChatMessage,
  FallbackKind,
  InvokeResult,
  ModelCapabilityConfig,
  ModelCapabilityKey,
  ModelEndpoint,
} from '../types'
import { loadCapabilityConfig, resolveCredential } from './model-capability'

export interface CapabilityResult<T> {
  data: T
  endpointName: string
  endpointAttempts: number
  /** true = 走了兜底，界面需明确标注演示态 */
  degraded: boolean
  durationMs: number
}

export interface RouterDeps {
  fetch: typeof globalThis.fetch
  secret: (ref: string) => string | undefined
}

const defaultDeps: RouterDeps = {
  fetch: globalThis.fetch,
  secret: (ref) => process.env[ref],
}

const DEFAULT_TIMEOUT = 20000

function joinUrl(baseUrl: string, path: string): URL {
  const url = new URL(baseUrl)
  if (url.protocol !== 'https:') throw new Error('端点必须使用 https')
  if (url.username || url.password || url.search || url.hash) throw new Error('端点地址不合法')
  const prefix = url.pathname.replace(/\/+$/, '')
  url.pathname = `${prefix}/${path.replace(/^\/+/, '')}`
  return url
}

function credentialOf(endpoint: ModelEndpoint, deps: RouterDeps): string | undefined {
  if (endpoint.apiKey) {
    const inline = resolveCredential(endpoint.apiKey)
    if (inline) return inline
  }
  return undefined
}

async function runChain<T>(
  config: ModelCapabilityConfig,
  call: (endpoint: ModelEndpoint, credential: string) => Promise<T>,
  deps: RouterDeps,
): Promise<CapabilityResult<T>> {
  const started = Date.now()
  let attempts = 0
  let lastError: unknown = null
  for (const endpoint of config.endpoints.filter((item) => item.enabled)) {
    const credential = credentialOf(endpoint, deps)
    if (!credential) continue
    attempts++
    try {
      const data = await call(endpoint, credential)
      return {
        data,
        endpointName: endpoint.name,
        endpointAttempts: attempts,
        degraded: false,
        durationMs: Date.now() - started,
      }
    } catch (error) {
      lastError = error
    }
  }
  const mocked = mockFor(config, deps)
  if (mocked) {
    return {
      data: mocked as T,
      endpointName: '确定性模拟',
      endpointAttempts: attempts,
      degraded: true,
      durationMs: Date.now() - started,
    }
  }
  throw new Error(
    attempts
      ? `模型能力 ${config.capability} 的端点全部失败${lastError instanceof Error ? `：${lastError.message}` : ''}`
      : `未配置可用的模型能力 ${config.capability}`,
  )
}

/**
 * 兜底产物。mock 只用于「无模型也能跑通流程」的演示与离线自测，
 * 全部标注 degraded，界面必须显示，不允许当成真实生成结果。
 */
function mockFor(config: ModelCapabilityConfig, _deps: RouterDeps): unknown {
  const kind: FallbackKind = config.fallback
  if (kind !== 'mock') return null
  if (config.capability === 'image') {
    return { images: [mockSvgImage(config.capability)], mimeType: 'image/svg+xml' }
  }
  if (config.capability === 'tts') {
    return { audio: mockSilentWav(), mimeType: 'audio/wav' }
  }
  if (config.capability === 'asr') {
    return { text: '（语音识别未配置，此处为占位文本）' }
  }
  return null
}

function mockSvgImage(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="100%" height="100%" fill="#f8fafc"/><text x="50%" y="50%" fill="#6b7280" font-family="sans-serif" font-size="18" text-anchor="middle">${label} 模拟占位图</text></svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

/** 0.5 秒静音 WAV，用于离线验证播放链路 */
function mockSilentWav(): Buffer {
  const sampleRate = 8000
  const samples = sampleRate / 2
  const buffer = Buffer.alloc(44 + samples)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + samples, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate, 28)
  buffer.writeUInt16LE(1, 32)
  buffer.writeUInt16LE(8, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(samples, 40)
  buffer.fill(128, 44)
  return buffer
}

// ===========================================================================
// 语言模型
// ===========================================================================

export interface LlmOptions {
  temperature?: number
  maxTokens?: number
  timeoutMs?: number
  /** 已加载的配置（同一轮多次调用可复用，避免反复读库） */
  config?: ModelCapabilityConfig
}

export async function invokeLlm(
  messages: ChatMessage[],
  options: LlmOptions = {},
  deps: RouterDeps = defaultDeps,
): Promise<InvokeResult> {
  const config = options.config ?? (await loadCapabilityConfig('llm'))
  const result = await runChain<{ content: string }>(
    config,
    async (endpoint, credential) => {
      const url = joinUrl(endpoint.baseUrl, 'chat/completions')
      // 空响应重试一次：实测在 max_tokens 拉高到 16000 时，端点偶发返回 200
      // 但 choices[0].message.content 为空。这类失败是瞬时的，一次重试就能过；
      // 直接抛给 failover 反而是浪费——切换端点要重新预热，也没解决请求本身。
      for (let attempt = 1; attempt <= 2; attempt++) {
        const res = await deps.fetch(url, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT),
          headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: endpoint.model,
            messages,
            temperature: options.temperature,
            max_tokens: options.maxTokens,
          }),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const body = await res.json()
        const content: unknown = body?.choices?.[0]?.message?.content
        if (typeof content === 'string' && content.trim()) return { content }
        if (attempt === 2) throw new Error('返回内容为空（已重试一次）')
        await new Promise((resolve) => setTimeout(resolve, 800))
      }
      // 循环必然 return 或 throw，这里只是让类型收窄
      throw new Error('返回内容为空（已重试一次）')
    },
    deps,
  )
  return {
    content: result.data.content,
    endpointName: result.endpointName,
    endpointAttempts: result.endpointAttempts,
    durationMs: result.durationMs,
  }
}

/** 供 runAgent 直接使用的调用器（绑定一次配置，避免每条消息读库） */
export async function createLlmInvoker(
  options: LlmOptions = {},
  deps: RouterDeps = defaultDeps,
): Promise<{
  invoke: (messages: ChatMessage[]) => Promise<InvokeResult>
  capability: ModelCapabilityConfig
  degraded: boolean
}> {
  const config = options.config ?? (await loadCapabilityConfig('llm'))
  const degraded = config.endpoints.length === 0 || config.fallback === 'mock'
  return {
    invoke: (messages) => invokeLlm(messages, { ...options, config }, deps),
    capability: config,
    degraded,
  }
}

// ===========================================================================
// 语音合成 / 语音识别 / 文生图
// ===========================================================================

export async function invokeTts(
  text: string,
  options: { voice?: string; format?: string; speed?: number; config?: ModelCapabilityConfig } = {},
  deps: RouterDeps = defaultDeps,
): Promise<CapabilityResult<{ audio: Uint8Array; mimeType: string }>> {
  const config = options.config ?? (await loadCapabilityConfig('tts'))
  return runChain(
    config,
    async (endpoint, credential) => {
      const url = joinUrl(endpoint.baseUrl, 'audio/speech')
      const voice = options.voice ?? (endpoint.extra?.voice as string | undefined) ?? 'alloy'
      const format = options.format ?? (endpoint.extra?.format as string | undefined) ?? 'mp3'
      const res = await deps.fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT),
        headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: endpoint.model, input: text, voice, response_format: format, speed: options.speed }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const audio = new Uint8Array(await res.arrayBuffer())
      if (!audio.byteLength) throw new Error('返回音频为空')
      return { audio, mimeType: res.headers.get('content-type') ?? `audio/${format}` }
    },
    deps,
  )
}

export async function invokeAsr(
  audio: { data: Uint8Array; filename: string; mimeType: string },
  options: { language?: string; config?: ModelCapabilityConfig } = {},
  deps: RouterDeps = defaultDeps,
): Promise<CapabilityResult<{ text: string }>> {
  const config = options.config ?? (await loadCapabilityConfig('asr'))
  return runChain(
    config,
    async (endpoint, credential) => {
      const url = joinUrl(endpoint.baseUrl, 'audio/transcriptions')
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(audio.data)], { type: audio.mimeType }), audio.filename)
      form.append('model', endpoint.model)
      if (options.language) form.append('language', options.language)
      const res = await deps.fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT),
        headers: { Authorization: `Bearer ${credential}` },
        body: form,
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      const text = typeof body?.text === 'string' ? body.text.trim() : ''
      if (!text) throw new Error('识别结果为空')
      return { text }
    },
    deps,
  )
}

export async function invokeImage(
  prompt: string,
  options: { size?: string; count?: number; config?: ModelCapabilityConfig } = {},
  deps: RouterDeps = defaultDeps,
): Promise<CapabilityResult<{ images: string[]; mimeType: string }>> {
  const config = options.config ?? (await loadCapabilityConfig('image'))
  return runChain(
    config,
    async (endpoint, credential) => {
      const url = joinUrl(endpoint.baseUrl, 'images/generations')
      const res = await deps.fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(60000),
        headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: endpoint.model,
          prompt,
          n: options.count ?? 1,
          size: options.size ?? '1024x1024',
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json()
      const items: unknown = body?.data
      const images = Array.isArray(items)
        ? items
            .map((item) => {
              if (item && typeof item === 'object') {
                const row = item as Record<string, unknown>
                if (typeof row.url === 'string') return row.url
                if (typeof row.b64_json === 'string') return `data:image/png;base64,${row.b64_json}`
              }
              return null
            })
            .filter((value): value is string => Boolean(value))
        : []
      if (!images.length) throw new Error('返回图片为空')
      return { images, mimeType: 'image/png' }
    },
    deps,
  )
}

/** 能力自检：管理端「测试连通性」按钮调用，不消耗真实生成额度太多 */
export async function probeCapability(capability: ModelCapabilityKey): Promise<{
  ok: boolean
  endpointName?: string
  attempts: number
  degraded: boolean
  error?: string
  durationMs: number
}> {
  const config = await loadCapabilityConfig(capability)
  const started = Date.now()
  if (!config.endpoints.some((endpoint) => endpoint.enabled && endpoint.apiKey)) {
    return { ok: false, attempts: 0, degraded: config.fallback !== 'none', error: '没有启用的端点', durationMs: 0 }
  }
  try {
    if (capability === 'llm') {
      const result = await invokeLlm([{ role: 'user', content: '回复"ok"' }], { config, maxTokens: 8 })
      return { ok: true, endpointName: result.endpointName, attempts: result.endpointAttempts, degraded: false, durationMs: result.durationMs }
    }
    if (capability === 'image') {
      const result = await invokeImage('a plain gray square', { config, count: 1 })
      return { ok: true, endpointName: result.endpointName, attempts: result.endpointAttempts, degraded: false, durationMs: result.durationMs }
    }
    if (capability === 'tts') {
      const result = await invokeTts('测试', { config })
      return { ok: true, endpointName: result.endpointName, attempts: result.endpointAttempts, degraded: false, durationMs: result.durationMs }
    }
    return { ok: false, attempts: 0, degraded: false, error: '该能力暂不支持自检', durationMs: Date.now() - started }
  } catch (error) {
    return {
      ok: false,
      attempts: 0,
      degraded: false,
      error: error instanceof Error ? error.message : '调用失败',
      durationMs: Date.now() - started,
    }
  }
}
