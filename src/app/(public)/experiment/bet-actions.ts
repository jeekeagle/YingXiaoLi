'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { placeBet, loadBetState } from '@/core/experiment/betting'

export type BetActionState = { error?: string; ok?: boolean; bet?: { low: number; high: number; stratum: string | null } }

const betRequest = z.object({
  sessionId: z.string().uuid(),
  low: z.coerce.number().min(0).max(1),
  high: z.coerce.number().min(0).max(1),
  stratum: z.string().trim().max(64).optional(),
})

export async function placeBetAction(_previous: BetActionState, form: FormData): Promise<BetActionState> {
  const rawStratum = form.get('stratum')
  const parsed = betRequest.safeParse({
    sessionId: form.get('sessionId'),
    low: form.get('low'),
    high: form.get('high'),
    stratum: typeof rawStratum === 'string' && rawStratum ? rawStratum : undefined,
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? `${first.path.join('.')}：${first.message}` : '下注内容不完整' }
  }
  try {
    const result = await placeBet(parsed.data.sessionId, {
      low: parsed.data.low,
      high: parsed.data.high,
      stratum: parsed.data.stratum ?? null,
    })
    if (!result.ok) return { error: result.error ?? '下注失败' }
    revalidatePath(`/experiment/${parsed.data.sessionId}`)
    return { ok: true, bet: { low: parsed.data.low, high: parsed.data.high, stratum: parsed.data.stratum ?? null } }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '下注失败' }
  }
}

/** 供页面读当前的下注状态（刷新后重建） */
export async function readBetAction(sessionId: string) {
  const state = await loadBetState(sessionId)
  return { records: state.records, pending: state.pending }
}
