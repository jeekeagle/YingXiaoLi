'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createSession, submitRound, advanceStage } from '@/core/experiment/session-service'
import { askCoach } from '@/core/experiment/coach'
import { generateCourseSummary, saveSummaryTakeaway } from '@/core/summary/course-summary'
import { currentStudent, rememberStudent } from '@/core/auth/student'

const createRequest = z.object({
  mode: z.string().min(1).max(128),
  studentId: z.string().trim().min(1, '请填写学号或昵称').max(64),
  studentName: z.string().trim().max(64).optional(),
  problem: z.string().trim().max(500).optional(),
  basePrice: z.coerce.number().min(1).max(100000),
  baseDemand: z.coerce.number().int().min(10).max(100000),
  unitCost: z.coerce.number().min(0).max(100000),
  budget: z.coerce.number().min(0).max(10000000),
})

export type CreateState = { error?: string }

export async function startExperiment(_previous: CreateState, form: FormData): Promise<CreateState> {
  const parsed = createRequest.safeParse({
    mode: form.get('mode'),
    studentId: form.get('studentId'),
    studentName: form.get('studentName') || undefined,
    problem: form.get('problem') || undefined,
    basePrice: form.get('basePrice'),
    baseDemand: form.get('baseDemand'),
    unitCost: form.get('unitCost'),
    budget: form.get('budget'),
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? `${first.path.join('.')}：${first.message}` : '填写内容不完整' }
  }
  let id: string
  // 学生若已通过班级码进入，会话要带上学校与班级归属；
  // 没有班级归属时仍可开局（教师演示场景），只是成绩不进班级统计。
  const identity = await currentStudent()
  const scope = {
    tenantId: identity?.tenantId ?? null,
    classId: identity?.classId ?? null,
    enrollmentId: identity?.enrollmentId ?? null,
  }
  try {
    id = await createSession({
      modeKey: parsed.data.mode,
      studentId: parsed.data.studentId,
      studentName: parsed.data.studentName,
      problem: parsed.data.problem,
      scope,
      scenario: {
        basePrice: parsed.data.basePrice,
        baseDemand: parsed.data.baseDemand,
        unitCost: parsed.data.unitCost,
        budget: parsed.data.budget,
      },
    })
  } catch (error) {
    return { error: error instanceof Error ? error.message : '创建实验失败' }
  }
  // 同一个学号就用完整身份回写，避免把「已在班级里」的状态覆盖成裸学号
  await rememberStudent(identity && identity.studentNo === parsed.data.studentId ? identity : parsed.data.studentId)
  redirect(`/experiment/${id}`)
}

const decideRequest = z.object({
  sessionId: z.string().uuid(),
  price: z.coerce.number().min(0.01).max(1000000),
  campaignSpend: z.coerce.number().min(0).max(10000000),
  serviceQuality: z.coerce.number().min(0).max(1),
  // 营销方案模式独有。定价实验的表单不传这两项，zod 的 optional 让两边共用一个 action。
  channel: z.enum(['convenience', 'delivery', 'supermarket']).optional(),
  claim: z.enum(['health', 'value', 'quality', 'trend']).optional(),
})

export type DecideState = { error?: string; ok?: boolean; round?: number; completed?: boolean }

export async function decide(_previous: DecideState, form: FormData): Promise<DecideState> {
  const parsed = decideRequest.safeParse({
    sessionId: form.get('sessionId'),
    price: form.get('price'),
    campaignSpend: form.get('campaignSpend'),
    serviceQuality: form.get('serviceQuality'),
    // 空串表示「这个表单没有这一项」，不能当成非法值丢给引擎
    channel: form.get('channel') || undefined,
    claim: form.get('claim') || undefined,
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? `${first.path.join('.')}：${first.message}` : '决策参数不合法' }
  }
  try {
    const result = await submitRound(parsed.data.sessionId, {
      price: parsed.data.price,
      campaignSpend: parsed.data.campaignSpend,
      serviceQuality: parsed.data.serviceQuality,
      channel: parsed.data.channel,
      claim: parsed.data.claim,
    })
    if (!result.ok) return { error: result.error ?? '结算未通过校验' }
    revalidatePath(`/experiment/${parsed.data.sessionId}`)
    return { ok: true, round: result.round, completed: result.completed }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '结算失败' }
  }
}

// ---------------------------------------------------------------------------
// 阶段交接与教练问答
//
// 这两个动作是「一堂课有几步」在界面上的落点：没有它们，阶段编排只是装配器里
// 的一串文字——学生永远停在第一幕，教师排的顺序对课堂没有任何影响。
// ---------------------------------------------------------------------------

export type AdvanceState = { error?: string; ok?: string; warnings?: string[] }

export async function advance(_previous: AdvanceState, form: FormData): Promise<AdvanceState> {
  const sessionId = String(form.get('sessionId') ?? '')
  if (!sessionId) return { error: '缺少会话标识。' }
  try {
    const result = await advanceStage(sessionId)
    if (!result.ok) return { error: result.error ?? '无法进入下一阶段。' }
    revalidatePath(`/experiment/${sessionId}`)
    return {
      ok: `已进入「${result.stageKey}」。`,
      // 介质供不上不阻塞上课，但要说出来：否则学生会以为这堂课本来就没有这份材料
      warnings: result.warnings,
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '阶段交接失败' }
  }
}

const coachRequest = z.object({
  sessionId: z.string().uuid(),
  studentText: z.string().trim().min(1, '请先写下你的判断').max(2000, '判断请控制在 2000 字以内'),
})

export type CoachState = { error?: string; ok?: boolean }

export async function consultCoach(_previous: CoachState, form: FormData): Promise<CoachState> {
  const parsed = coachRequest.safeParse({
    sessionId: form.get('sessionId'),
    studentText: form.get('studentText'),
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? first.message : '填写内容不完整' }
  }
  try {
    const result = await askCoach(parsed.data)
    if (!result.ok) return { error: result.error ?? '教练没有回应。' }
    revalidatePath(`/experiment/${parsed.data.sessionId}`)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '教练暂时不可用' }
  }
}

// ---------------------------------------------------------------------------
// 课程总结
//
// 两个动作分开，因为它们失败的后果不一样：
//   生成总结失败 → 学生仍然能看到目标清单与判定依据（服务层会退到结构化版本）；
//   他自己写的那句话失败 → 这是唯一一处由学生产出的东西，必须明确报错，不能静默。
// ---------------------------------------------------------------------------

export type SummaryState = { error?: string; ok?: boolean }

export async function generateSummary(_previous: SummaryState, form: FormData): Promise<SummaryState> {
  const sessionId = String(form.get('sessionId') ?? '')
  if (!sessionId) return { error: '缺少会话标识。' }
  try {
    await generateCourseSummary({ sessionId, regenerate: form.get('regenerate') === '1' })
    revalidatePath(`/experiment/${sessionId}`)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '课程总结生成失败' }
  }
}

const takeawayRequest = z.object({
  sessionId: z.string().uuid(),
  takeaway: z.string().trim().min(1, '先写下你这一课要带走的那句话').max(200, '一句话控制在 200 字以内'),
  transfer: z.string().trim().max(400, '迁移判断请控制在 400 字以内'),
})

export async function writeTakeaway(_previous: SummaryState, form: FormData): Promise<SummaryState> {
  const parsed = takeawayRequest.safeParse({
    sessionId: form.get('sessionId'),
    takeaway: form.get('takeaway'),
    transfer: form.get('transfer') ?? '',
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? first.message : '填写内容不完整' }
  }
  try {
    const result = await saveSummaryTakeaway(parsed.data)
    if (!result.ok) return { error: result.error ?? '保存失败。' }
    revalidatePath(`/experiment/${parsed.data.sessionId}`)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '保存失败' }
  }
}
