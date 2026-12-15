'use client'

import { useActionState, useState } from 'react'
import { activateVersion, saveAgentVersion, type AgentSaveState } from '../actions'

const initial: AgentSaveState = { status: 'idle', message: '' }

export interface AgentView {
  key: string
  name: string
  kind: 'platform' | 'teaching' | 'role' | 'crowd' | 'generator'
  version: number
  isActive: boolean
  systemPrompt: string
  userPrompt: string
  forcePrompt: string
  contract: string
  temperature: number
  maxTokens: number
}

const kinds = [
  { value: 'teaching', label: '教学智能体（教练 / 评审 / 解释者）' },
  { value: 'role', label: '角色智能体（客户 / 竞品 / 渠道商）' },
  { value: 'crowd', label: '人群成员智能体' },
  { value: 'generator', label: '介质生成智能体' },
  { value: 'platform', label: '平台内核智能体' },
]

export function AgentEditor({
  agent,
  isNew,
  newKey,
  tokenRequired,
}: {
  agent: AgentView | null
  isNew: boolean
  newKey: string
  tokenRequired: boolean
}) {
  const [saveState, saveAction, saving] = useActionState(saveAgentVersion, initial)
  const [activateState, activateAction, activating] = useActionState(activateVersion, initial)
  const [token, setToken] = useState('')

  return (
    <div className="space-y-5">
      {tokenRequired ? (
        <div className="soft-card p-4">
          <label className="text-sm text-gray-600" htmlFor="agent-token">
            管理口令
          </label>
          <input
            id="agent-token"
            type="password"
            className="soft-input mt-1 w-full max-w-sm"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
          />
        </div>
      ) : null}

      <form action={saveAction} className="space-y-5">
        <input type="hidden" name="token" value={token} />

        <section className="soft-card p-6">
          <h2 className="text-base">身份</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-gray-600">
              标识（保存后不可改，用于资产引用）
              <input
                name="key"
                className="soft-input mt-1 w-full font-mono text-sm"
                defaultValue={agent?.key ?? newKey}
                readOnly={!isNew}
                required
                pattern="[a-z][a-z0-9_]*"
                placeholder="pricing_coach"
              />
            </label>
            <label className="text-sm text-gray-600">
              显示名称
              <input name="name" className="soft-input mt-1 w-full" defaultValue={agent?.name ?? ''} required />
            </label>
            <label className="text-sm text-gray-600">
              类别
              <select name="kind" className="soft-input mt-1 w-full" defaultValue={agent?.kind ?? 'teaching'}>
                {kinds.map((kind) => (
                  <option key={kind.value} value={kind.value}>
                    {kind.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end">
              <p className="text-xs leading-relaxed text-gray-400">
                保存即生成新版本{agent ? `（当前 v${agent.version}，将创建 v${agent.version + 1}）` : '（从 v1 开始）'}，
                旧版本不删除，进行中的会话继续用原版本。
              </p>
            </div>
          </div>
        </section>

        <section className="soft-card p-6">
          <h2 className="text-base">系统提示词</h2>
          <p className="mt-1 text-xs text-gray-500">定义它是谁：职责、方法论、语气、禁区。改这段等于换一个智能体。</p>
          <textarea
            name="systemPrompt"
            className="soft-input mt-3 min-h-40 w-full font-mono text-sm leading-relaxed"
            defaultValue={agent?.systemPrompt ?? ''}
            required
          />
        </section>

        <section className="soft-card p-6">
          <h2 className="text-base">用户提示词</h2>
          <p className="mt-1 text-xs text-gray-500">
            定义它看到什么。用双花括号占位符注入运行时数据，例如 <code className="rounded bg-slate-100 px-1">{"{{decision}}"}</code>；
            占位符缺失时会直接报错，不会静默传空。
          </p>
          <textarea
            name="userPrompt"
            className="soft-input mt-3 min-h-32 w-full font-mono text-sm leading-relaxed"
            defaultValue={agent?.userPrompt ?? ''}
            required
          />
        </section>

        <section className="soft-card p-6">
          <h2 className="text-base">强制性提示词（格式契约）</h2>
          <p className="mt-1 text-xs text-gray-500">
            定义它必须返回什么。这段会拼在系统提示词之后，是平台级协议；前端渲染依赖它，改动前请确认契约字段同步更新。
          </p>
          <textarea
            name="forcePrompt"
            className="soft-input mt-3 min-h-24 w-full font-mono text-sm leading-relaxed"
            defaultValue={agent?.forcePrompt ?? ''}
            required
          />
          <label className="mt-4 block text-sm text-gray-600">
            契约 JSON（校验器按此结构检查返回值，失败会带错误重试一次）
            <textarea
              name="contract"
              className="soft-input mt-1 min-h-40 w-full font-mono text-xs leading-relaxed"
              defaultValue={agent?.contract ?? ''}
              placeholder='{"type":"object","required":["text"],"properties":{"text":{"type":"string","minLength":1}}}'
            />
          </label>
        </section>

        <section className="soft-card p-6">
          <h2 className="text-base">运行参数</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-gray-600">
              温度
              <input
                name="temperature"
                type="number"
                step="0.05"
                min="0"
                max="2"
                className="soft-input mt-1 w-full"
                defaultValue={agent?.temperature ?? 0.7}
              />
            </label>
            <label className="text-sm text-gray-600">
              最大输出 token
              <input
                name="maxTokens"
                type="number"
                min="64"
                max="32000"
                className="soft-input mt-1 w-full"
                defaultValue={agent?.maxTokens ?? 1200}
              />
            </label>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-4">
          <button className="soft-btn soft-btn-primary min-h-11 px-6 text-sm" type="submit" disabled={saving}>
            {saving ? '保存中…' : '保存为新版本'}
          </button>
          <span role={saveState.status === 'error' ? 'alert' : undefined} aria-live="polite" className="text-sm text-gray-600">
            {saveState.message}
          </span>
        </div>
      </form>

      {agent && !agent.isActive ? (
        <form action={activateAction} className="soft-card flex flex-wrap items-center gap-3 p-5">
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="key" value={agent.key} />
          <input type="hidden" name="version" value={agent.version} />
          <p className="text-sm text-gray-600">当前查看的是历史版本 v{agent.version}。</p>
          <button className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" type="submit" disabled={activating}>
            设为启用版本
          </button>
          <span className="text-sm text-emerald-700">{activateState.message}</span>
        </form>
      ) : null}
    </div>
  )
}
