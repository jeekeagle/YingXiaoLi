'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createCounterfactual, runCounterfactual, submitAttribution, askCounterfactualProbe } from '@/core/counterfactual/service'
import { currentStudent, rememberStudent } from '@/core/auth/student'

export type StartState = { error?: string }
export type CfState = { error?: string; ok?: boolean; controlledNote?: string }

const startRequest = z.object({
  studentId: z.string().trim().min(1, '请填写学号或昵称').max(64),
  studentName: z.string().trim().max(64).optional(),
  shiftKey: z.string().trim().max(64).optional(),
})

export async function startCounterfactual(_previous: StartState, form: FormData): Promise<StartState> {
  const parsed = startRequest.safeParse({
    studentId: form.get('studentId'),
    studentName: form.get('studentName') || undefined,
    shiftKey: form.get('shiftKey') || undefined,
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? `${first.path.join('.')}：${first.message}` : '填写不完整' }
  }
  const identity = await currentStudent()
  let id: string
  try {
    id = await createCounterfactual({
      ...parsed.data,
      scope: {
        tenantId: identity?.tenantId ?? null,
        classId: identity?.classId ?? null,
        enrollmentId: identity?.enrollmentId ?? null,
      },
    })
  } catch (error) {
    return { error: error instanceof Error ? error.message : '创建实验失败' }
  }
  await rememberStudent(identity && identity.studentNo === parsed.data.studentId ? identity : parsed.data.studentId)
  redirect(`/counterfactual/${id}`)
}

const planSchema = z.object({
  price: z.coerce.number().min(1).max(100000),
  campaignSpend: z.coerce.number().min(0).max(10000000),
  serviceQuality: z.coerce.number().min(0).max(1),
  channel: z.string().min(1).max(32),
  claim: z.string().min(1).max(32),
})

const runRequest = z.object({
  sessionId: z.string().uuid(),
  plan: planSchema,
  altPlan: planSchema.optional(),
})

export async function runCfRound(_previous: CfState, form: FormData): Promise<CfState> {
  const planRaw = form.get('plan')
  const altRaw = form.get('altPlan')
  let plan: unknown = null
  let altPlan: unknown = undefined
  try {
    plan = typeof planRaw === 'string' && planRaw ? JSON.parse(planRaw) : null
    if (typeof altRaw === 'string' && altRaw) altPlan = JSON.parse(altRaw)
  } catch {
    return { error: '方案内容格式不对，请重试。' }
  }
  const parsed = runRequest.safeParse({ sessionId: form.get('sessionId'), plan, altPlan })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? `${first.path.join('.')}：${first.message}` : '方案填写不完整' }
  }
  try {
    const result = await runCounterfactual(parsed.data.sessionId, parsed.data.plan, parsed.data.altPlan)
    if (!result.ok) return { error: result.error ?? '结算失败' }
    revalidatePath(`/counterfactual/${parsed.data.sessionId}`)
    return { ok: true, controlledNote: result.controlledNote }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '结算失败' }
  }
}

const attributeRequest = z.object({
  sessionId: z.string().uuid(),
  round: z.coerce.number().int().min(1).max(20),
  judgment: z.string().trim().min(4, '请写下这条差值对应你原来判断里的哪一条').max(600),
  structuralNote: z.string().trim().max(400).optional(),
  decisionNote: z.string().trim().max(400).optional(),
})

export async function saveAttribution(_previous: CfState, form: FormData): Promise<CfState> {
  const parsed = attributeRequest.safeParse({
    sessionId: form.get('sessionId'),
    round: form.get('round'),
    judgment: form.get('judgment'),
    structuralNote: form.get('structuralNote') || undefined,
    decisionNote: form.get('decisionNote') || undefined,
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? first.message : '归因内容不完整' }
  }
  try {
    const result = await submitAttribution(parsed.data.sessionId, {
      round: parsed.data.round,
      judgment: parsed.data.judgment,
      structuralNote: parsed.data.structuralNote ?? '',
      decisionNote: parsed.data.decisionNote ?? '',
    })
    if (!result.ok) return { error: result.error ?? '提交失败' }
    revalidatePath(`/counterfactual/${parsed.data.sessionId}`)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '提交失败' }
  }
}

const probeRequest = z.object({
  sessionId: z.string().uuid(),
  message: z.string().trim().min(1, '先写下你的判断').max(2000),
})

export async function askProbe(_previous: CfState, form: FormData): Promise<CfState> {
  const parsed = probeRequest.safeParse({ sessionId: form.get('sessionId'), message: form.get('message') })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? '消息不合法' }
  try {
    const result = await askCounterfactualProbe(parsed.data.sessionId, parsed.data.message)
    if (!result.ok) return { error: result.error ?? '追问者暂时无法回应' }
    revalidatePath(`/counterfactual/${parsed.data.sessionId}`)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '追问者暂时无法回应' }
  }
}
