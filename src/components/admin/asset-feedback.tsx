'use client'

import type { AssetState } from '@/app/(workspace)/admin/assets-actions'

export function AssetFeedback({ state }: { state: AssetState }) {
  if (state.status === 'idle') return null
  return (
    <span
      role={state.status === 'error' ? 'alert' : undefined}
      aria-live="polite"
      className={`text-sm ${state.status === 'error' ? 'text-red-600' : 'text-emerald-700'}`}
    >
      {state.message}
    </span>
  )
}

export function TokenField({ required }: { required: boolean }) {
  if (!required) return null
  return (
    <input
      type="password"
      name="token"
      className="soft-input max-w-52"
      placeholder="管理口令"
      autoComplete="off"
    />
  )
}
