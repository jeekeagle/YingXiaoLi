'use client'

import { useActionState } from 'react'
import { updateMediumBinding, type AssetState } from '../assets-actions'
import { AssetFeedback, TokenField } from '@/components/admin/asset-feedback'

const initial: AssetState = { status: 'idle', message: '' }

export function MediumBindingForm({
  mediumKey,
  agentKey,
  styleKey,
  agents,
  styles,
  tokenRequired,
}: {
  mediumKey: string
  agentKey: string
  styleKey: string
  agents: { key: string; name: string }[]
  styles: { key: string; name: string }[]
  tokenRequired: boolean
}) {
  const [state, action, pending] = useActionState(updateMediumBinding, initial)
  return (
    <form action={action} className="mt-4 flex flex-wrap items-end gap-3">
      <input type="hidden" name="key" value={mediumKey} />
      <label className="text-xs text-gray-500">
        生成智能体
        <select name="agentKey" className="soft-input mt-1 min-w-44" defaultValue={agentKey}>
          {agents.map((agent) => (
            <option key={agent.key} value={agent.key}>
              {agent.name}（{agent.key}）
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs text-gray-500">
        默认风格
        <select name="styleKey" className="soft-input mt-1 min-w-40" defaultValue={styleKey}>
          <option value="">不指定</option>
          {styles.map((style) => (
            <option key={style.key} value={style.key}>
              {style.name}
            </option>
          ))}
        </select>
      </label>
      <TokenField required={tokenRequired} />
      <button className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" type="submit" disabled={pending}>
        {pending ? '保存中…' : '保存绑定'}
      </button>
      <AssetFeedback state={state} />
    </form>
  )
}
