'use server'

// ---------------------------------------------------------------------------
// 成员与角色管理（学校管理员）
//
// 三条硬规则：
//   1. 只能管理「比自己弱」的角色——否则两个学校管理员可以互相降权
//   2. 不能授予 platform_admin——那是平台方的身份，任何学校管理员都无权发
//   3. 受租户配额约束（maxTeachers），超限明确拒绝而不是静默失败
// ---------------------------------------------------------------------------

import { revalidatePath } from 'next/cache'
import { and, eq, sql } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requirePermission } from '@/core/auth/context'
import { can, outranks, ROLES, ROLE_LABELS, type Role } from '@/core/auth/permissions'
import { generateInitialPassword, hashPassword, checkPasswordStrength } from '@/core/auth/password'
import { logAdminAction } from '@/core/auth/audit'
import { newId } from '@/core/util/id'

export interface MemberState {
  error?: string
  ok?: string
  /** 新账号的初始密码，只在这里出现一次 */
  issued?: { email: string; password: string }
}

const ASSIGNABLE: Role[] = ['tenant_admin', 'course_lead', 'teacher', 'assistant']

function parseRole(value: FormDataEntryValue | null): Role | null {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value) ? (value as Role) : null
}

export async function inviteMember(_prev: MemberState, formData: FormData): Promise<MemberState> {
  const auth = await requirePermission('member.invite')
  if (!can(auth.role, 'member.manage')) return { error: '当前角色不能添加成员' }

  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const name = String(formData.get('name') ?? '').trim()
  const role = parseRole(formData.get('role'))

  if (!email || !email.includes('@')) return { error: '请填写有效的邮箱' }
  if (!name) return { error: '请填写姓名' }
  if (!role || !ASSIGNABLE.includes(role)) return { error: '请选择角色' }
  if (!outranks(auth.role, role)) return { error: `不能授予「${ROLE_LABELS[role]}」——权限高于或等于你自己` }

  const db = await getDb()
  const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, auth.tenant.id)).limit(1)
  const quota = (tenant?.quota ?? {}) as { maxTeachers?: number }

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.memberships)
    .where(and(eq(schema.memberships.tenant_id, auth.tenant.id), eq(schema.memberships.status, 'active')))

  if (quota.maxTeachers && Number(count) >= quota.maxTeachers) {
    return { error: `已达本校成员上限（${quota.maxTeachers} 人）。请联系平台运营方调整配额。` }
  }

  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1)
  let userId = existing?.id
  let issued: MemberState['issued']

  if (!userId) {
    const password = generateInitialPassword()
    const weak = checkPasswordStrength(password)
    if (weak) return { error: `初始密码生成失败：${weak}` }
    userId = newId()
    await db.insert(schema.users).values({
      id: userId, email, name, password_hash: await hashPassword(password), status: 'active',
    })
    issued = { email, password }
  } else {
    // 已有账号（可能属于别的学校）：只加成员关系，不碰他的密码
    const [membership] = await db.select().from(schema.memberships)
      .where(and(eq(schema.memberships.tenant_id, auth.tenant.id), eq(schema.memberships.user_id, userId)))
      .limit(1)
    if (membership) return { error: '这个账号已经是本校成员了' }
  }

  await db.insert(schema.memberships).values({
    id: newId(),
    tenant_id: auth.tenant.id,
    user_id: userId,
    role,
    status: 'active',
    invited_by: auth.user.id,
  }).onConflictDoNothing({ target: [schema.memberships.tenant_id, schema.memberships.user_id] })

  await logAdminAction({
    tenantId: auth.tenant.id,
    userId: auth.user.id,
    actorName: auth.user.name,
    action: 'membership.invite',
    targetType: 'user',
    targetId: userId,
    detail: { email, role, newAccount: Boolean(issued) },
  })

  revalidatePath('/admin/members')
  return { ok: `已加入：${name}（${ROLE_LABELS[role]}）`, issued }
}

export async function changeMemberRole(_prev: MemberState, formData: FormData): Promise<MemberState> {
  const auth = await requirePermission('member.manage')
  const membershipId = String(formData.get('membershipId') ?? '')
  const role = parseRole(formData.get('role'))
  if (!membershipId || !role || !ASSIGNABLE.includes(role)) return { error: '参数不完整' }

  const db = await getDb()
  const [row] = await db
    .select({ membership: schema.memberships, user: schema.users })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.user_id))
    .where(and(eq(schema.memberships.id, membershipId), eq(schema.memberships.tenant_id, auth.tenant.id)))
    .limit(1)

  if (!row) return { error: '找不到这个成员' }
  if (row.membership.user_id === auth.user.id) return { error: '不能修改自己的角色' }
  if (!outranks(auth.role, row.membership.role as Role)) return { error: '不能修改同级或更高权限的成员' }
  if (!outranks(auth.role, role)) return { error: '不能把成员提升到与你同级或更高的角色' }

  await db.update(schema.memberships).set({ role, updated_at: new Date() })
    .where(eq(schema.memberships.id, membershipId))

  await logAdminAction({
    tenantId: auth.tenant.id,
    userId: auth.user.id,
    actorName: auth.user.name,
    action: 'membership.role_change',
    targetType: 'user',
    targetId: row.membership.user_id,
    detail: { before: row.membership.role, after: role, name: row.user.name },
  })

  revalidatePath('/admin/members')
  return { ok: `${row.user.name} 的角色已改为${ROLE_LABELS[role]}` }
}

export async function setMemberStatus(_prev: MemberState, formData: FormData): Promise<MemberState> {
  const auth = await requirePermission('member.manage')
  const membershipId = String(formData.get('membershipId') ?? '')
  const status = String(formData.get('status') ?? '')
  if (!membershipId || !['active', 'disabled'].includes(status)) return { error: '参数不完整' }

  const db = await getDb()
  const [row] = await db
    .select({ membership: schema.memberships, user: schema.users })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.user_id))
    .where(and(eq(schema.memberships.id, membershipId), eq(schema.memberships.tenant_id, auth.tenant.id)))
    .limit(1)

  if (!row) return { error: '找不到这个成员' }
  if (row.membership.user_id === auth.user.id) return { error: '不能停用自己' }
  if (!outranks(auth.role, row.membership.role as Role)) return { error: '不能停用同级或更高权限的成员' }

  await db.update(schema.memberships).set({ status, updated_at: new Date() })
    .where(eq(schema.memberships.id, membershipId))

  await logAdminAction({
    tenantId: auth.tenant.id,
    userId: auth.user.id,
    actorName: auth.user.name,
    action: status === 'disabled' ? 'membership.disable' : 'membership.enable',
    targetType: 'user',
    targetId: row.membership.user_id,
    detail: { name: row.user.name },
  })

  revalidatePath('/admin/members')
  return { ok: status === 'disabled' ? `已停用 ${row.user.name}` : `已恢复 ${row.user.name}` }
}

/** 重置成员密码：返回一次性的新密码，同时让该成员所有登录会话失效 */
export async function resetMemberPassword(_prev: MemberState, formData: FormData): Promise<MemberState> {
  const auth = await requirePermission('member.manage')
  const membershipId = String(formData.get('membershipId') ?? '')
  if (!membershipId) return { error: '参数不完整' }

  const db = await getDb()
  const [row] = await db
    .select({ membership: schema.memberships, user: schema.users })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.user_id))
    .where(and(eq(schema.memberships.id, membershipId), eq(schema.memberships.tenant_id, auth.tenant.id)))
    .limit(1)

  if (!row) return { error: '找不到这个成员' }
  if (!outranks(auth.role, row.membership.role as Role)) return { error: '不能重置同级或更高权限成员的密码' }

  const password = generateInitialPassword()
  await db.update(schema.users).set({ password_hash: await hashPassword(password), updated_at: new Date() })
    .where(eq(schema.users.id, row.membership.user_id))
  // 改密码必须踢掉旧会话，否则旧密码泄露后对方仍在线
  await db.delete(schema.userSessions).where(eq(schema.userSessions.user_id, row.membership.user_id))

  await logAdminAction({
    tenantId: auth.tenant.id,
    userId: auth.user.id,
    actorName: auth.user.name,
    action: 'membership.password_reset',
    targetType: 'user',
    targetId: row.membership.user_id,
    detail: { name: row.user.name },
  })

  revalidatePath('/admin/members')
  return { ok: `已重置 ${row.user.name} 的密码（旧会话已失效）`, issued: { email: row.user.email, password } }
}

/**
 * 统一入口：一个客户端状态承接所有成员操作。
 *
 * 为什么不让每个按钮各自 useActionState：
 * 页面上有邀请、改角色、停用、重置密码四类操作，四个独立状态意味着四处横幅，
 * 用户点完其中一个，另外三处的旧提示还挂着。统一入口只维护一份反馈。
 */
export async function memberAction(prev: MemberState, formData: FormData): Promise<MemberState> {
  const intent = String(formData.get('intent') ?? '')
  switch (intent) {
    case 'invite':
      return inviteMember(prev, formData)
    case 'role':
      return changeMemberRole(prev, formData)
    case 'status':
      return setMemberStatus(prev, formData)
    case 'reset':
      return resetMemberPassword(prev, formData)
    default:
      return { error: '未知操作' }
  }
}
