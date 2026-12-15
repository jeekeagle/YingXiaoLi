import type { Metadata } from 'next'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { ShieldCheck } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { OpsPanel } from './ops-panel'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '平台运营' }

/**
 * 平台运营方工作台。
 *
 * 重构前「开通学校」表单直接摊在首屏最上方——那是一个学期用几次的操作，
 * 每次进来都要越过它才能看到学校状态。
 *
 * 现在首屏是「全站用量 + 学校列表」，开通表单收进面板顶部的折叠区：
 * 高频的看状态在前，低频的建学校在后。
 */
export default async function OpsPage() {
  const auth = await requireRole('platform_admin')
  const db = await getDb()

  const tenants = await db
    .select()
    .from(schema.tenants)
    .orderBy(sql`${schema.tenants.kind} desc`, schema.tenants.created_at)

  const schools = tenants.filter((tenant) => tenant.kind === 'school')
  const tenantIds = schools.map((tenant) => tenant.id)

  const [memberCounts, classCounts, sessionCounts] = await Promise.all([
    tenantIds.length
      ? db.select({ tenantId: schema.memberships.tenant_id, count: sql<number>`count(*)::int` })
        .from(schema.memberships)
        .where(and(inArray(schema.memberships.tenant_id, tenantIds), eq(schema.memberships.status, 'active')))
        .groupBy(schema.memberships.tenant_id)
      : [],
    tenantIds.length
      ? db.select({ tenantId: schema.classes.tenant_id, count: sql<number>`count(*)::int` })
        .from(schema.classes)
        .where(inArray(schema.classes.tenant_id, tenantIds))
        .groupBy(schema.classes.tenant_id)
      : [],
    tenantIds.length
      ? db.select({ tenantId: schema.sessions.tenant_id, count: sql<number>`count(*)::int` })
        .from(schema.sessions)
        .where(inArray(schema.sessions.tenant_id, tenantIds))
        .groupBy(schema.sessions.tenant_id)
      : [],
  ])

  const memberOf = new Map(memberCounts.map((row) => [row.tenantId, Number(row.count)]))
  const classOf = new Map(classCounts.map((row) => [row.tenantId, Number(row.count)]))
  const sessionOf = new Map(sessionCounts.map((row) => [row.tenantId, Number(row.count)]))

  const [{ calls }] = await db.select({ calls: sql<number>`count(*)::int` }).from(schema.invocationLogs)
  const [{ media }] = await db.select({ media: sql<number>`count(*)::int` }).from(schema.mediumInstances)
  const [{ theories }] = await db.select({ theories: sql<number>`count(*)::int` }).from(schema.theories)

  const totalMembers = schools.reduce((acc, tenant) => acc + (memberOf.get(tenant.id) ?? 0), 0)
  const totalClasses = schools.reduce((acc, tenant) => acc + (classOf.get(tenant.id) ?? 0), 0)
  const totalSessions = schools.reduce((acc, tenant) => acc + (sessionOf.get(tenant.id) ?? 0), 0)

  return (
    <main>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">全站概览</h1>
        <p className="mt-1 text-sm text-slate-500">{auth.user.name} · 平台运营方</p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: '已开通学校', value: schools.length },
          { label: '教师账号', value: totalMembers },
          { label: '班级', value: totalClasses },
          { label: '课堂会话', value: totalSessions },
        ].map((card) => (
          <div key={card.label} className="soft-card p-5">
            <p className="text-xs text-slate-500">{card.label}</p>
            <p className="mt-2 text-3xl font-semibold text-slate-900">{card.value.toLocaleString('zh-CN')}</p>
          </div>
        ))}
      </section>

      <p className="mt-4 flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-600">
        <ShieldCheck aria-hidden="true" size={14} className="mt-0.5 shrink-0 text-slate-400" />
        <span>
          运营方只看用量与组织结构，看不到任何学校的课堂内容、学生姓名与复盘结果。
          「开通了一所学校」不等于「有资格读它的课堂」——这条边界写在查询里，不只是写在这里。
        </span>
      </p>

      <section className="mt-6">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">学校</h2>
          <p className="mt-0.5 text-sm text-slate-500">调整配额、暂停或恢复。暂停后该校成员无法登录。</p>
        </div>
        <OpsPanel
          tenants={schools.map((tenant) => ({
            id: tenant.id,
            slug: tenant.slug,
            name: tenant.name,
            status: tenant.status,
            plan: tenant.plan,
            members: memberOf.get(tenant.id) ?? 0,
            classes: classOf.get(tenant.id) ?? 0,
            sessions: sessionOf.get(tenant.id) ?? 0,
            quota: (tenant.quota ?? {}) as { maxTeachers?: number; maxClasses?: number; monthlyCalls?: number },
          }))}
        />
      </section>

      <section className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="soft-card p-5">
          <h3 className="text-sm font-semibold text-slate-900">内置资产</h3>
          <p className="mt-1.5 text-sm text-slate-600">
            理论 {Number(theories)} 条 · 介质实例 {Number(media)} 份 · 模型调用累计 {Number(calls).toLocaleString('zh-CN')} 次。
            内置资产归平台所有，学校可直接使用但不能修改，可按同 key 派生自己的版本。
          </p>
        </div>
        <div className="soft-card p-5">
          <h3 className="text-sm font-semibold text-slate-900">平台健康</h3>
          <p className="mt-1.5 text-sm text-slate-600">
            健康检查在 <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">/api/health</code>。
            各校的调用质量由各校管理员在自己的「调用审计」里看——运营方不介入课堂质量判断。
          </p>
        </div>
      </section>
    </main>
  )
}
