'use client'

import { useActionState } from 'react'
import { runPanel, type PanelState } from './actions'

const initial: PanelState = { status: 'idle', message: '' }

export function PanelButton({ sessionId, hasReview }: { sessionId: string; hasReview: boolean }) {
  const [state, action, pending] = useActionState(runPanel, initial)
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="sessionId" value={sessionId} />
      {hasReview ? <input type="hidden" name="regenerate" value="1" /> : null}
      <button
        type="submit"
        className={`soft-btn min-h-11 px-5 ${hasReview ? 'soft-btn-secondary' : 'soft-btn-primary'}`}
        disabled={pending}
      >
        {pending ? '四位评审正在看…' : hasReview ? '重新召集评审团' : '召集评审团'}
      </button>
      {state.message ? (
        <span className={`text-xs ${state.status === 'error' ? 'text-rose-600' : 'text-emerald-700'}`}>{state.message}</span>
      ) : (
        <span className="text-xs text-gray-400">会同时发四次评审请求 + 一次主持汇总，约需十几秒。</span>
      )}
    </form>
  )
}
