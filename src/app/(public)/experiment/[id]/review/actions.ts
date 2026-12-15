'use server'

import { revalidatePath } from 'next/cache'
import { buildReview } from '@/core/evaluate/service'

export interface ReviewActionState {
  status: 'idle' | 'ok' | 'error'
  message: string
}

export async function regenerateReview(_previous: ReviewActionState, form: FormData): Promise<ReviewActionState> {
  const sessionId = String(form.get('sessionId') ?? '')
  if (!sessionId) return { status: 'error', message: '缺少会话标识' }
  try {
    await buildReview(sessionId, { regenerate: true })
    revalidatePath(`/experiment/${sessionId}/review`)
    revalidatePath(`/experiment/${sessionId}`)
    return { status: 'ok', message: '复盘已重新生成' }
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '复盘生成失败' }
  }
}

export async function createReview(_previous: ReviewActionState, form: FormData): Promise<ReviewActionState> {
  const sessionId = String(form.get('sessionId') ?? '')
  if (!sessionId) return { status: 'error', message: '缺少会话标识' }
  try {
    await buildReview(sessionId)
    revalidatePath(`/experiment/${sessionId}/review`)
    revalidatePath(`/experiment/${sessionId}`)
    return { status: 'ok', message: '复盘已生成' }
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '复盘生成失败' }
  }
}
