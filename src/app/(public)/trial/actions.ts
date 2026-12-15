'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createTrial, submitChallenges, decideChallenges, settleTrial } from '@/core/trial/service'
import type { FlawKind } from '@/content/evidence-trial-seed'
import { currentStudent, rememberStudent } from '@/core/auth/student'

export type StartState = { error?: string }
export type TrialState = { error?: string; ok?: boolean; warnings?: string[] }

const startRequest = z.object({
  studentId: z.string().trim().min(1, '请填写学号或昵称').max(64),
  studentName: z.string().trim().max(64).optional(),
})

export async function startTrial(_previous: StartState, form: FormData): Promise<StartState> {
  const parsed = startRequest.safeParse({
    studentId: form.get('studentId'),
    studentName: form.get('studentName') || undefined,
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? `${first.path.join('.')}：${first.message}` : '填写不完整' }
  }
  const identity = await currentStudent()
  let id: string
  try {
    id = await createTrial({
      ...parsed.data,
      scope: {
        tenantId: identity?.tenantId ?? null,
        classId: identity?.classId ?? null,
        enrollmentId: identity?.enrollmentId ?? null,
      },
    })
  } catch (error) {
    return { error: error instanceof Error ? error.message : '创建质证失败' }
  }
  await rememberStudent(identity && identity.studentNo === parsed.data.studentId ? identity : parsed.data.studentId)
  redirect(`/trial/${id}`)
}

const challengeItem = z.object({
  sentenceId: z.string().trim().min(1).max(16),
  kind: z.enum(['observation_as_inference', 'causal_leap', 'weak_sample']),
  reason: z.string().trim().min(4, '每条指认都要写理由').max(400),
})

const submitRequest = z.object({
  sessionId: z.string().uuid(),
  items: z.array(challengeItem).min(1).max(3),
})

/**
 * 提交一轮指认。
 *
 * items 以 JSON 字符串从表单传上来（一条指认有 sentenceId/kind/reason 三个字段，
 * 用 FormData 的平行数组在增删行时很容易错位）。
 */
export async function submitTrialRound(_previous: TrialState, form: FormData): Promise<TrialState> {
  const raw = form.get('items')
  let items: unknown = []
  try {
    items = typeof raw === 'string' && raw ? JSON.parse(raw) : []
  } catch {
    return { error: '指认内容格式不对，请重试。' }
  }
  const parsed = submitRequest.safeParse({ sessionId: form.get('sessionId'), items })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? first.message : '指认内容不完整' }
  }
  try {
    const result = await submitChallenges(
      parsed.data.sessionId,
      parsed.data.items.map((item) => ({ ...item, kind: item.kind as FlawKind })),
    )
    if (!result.ok) return { error: result.error ?? '提交失败' }
    revalidatePath(`/trial/${parsed.data.sessionId}`)
    return { ok: true, warnings: result.warnings }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '提交失败' }
  }
}

const decideRequest = z.object({
  sessionId: z.string().uuid(),
  decisions: z.array(z.object({ challengeId: z.string().uuid(), withdraw: z.boolean() })).max(30),
})

export async function decideTrialChallenges(_previous: TrialState, form: FormData): Promise<TrialState> {
  const raw = form.get('decisions')
  let decisions: unknown = []
  try {
    decisions = typeof raw === 'string' && raw ? JSON.parse(raw) : []
  } catch {
    return { error: '决定内容格式不对，请重试。' }
  }
  const parsed = decideRequest.safeParse({ sessionId: form.get('sessionId'), decisions })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? '决定内容不完整' }
  try {
    const result = await decideChallenges(parsed.data.sessionId, parsed.data.decisions)
    if (!result.ok) return { error: result.error ?? '提交失败' }
    revalidatePath(`/trial/${parsed.data.sessionId}`)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '提交失败' }
  }
}

export async function settleTrialSession(_previous: TrialState, form: FormData): Promise<TrialState> {
  const sessionId = String(form.get('sessionId') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return { error: '会话标识不合法' }
  try {
    const result = await settleTrial(sessionId)
    if (!result.ok) return { error: result.error ?? '判分失败' }
    revalidatePath(`/trial/${sessionId}`)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '判分失败' }
  }
}

