'use server'

// ---------------------------------------------------------------------------
// 登录 / 登出（Server Action 入口）
//
// 判定逻辑在 core/auth/login.ts，这里只负责把结果变成跳转。
// 两条入口共用那一份判定：Server Action 走 redirect()，
// /api/auth/login 走 303——见 core/auth/login.ts 顶部关于线上故障的说明。
// ---------------------------------------------------------------------------

import { redirect } from 'next/navigation'
import { currentAuth, homeFor } from '@/core/auth/context'
import { destroyLoginSession } from '@/core/auth/session'
import { logAdminAction } from '@/core/auth/audit'
import { authenticateDemo, authenticateWithPassword, normalizeEmail } from '@/core/auth/login'

export interface LoginState {
  error?: string
  email?: string
}

const formValue = (formData: FormData, key: string): string => {
  const value = formData.get(key)
  return typeof value === 'string' ? value : ''
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const outcome = await authenticateWithPassword({
    email: normalizeEmail(formValue(formData, 'email')),
    password: formValue(formData, 'password'),
    next: formValue(formData, 'next'),
  })
  if (!outcome.ok) return { error: outcome.error, email: outcome.email }
  redirect(outcome.redirectTo)
}

export async function logout(): Promise<void> {
  const auth = await currentAuth()
  if (auth) {
    await logAdminAction({
      tenantId: auth.tenant.id,
      userId: auth.user.id,
      actorName: auth.user.name,
      action: 'auth.logout',
      targetType: 'user',
      targetId: auth.user.id,
    })
  }
  await destroyLoginSession()
  redirect('/login')
}

/** 一键演示登录（Server Action 入口）。判定见 authenticateDemo 的安全边界。 */
export async function demoLogin(): Promise<void> {
  const outcome = await authenticateDemo()
  if (!outcome.ok) redirect(`/login?demo=${outcome.error === '演示登录已关闭' ? 'off' : 'missing'}`)
  redirect(outcome.redirectTo)
}
