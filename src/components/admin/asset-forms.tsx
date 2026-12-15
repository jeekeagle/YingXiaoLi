'use client'

import { useActionState } from 'react'
import { duplicateMode, updateModeStages, type AssetState } from '@/app/(workspace)/admin/assets-actions'
import { AssetFeedback, TokenField } from './asset-feedback'

const initial: AssetState = { status: 'idle', message: '' }

export function ModeStagesForm({
  modeKey,
  stages,
  tokenRequired,
}: {
  modeKey: string
  stages: string
  tokenRequired: boolean
}) {
  const [state, action, pending] = useActionState(updateModeStages, initial)
  return (
    <form action={action} className="mt-4">
      <input type="hidden" name="key" value={modeKey} />
      <label className="text-xs text-gray-500">
        阶段编排 JSON
        <textarea name="stages" className="soft-input mt-1 min-h-64 w-full font-mono text-xs leading-relaxed" defaultValue={stages} />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <TokenField required={tokenRequired} />
        <button className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" type="submit" disabled={pending}>
          {pending ? '保存中…' : '保存编排'}
        </button>
        <AssetFeedback state={state} />
      </div>
    </form>
  )
}

export function DuplicateModeForm({
  sourceKey,
  tokenRequired,
}: {
  sourceKey: string
  tokenRequired: boolean
}) {
  const [state, action, pending] = useActionState(duplicateMode, initial)
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 p-3">
      <input type="hidden" name="key" value={sourceKey} />
      <label className="text-xs text-gray-500">
        新模式标识
        <input name="newKey" className="soft-input mt-1 w-44 font-mono text-xs" placeholder={`${sourceKey}_copy`} />
      </label>
      <label className="text-xs text-gray-500">
        新模式名称
        <input name="newName" className="soft-input mt-1 w-52" placeholder="例如：定价实验（小班版）" />
      </label>
      <TokenField required={tokenRequired} />
      <button className="soft-btn soft-btn-ghost min-h-10 px-4 text-sm" type="submit" disabled={pending}>
        {pending ? '复制中…' : '复制成新模式'}
      </button>
      <AssetFeedback state={state} />
      <p className="w-full text-[11px] leading-relaxed text-gray-400">
        复制出来的是一份独立编排：改它不会动到原模式，也不会影响已经开局的会话。
      </p>
    </form>
  )
}
