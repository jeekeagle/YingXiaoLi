'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { forgetStudent, rememberStudent } from '@/core/auth/student'

export type LookupState = { error?: string }

const lookupRequest = z.object({
  studentId: z.string().trim().min(1, '请填写学号或昵称').max(64),
})

/**
 * 认领档案。
 * 这里没有校验、没有密码——平台的设计前提就是「学生不用登录」。
 * 唯一做的事是把学号记进 cookie，让下次回来不用重输。
 */
export async function lookupStudent(_previous: LookupState, form: FormData): Promise<LookupState> {
  const parsed = lookupRequest.safeParse({ studentId: form.get('studentId') })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? '学号不合法' }
  }
  await rememberStudent(parsed.data.studentId)
  redirect('/me')
}

/** 换一个学号，或把这台设备上的记忆清掉 */
export async function clearStudent(): Promise<void> {
  await forgetStudent()
  redirect('/me')
}
