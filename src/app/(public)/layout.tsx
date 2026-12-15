// ---------------------------------------------------------------------------
// 公开区布局：落地页 / 登录 / 班级码进入 / 学生端 / 演示
//
// 与工作区的区别是没有侧栏、顶部一条轻导航。
// 这里的导航只有两件事：让人看懂产品是什么，让人找到入口。
// 教职工的工作菜单不在这里——那属于 `(workspace)` 的左侧栏。
// ---------------------------------------------------------------------------

import Link from 'next/link'
import type { ReactNode } from 'react'
import { currentAuth } from '@/core/auth/context'
import { currentStudent } from '@/core/auth/student'
import { ROLE_HOME } from '@/core/auth/permissions'
import { loadSettings } from '@/core/settings/service'
import { LogoutButton } from '@/app/_components/logout-button'

export const dynamic = 'force-dynamic'

export default async function PublicLayout({ children }: { children: ReactNode }) {
  const [auth, student, settings] = await Promise.all([
    currentAuth().catch(() => null),
    currentStudent().catch(() => null),
    loadSettings().catch(() => ({ platformName: '营小理' } as { platformName: string })),
  ])

  // 已登录的教职工在这一带逛时，顶部只给「回我的工作台」——
  // 而不是把整套工作菜单再画一遍。
  const workspaceHref = auth ? (ROLE_HOME[auth.role] ?? '/') : null
  const isStudent = !auth && !!student

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4 lg:px-8">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <span className="flex size-6 items-center justify-center rounded-md bg-indigo-600" aria-hidden="true">
              <span className="size-1.5 rounded-full bg-white" />
            </span>
            {settings.platformName}
          </Link>

          <nav aria-label="主导航" className="hidden flex-1 gap-1 text-sm md:flex">
            {!auth ? (
              <>
                <Link className="rounded-lg px-2.5 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900" href="/modes">
                  教学模式
                </Link>
                <Link className="rounded-lg px-2.5 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900" href="/demo">
                  演示
                </Link>
              </>
            ) : null}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            {auth ? (
              <>
                <Link className="soft-btn soft-btn-primary min-h-9 px-3" href={workspaceHref!}>
                  进入工作台
                </Link>
                <LogoutButton compact />
              </>
            ) : isStudent ? (
              <>
                <Link className="soft-btn soft-btn-ghost min-h-9 px-3" href="/app">
                  我的班级
                </Link>
                <Link className="text-xs text-slate-500 hover:text-indigo-600" href="/join">
                  切换班级
                </Link>
              </>
            ) : (
              <>
                <Link className="text-sm text-slate-600 hover:text-indigo-600" href="/join">
                  学生入口
                </Link>
                <Link className="soft-btn soft-btn-primary min-h-9 px-3.5" href="/login">
                  登录
                </Link>
              </>
            )}
          </div>
        </div>
      </header>
      {children}
    </>
  )
}
