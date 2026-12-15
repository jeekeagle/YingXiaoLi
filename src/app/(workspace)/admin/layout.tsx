// ---------------------------------------------------------------------------
// 学校管理端：只做角色守卫，导航交给统一外壳
//
// 重构前这里自带一套左侧栏，与全局顶部导航并存——同一个用户在同一站里
// 看到两套菜单，互相还指向对方（「切换到教学台」/「教学台」）。
// 现在菜单只由 `core/auth/nav.ts` 定义一次，按角色与权限矩阵裁剪。
//
// 为什么这里放行课程负责人：
//   权限矩阵给 course_lead 的是 asset.manage，职责里写的是「编排模式」，
//   而模式编辑器就在 /admin/modes 下。守卫只写 tenant_admin 的那段时间里，
//   课程负责人从菜单上能看到「教学模式」，点进去是 403——菜单和守卫各说一套。
//   所以这里按「谁能管资产」放行，具体每一页再由自己的 requirePermission 收窄。
// ---------------------------------------------------------------------------

import { requireRole } from '@/core/auth/context'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // 教师与助教不进这里：他们只有 asset.read，改资产的页面不归他们
  await requireRole('tenant_admin', 'course_lead')
  return <>{children}</>
}
