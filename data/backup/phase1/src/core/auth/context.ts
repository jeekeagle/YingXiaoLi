// ---------------------------------------------------------------------------
// 认证上下文与守卫
//
// 每次请求解析一次「我是谁、在哪所学校、什么角色」，页面与 Server Action 都用它。
// 守卫三档：
//   currentAuth()        可能为 null（公开页面用）
//   requireAuth()        未登录跳登录页
//   requirePermission()  越权跳无权限页（不要静默隐藏，要明确告知）
// ---------------------------------------------------------------------------

import { redirect } from 'next/navigation'
import { and, asc, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { PLATFORM_TENANT_ID } from '@/db/schema'
import { readActiveTenant, readLoginSession, type SessionUser } from './session'
import { can, ROLE_HOME, type Permission, type Role } from './permissions'

export interface TenantRef {
  id: string
  slug: string
  name: string
  kind: string
  plan: string
  status: string
  /** 平台运营方分配给该校的配额；0 或缺省表示不限 */
  quota?: { maxTeachers?: number; maxClasses?: number; monthlyCalls?: number } | null
}

export interface MembershipRef {
  id: string
  tenant: TenantRef
  role: Role
  status: string
}

export interface AuthContext {
  user: SessionUser
  /** 该用户全部有效成员关系（跨校兼课时会有多条） */
  memberships: MembershipRef[]
  /** 当前作用域学校：登录后默认取最强角色那一所，可切换 */
  tenant: TenantRef
  role: Role
  isPlatformAdmin: boolean
}

const tenantColumns = {
  id: schema.tenants.id,
  slug: schema.tenants.slug,
  name: schema.tenants.name,
  kind: schema.tenants.kind,
  plan: schema.tenants.plan,
  status: schema.tenants.status,
  quota: schema.tenants.quota,
}

const RANK_ORDER: Record<string, number> = {
  platform_admin: 0, tenant_admin: 1, course_lead: 2, teacher: 3, assistant: 4,
}

export async function currentAuth(): Promise<AuthContext | null> {
  const user = await readLoginSession()
  if (!user) return null
  const db = await getDb()

  const rows = await db
    .select({
      membershipId: schema.memberships.id,
      role: schema.memberships.role,
      status: schema.memberships.status,
      tenantId: schema.tenants.id,
      slug: schema.tenants.slug,
      name: schema.tenants.name,
      kind: schema.tenants.kind,
      plan: schema.tenants.plan,
      tenantStatus: schema.tenants.status,
      quota: schema.tenants.quota,
    })
    .from(schema.memberships)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.memberships.tenant_id))
    .where(and(eq(schema.memberships.user_id, user.id), eq(schema.memberships.status, 'active')))

  const memberships: MembershipRef[] = rows
    .filter((row) => row.tenantStatus === 'active')
    .map((row) => ({
      id: row.membershipId,
      role: row.role as Role,
      status: row.status,
      tenant: {
        id: row.tenantId,
        slug: row.slug,
        name: row.name,
        kind: row.kind,
        plan: row.plan,
        status: row.tenantStatus,
        quota: row.quota as TenantRef['quota'],
      },
    }))
    .sort((a, b) => (RANK_ORDER[a.role] ?? 9) - (RANK_ORDER[b.role] ?? 9))

  const platformTenant = await loadPlatformTenant()

  // 平台运营方：即使没有 membership 记录，身份本身也构成平台作用域
  if (user.isPlatformAdmin) {
    return {
      user,
      memberships,
      tenant: platformTenant,
      role: 'platform_admin',
      isPlatformAdmin: true,
    }
  }

  if (!memberships.length) {
    // 账号有效但不属于任何学校（被移出、或邀请尚未接受）——不算登录成功
    return {
      user,
      memberships: [],
      tenant: platformTenant,
      role: 'assistant',
      isPlatformAdmin: false,
    }
  }

  const remembered = await readActiveTenant()
  const active = memberships.find((item) => item.tenant.id === remembered) ?? memberships[0]

  return {
    user,
    memberships,
    tenant: active.tenant,
    role: active.role,
    isPlatformAdmin: false,
  }
}

export async function requireAuth(): Promise<AuthContext> {
  const auth = await currentAuth()
  if (!auth) redirect('/login')
  if (!auth.isPlatformAdmin && !auth.memberships.length) redirect('/no-access?reason=no-tenant')
  return auth
}

export async function requirePermission(permission: Permission): Promise<AuthContext> {
  const auth = await requireAuth()
  if (!can(auth.role, permission)) {
    redirect(`/no-access?permission=${encodeURIComponent(permission)}`)
  }
  return auth
}

/**
 * 给 API Route / 脚本用：不跳转，直接返回 null。
 * Route Handler 里 redirect 会变成一个 307，客户端拿到的是页面而不是 JSON。
 */
export async function apiAuth(permission?: Permission): Promise<AuthContext | null> {
  const auth = await currentAuth()
  if (!auth) return null
  if (!auth.isPlatformAdmin && !auth.memberships.length) return null
  if (permission && !can(auth.role, permission)) return null
  return auth
}

/**
 * 按角色守卫某个工作台。
 * 工作台是「身份分区」，不是权限点——/admin 里全是租户管理能力，
 * 用 permission 表达会把「课程负责人不该进管理端」这件事说不清楚。
 */
export async function requireRole(...roles: Role[]): Promise<AuthContext> {
  const auth = await requireAuth()
  if (!roles.includes(auth.role)) redirect('/no-access?reason=wrong-workspace')
  return auth
}

export async function loadPlatformTenant(): Promise<TenantRef> {
  const db = await getDb()
  const [row] = await db
    .select(tenantColumns)
    .from(schema.tenants)
    .where(eq(schema.tenants.id, PLATFORM_TENANT_ID))
    .limit(1)

  return (
    row
      ? { ...row, quota: row.quota as TenantRef['quota'] }
      : {
        id: PLATFORM_TENANT_ID,
        slug: 'platform',
        name: '营小理平台',
        kind: 'platform',
        plan: 'standard',
        status: 'active',
      }
  )
}

/** 登录后该去哪 */
export function homeFor(auth: AuthContext): string {
  if (!auth.memberships.length && !auth.isPlatformAdmin) return '/no-access?reason=no-tenant'
  return ROLE_HOME[auth.role] ?? '/'
}

/** 该校成员列表（管理端用）；平台运营方看不到成员明细，只能看计数 */
export async function listMemberships(tenantId: string) {
  const db = await getDb()
  return db
    .select({
      membershipId: schema.memberships.id,
      role: schema.memberships.role,
      status: schema.memberships.status,
      department: schema.memberships.department,
      createdAt: schema.memberships.created_at,
      userId: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      lastLoginAt: schema.users.last_login_at,
      userStatus: schema.users.status,
    })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.user_id))
    .where(eq(schema.memberships.tenant_id, tenantId))
    .orderBy(asc(schema.users.name))
}
