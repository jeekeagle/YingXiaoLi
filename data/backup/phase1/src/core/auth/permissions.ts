// ---------------------------------------------------------------------------
// 角色与权限矩阵（纯数据，客户端也能导入——不要在这里引入数据库或 next/headers）
//
// 为什么把权限写成一张表而不是散落在页面里的 if：
//   全国平台的权限会持续长（院系、审批、只读审计……），散着写必然出现
//   「A 页面拦了、B 页面没拦」这种漏洞。集中一张表，越权能被测试逐个枚举。
//
// 两类权限要分清：
//   角色级（这张表）：这个角色能不能做这类事
//   行级（查询里做）：能做的事是不是只限自己班级/自己学校
//   例如 teacher 有 session.read_all，但查询必须再按 class.owner_id 收窄。
// ---------------------------------------------------------------------------

export const ROLES = ['platform_admin', 'tenant_admin', 'course_lead', 'teacher', 'assistant'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: '平台运营方',
  tenant_admin: '学校管理员',
  course_lead: '课程负责人',
  teacher: '教师',
  assistant: '助教',
}

export const ROLE_HINTS: Record<Role, string> = {
  platform_admin: '建学校、发布内置资产、看全站用量。不读任何学校的课堂内容与学生数据。',
  tenant_admin: '本校成员与角色、班级、本校资产、本校全部数据与配额。',
  course_lead: '建课程与班级、编排模式、看所辖班级数据。不能改成员角色。',
  teacher: '建自己的班级、开课、生成介质、看自己班级数据。不能动模式与他人的班。',
  assistant: '只读：看被指派班级的数据，辅助批阅。不能开课、不能生成介质。',
}

export type Permission =
  // 租户（学校）
  | 'tenant.create'
  | 'tenant.manage'
  | 'tenant.read_all'
  // 资产
  | 'asset.publish'   // 平台内置资产的发布与下发
  | 'asset.manage'    // 本校资产（智能体/风格/介质/角色人群/模式）的增删改
  | 'asset.read'
  // 成员
  | 'member.invite'
  | 'member.manage'
  | 'member.read'
  // 课程与课次
  //
  // 课程是「先有课程，才有班级」的那一级实体，所以它的权限必须和班级分开：
  //   course.create  —— 开一门课
  //   course.manage  —— 排/改/撤这门课下的第 N 次课
  //   course.read_all—— 看全校的课（否则只看自己开的）
  // 早先没有课程这一级，教师靠 class.assign 去「布置模式」；现在那件事
  // 变成「排课次」，判据也跟着换到 course.manage，不能再借用班级权限，
  // 否则会有人能在别人的课上排课次。
  | 'course.create'
  | 'course.manage'
  | 'course.read_all'
  // 班级与开课
  | 'class.create'
  | 'class.assign'
  | 'class.manage'
  | 'class.read_all'
  // 课堂数据
  | 'session.read_all'
  | 'medium.generate'
  // 数据与审计
  | 'audit.read'
  | 'audit.read_platform'
  | 'quota.manage'
  | 'settings.manage'
  | 'settings.manage_platform'

const MATRIX: Record<Role, Permission[]> = {
  platform_admin: [
    'tenant.create', 'tenant.manage', 'tenant.read_all',
    'asset.publish', 'asset.read',
    'audit.read_platform', 'settings.manage_platform', 'quota.manage',
  ],
  tenant_admin: [
    'tenant.manage',
    'asset.manage', 'asset.read',
    'member.invite', 'member.manage', 'member.read',
    'course.create', 'course.manage', 'course.read_all',
    'class.create', 'class.assign', 'class.manage', 'class.read_all',
    'session.read_all', 'medium.generate',
    'audit.read', 'quota.manage', 'settings.manage',
  ],
  course_lead: [
    'asset.manage', 'asset.read',
    'member.read',
    'course.create', 'course.manage', 'course.read_all',
    'class.create', 'class.assign', 'class.manage', 'class.read_all',
    'session.read_all', 'medium.generate',
    'audit.read',
  ],
  teacher: [
    'asset.read',
    'course.create', 'course.manage', 'course.read_all',
    'class.create', 'class.assign', 'class.manage', 'class.read_all',
    'session.read_all', 'medium.generate',
  ],
  assistant: [
    'asset.read',
    'course.read_all',
    'class.read_all',
    'session.read_all',
  ],
}

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role]?.includes(permission) ?? false
}

export function permissionsOf(role: Role): Permission[] {
  return [...(MATRIX[role] ?? [])]
}

/** 每个角色登录后的落地页 */
export const ROLE_HOME: Record<Role, string> = {
  platform_admin: '/ops',
  // 学校管理员与课程负责人先落「配置总览」：一学期开始的头几天，
  // 他们要做的确实是建班、布置课、导名册，而不是上课。
  tenant_admin: '/setup',
  course_lead: '/setup',
  // 教师与助教落「上课台」：那是他们每天都回来的地方。
  // 上课台里没有班时会直接把人指向建班，所以新教师也不会卡在空页面上。
  teacher: '/class',
  assistant: '/class',
}

/**
 * 角色强弱序：用于「只能管理比自己弱的人」这类判断。
 * 学校管理员能改教师的角色，但不能改另一位学校管理员——否则两个管理员可以互相降权。
 */
const RANK: Record<Role, number> = {
  platform_admin: 100,
  tenant_admin: 80,
  course_lead: 60,
  teacher: 40,
  assistant: 20,
}

export function outranks(actor: Role, target: Role): boolean {
  return RANK[actor] > RANK[target]
}
