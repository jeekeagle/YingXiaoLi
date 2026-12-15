// ---------------------------------------------------------------------------
// Server Action 的权限闸门
//
// 为什么每个 action 都要自己判定，不能只靠页面上的 layout 守卫：
// Server Action 本质是一个可被直接 POST 的端点。只要能构造出请求，
// 就能绕过页面上的按钮与 layout——「没显示按钮」不等于「不能调用」。
//
// 返回字符串（错误消息）而不是抛异常：
// 这些 action 都走 useActionState，抛异常在界面上只会变成一句「发生错误」，
// 用户不知道是权限问题还是代码坏了。
// ---------------------------------------------------------------------------

import { can, type Permission } from './permissions'
import { currentAuth } from './context'

export async function denyUnless(permission: Permission): Promise<string | null> {
  const auth = await currentAuth()
  if (!auth) return '登录已失效，请重新登录后再操作'
  if (!auth.isPlatformAdmin && !auth.memberships.length) {
    return '这个账号还没有归属学校，无法执行管理操作'
  }
  if (!can(auth.role, permission)) {
    return '当前角色没有这项权限。如果这是课堂需要，请联系所在学校管理员。'
  }
  return null
}
