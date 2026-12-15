// ---------------------------------------------------------------------------
// 已登录工作区的统一布局
//
// 路由组 `(workspace)` 不改变 URL，只共享这个布局。
// 放在这里的页面：教职工与运营方的全部工作页面。
// 留在外面：落地页 / 登录 / 班级码进入 / 学生端——它们不该有侧栏，
// 学生更不该看到教职工的菜单。
// ---------------------------------------------------------------------------

import type { ReactNode } from 'react'
import { requireAuth } from '@/core/auth/context'
import { can, ROLE_LABELS } from '@/core/auth/permissions'
import { workspacesFor } from '@/core/auth/nav'
import { loadSettings } from '@/core/settings/service'
import { AppShell } from '@/app/_components/app-shell'

export const dynamic = 'force-dynamic'

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const auth = await requireAuth()
  const settings = await loadSettings()

  // 菜单按角色与权限矩阵裁剪；当前显示哪条线由外壳按路径推导。
  const workspaces = workspacesFor(auth.role, can)

  return (
    <AppShell
      user={{
        name: auth.user.name,
        email: auth.user.email,
        roleLabel: ROLE_LABELS[auth.role],
        tenantName: auth.tenant.name,
      }}
      workspaces={workspaces}
      platformName={settings.platformName}
    >
      {children}
    </AppShell>
  )
}
