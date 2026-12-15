import Link from 'next/link'
import type { Metadata } from 'next'
import { ArrowRight, BookOpen, GraduationCap, Users } from 'lucide-react'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { listCourses } from '@/core/course/service'
import { NewCourseForm } from './new-course-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '课程与课次' }

/**
 * 课程：教学组织的一级实体。
 *
 * 这一页存在的理由是一句话：先有课程，才有班级。
 *
 * 改之前系统里没有「课程」，班级上只挂着一串「布置了哪些模式」。于是
 * 「这门课讲到第几次了」系统答不出来，备课只能备到「班 + 模式」，
 * 而同一个模式在第 3 次课和第 7 次课要的东西完全不同。
 *
 * 所以这一页只回答一个问题：这学期你开几门课，每门排了几次。点进去排课次，
 * 排好之后班级挂到课上、备课挂在课次上，后面的发码与成绩才有落点。
 */
export default async function CoursesPage() {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  const seesAll = can(auth.role, 'course.read_all')
  const courses = await listCourses({
    tenantId: auth.tenant.id,
    ownerId: seesAll ? null : auth.user.id,
  })

  const canCreate = can(auth.role, 'course.create')

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6">
        <h1 className="text-2xl">课程与课次</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          一门课程下面排 N 次课，每次课绑定一个教学模式。备课、发码、看成绩都挂在「第几次课」上——
          这样系统才答得出「这门课讲到第几次了」。
          班级挂在课程下：一个班上的就是这门课排好的那几次。
        </p>
      </header>

      {canCreate ? <NewCourseForm /> : null}

      <section className="mt-8">
        <h2 className="mb-3 text-base">
          这学期的课程
          <span className="ml-2 text-xs font-normal text-gray-400">{courses.length} 门</span>
        </h2>

        {courses.length ? (
          <div className="grid gap-4">
            {courses.map((course) => {
              const ready = course.readyCount
              const tone =
                course.lessonCount === 0
                  ? 'bg-amber-50 text-amber-800'
                  : ready < course.lessonCount
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'bg-emerald-50 text-emerald-800'
              return (
                <Link
                  key={course.id}
                  href={`/courses/${course.id}`}
                  className="soft-card soft-card-hover flex flex-wrap items-start justify-between gap-4 p-5"
                >
                  <div className="min-w-0">
                    <h3 className="flex flex-wrap items-center gap-2 text-base">
                      {course.name}
                      <span className={`rounded-full px-2 py-0.5 text-[11px] ${tone}`}>
                        {course.lessonCount === 0
                          ? '还没排课次'
                          : `已排 ${course.readyCount} / ${course.lessonCount} 次可上`}
                      </span>
                    </h3>
                    <p className="mt-1 text-xs text-gray-500">
                      {[course.term, course.description].filter(Boolean).join(' · ') || '未填学期与简介'}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-gray-500">
                      <span className="flex items-center gap-1">
                        <BookOpen aria-hidden="true" size={12} />
                        {course.lessonCount} 次课
                      </span>
                      <span className="flex items-center gap-1">
                        <Users aria-hidden="true" size={12} />
                        {course.classCount} 个班
                      </span>
                      <span className="flex items-center gap-1">
                        <GraduationCap aria-hidden="true" size={12} />
                        {course.ownerId === auth.user.id ? '我开的课' : '同事开的课'}
                      </span>
                    </div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1.5 text-sm text-indigo-700">
                    排课次与备课
                    <ArrowRight aria-hidden="true" size={15} />
                  </span>
                </Link>
              )
            })}
          </div>
        ) : (
          <div className="soft-card p-8 text-center text-sm text-gray-500">
            还没有课程。一门课要先建出来，再排它那几次课，然后才能建班、备课、上课。
          </div>
        )}
      </section>

      {!canCreate ? (
        <p className="mt-5 text-xs text-amber-700">你的角色只能查看课程，不能新建。</p>
      ) : null}
    </main>
  )
}
