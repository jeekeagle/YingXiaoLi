// ---------------------------------------------------------------------------
// 角色与人群的二级导航
//
// 用查询参数（?tab=）而不是客户端 state 做 tab：这一组页面全是服务端组件，
// 拉数据要进数据库。客户端 tab 会让首屏先出空壳再补数据，而服务端 tab
// 一次渲染直接出内容，且地址可以收藏、可以后退、刷新不丢位置。
//
// 为什么不给每个 tab 单独开路由（/admin/roles/stakeholder）：四页共用同一份
// 角色与人群数据、同一份权限，分成四个路由要各自查一遍库、各自维护一遍守卫，
// 而教师在四页之间来回切是高频动作——切成独立路由后每次切换都要重新查库。
// ---------------------------------------------------------------------------

import Link from 'next/link'

export type RolesTabKey = 'stakeholder' | 'theory' | 'pedagogy' | 'crowd'

export const ROLES_TABS: { key: RolesTabKey; label: string; hint: string }[] = [
  { key: 'stakeholder', label: '利益相关方', hint: '有自己利益的人' },
  { key: 'theory', label: '理论体', hint: '把理论变成可对话对象' },
  { key: 'pedagogy', label: '教学者', hint: '讲解、点评、追问' },
  { key: 'crowd', label: '模拟人群', hint: '数字人怎么生成、像不像' },
]

export function isRolesTab(value: string | undefined | null): value is RolesTabKey {
  return ROLES_TABS.some((tab) => tab.key === value)
}

export function RolesTabs({ current, counts }: { current: RolesTabKey; counts: Record<RolesTabKey, number> }) {
  return (
    <nav className="mb-6 flex flex-wrap gap-2 border-b border-slate-200/80 pb-3" aria-label="角色与人群">
      {ROLES_TABS.map((tab) => {
        const active = tab.key === current
        return (
          <Link
            key={tab.key}
            href={tab.key === 'stakeholder' ? '/admin/roles' : `/admin/roles?tab=${tab.key}`}
            // 预取四个 tab 的数据：教师在四页间来回切是高频动作，点了再等查询不该发生
            prefetch
            aria-current={active ? 'page' : undefined}
            className={`rounded-xl px-3.5 py-2 text-sm transition ${
              active
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-50 text-gray-600 hover:bg-slate-100 hover:text-gray-900'
            }`}
          >
            <span className="font-medium">{tab.label}</span>
            <span className={`ml-2 text-xs ${active ? 'text-indigo-100' : 'text-gray-400'}`}>{counts[tab.key]}</span>
            <span className={`mt-0.5 block text-[11px] ${active ? 'text-indigo-100' : 'text-gray-400'}`}>{tab.hint}</span>
          </Link>
        )
      })}
    </nav>
  )
}
