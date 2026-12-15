import { and, asc, eq, sql } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requirePermission } from '@/core/auth/context'
import { outranks, ROLE_LABELS, type Role } from '@/core/auth/permissions'
import { MembersPanel } from './members-panel'

export const dynamic = 'force-dynamic'

const ASSIGNABLE: Role[] = ['tenant_admin', 'course_lead', 'teacher', 'assistant']

export default async function MembersPage() {
  const auth = await requirePermission('member.read')
  const db = await getDb()

  const rows = await db
    .select({
      membershipId: schema.memberships.id,
      userId: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      role: schema.memberships.role,
      status: schema.memberships.status,
      lastLoginAt: schema.users.last_login_at,
    })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.user_id))
    .where(eq(schema.memberships.tenant_id, auth.tenant.id))
    .orderBy(asc(schema.users.name))

  const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, auth.tenant.id)).limit(1)
  const quota = (tenant?.quota ?? {}) as { maxTeachers?: number }
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.memberships)
    .where(and(eq(schema.memberships.tenant_id, auth.tenant.id), eq(schema.memberships.status, 'active')))

  // 只能授予「比自己弱」的角色：管理员能发教师，不能发另一个管理员
  const assignable = ASSIGNABLE.filter((role) => outranks(auth.role, role)).map((role) => ({
    value: role,
    label: ROLE_LABELS[role],
  }))

  const members = rows
    .filter((row) => outranks(auth.role, row.role as Role) || row.userId === auth.user.id)
    .map((row) => ({
      membershipId: row.membershipId,
      userId: row.userId,
      name: row.name,
      email: row.email,
      role: row.role as Role,
      status: row.status,
      lastLoginAt: row.lastLoginAt,
      isSelf: row.userId === auth.user.id,
    }))

  return (
    <main className="grid gap-6">
      <header>
        <h1 className="text-2xl">成员与角色</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          角色是「在本校是什么身份」，不是账号的全局属性。同一位老师可以在另一所学校担任不同角色。
          你只能管理权限低于自己的成员。
        </p>
      </header>
      <MembersPanel
        members={members}
        assignable={assignable}
        quota={{ used: Number(count), max: quota.maxTeachers ?? 0 }}
      />
    </main>
  )
}
