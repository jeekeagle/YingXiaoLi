'use client'

import { useActionState, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { saveModels, testCapability, type ModelFormState } from './actions'

export interface EndpointRow {
  name: string
  baseUrl: string
  model: string
  apiKey: string
  enabled: boolean
  priority: number
}

export interface CapabilityCard {
  capability: string
  label: string
  hint: string
  source: 'db' | 'env'
  fallback: string
  endpoints: EndpointRow[]
  temperature?: number
  maxTokens?: number
  concurrency?: number
}

const initial: ModelFormState = { status: 'idle', message: '' }

const fallbackOptions = [
  { value: 'platform_sdk', label: '平台内置模型' },
  { value: 'mock', label: '确定性模拟（标注演示态）' },
  { value: 'none', label: '不兜底，直接报错' },
]

export function ModelsEditor({
  cards,
  tokenRequired,
}: {
  cards: CapabilityCard[]
  tokenRequired: boolean
}) {
  const [token, setToken] = useState('')

  return (
    <div className="space-y-6">
      {tokenRequired ? (
        <div className="soft-card p-5">
          <label className="block text-sm font-medium text-gray-700" htmlFor="admin-token">
            管理口令
          </label>
          <input
            id="admin-token"
            className="soft-input mt-2 w-full max-w-sm"
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="YXL_ADMIN_TOKEN"
            autoComplete="off"
          />
          <p className="mt-2 text-xs text-gray-500">写操作需要口令，口令只在本页内存中使用。</p>
        </div>
      ) : null}
      {cards.map((card) => (
        <CapabilitySection key={card.capability} card={card} token={token} />
      ))}
    </div>
  )
}

function CapabilitySection({ card, token }: { card: CapabilityCard; token: string }) {
  const [endpoints, setEndpoints] = useState<EndpointRow[]>(card.endpoints)
  const [fallback, setFallback] = useState(card.fallback)
  const [temperature, setTemperature] = useState(card.temperature ?? '')
  const [maxTokens, setMaxTokens] = useState(card.maxTokens ?? '')
  const [saveState, saveAction, saving] = useActionState(saveModels, initial)
  const [testState, testAction, testing] = useActionState(testCapability, initial)

  const payload = JSON.stringify({
    capability: card.capability,
    fallback,
    temperature: temperature === '' ? undefined : Number(temperature),
    maxTokens: maxTokens === '' ? undefined : Number(maxTokens),
    concurrency: card.concurrency,
    endpoints,
  })

  function update(index: number, patch: Partial<EndpointRow>) {
    setEndpoints((list) => list.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  function add() {
    setEndpoints((list) => [
      ...list,
      { name: `端点 ${list.length + 1}`, baseUrl: 'https://', model: '', apiKey: 'env:YXL_API_KEY', enabled: true, priority: list.length },
    ])
  }

  function remove(index: number) {
    setEndpoints((list) => list.filter((_, i) => i !== index).map((row, i) => ({ ...row, priority: i })))
  }

  return (
    <section className="soft-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg">{card.label}</h2>
          <p className="mt-1 max-w-2xl text-sm text-gray-500">{card.hint}</p>
        </div>
        <span className="soft-badge bg-indigo-50 text-indigo-800">
          {card.source === 'db' ? '数据库配置' : '环境变量兜底'}
        </span>
      </div>

      <div className="mt-5 space-y-3">
        {endpoints.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-gray-500">尚未配置端点。</p>
        ) : null}
        {endpoints.map((endpoint, index) => (
          <div key={index} className="rounded-xl bg-slate-50 p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs text-gray-500">
                名称
                <input
                  className="soft-input mt-1 w-full"
                  value={endpoint.name}
                  onChange={(event) => update(index, { name: event.target.value })}
                />
              </label>
              <label className="text-xs text-gray-500 lg:col-span-2">
                接口地址（https，含 /v1 前缀）
                <input
                  className="soft-input mt-1 w-full font-mono text-xs"
                  value={endpoint.baseUrl}
                  onChange={(event) => update(index, { baseUrl: event.target.value })}
                  placeholder="https://api.example.com/v1"
                />
              </label>
              <label className="text-xs text-gray-500">
                模型名
                <input
                  className="soft-input mt-1 w-full font-mono text-xs"
                  value={endpoint.model}
                  onChange={(event) => update(index, { model: event.target.value })}
                  placeholder="model-name"
                />
              </label>
              <label className="text-xs text-gray-500 lg:col-span-2">
                密钥（写 env:变量名，不落库）
                <input
                  className="soft-input mt-1 w-full font-mono text-xs"
                  value={endpoint.apiKey}
                  onChange={(event) => update(index, { apiKey: event.target.value })}
                  placeholder="env:YXL_LLM_API_KEY"
                />
              </label>
              <label className="text-xs text-gray-500">
                优先级（小者先试）
                <input
                  className="soft-input mt-1 w-full"
                  type="number"
                  min={0}
                  max={99}
                  value={endpoint.priority}
                  onChange={(event) => update(index, { priority: Number(event.target.value) })}
                />
              </label>
              <div className="flex items-end justify-between gap-2">
                <label className="flex min-h-11 items-center gap-2 text-xs text-gray-600">
                  <input
                    type="checkbox"
                    checked={endpoint.enabled}
                    onChange={(event) => update(index, { enabled: event.target.checked })}
                  />
                  启用
                </label>
                <button
                  type="button"
                  className="soft-btn soft-btn-ghost min-h-9 px-3 text-xs text-red-600"
                  onClick={() => remove(index)}
                >
                  <Trash2 aria-hidden="true" size={14} /> 删除
                </button>
              </div>
            </div>
          </div>
        ))}
        <button type="button" className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" onClick={add}>
          <Plus aria-hidden="true" size={16} /> 添加端点
        </button>
      </div>

      <div className="mt-5 grid gap-4 border-t border-gray-100 pt-5 sm:grid-cols-3">
        <label className="text-xs text-gray-500">
          兜底方式
          <select className="soft-input mt-1 w-full" value={fallback} onChange={(event) => setFallback(event.target.value)}>
            {fallbackOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-gray-500">
          温度（默认值）
          <input
            className="soft-input mt-1 w-full"
            type="number"
            step="0.1"
            min={0}
            max={2}
            value={temperature}
            onChange={(event) => setTemperature(event.target.value === '' ? '' : Number(event.target.value))}
          />
        </label>
        <label className="text-xs text-gray-500">
          最大输出 token
          <input
            className="soft-input mt-1 w-full"
            type="number"
            min={64}
            max={32000}
            value={maxTokens}
            onChange={(event) => setMaxTokens(event.target.value === '' ? '' : Number(event.target.value))}
          />
        </label>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <form action={saveAction}>
          <input type="hidden" name="payload" value={payload} />
          <input type="hidden" name="token" value={token} />
          <button className="soft-btn soft-btn-primary min-h-11 px-5 text-sm" type="submit" disabled={saving}>
            {saving ? '保存中…' : '保存配置'}
          </button>
        </form>
        <form action={testAction}>
          <input type="hidden" name="capability" value={card.capability} />
          <input type="hidden" name="token" value={token} />
          <button className="soft-btn soft-btn-secondary min-h-11 px-5 text-sm" type="submit" disabled={testing}>
            {testing ? '检测中…' : '测试连通性'}
          </button>
        </form>
        <span aria-live="polite" className="text-sm text-gray-600">
          {saveState.status !== 'idle' ? saveState.message : ''}
        </span>
        <span
          role={testState.status === 'error' ? 'alert' : undefined}
          className={`text-sm ${testState.status === 'error' ? 'text-red-600' : 'text-emerald-700'}`}
        >
          {testState.status !== 'idle' ? testState.message : ''}
        </span>
      </div>
    </section>
  )
}
