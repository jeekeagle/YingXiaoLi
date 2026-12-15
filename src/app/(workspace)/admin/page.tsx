import Link from 'next/link'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import {
  AlertCircle, ArrowRight, CheckCircle2, ClipboardCheck, GraduationCap,
  Plus, Settings2, UserCheck, Users,
} from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { loadAuditSummary } from '@/core/audit/service'
import { loadAllCapabilities, resolveCredential } from '@/core/runtime/model-capability'

export const dynamic = 'force-dynamic'

/**
 * 学校管理员工作台。
 *
 * 重构前这一页叫「平台资产总览」，展示 32 个智能体 / 59 条理论 / 12 个案例——
 * 这些是平台内置资产的数量，学校管理员既不能改也不需要关心，
 * 真正要看它们的人在 `/ops`。
 *
 * 校管每天打开系统想知道的只有四件事，按优先级排：
 *   1. 有人等着我批（入班申请）——不批就卡住学生
 *   2. 哪些班在上课——出了问题要找人
 *   3. 配额还剩多少——超了会被拒绝，不能到那天才知道
 *   4. 关键能力是否就绪——没有语言模型时课堂直接不可用
 *
 * 「待办 → 状态 → 入口」是工作台的通用结构：待办在首屏第一眼，其余往下排。
 */
export default async function AdminHome() {
  const auth = await requireRole('tenant_admin')
  const db = await getDb()
  const tenantId = auth.tenant.id

  const [classes, pending, capabilities, audit, teacherRows] = await Promise.all([
    db
      .select()
      .from(schema.classes)
      .where(eq(schema.classes.tenant_id, tenantId))
      .orderBy(desc(schema.classes.created_at)),
    db
      .select({
        id: schema.enrollments.id,
        studentNo: schema.enrollments.student_no,
        studentName: schema.enrollments.student_name,
        className: schema.classes.name,
      })
      .from(schema.enrollments)
      .innerJoin(schema.classes, eq(schema.classes.id, schema.enrollments.class_id))
      .where(and(eq(schema.enrollments.tenant_id, tenantId), eq(schema.enrollments.status, 'pending')))
      .orderBy(desc(schema.enrollments.joined_at))
      .limit(8),
    loadAllCapabilities(),
    loadAuditSummary(7),
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.memberships)
      .where(and(eq(schema.memberships.tenant_id, tenantId), eq(schema.memberships.status, 'active'))),
  ])

  const openClasses = classes.filter((item) => item.status === 'open')
  const classIds = classes.map((item) => item.id)

  const [studentRows, sessionRows] = await Promise.all([
    classIds.length
      ? db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.enrollments)
        .where(and(inArray(schema.enrollments.class_id, classIds), eq(schema.enrollments.status, 'active')))
      : Promise.resolve([{ value: 0 }]),
    classIds.length
      ? db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.sessions)
        .where(inArray(schema.sessions.class_id, classIds))
      : Promise.resolve([{ value: 0 }]),
  ])

  const quota = (auth.tenant.quota ?? {}) as { maxTeachers?: number; maxClasses?: number; monthlyCalls?: number }
  const usage = [
    { label: '教师账号', used: teacherRows[0]?.value ?? 0, limit: Number(quota.maxTeachers) || 0, href: '/admin/members' },
    { label: '班级', used: classes.length, limit: Number(quota.maxClasses) || 0, href: '/admin/classes' },
    { label: '近 7 天模型调用', used: audit.total, limit: Number(quota.monthlyCalls) || 0, href: '/admin/logs' },
  ]

  const llmReady = capabilities.llm.endpoints.some(
    (endpoint) => endpoint.enabled && Boolean(resolveCredential(endpoint.apiKey)),
  )
  const voiceReady = capabilities.tts.endpoints.some(
    (endpoint) => endpoint.enabled && Boolean(resolveCredential(endpoint.apiKey)),
  )

  return (
    <main>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">学校概览</h1>
        <p className="mt-1 text-sm text-slate-500">{auth.tenant.name}</p>
      </header>

      {/* 1. 待办：没有待办时不占地方 */}
      {pending.length ? (
        <section className="mb-6 rounded-xl border border-amber-200 bg-amber-50/60 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <ClipboardCheck aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-amber-600" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">{pending.length} 名学生等待批准入班</h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  学生输入班级码后若不在名册上会进入这里。批准前他们无法开始任何课堂。
                </p>
              </div>
            </div>
            <Link className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs" href="/admin/classes">
              去处理
              <ArrowRight aria-hidden="true" size={14} />
            </Link>
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {pending.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 text-sm">
                <span className="min-w-0 truncate">
                  <span className="font-medium text-slate-800">{item.studentName}</span>
                  <span className="ml-2 font-mono text-xs text-slate-500">{item.studentNo}</span>
                </span>
                <span className="shrink-0 truncate text-xs text-slate-400">{item.className}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 2. 运行状态 */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="soft-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">在上课的班级</span>
            <GraduationCap aria-hidden="true" size={16} className="text-slate-400" />
          </div>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{openClasses.length}</p>
          <p className="mt-1 text-xs text-slate-500">
            共 {classes.length} 个班 · {studentRows[0]?.value ?? 0} 名在册学生
          </p>
        </div>

        <div className="soft-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">课堂会话</span>
            <Users aria-hidden="true" size={16} className="text-slate-400" />
          </div>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{sessionRows[0]?.value ?? 0}</p>
          <p className="mt-1 text-xs text-slate-500">本校学生已开的局数</p>
        </div>

        <div className="soft-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">系统就绪</span>
            {llmReady ? (
              <CheckCircle2 aria-hidden="true" size={16} className="text-emerald-600" />
            ) : (
              <AlertCircle aria-hidden="true" size={16} className="text-rose-600" />
            )}
          </div>
          <p className="mt-2 text-lg font-semibold text-slate-900">{llmReady ? '模型可用' : '缺少语言模型'}</p>
          <p className="mt-1 text-xs text-slate-500">
            语音作答{voiceReady ? '可用' : '未配置'} · 契约失败率 {(audit.contractFailRate * 100).toFixed(1)}%
          </p>
        </div>
      </section>

      {/* 3. 配额：超限会被拒绝，不能到那天才知道 */}
      <section className="mt-6 soft-card p-5">
        <h2 className="text-sm font-semibold text-slate-900">配额用量</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          由平台运营方分配。超出后相关操作会被拒绝并明确提示，不会悄悄失败。
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {usage.map((item) => {
            const ratio = item.limit ? Math.min(item.used / item.limit, 1) : 0
            const nearLimit = item.limit > 0 && ratio >= 0.8
            return (
              <Link key={item.label} href={item.href} className="group block">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-slate-600 group-hover:text-slate-900">{item.label}</span>
                  <span className="font-mono text-xs text-slate-500">
                    {item.used} / {item.limit || '不限'}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${nearLimit ? 'bg-amber-500' : 'bg-indigo-600'}`}
                    style={{ width: `${item.limit ? ratio * 100 : 0}%` }}
                  />
                </div>
              </Link>
            )
          })}
        </div>
      </section>

      {/* 4. 快捷入口 */}
      <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { href: '/admin/classes', label: '新建班级', hint: '生成班级码发给学生', icon: Plus },
          { href: '/admin/members', label: '邀请教师', hint: '按角色分配权限', icon: UserCheck },
          { href: '/admin/modes', label: '编排课堂', hint: '把资产组装成一节课', icon: Settings2 },
          { href: '/admin/logs', label: '排查调用', hint: '失败率与耗时明细', icon: AlertCircle },
        ].map(({ href, label, hint, icon: Icon }) => (
          <Link key={href} href={href} className="soft-card soft-card-hover flex items-start gap-3 p-4">
            <span className="soft-icon size-9 shrink-0">
              <Icon aria-hidden="true" size={16} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-slate-900">{label}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>
            </span>
          </Link>
        ))}
      </section>
    </main>
  )
}
