import type { ChatMessage, InvokeResult } from '../types'

export interface TextEndpoint {
  name: string
  baseUrl: string
  model: string
  /** 环境变量名（推荐，密钥不落库） */
  secretRef?: string
  /** 内联密钥（仅本机自建场景使用） */
  apiKey?: string
  enabled: boolean
  priority: number
}

export async function invokeText(
  endpoints: TextEndpoint[],
  messages: ChatMessage[],
  options: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
  deps = { fetch: globalThis.fetch, secret: (key: string) => process.env[key] },
): Promise<InvokeResult> {
  const started = Date.now()
  let attempts = 0
  for (const endpoint of endpoints.filter((e) => e.enabled).sort((a, b) => a.priority - b.priority)) {
    const credential = endpoint.apiKey || (endpoint.secretRef ? deps.secret(endpoint.secretRef) : undefined)
    if (!credential) continue
    attempts++
    try {
      const url = new URL(endpoint.baseUrl)
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) continue
      url.pathname = `${url.pathname.replace(/\/+$/, '')}/chat/completions`
      const res = await deps.fetch(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
        headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: endpoint.model, messages, temperature: options.temperature, max_tokens: options.maxTokens }),
      })
      if (!res.ok) continue
      const body = await res.json()
      const content: unknown = body?.choices?.[0]?.message?.content
      if (typeof content === 'string' && content.trim()) {
        return { content, endpointName: endpoint.name, endpointAttempts: attempts, durationMs: Date.now() - started }
      }
    } catch {
      // 不传播上游错误正文或凭据；继续尝试下一个端点。
    }
  }
  throw new Error(attempts ? '文本模型端点全部失败' : '未配置可调用的文本模型端点')
}
