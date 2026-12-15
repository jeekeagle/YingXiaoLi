'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createSeminar, postSeminarMessage } from '@/core/seminar/service'
import { currentStudent, rememberStudent } from '@/core/auth/student'

export type StartState = { error?: string }
export type SendState = { error?: string; ok?: boolean }

const startRequest = z.object({
  studentId: z.string().trim().min(1, '请填写学号或昵称').max(64),
  studentName: z.string().trim().max(64).optional(),
  problem: z.string().trim().min(4, '用一句话说说你想弄明白什么').max(300),
  theoryId: z.string().length(36).optional(),
  modeKey: z.string().min(1).max(128).optional(),
})

export async function startSeminar(_previous: StartState, form: FormData): Promise<StartState> {
  const theoryId = form.get('theoryId')
  const parsed = startRequest.safeParse({
    studentId: form.get('studentId'),
    studentName: form.get('studentName') || undefined,
    problem: form.get('problem'),
    theoryId: typeof theoryId === 'string' && theoryId.length === 36 ? theoryId : undefined,
    modeKey: typeof form.get('modeKey') === 'string' ? String(form.get('modeKey')) : undefined,
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first ? `${first.path.join('.')}：${first.message}` : '填写不完整' }
  }
  let id: string
  const identity = await currentStudent()
  try {
    id = await createSeminar({
      ...parsed.data,
      scope: {
        tenantId: identity?.tenantId ?? null,
        classId: identity?.classId ?? null,
        enrollmentId: identity?.enrollmentId ?? null,
      },
    })
  } catch (error) {
    return { error: error instanceof Error ? error.message : '创建讨论失败' }
  }
  await rememberStudent(identity && identity.studentNo === parsed.data.studentId ? identity : parsed.data.studentId)
  redirect(`/seminar/${id}`)
}

const sendRequest = z.object({
  sessionId: z.string().uuid(),
  text: z.string().trim().min(1, '说点什么再发').max(2000),
})

export async function sendTurn(_previous: SendState, form: FormData): Promise<SendState> {
  const parsed = sendRequest.safeParse({ sessionId: form.get('sessionId'), text: form.get('text') })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { error: first?.message ?? '消息不合法' }
  }
  try {
    const result = await postSeminarMessage(parsed.data.sessionId, parsed.data.text)
    if (!result.ok) return { error: result.error ?? '发送失败' }
    revalidatePath(`/seminar/${parsed.data.sessionId}`)
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '导师暂时无法回应' }
  }
}
