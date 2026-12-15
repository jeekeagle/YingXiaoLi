import Link from 'next/link'
import type { Metadata } from 'next'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { ArrowRight, Check, CircleDashed, TriangleAlert } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { visibleScope } from '@/core/tenant/scope'
import { loadAllCapabilities, resolveCredential } from '@/core/runtime/model-capability'
import { loadAuditSummary } from '@/core/audit/service'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '配置总览' }

/**
 * 配置总览：「配置」这条工作线的落地页。
 *
 * 它和 `/admin`（校管工作台）不是同一件事，两者刻意不合并：
 *   /admin 回答「今天有人等我批吗」——每天都在变
 *   /setup 回答「这套系统配好了吗」——一学期查两次
 *
 * 前者是每日待办，后者是安装清单。混在一页里，老师每次打开都要在
 * 「3 个入班申请」和「模型还没配」之间自己判断哪个更急。
 *
 * 就绪清单按真实的使用顺序排（配模型 → 建班 → 布置课 → 导名册），
 * 而不是按模块目录排：漏掉第一步时，后面三步在页面上看起来都是「没做」，
 * 分不出是「还没到那一步」还是「卡住了」。
 */

type ReadyState = 'done' | 'blocked' | 'todo'

interface Step {
  title: string
  hint: string
  state: ReadyState
  href: string
  action: string
}

const count = async (promise: Promise<{ value: number }[]>): Promise<number> => {
  const rows = await promise
  return Number(rows[0]?.value ?? 0)
}

export default async function SetupHomePage() {
  const auth = await requireRole('platform_admin', 'tenant_admin', 'course_lead')
  const db = await getDb()
  const tenantId = auth.tenant.id

  const capabilities = await loadAllCapabilities()
  const llmReady = capabilities.llm?.endpoints?.some(
    (endpoint) => endpoint.enabled && Boolean(resolveCredential(endpoint.apiKey)),
  )

  // 运营方：整条「配置」线里没有学校配置这一层，他的配置是全站与模型能力。
  // 这里不做成一张空清单，而是直接指路，否则他打开 /setup 会以为系统什么都没配。
  if (auth.role === 'platform_admin') {
    return (
      <main className="mx-auto max-w-4xl px-6 py-10">
        <header className="mb-6">
          <h1 className="text-2xl">配置总览</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
            平台运营方的配置只有两块：全站有哪些学校在用、模型端点通不通。
            学校的班级、成员与课堂内容不归这里管。
          </p>
        </header>
        <div className="grid gap-4 sm:grid-cols-2">
          <Link href="/ops" className="soft-card group p-5 transition hover:border-indigo-200">
            <h2 className="flex items-center gap-1.5 text-base">
              全站概览
              <ArrowRight aria-hidden="true" size={14} className="text-slate-300 group-hover:text-indigo-600" />
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">学校、账号、调用量、内置资产发布。</p>
          </Link>
          <Link href="/ops/models" className="soft-card group p-5 transition hover:border-indigo-200">
            <h2 className="flex items-center gap-1.5 text-base">
              模型能力
              <ArrowRight aria-hidden="true" size={14} className="text-slate-300 group-hover:text-indigo-600" />
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {llmReady ? '语言模型已就绪。' : '语言模型还没有可用端点，学校的课堂会直接不可用。'}
            </p>
          </Link>
        </div>
      </main>
    )
  }

  const [memberCount, classRows, activeStudentCount, modeRows, audit] = await Promise.all([
    count(
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.memberships)
        .where(and(eq(schema.memberships.tenant_id, tenantId), eq(schema.memberships.status, 'active'))),
    ),
    // 班级只取「挂到哪门课」：旧模型里这里有 assignments（布置了哪些模式），
    // 现在一个班上的就是它那门课排好的 N 次课，判据换成 course_id 有没有值。
    db
      .select({ id: schema.classes.id, courseId: schema.classes.course_id })
      .from(schema.classes)
      .where(and(eq(schema.classes.tenant_id, tenantId), eq(schema.classes.status, 'open'))),
    count(
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.enrollments)
        .where(and(eq(schema.enrollments.tenant_id, tenantId), eq(schema.enrollments.status, 'active'))),
    ),
    db
      .select({ key: schema.modes.key })
      .from(schema.modes)
      .where(and(eq(schema.modes.status, 'active'), visibleScope(schema.modes.tenant_id, tenantId))),
    loadAuditSummary(7),
  ])

  // 课程与课次：就绪清单的第二、三步要用。分母是「排好的课次里几次可上」，
  // 因为一门课排了 8 次却一次都没排定，等于一节课都上不了。
  const [courseStat] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(schema.courses)
    .where(and(eq(schema.courses.tenant_id, tenantId), eq(schema.courses.status, 'active')))
  const [lessonStat] = await db
    .select({
      total: sql<number>`count(*)::int`,
      ready: sql<number>`sum(case when ${schema.topics.status} = 'ready' then 1 else 0 end)::int`,
    })
    .from(schema.topics)
    .where(eq(schema.topics.tenant_id, tenantId))
  const courseCount = Number(courseStat?.value ?? 0)
  const lessonCount = Number(lessonStat?.total ?? 0)
  const readyLessonCount = Number(lessonStat?.ready ?? 0)

  const classIds = classRows.map((row) => row.id)
  const assignedClasses = classRows.filter((row) => row.courseId).length

  const pendingCount = classIds.length
    ? await count(
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.enrollments)
        .where(
          and(
            eq(schema.enrollments.tenant_id, tenantId),
            eq(schema.enrollments.status, 'pending'),
            inArray(schema.enrollments.class_id, classIds),
          ),
        ),
    )
    : 0

  const [agentTotal, mediumTotal, styleTotal, roleTotal] = await Promise.all([
    count(
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.agents)
        .where(visibleScope(schema.agents.tenant_id, tenantId)),
    ),
    count(
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.mediumInstances)
        .where(visibleScope(schema.mediumInstances.tenant_id, tenantId)),
    ),
    count(
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.styles)
        .where(visibleScope(schema.styles.tenant_id, tenantId)),
    ),
    count(
      db
        .select({ value: sql<number>`count(*)::int` })
        .from(schema.roles)
        .where(visibleScope(schema.roles.tenant_id, tenantId)),
    ),
  ])

  // 就绪清单：顺序就是第一次用这套系统必须走的顺序。
  // 「blocked」留给真正的拦路项（没模型、没班），其余没做的记为 todo——
  // 两者混成一个灰色「未完成」，老师就分不清是「还轮不到」还是「出问题了」。
  const steps: Step[] = [
    {
      title: '语言模型可用',
      hint: llmReady
        ? '已有可用端点，介质生成与课堂点评能正常调用。'
        : '没有可用端点。没有它，课堂上的每一份介质都生成不出来——这是唯一的硬阻塞项。',
      state: llmReady ? 'done' : 'blocked',
      href: '/ops/models',
      action: '看模型能力',
    },
    {
      title: '建课程、排好这学期的课次',
      hint: courseCount
        ? `${courseCount} 门课 · ${lessonCount} 次课（${readyLessonCount} 次已排定）。`
        : '先有课程，才有班级。一门课下排 8 次课，每次绑一个教学模式——备课、发码、看成绩都挂在「第几次课」上。',
      state: readyLessonCount ? 'done' : 'todo',
      href: '/courses',
      action: courseCount ? '去排课次' : '去建课程',
    },
    {
      title: '建好这学期的班，挂到课上',
      hint: classRows.length
        ? `已建 ${classRows.length} 个班${classRows.length - assignedClasses ? `，其中 ${classRows.length - assignedClasses} 个还没挂课程` : ''}。`
        : '班级是学生的载体。一个班挂在某门课下，上的就是那门课排好的几次。',
      state: classRows.length ? 'done' : 'todo',
      href: '/admin/classes',
      action: '去建班',
    },
    {
      title: '名册导入学生',
      hint: activeStudentCount
        ? `名册上共 ${activeStudentCount} 名学生${pendingCount ? `，另有 ${pendingCount} 条申请待批` : ''}。`
        : '名册还空着。学生也可以扫码免登录入场，但成绩要算到人头上，终究得有名册。',
      state: activeStudentCount ? 'done' : 'todo',
      href: '/admin/classes',
      action: '去导名册',
    },
  ]

  const blocks = [
    {
      title: '组织',
      items: [
        { label: '课程与课次', status: `${courseCount} 门课 · ${lessonCount} 次课`, href: '/courses' },
        { label: '成员与角色', status: `${memberCount} 位成员`, href: '/admin/members' },
        { label: '班级与名册', status: `${classRows.length} 个班 · ${activeStudentCount} 名学生`, href: '/admin/classes' },
      ],
    },
    {
      title: '教学资产',
      items: [
        { label: '教学模式', status: `${modeRows.length} 个可用`, href: '/admin/modes' },
        { label: '智能体', status: `${agentTotal} 个`, href: '/admin/agents' },
        { label: '介质与风格', status: `${mediumTotal} 份介质 · ${styleTotal} 套风格`, href: '/admin/media' },
        { label: '角色与人群', status: `${roleTotal} 个角色设定`, href: '/admin/roles' },
      ],
    },
    {
      title: '系统与审计',
      items: [
        { label: '平台设置', status: '本校参数', href: '/admin/settings' },
        { label: '调用审计', status: `近 7 天 ${audit.total} 次调用`, href: '/admin/logs' },
        { label: '操作审计', status: '谁改了什么', href: '/admin/audit' },
      ],
    },
  ]

  const canSee = (href: string) =>
    href.startsWith('/admin/members') ? can(auth.role, 'member.read')
      : href.startsWith('/admin/classes') ? can(auth.role, 'class.read_all')
        : href.startsWith('/admin/settings') ? can(auth.role, 'settings.manage')
          : href.startsWith('/admin/logs') || href.startsWith('/admin/audit') ? can(auth.role, 'audit.read')
            : href.startsWith('/ops/models') ? can(auth.role, 'settings.manage_platform')
              : true

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <header className="mb-6">
        <h1 className="text-2xl">配置总览</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          这一页是一学期查两次的东西：系统配齐了没有、资产有多少、参数在哪改。
          {can(auth.role, 'member.manage') ? (
            <>
              每天要处理的待办（入班申请、待认领访客）在
              <Link href="/admin" className="mx-1 text-indigo-700 hover:underline">
                校管工作台
              </Link>
              。
            </>
          ) : (
            '每天要处理的待办在班级页里。'
          )}
        </p>
      </header>

      <section className="mb-8">
        <h2 className="mb-3 text-base">
          就绪清单
          <span className="ml-2 text-xs font-normal text-gray-400">按第一次使用的顺序排</span>
        </h2>
        <ol className="soft-card divide-y divide-slate-100">
          {steps.map((step, index) => (
            <li key={step.title} className="flex flex-wrap items-start gap-3 px-5 py-4">
              <span
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${
                  step.state === 'done'
                    ? 'bg-emerald-50 text-emerald-700'
                    : step.state === 'blocked'
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                {step.state === 'done' ? (
                  <Check aria-hidden="true" size={13} />
                ) : step.state === 'blocked' ? (
                  <TriangleAlert aria-hidden="true" size={13} />
                ) : (
                  index + 1
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900">{step.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{step.hint}</p>
              </div>
              {step.state !== 'done' && canSee(step.href) ? (
                <Link href={step.href} className="soft-btn soft-btn-secondary min-h-9 shrink-0 px-3 text-xs">
                  {step.action}
                  <ArrowRight aria-hidden="true" size={13} />
                </Link>
              ) : null}
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-5">
        {blocks.map((block) => {
          const items = block.items.filter((item) => canSee(item.href))
          if (!items.length) return null
          return (
            <section key={block.title}>
              <h2 className="mb-3 text-base">{block.title}</h2>
              <div className="soft-card divide-y divide-slate-100">
                {items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="group flex items-center justify-between gap-3 px-5 py-3 transition hover:bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-slate-900 group-hover:text-indigo-700">{item.label}</p>
                      <p className="text-[11px] text-slate-500">{item.status}</p>
                    </div>
                    <ArrowRight
                      aria-hidden="true"
                      size={14}
                      className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-600"
                    />
                  </Link>
                ))}
              </div>
            </section>
          )
        })}
      </div>

      {!llmReady ? (
        <p className="mt-6 flex items-start gap-1.5 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
          <CircleDashed aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
          模型端点是全平台一份的配置（model_capabilities 表没有租户维度），只有平台运营方能改。
          学校的课堂要能跑，得先请运营方在「模型能力」里配好。
        </p>
      ) : null}
    </main>
  )
}
