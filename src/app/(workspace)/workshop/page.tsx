import Link from 'next/link'
import type { Metadata } from 'next'
import { ArrowRight, Sparkles, Wand2 } from 'lucide-react'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { listCourses, listLessons } from '@/core/course/service'
import { loadPrepProgress } from '@/core/medium/lesson-prep'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '介质工坊' }

/**
 * 教师介质工坊：入口页。
 *
 * 工坊不是一个「随便点点就出内容」的地方，它的产物必须落到某一次课上——
 * 所以这一页唯一的动作是「选一次课」，点进去就是那一册的容器（/prep/<课次>）。
 *
 * 为什么这次改掉：改之前这一页是一个手工表单（选资料 → 选介质 → 选风格 →
 * 选生成器 → 生成一份）。那份表单现在挪到了 /workshop/manual，它的用途也变了：
 * 它不是备课，而是造资产时「试跑一份」的调试工具。混在工坊主页上会让人以为
 * 备课就是一份一份点着生成——而真实的备课动作是「把这一册一次做出来」。
 *
 * 这里的每一行都带着「这次课备了几份、还差几份」，因为工坊要回答的
 * 仍然是那句话：现在该去生成哪一册。
 */
export default async function WorkshopPage() {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher', 'assistant')
  const canPrep = can(auth.role, 'medium.generate')

  const courses = await listCourses({
    tenantId: auth.tenant.id,
    ownerId: can(auth.role, 'course.read_all') ? null : auth.user.id,
  })
  const lessons = courses.length ? await listLessons({ tenantId: auth.tenant.id }) : []
  const visible = new Set(courses.map((course) => course.id))
  const mine = lessons.filter((lesson) => lesson.courseId && visible.has(lesson.courseId))
  const progress = await loadPrepProgress({ tenantId: auth.tenant.id, lessons: mine })
  const progressOf = new Map(progress.map((row) => [row.lessonId, row]))
  const nameOf = new Map(courses.map((course) => [course.id, course.name]))

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6">
        <p className="flex items-center gap-1.5 text-sm font-medium text-indigo-700">
          <Wand2 aria-hidden="true" size={15} />
          介质工坊
        </p>
        <h1 className="mt-2 text-2xl">一次课一册材料</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          每一份介质背后都有一个智能体在生成。选一次课进去，编队智能体会先决定这一册里每份负责讲什么，
          再交给各自的生成器写——你只需要确认和点一次按钮。
        </p>
      </header>

      {!mine.length ? (
        <div className="soft-card p-6 text-sm text-gray-600">
          <p>还没有可以备的课次。</p>
          <p className="mt-1 text-xs text-gray-500">
            工坊的产物挂在「课程的第几次课」上，所以先建课程、排课次。
          </p>
          <Link className="soft-btn soft-btn-primary mt-4 min-h-10 px-4" href="/courses">
            去建课程
            <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </div>
      ) : (
        <section className="soft-card divide-y divide-slate-100">
          {mine.map((lesson) => {
            const stat = progressOf.get(lesson.id)
            const total = stat?.total ?? 0
            const generated = stat?.generated ?? 0
            const done = total > 0 && generated === total
            return (
              <Link
                key={lesson.id}
                href={`/prep/${lesson.id}`}
                className="flex flex-wrap items-center gap-4 px-5 py-4 transition hover:bg-slate-50/60"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 font-mono text-xs text-slate-700">
                  {lesson.seq ?? '—'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium text-slate-900">{lesson.title}</span>
                    {lesson.modeName ? (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-800">{lesson.modeName}</span>
                    ) : null}
                    <span className="truncate text-xs text-slate-400">
                      {lesson.courseId ? nameOf.get(lesson.courseId) : ''}
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {total
                      ? `可提前备 ${generated} / ${total} 份${stat?.runtimeOnly ? ` · 现场生成 ${stat.runtimeOnly} 份` : ''}`
                      : '这一册没有可提前备的介质'}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${done ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                  {done ? '已备齐' : total ? '待生成' : '看材料册'}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-sm text-indigo-700">
                  {canPrep ? (done ? '重做' : '生成') : '查看'}
                  <ArrowRight aria-hidden="true" size={14} />
                </span>
              </Link>
            )
          })}
        </section>
      )}

      <p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-gray-400">
        <Sparkles aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
        <span>
          想单独试跑一份介质（不落到某次课上）？
          <Link className="mx-1 text-indigo-700 hover:underline" href="/workshop/manual">
            用调试表单
          </Link>
          。它造出来的是资产库里的样张，不进任何课堂。
        </span>
      </p>
    </main>
  )
}
