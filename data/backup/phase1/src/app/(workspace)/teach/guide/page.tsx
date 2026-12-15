import Link from 'next/link'
import type { Metadata } from 'next'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { ArrowRight, Check, Circle, Compass, TriangleAlert } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { loadAssemblerCatalog } from '@/core/modes/catalog'
import { listCourses, listLessons } from '@/core/course/service'
import { loadPrepProgress } from '@/core/medium/lesson-prep'
import { summarize, validateStages, validateWorld } from '@/core/modes/assembler'
import type { Stage, WorldConfig } from '@/core/types'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '开课向导' }

/**
 * 开课向导：把「老师登录进来以后怎么把一堂课开起来」讲成一条路。
 *
 * 为什么需要它：能力一直都在，但没有人告诉老师先后顺序。左侧栏有 8 个入口，
 * 装配器、班级详情、介质工坊是三个互不指向的页面——老师看到的是一张平铺的功能表。
 * 「怎么设计教学模式和课程」这个问题，在系统里没有一处回答过。
 *
 * 这里不写死步骤，而是按真实数据算出「你走到哪一步了」：
 *   · 没建班 → 第一步待办
 *   · 模式体检有 error → 造课那条岔路亮红灯
 *   · 布置了模式、名册是空的 → 卡在发码
 * 向导的价值不在于列出五个链接，而在于指出**下一个该点的按钮**。
 */
export default async function TeachGuidePage() {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher', 'assistant')
  const db = await getDb()

  const seesAll = can(auth.role, 'audit.read') || can(auth.role, 'member.manage')

  const classRows = await db
    .select({
      id: schema.classes.id,
      name: schema.classes.name,
      code: schema.classes.code,
      term: schema.classes.term,
      courseId: schema.classes.course_id,
      courseName: schema.courses.name,
    })
    .from(schema.classes)
    .leftJoin(schema.courses, eq(schema.courses.id, schema.classes.course_id))
    .where(
      seesAll
        ? eq(schema.classes.tenant_id, auth.tenant.id)
        : and(eq(schema.classes.tenant_id, auth.tenant.id), eq(schema.classes.owner_id, auth.user.id)),
    )
    .orderBy(desc(schema.classes.created_at))

  const classIds = classRows.map((row) => row.id)
  const [enrollments, sessionCounts, modeRows, catalog] = await Promise.all([
    classIds.length
      ? db
        .select({ classId: schema.enrollments.class_id, status: schema.enrollments.status, count: sql<number>`count(*)::int` })
        .from(schema.enrollments)
        .where(inArray(schema.enrollments.class_id, classIds))
        .groupBy(schema.enrollments.class_id, schema.enrollments.status)
      : [],
    classIds.length
      ? db
        .select({ classId: schema.sessions.class_id, count: sql<number>`count(*)::int` })
        .from(schema.sessions)
        .where(inArray(schema.sessions.class_id, classIds))
        .groupBy(schema.sessions.class_id)
      : [],
    db.select().from(schema.modes).where(eq(schema.modes.status, 'active')),
    loadAssemblerCatalog(),
  ])

  const activeOf = new Map<string, number>()
  const pendingOf = new Map<string, number>()
  for (const row of enrollments) {
    if (row.status === 'active') activeOf.set(row.classId, Number(row.count))
    if (row.status === 'pending') pendingOf.set(row.classId, Number(row.count))
  }
  const sessionsOf = new Map(sessionCounts.map((row) => [row.classId, Number(row.count)]))

  // 模式体检：有 error 的模式排出来上课会直接坏掉，这一步必须在布置之前拦住
  const checkedModes = modeRows.map((row) => {
    const stages = (row.stages ?? []) as Stage[]
    const world = row.world as WorldConfig | null
    const issues = [...validateStages(stages, catalog), ...validateWorld(stages, Boolean(world?.engine))]
    return { row, stats: summarize(stages, issues) }
  })
  const brokenModes = checkedModes.filter((item) => item.stats.errors > 0)

  // 课程与课次：向导的第一、四步要用。判「有课可上」看的是排定（ready）的课次，
  // 不是课程数——一门课排了 8 次却全在草稿里，等于一次课都上不了。
  const courses = await listCourses({
    tenantId: auth.tenant.id,
    ownerId: can(auth.role, 'course.read_all') ? null : auth.user.id,
  })
  const lessons = courses.length ? await listLessons({ tenantId: auth.tenant.id }) : []
  const visibleCourseIds = new Set(courses.map((course) => course.id))
  const myLessons = lessons.filter((lesson) => lesson.courseId && visibleCourseIds.has(lesson.courseId))
  const readyLessons = myLessons.filter((lesson) => lesson.status === 'ready')
  const prepProgress = await loadPrepProgress({ tenantId: auth.tenant.id, lessons: readyLessons })
  const preppedLessons = prepProgress.filter((row) => row.generated > 0)
  const fullLessons = prepProgress.filter((row) => row.total > 0 && row.generated === row.total)

  const assignedClasses = classRows.filter((row) => row.courseId)
  const withRoster = classRows.filter((row) => (activeOf.get(row.id) ?? 0) > 0)
  const withSessions = classRows.filter((row) => (sessionsOf.get(row.id) ?? 0) > 0)
  const pendingTotal = classRows.reduce((acc, row) => acc + (pendingOf.get(row.id) ?? 0), 0)
  // 名册不在列表页上，在班级详情页里。有待批准时优先落到「那一个有待批准的班」，
  // 老师点「去批准」就是要去处理那一堆人，不该让他回列表页再找一遍。
  const rosterTarget =
    classRows.find((row) => (pendingOf.get(row.id) ?? 0) > 0) ?? withRoster[0] ?? classRows[0]

  const steps = [
    {
      key: 'course',
      title: '① 建课程、排课次',
      question: '先有课程，才有班级。一门课下排 8 次课，每次绑一个教学模式。',
      done: readyLessons.length > 0,
      status: courses.length
        ? `${courses.length} 门课 · ${myLessons.length} 次课（${readyLessons.length} 次已排定）`
        : '还没有课程',
      href: courses.length ? `/courses/${courses[0].id}` : '/courses',
      action: courses.length ? '排课次' : '去建课程',
      note: '「第几次课」是备课、发码、看成绩共同的落点。只建课不排课次，后面每一步都没有对象。',
    },
    {
      key: 'class',
      title: '② 建班，挂到课上',
      question: '学生凭班级码 + 学号 + 姓名进来，不需要账号。',
      done: classRows.length > 0,
      status: classRows.length
        ? `已有 ${classRows.length} 个班${classRows.length - assignedClasses.length ? `（${classRows.length - assignedClasses.length} 个没挂课程）` : ''}`
        : '还没有班级',
      href: '/teach/classes',
      action: classRows.length ? '管理班级' : '去建班',
      note: '班不是独立存在的：它挂在哪门课下，上的就是那门课排好的那几次。',
    },
    {
      key: 'enroll',
      title: '③ 导名册',
      question: '名册决定谁能进来、成绩按谁出。',
      done: withRoster.length > 0 && pendingTotal === 0,
      status: pendingTotal > 0
        ? `${pendingTotal} 名学生等待批准`
        : withRoster.length
          ? `${withRoster.reduce((a, r) => a + (activeOf.get(r.id) ?? 0), 0)} 名学生在册`
          : '名册还是空的',
      href: rosterTarget ? `/teach/classes/${rosterTarget.id}` : '/teach/classes',
      action: pendingTotal > 0 ? '去批准' : '看名册',
      note: '未批准的学生无法开始任何课堂。',
      warn: pendingTotal > 0 ? '课前必须处理，否则学生卡在门口' : undefined,
    },
    {
      key: 'prep',
      title: '④ 备课：把这一册材料生成出来',
      question: '每一次课的介质是一册：编队智能体分派，每份介质自己的智能体来写。',
      done: readyLessons.length > 0 && fullLessons.length === readyLessons.length,
      status: readyLessons.length
        ? `可提前备 ${fullLessons.length} / ${readyLessons.length} 次课备齐（${preppedLessons.length} 次动过）`
        : '还没有排定的课次可备',
      href: '/prep',
      action: '去备课台',
      note: '平行班共用同一次课的材料：备一次，两个班都能上。',
      warn: readyLessons.length && fullLessons.length < readyLessons.length
        ? '有课次还没备齐，课堂上学生会等生成'
        : undefined,
    },
    {
      key: 'mode',
      title: '⑤ 检查模式编排（可选：造自己的课）',
      question: '模式决定一次课分几幕、每一幕挂哪些介质。',
      done: modeRows.length > 0 && brokenModes.length === 0,
      status: brokenModes.length
        ? `${brokenModes.length} 个模式编排跑不起来`
        : `${modeRows.length} 个模式体检通过`,
      href: '/admin/modes',
      action: '打开模式列表',
      note: '推荐做法：打开某个案例的装配器复制一份再改，比从空白开始快，而且不动原模式。',
      warn: brokenModes.length ? brokenModes.map((item) => item.row.name).join('、') : undefined,
    },
    {
      key: 'data',
      title: '⑥ 发码上课、读数据',
      question: '按课次发码；课后按班看进度、成绩与复盘。',
      done: withSessions.length > 0,
      status: withSessions.length
        ? `${withSessions.reduce((a, r) => a + (sessionsOf.get(r.id) ?? 0), 0)} 局课堂会话`
        : '还没有学生开局',
      href: withSessions.length ? '/teach/data' : '/class',
      action: withSessions.length ? '看班级数据' : '去上课台',
      note: '学生的判断原文与教练回应都落了库，复盘时能对照他当时怎么想的。',
    },
  ]

  const nextStep = steps.find((step) => !step.done)

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <header className="mb-8">
        <p className="flex items-center gap-1.5 text-sm font-medium text-indigo-700">
          <Compass aria-hidden="true" size={15} />
          开课向导
        </p>
        <h1 className="mt-2 text-2xl">从登录到上课，一共六步</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
          平台提供能力（智能体、角色、人群、介质、结算引擎），教师决定怎样教（排成什么顺序、挂哪些资产、给什么市场刻度）。
          下面是按你现在的数据算出来的进度——绿色是已经走过的，橙色是下一步该点的。
        </p>
        {nextStep ? (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
            <span className="text-sm text-slate-800">
              下一步：<strong className="font-semibold">{nextStep.title}</strong>
            </span>
            <Link className="soft-btn soft-btn-primary min-h-9 px-3 text-xs" href={nextStep.href}>
              {nextStep.action}
              <ArrowRight aria-hidden="true" size={14} />
            </Link>
          </div>
        ) : (
          <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            六步都走完了：有课有课次、有班有名册、材料备齐了、学生也开过局。
          </p>
        )}
      </header>

      <ol className="space-y-3">
        {steps.map((step) => (
          <li
            key={step.key}
            className={
              step.warn
                ? 'rounded-xl border border-amber-200 bg-white p-5'
                : step.done
                  ? 'soft-card p-5'
                  : 'rounded-xl border border-slate-200 bg-slate-50/60 p-5'
            }
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="flex items-center gap-2 text-base font-medium text-slate-900">
                  {step.warn ? (
                    <TriangleAlert aria-hidden="true" size={16} className="shrink-0 text-amber-600" />
                  ) : step.done ? (
                    <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <Check aria-hidden="true" size={11} />
                    </span>
                  ) : (
                    <Circle aria-hidden="true" size={16} className="shrink-0 text-slate-300" />
                  )}
                  {step.title}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">{step.question}</p>
                <p className="mt-2 text-xs text-slate-500">
                  现状：<span className={step.warn ? 'font-medium text-amber-700' : 'text-slate-700'}>{step.status}</span>
                </p>
                {step.warn ? <p className="mt-1 text-xs text-amber-700">{step.warn}</p> : null}
                <p className="mt-2 text-xs text-slate-400">{step.note}</p>
              </div>
              <Link className="soft-btn soft-btn-secondary min-h-9 shrink-0 px-3 text-xs" href={step.href}>
                {step.action}
                <ArrowRight aria-hidden="true" size={14} />
              </Link>
            </div>
          </li>
        ))}
      </ol>

      <section className="mt-8 soft-card p-5">
        <h2 className="text-base font-medium text-slate-900">三个容易搞混的地方</h2>
        <dl className="mt-3 space-y-3 text-sm">
          <div>
            <dt className="font-medium text-slate-800">「模式」和「课」不是一回事</dt>
            <dd className="mt-0.5 text-slate-600">
              模式是资产（一套编排），课是它在一个班的一次运行。同一个模式可以布置给十几个班；
              改模式不影响已经开出去的局——开局那一刻智能体人格就被钉住了。
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-800">「谁来点交接」和「能不能交接」是两件事</dt>
            <dd className="mt-0.5 text-slate-600">
              阶段上的交接方式只决定由谁点；能不能交接由教学约束决定——带人群的决策阶段必须把轮次跑完。
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-800">市场刻度决定这堂课有没有张力</dt>
            <dd className="mt-0.5 text-slate-600">
              同一套资产，单位成本 45 时「该不该涨价」是个假问题（不涨价最赚钱），82 时才是真问题。
              刻度跟着模式走，别指望学生开局手填。
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-slate-400">
          更完整的说明见 <code className="rounded bg-slate-100 px-1.5 py-0.5">docs/教师端流程梳理.md</code>。
        </p>
      </section>
    </main>
  )
}
