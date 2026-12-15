'use client'

import { useActionState } from 'react'
import { createReview, regenerateReview, type ReviewActionState } from './actions'

const initial: ReviewActionState = { status: 'idle', message: '' }

export function GenerateReviewButton({ sessionId, hasReview }: { sessionId: string; hasReview: boolean }) {
  const [state, action, pending] = useActionState(hasReview ? regenerateReview : createReview, initial)
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="sessionId" value={sessionId} />
      <button className={`soft-btn min-h-10 px-4 text-sm ${hasReview ? 'soft-btn-secondary' : 'soft-btn-primary'}`} type="submit" disabled={pending}>
        {pending ? '生成中…' : hasReview ? '重新生成点评' : '生成复盘'}
      </button>
      {state.message ? (
        <span className={`text-xs ${state.status === 'error' ? 'text-rose-600' : 'text-emerald-700'}`}>{state.message}</span>
      ) : null}
    </form>
  )
}
