import Link from 'next/link'
import type { Metadata } from 'next'
import { ArrowRight, BookOpen, CheckCircle2, FileStack, Layers, TriangleAlert } from 'lucide-react'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { listCourses, listLessons, type CourseBrief, type LessonBrief } from '@/core/course/service'
import { loadPrepProgress, type LessonPrepProgress } from '@/core/medium/lesson-prep'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '备课台' }

/**
 * 备课台：「备课」这条工作线的落地页。
 *
 * 组织单位是「课程 → 第 N 次课 → 那一次的材料册」，而这一页要回答的是
 * 「现在该去备哪一次课」。所以它必须先让教师选课程：
 *
 *   改之前这里是全租户一张扁平表，按「还没备全 / 已备齐 / 还没排定」三态分组。
 *   两门课各八次课时，十六行混在一起，同一个模式（第 2 次和第 8 次都是营销方案实验）
 *   靠标题区分，教师只能凭记忆判断「这次要备的是哪一份」。
 *   更糟的是课程名只是行尾一行灰字：教师备到一半看不出自己备到哪门课了。
 *
 * 现在是：课程卡片（带备课进度汇总）→ 选中课程的那几次课。
 * 课程选择走 URL 参数而不是客户端状态：刷新、分享、后退都要落回同一门课，
 * 而客户端 state 一刷新就回到第一门课。
 *
 * 这一页只做两件事：选课程、看进度。真正的生成在材料册里。
 */
export default async function PrepHomePage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string }>
}) {
  const { course: courseParam } = await searchParams
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher', 'assistant')

  // 课程这一级没有「只看自己的」这回事：教师也要能看到同事开的同名课
  // （平行班共用课次），但备课进度只按自己的可见范围算。
  const seesAll = can(auth.role, 'course.read_all')
  const courses = await listCourses({
    tenantId: auth.tenant.id,
    ownerId: seesAll ? null : auth.user.id,
  })

  const lessons = courses.length ? await listLessons({ tenantId: auth.tenant.id }) : []
  const visibleCourseIds = new Set(courses.map((course) => course.id))
  // 只留这门课还在本校课程列表里的课次：listLessons 不带 courseId 时是全租户，
  // 教师不该在这里看见同事那门课的课次。
  const mine = lessons.filter((lesson) => lesson.courseId && visibleCourseIds.has(lesson.courseId))

  const progress = await loadPrepProgress({ tenantId: auth.tenant.id, lessons: mine })
  const progressOf = new Map(progress.map((row) => [row.lessonId, row]))

  // 选中的课程：参数无效（被删了 / 不是自己的）就退回第一门。
  // 静默退回而不是报错：教师不该因为一个旧书签看到一屏错误。
  const activeCourseId = courses.find((course) => course.id === courseParam)?.id ?? courses[0]?.id ?? null
  const activeCourse = courses.find((course) => course.id === activeCourseId) ?? null

  const rows = mine
    .filter((lesson) => lesson.courseId === activeCourseId)
    .map((lesson) => ({ lesson, stat: progressOf.get(lesson.id) ?? null }))

  // 每次课三种状态：能备（有模式 + 已排定）/ 还没排定 / 排不了（没绑模式）
  const todo = rows.filter(({ lesson, stat }) => lesson.status === 'ready' && stat && notAllDone(stat))
  const ready = rows.filter(({ lesson, stat }) => lesson.status === 'ready' && stat && isAllDone(stat))
  const pending = rows.filter(({ lesson }) => lesson.status !== 'ready' || !lesson.modeKey)

  const canPrep = can(auth.role, 'medium.generate')

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl">备课台</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
            备课的对象是「课程的第几次课」，不是「哪个班」。一次课的材料备好，修这门课的班都能直接上。
            每一份材料分两类：课堂上按阶段供给的<strong className="font-medium text-gray-700">课堂介质</strong>，
            与基于教学目标生成、学生课前课后自己读的<strong className="font-medium text-gray-700">学习介质</strong>。
          </p>
        </div>
        {courses.length && canPrep ? (
          <Link className="soft-btn soft-btn-secondary min-h-10 shrink-0 px-4" href="/courses">
            <BookOpen aria-hidden="true" size={14} />
            课程与课次
          </Link>
        ) : null}
      </header>

      {!courses.length ? (
        <section className="soft-card p-6">
          <h2 className="text-base">你还没有课程</h2>
          <p className="mt-1 text-sm leading-relaxed text-gray-600">
            备课挂在「课程的第几次课」上，所以第一步是把这学期的课建出来，再排它那几次课。
          </p>
          <Link className="soft-btn soft-btn-primary mt-4 min-h-10 px-4" href="/courses">
            去建课程
            <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </section>
      ) : null}

      {courses.length && !mine.length ? (
        <section className="soft-card p-6">
          <h2 className="text-base">课程还没排课次</h2>
          <p className="mt-1 text-sm leading-relaxed text-gray-600">
            备课要备的是「第 1 次课…第 8 次课」里的某一次。先在课程里把那几次课排出来、每次绑一个教学模式。
          </p>
          <Link className="soft-btn soft-btn-primary mt-4 min-h-10 px-4" href={`/courses/${courses[0].id}`}>
            去排课次
            <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </section>
      ) : null}

      {courses.length && mine.length ? (
        <>
          <CourseTabs courses={courses} activeId={activeCourseId} progress={progress} lessons={mine} />

          {activeCourse ? (
            <div className="mt-7 grid gap-7">
              {todo.length ? (
                <section>
                  <h2 className="mb-3 flex items-center gap-2 text-base">
                    <TriangleAlert aria-hidden="true" size={16} className="text-amber-600" />
                    还没备全的课次
                    <span className="text-xs font-normal text-gray-400">{todo.length} 次</span>
                  </h2>
                  <LessonTable rows={todo} canPrep={canPrep} />
                </section>
              ) : null}

              {ready.length ? (
                <section>
                  <h2 className="mb-3 flex items-center gap-2 text-base">
                    <CheckCircle2 aria-hidden="true" size={16} className="text-emerald-600" />
                    已备齐，可以直接上课
                    <span className="text-xs font-normal text-gray-400">{ready.length} 次</span>
                  </h2>
                  <LessonTable rows={ready} canPrep={canPrep} />
                </section>
              ) : null}

              {pending.length ? (
                <section>
                  <h2 className="mb-3 flex items-center gap-2 text-base">
                    <FileStack aria-hidden="true" size={16} className="text-gray-400" />
                    还没排定
                    <span className="text-xs font-normal text-gray-400">{pending.length} 次</span>
                  </h2>
                  <p className="mb-3 text-xs leading-relaxed text-gray-500">
                    这些课次还是草稿，或者没绑教学模式。草稿对老师和学生都不出现，绑好模式、改成「可上」之后就能备课。
                  </p>
                  <LessonTable rows={pending} canPrep={canPrep} />
                </section>
              ) : null}

              {!rows.length ? (
                <section className="soft-card p-6 text-sm text-gray-600">
                  这门课还没有课次。
                  <Link className="ml-1 text-indigo-700 hover:underline" href={`/courses/${activeCourse.id}`}>
                    去排课次
                  </Link>
                </section>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {!canPrep && mine.length ? (
        <p className="mt-4 text-xs text-amber-700">你的角色只能查看备课进度与材料册，不能发起生成。</p>
      ) : null}
    </main>
  )
}

/** 一门课的备课进度是否全部完成：课堂介质与学习介质各算各的，两个分母都不能漏 */
function notAllDone(stat: LessonPrepProgress): boolean {
  return stat.generated < stat.total || stat.studyGenerated < stat.studyTotal
}

function isAllDone(stat: LessonPrepProgress): boolean {
  return stat.total + stat.studyTotal > 0 && !notAllDone(stat)
}

/**
 * 课程切换条。
 *
 * 每张卡片带这门课的汇总而不是只写课程名：教师切课程是为了回答
 * 「这门课备到哪了」，让他切过去才看到进度，等于多一次往返。
 */
function CourseTabs({
  courses,
  activeId,
  progress,
  lessons,
}: {
  courses: CourseBrief[]
  activeId: string | null
  progress: LessonPrepProgress[]
  lessons: LessonBrief[]
}) {
  const statOf = new Map(progress.map((row) => [row.lessonId, row]))

  const summary = courses.map((course) => {
    const rows = lessons
      .filter((lesson) => lesson.courseId === course.id)
      .map((lesson) => statOf.get(lesson.id))
      .filter((row): row is LessonPrepProgress => Boolean(row))
    return {
      course,
      lessons: rows.length,
      classroom: rows.reduce((sum, row) => sum + row.total, 0),
      classroomDone: rows.reduce((sum, row) => sum + row.generated, 0),
      study: rows.reduce((sum, row) => sum + row.studyTotal, 0),
      studyDone: rows.reduce((sum, row) => sum + row.studyGenerated, 0),
      running: rows.some((row) => row.running),
    }
  })

  return (
    <nav aria-label="选择要备课的课程" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {summary.map(({ course, lessons: count, classroom, classroomDone, study, studyDone, running }) => {
        const active = course.id === activeId
        return (
          <Link
            key={course.id}
            href={`/prep?course=${course.id}`}
            aria-current={active ? 'page' : undefined}
            className={`soft-card block px-4 py-3 transition ${
              active ? 'ring-2 ring-indigo-600' : 'hover:ring-1 hover:ring-slate-200'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium text-slate-900">{course.name}</p>
              {course.term ? (
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                  {course.term}
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Layers aria-hidden="true" size={12} />
                {count} 次课
              </span>
              {classroom ? (
                <span className="font-mono">
                  课堂 {classroomDone}/{classroom}
                </span>
              ) : null}
              {study ? (
                <span className="font-mono">
                  学习 {studyDone}/{study}
                </span>
              ) : null}
              {running ? <span className="text-indigo-700">生成中</span> : null}
            </p>
          </Link>
        )
      })}
    </nav>
  )
}

/** 课次行：一行的主角是「第几次课」，两类介质的进度各占一格 */
function LessonTable({
  rows,
  canPrep,
}: {
  rows: { lesson: LessonBrief; stat: LessonPrepProgress | null }[]
  canPrep: boolean
}) {
  return (
    <div className="soft-card divide-y divide-slate-100">
      {rows.map(({ lesson, stat }) => {
        const total = stat?.total ?? 0
        const generated = stat?.generated ?? 0
        const studyTotal = stat?.studyTotal ?? 0
        const studyGenerated = stat?.studyGenerated ?? 0
        const done = total > 0 && generated === total && studyGenerated >= studyTotal
        const running = stat?.generating || stat?.studyGenerating
        return (
          <div key={lesson.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 font-mono text-xs text-slate-700">
              {lesson.seq ?? '—'}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-sm font-medium text-slate-900">{lesson.title}</p>
                {lesson.modeName ? (
                  <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-800">
                    {lesson.modeName}
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">没绑模式</span>
                )}
                {lesson.status !== 'ready' ? <span className="text-[11px] text-slate-400">草稿</span> : null}
              </div>

              {/* 两类介质各占一格：它们来源不同、分母不同、能不能备的判据也不同，
                  合成一个进度条会让教师以为「3/5」是同一批东西。 */}
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
                <ProgressCell
                  label="课堂介质"
                  generated={generated}
                  total={total}
                  emptyText="没有可提前备的"
                />
                <ProgressCell
                  label="学习介质"
                  generated={studyGenerated}
                  total={studyTotal}
                  emptyText="还没配清单"
                />
                {stat?.runtimeOnly ? (
                  <span className="text-[11px] text-slate-400">{stat.runtimeOnly} 份课堂上现场生成</span>
                ) : null}
                {stat?.failed || stat?.studyFailed ? (
                  <span className="text-[11px] text-amber-700">
                    {(stat.failed ?? 0) + (stat.studyFailed ?? 0)} 份没备上
                  </span>
                ) : null}
                {running ? <span className="text-[11px] text-indigo-700">正在生成</span> : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Link
                href={`/prep/${lesson.id}/design`}
                className="soft-btn soft-btn-secondary min-h-9 shrink-0 px-3 text-xs"
              >
                <BookOpen aria-hidden="true" size={13} />
                {lesson.hasDesign ? '教学设计' : '写教学设计'}
              </Link>
              <Link href={`/prep/${lesson.id}`} className="soft-btn soft-btn-secondary min-h-9 shrink-0 px-3 text-xs">
                {canPrep ? (done ? '看材料册' : total || studyTotal ? '去备课' : '看材料册') : '看材料册'}
                <ArrowRight aria-hidden="true" size={13} />
              </Link>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ProgressCell({
  label,
  generated,
  total,
  emptyText,
}: {
  label: string
  generated: number
  total: number
  emptyText: string
}) {
  if (!total) return <span className="text-[11px] text-slate-400">{label}：{emptyText}</span>
  const done = generated === total
  return (
    <span className="flex items-center gap-2">
      <span className="text-[11px] text-slate-500">{label}</span>
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
        <span
          className={`block h-full rounded-full ${done ? 'bg-emerald-500' : 'bg-indigo-600'}`}
          style={{ width: `${(generated / total) * 100}%` }}
        />
      </span>
      <span className="font-mono text-[11px] text-slate-500">
        {generated} / {total}
      </span>
    </span>
  )
}
