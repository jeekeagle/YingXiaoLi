'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createCaseReview } from '@/core/casereview/service'
import { currentStudent, rememberStudent } from '@/core/auth/student'
import type { PlanSpec } from '@/core/casereview/rubric'

export type StartState = { error?: string }

const money = z.coerce.number().finite().min(0).max(1_000_000_000)

const startRequest = z.object({
  studentId: z.string().trim().min(1, '请填写学号或昵称').max(64),
  studentName: z.string().trim().max(64).optional(),
  caseId: z.string().length(36).optional(),
  brand: z.string().trim().min(2, '写清楚产品 / 品牌是什么').max(120),
  audience: z.string().trim().min(10, '目标人群至少要写清是谁、在什么场景下用').max(600),
  positioning: z.string().trim().min(6, '定位主张一句话，别超过 60 字').max(200),
  price: money.refine((value) => value > 0, '零售价必须大于 0'),
  unitCost: money,
  channelCut: z.coerce.number().finite().min(0).max(0.95),
  budget: money,
  content: money,
  ads: money,
  channel: money,
  targetCustomers: z.coerce.number().int().min(0).max(100_000_000),
  expectedRepeat: z.coerce.number().finite().min(0).max(100),
  risks: z.string().trim().min(10, '说出你认为最可能失效的那个假设').max(600),
})

export async function startCaseReview(_previous: StartState, form: FormData): Promise<StartState> {
  const caseId = form.get('caseId')
  const parsed = startRequest.safeParse({
    studentId: form.get('studentId'),
    studentName: form.get('studentName') || undefined,
    caseId: typeof caseId === 'string' && caseId.length === 36 ? caseId : undefined,
    brand: form.get('brand'),
    audience: form.get('audience'),
    positioning: form.get('positioning'),
    price: form.get('price'),
    unitCost: form.get('unitCost'),
    channelCut: form.get('channelCut'),
    budget: form.get('budget'),
    content: form.get('content'),
    ads: form.get('ads'),
    channel: form.get('channel'),
    targetCustomers: form.get('targetCustomers'),
    expectedRepeat: form.get('expectedRepeat'),
    risks: form.get('risks'),
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? `${first.path.join('.')}：${first.message}` : '填写不完整' }
  }

  const data = parsed.data
  const plan: PlanSpec = {
    brand: data.brand,
    audience: data.audience,
    positioning: data.positioning,
    price: data.price,
    unitCost: data.unitCost,
    channelCut: data.channelCut,
    budget: data.budget,
    allocation: { content: data.content, ads: data.ads, channel: data.channel },
    targetCustomers: data.targetCustomers,
    expectedRepeat: data.expectedRepeat,
    risks: data.risks,
  }

  let id: string
  const identity = await currentStudent()
  try {
    id = await createCaseReview({
      studentId: data.studentId,
      studentName: data.studentName,
      plan,
      caseId: data.caseId,
      scope: {
        tenantId: identity?.tenantId ?? null,
        classId: identity?.classId ?? null,
        enrollmentId: identity?.enrollmentId ?? null,
      },
    })
  } catch (error) {
    return { error: error instanceof Error ? error.message : '创建评审失败' }
  }

  await rememberStudent(identity && identity.studentNo === data.studentId ? identity : data.studentId)
  redirect(`/case/${id}`)
}
