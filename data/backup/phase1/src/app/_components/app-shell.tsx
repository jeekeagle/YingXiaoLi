'use client'

// ---------------------------------------------------------------------------
// 应用外壳：顶部工作区切换 + 上下文侧栏
//
// 全站已登录页面共用这一个外壳。
//
// 改版前：左侧栏是六组十三项，配置、备课、上课的入口混在同一个列表里——
// 老师在「上课」时眼前摆着「模型能力」，而他要找的「发码」只是十三分之一。
//
// 改版后：顶部是三个一级入口（配置 / 备课 / 上课），侧栏只渲染**当前这条线**的
// 二级页。菜单项从一屏十三项降到三到五项；换工作线回顶部点一下。
//
// 侧栏保留而不砍掉：同一时刻仍然有几个页面要来回跳（上课时在「上课台」
// 「课堂会话」「班级数据」之间），完全砍掉会退化成不断回首页。
//
// 这个组件只管「长什么样」，菜单内容来自 core/auth/nav.ts（与权限矩阵同源）。
// ---------------------------------------------------------------------------

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import {
  Activity, BarChart3, BookOpen, Bot, Boxes, Building2, ClipboardList, Compass, Cpu, Globe,
  Library, Menu, Palette, Presentation, School, Settings, ShieldCheck,
  SlidersHorizontal, UserPlus, Users, UsersRound, Wand2, X,
} from 'lucide-react'
import { isActive, workspaceOf, type Workspace } from '@/core/auth/nav'
import { LogoutButton } from './logout-button'

const ICONS: Record<string, typeof Globe> = {
  activity: Activity,
  'bar-chart': BarChart3,
  'book-open': BookOpen,
  bot: Bot,
  boxes: Boxes,
  building: Building2,
  clipboard: ClipboardList,
  compass: Compass,
  cpu: Cpu,
  globe: Globe,
  library: Library,
  palette: Palette,
  presentation: Presentation,
  school: School,
  settings: Settings,
  shield: ShieldCheck,
  sliders: SlidersHorizontal,
  'user-plus': UserPlus,
  users: Users,
  'users-round': UsersRound,
  wand: Wand2,
}

export interface ShellUser {
  name: string
  email: string
  roleLabel: string
  tenantName: string
}

export function AppShell({
  user,
  workspaces,
  platformName,
  children,
}: {
  user: ShellUser
  workspaces: Workspace[]
  platformName: string
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [mobileOpen, setMobileOpen] = useState(false)

  // 当前工作区由路径推导，不靠用户点了哪个按钮——
  // 这样任何旧地址（/admin/modes、/teach/classes…）进来，侧栏都停在正确的那条线。
  const current = workspaceOf(pathname, workspaces)
  const close = () => setMobileOpen(false)

  const sidebar = (
    <div className="flex h-full flex-col">
      {/* 品牌 */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-slate-200 px-4">
        <span className="flex size-7 items-center justify-center rounded-lg bg-indigo-600" aria-hidden="true">
          <span className="size-2 rounded-full bg-white" />
        </span>
        <span className="truncate text-sm font-semibold text-slate-900">{platformName}</span>
      </div>

      {/* 工作区切换器：三个一级入口。
          这是「现在该在哪」的答案，所以它必须在最上面、且永远可见，
          不能藏进侧栏的滚动区里。 */}
      <div className="shrink-0 border-b border-slate-200 px-3 py-3">
        <p className="mb-1.5 px-1 text-[11px] font-medium tracking-wide text-slate-400">我在做哪件事</p>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {workspaces.map((workspace) => {
            const Icon = ICONS[workspace.icon] ?? Globe
            const active = workspace.key === current?.key
            return (
              <Link
                key={workspace.key}
                href={workspace.home}
                onClick={close}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium transition ${
                  active
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-500 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                <Icon aria-hidden="true" size={16} />
                <span>{workspace.label}</span>
              </Link>
            )
          })}
        </div>
        {current ? (
          <p className="mt-2 px-1 text-[11px] leading-relaxed text-slate-500">{current.tagline}</p>
        ) : null}
      </div>

      {/* 当前线的二级页：独立滚动区。
          只放这条线的页面——备课时眼前不该出现「模型能力」。 */}
      <nav aria-label="当前工作区菜单" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {current?.groups.map((group) => (
          <div key={group.title}>
            <p className="mb-1 px-2.5 text-[11px] font-medium tracking-wide text-slate-400">{group.title}</p>
            <div className="space-y-0.5">
              {group.entries.map((entry) => {
                const Icon = ICONS[entry.icon] ?? Globe
                const active = isActive(entry.href, pathname, entry.exact)
                return (
                  <Link
                    key={entry.href}
                    href={entry.href}
                    onClick={close}
                    aria-current={active ? 'page' : undefined}
                    className={`nav-item ${active ? 'nav-item-active' : ''}`}
                  >
                    <Icon aria-hidden="true" size={16} className="shrink-0" />
                    <span className="truncate">{entry.label}</span>
                  </Link>
                )
              })}
            </div>
          </div>
        ))}

        {!current ? (
          <p className="px-2.5 text-xs leading-relaxed text-slate-400">
            这一页不属于任何一条工作线。从上方选一条继续。
          </p>
        ) : null}
      </nav>

      {/* 当前用户：永远可见，不随菜单滚动。 */}
      <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 px-3 py-2.5">
        <div className="min-w-0 flex-1 px-1">
          <p className="truncate text-sm font-medium text-slate-900" title={user.name}>{user.name}</p>
          <p className="truncate text-xs text-slate-500" title={`${user.tenantName} · ${user.roleLabel}`}>
            {user.tenantName} · {user.roleLabel}
          </p>
        </div>
        <LogoutButton iconOnly />
      </div>
    </div>
  )

  return (
    <div className="app-shell">
      {/* 桌面侧栏 */}
      <aside className="app-sidebar hidden lg:flex">{sidebar}</aside>

      {/* 移动端抽屉 */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={close}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-10 w-64 bg-white shadow-xl">{sidebar}</aside>
        </div>
      ) : null}

      <div className="app-main">
        {/* 移动端顶栏 */}
        <header className="flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex size-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
            aria-label="打开菜单"
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <span className="truncate text-sm font-semibold text-slate-900">{platformName}</span>
          {current ? (
            <span className="ml-auto rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
              {current.label}
            </span>
          ) : null}
        </header>

        <div className="app-content">{children}</div>
      </div>
    </div>
  )
}
