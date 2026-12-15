// ---------------------------------------------------------------------------
// 导航定义：三条工作线（纯数据，客户端也能导入）
//
// 为什么是这个文件：
//   菜单要同时被服务端（按角色裁剪）和客户端（高亮当前页、切换工作区）使用。
//   和 `settings/defs.ts`、`modes/assembler.ts` 一样，不能在里面 import 数据库或 next/headers。
//
// ---------------------------------------------------------------------------
// 为什么改成三条工作线
// ---------------------------------------------------------------------------
// 改之前左侧栏是「工作台 + 教学 + 教学资产 + 组织 + 数据与审计 + 系统配置」
// 六组十三项，十三项不分先后地摊在一起。问题不在于项多，而在于这十三项分属
// 三个完全不同的时间点：
//
//   配置 —— 一学期做一次（建班、导名册、造课、配模型）
//   备课 —— 每堂课前做一次（布置这门课、把材料备好）
//   上课 —— 课堂中反复用（发码、看谁卡住、读数据）
//
// 把三者放进同一个列表，等于让老师在每一刻都看到全部十三项：上课时眼前摆着
// 「模型能力」，而他真正要找的「发码」只是十三分之一。
//
// 所以这一版的分组原则从「功能属于哪个技术模块」改成「你现在处在哪个时刻」。
// 顶部只留三个一级入口，每个进去是一个专属界面，侧栏只放该线内的少量二级页——
// 菜单项从一屏十三项降到每屏三到五项，切换工作线回顶部点一下。
//
// 侧栏为什么还要保留：同一时刻仍然有若干个页面要跳（上课时要在「上课台」
// 「课堂会话」「班级数据」之间来回），完全砍掉侧栏会退化成不断回首页。
//
// ---------------------------------------------------------------------------
// 旧路由怎么办
// ---------------------------------------------------------------------------
// 现有页面地址（/admin/modes、/teach/classes…）全部保留，不做迁移。
// 工作区归属由 pathname 推导（见 workspaceOf），所以老师从任何旧地址进来，
// 侧栏都停在正确的那条线上。风险最低：不会有死链，已收藏的地址继续可用。

import type { Permission, Role } from './permissions'

export interface NavEntry {
  href: string
  label: string
  /** 图标名，由外壳映射为组件（避免这个纯数据文件 import 整个图标库） */
  icon: string
  /** 需要该权限才显示；不填则组内可见即可 */
  permission?: Permission
  /**
   * 只在路径完全相等时高亮。
   * 落地页（/prep、/class、/setup）必须用它：否则 /prep 会把 /prep/xxx 也点亮，
   * 而 /prep 本身和它的子页是两个菜单项。
   */
  exact?: boolean
}

export interface NavGroup {
  title: string
  entries: NavEntry[]
}

export type WorkspaceKey = 'setup' | 'prep' | 'class'

export interface Workspace {
  key: WorkspaceKey
  /** 一级入口上显示的名字：配置 / 备课 / 上课 */
  label: string
  /**
   * 一句话说明这条线什么时候用。
   * 放在切换器下面，替老师回答「我现在该在哪」——这是拆线的全部意义，
   * 光把菜单分三堆而不说清各自什么时候用，等于换个方式继续乱。
   */
  tagline: string
  icon: string
  /** 落地页：这条线的总控台，不是又一层菜单 */
  home: string
  /** 落地页在侧栏里的名字 */
  homeLabel: string
  roles: Role[]
  /**
   * 属于这条线的路径前缀；当前工作区由它推导（最长前缀优先）。
   * 旧路由靠它归位，所以改导航不需要动任何页面地址。
   */
  match: string[]
  /** 该线内的二级页，按「谁在什么时候用得上」再分小组 */
  groups: NavGroup[]
}

// ---------------------------------------------------------------------------
// 三条线
// ---------------------------------------------------------------------------

export const WORKSPACES: Workspace[] = [
  {
    key: 'setup',
    label: '配置',
    tagline: '一学期做一次：建班、导名册、配模型',
    icon: 'sliders',
    home: '/setup',
    homeLabel: '配置总览',
    // 平台运营方只有这条线：不建班、不上课、不看任何学校的课堂内容
    roles: ['platform_admin', 'tenant_admin', 'course_lead', 'teacher', 'assistant'],
    match: [
      '/setup',
      '/ops',
      '/admin',
      '/admin/members',
      '/admin/classes',
      '/admin/modes',
      '/admin/agents',
      '/admin/media',
      '/admin/roles',
      '/admin/settings',
      '/admin/logs',
      '/admin/audit',
      // 教师建自己的班、导名册在这条线上做；备课与上课都不该经过这里。
      '/teach/classes',
    ],
    groups: [
      {
        title: '组织',
        entries: [
          { href: '/admin/members', label: '成员与角色', icon: 'user-plus', permission: 'member.read' },
          { href: '/admin/classes', label: '班级与名册', icon: 'school', permission: 'class.read_all' },
          // 教师自己带的班：不进 admin（那层布局只放行校管与课程负责人），
          // 但建班与导名册是他开学第一件要做的事，所以在这一组里给一个入口。
          { href: '/teach/classes', label: '我的班级', icon: 'users' },
        ],
      },
      {
        title: '教学资产',
        entries: [
          // 这四个都要求 asset.manage：`/admin/*` 的布局守卫只放行校管与课程负责人，
          // 少了这层过滤，教师会看到四个点进去就 403 的菜单项。
          { href: '/admin/modes', label: '教学模式', icon: 'boxes', permission: 'asset.manage' },
          { href: '/admin/agents', label: '智能体', icon: 'bot', permission: 'asset.manage' },
          { href: '/admin/media', label: '介质与风格', icon: 'palette', permission: 'asset.manage' },
          { href: '/admin/roles', label: '角色与人群', icon: 'users-round', permission: 'asset.manage' },        ],
      },
      {
        title: '系统',
        entries: [
          { href: '/admin/settings', label: '平台设置', icon: 'settings', permission: 'settings.manage' },
          // 模型能力是全平台一份的全局配置（model_capabilities 表没有 tenant_id），
          // 保存要 settings.manage_platform —— 归运营方，不归任何学校。
          { href: '/ops/models', label: '模型能力', icon: 'cpu', permission: 'settings.manage_platform' },
          { href: '/ops', label: '全站概览', icon: 'globe', permission: 'tenant.read_all' },
        ],
      },
      {
        title: '审计',
        entries: [
          { href: '/admin/logs', label: '调用审计', icon: 'activity', permission: 'audit.read' },
          { href: '/admin/audit', label: '操作审计', icon: 'shield', permission: 'audit.read' },
        ],
      },
    ],
  },

  {
    key: 'prep',
    label: '备课',
    tagline: '每堂课前：排好课次，把这一次课要用的材料备好',
    icon: 'book-open',
    home: '/prep',
    homeLabel: '备课台',
    roles: ['tenant_admin', 'course_lead', 'teacher', 'assistant'],
    // /courses 也归这条线：排课次是备课的第一步，它和「备哪一次课」是同一件事的
    // 前后半段，分到两条线里会让老师排完课次还得再切一次工作区。
    match: ['/prep', '/courses', '/workshop', '/media'],
    groups: [
      {
        title: '备课',
        entries: [
          { href: '/prep', label: '备课台', icon: 'book-open', exact: true },
          // 课程 → 课次是这条线的骨架：备课台按课次列进度，课程页排课次。
          { href: '/courses', label: '课程与课次', icon: 'book-open', permission: 'course.read_all' },
        ],
      },
      {
        title: '材料',
        entries: [
          { href: '/workshop', label: '介质工坊', icon: 'wand', permission: 'medium.generate' },
          { href: '/media', label: '介质库', icon: 'library' },
        ],
      },
    ],
  },

  {
    key: 'class',
    label: '上课',
    tagline: '课堂中与课后：发码、看谁卡住、读数据',
    icon: 'presentation',
    home: '/class',
    homeLabel: '上课台',
    roles: ['tenant_admin', 'course_lead', 'teacher', 'assistant'],
    match: ['/class', '/teach/guide', '/admin/sessions', '/teach/data', '/teach'],
    groups: [
      {
        title: '上课',
        entries: [
          { href: '/class', label: '上课台', icon: 'presentation', exact: true },
          { href: '/teach/guide', label: '开课向导', icon: 'compass' },
          { href: '/admin/sessions', label: '课堂会话', icon: 'clipboard', permission: 'session.read_all' },
        ],
      },
      {
        title: '课后',
        entries: [{ href: '/teach/data', label: '班级数据', icon: 'bar-chart', permission: 'class.read_all' }],
      },
    ],
  },
]

// ---------------------------------------------------------------------------
// 裁剪与归属
// ---------------------------------------------------------------------------

/**
 * 按角色与权限裁出该角色能进的工作线。
 *
 * 权限判定仍然只认权限矩阵（`can`），这里不做任何额外判断——
 * 导航只是权限的投影。菜单里没有的入口不代表后端也拦住了，后端守卫是另一道。
 *
 * 一条线内一个页面都没有时整条线不出现：给助教显示「配置」却只有一项可点，
 * 不如不显示。
 */
export function workspacesFor(role: Role, can: (r: Role, p: Permission) => boolean): Workspace[] {
  return WORKSPACES.filter((workspace) => workspace.roles.includes(role))
    .map((workspace) => ({
      ...workspace,
      groups: workspace.groups
        .map((group) => ({
          title: group.title,
          entries: group.entries.filter((entry) => !entry.permission || can(role, entry.permission)),
        }))
        .filter((group) => group.entries.length > 0),
    }))
    .filter((workspace) => workspace.groups.length > 0)
}

/**
 * 当前路径属于哪条线：最长前缀优先。
 *
 * 最长前缀是必须的：/teach/classes/<id> 命中 /teach/classes（配置），
 * 而 /teach/data 命中 /teach/data（上课）；若按数组顺序取第一条，
 * /teach/data 会被 /teach 这个更短的前缀抢走。
 *
 * 找不到时返回 null，由调用方决定退到哪条线——不猜，猜错会让侧栏和页面内容对不上。
 */
export function workspaceOf(pathname: string, workspaces: Workspace[]): Workspace | null {
  let best: Workspace | null = null
  let bestLength = -1
  for (const workspace of workspaces) {
    for (const prefix of workspace.match) {
      const hit = pathname === prefix || pathname.startsWith(`${prefix}/`)
      if (hit && prefix.length > bestLength) {
        best = workspace
        bestLength = prefix.length
      }
    }
  }
  return best
}

/** 判断某个路径是否属于该菜单项（用于高亮）。 */
export function isActive(href: string, pathname: string, exact = false): boolean {
  if (href === pathname) return true
  if (exact) return false
  return pathname.startsWith(`${href}/`)
}

/**
 * 各角色登录后落在哪条线。
 *
 * 改版前教师落在 /teach（教学台）。拆线之后 /teach 归「上课」，
 * 所以教师登录落在上课台——那是他每天回来的地方；新老师什么都还没配时，
 * 上课台会直接把他指向开课向导。
 *
 * 运营方只有「配置」一条线，且他的工作台是全站概览，不进学校的配置总览。
 *
 * 具体的落地路径写在 permissions.ts 的 ROLE_HOME 里——登录跳转只认那一个表，
 * 这里只说明「落在哪条线」，两处各写一份路径迟早会对不上。
 */
export const ROLE_WORKSPACE: Record<Role, WorkspaceKey> = {
  platform_admin: 'setup',
  tenant_admin: 'setup',
  course_lead: 'class',
  teacher: 'class',
  assistant: 'class',
}
