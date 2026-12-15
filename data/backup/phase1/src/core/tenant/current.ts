// ---------------------------------------------------------------------------
// 当前请求属于哪所学校
//
// 服务端专用（读 cookie）：只能在 Server Component / Server Action 里调用。
//
// 优先级：
//   1. 已登录教师/管理员 → 当前激活的学校
//   2. 已进班的学生     → 班级所属学校
//   3. 都不是           → 平台内置作用域（只看到平台内置资产）
//
// 第 3 条不是「兜底可见全部」，而是「兜底只看到平台内置」：
// 未登录游客能看到演示用的内置资产，但看不到任何学校的自有资产。
// ---------------------------------------------------------------------------

import { currentAuth } from '../auth/context'
import { currentStudent } from '../auth/student'
import { PLATFORM_TENANT_ID } from './scope'

export async function currentTenantId(): Promise<string> {
  const auth = await currentAuth()
  if (auth) return auth.tenant.id

  const student = await currentStudent()
  if (student?.tenantId) return student.tenantId

  return PLATFORM_TENANT_ID
}

/** 是否为某校的正式成员（用于区分「校内资产」与「平台演示资产」） */
export async function currentTenantScope(): Promise<{ tenantId: string; isPlatformOnly: boolean }> {
  const tenantId = await currentTenantId()
  return { tenantId, isPlatformOnly: tenantId === PLATFORM_TENANT_ID }
}
