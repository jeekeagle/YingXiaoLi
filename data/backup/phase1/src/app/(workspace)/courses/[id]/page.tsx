import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { and, asc, eq } from 'drizzle-orm'
import { ArrowRight, Users } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { visibleScope } from '@/core/tenant/scope'
import { loadCourse } from '@/core/course/service'
import { loadPrepProgress } from '@/core/medium/lesson-prep'
import { LessonsPanel } from './lessons-panel'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '课程与课次' }

/**
 * 一门课的课次编排页。
 *
 * 这一页要回答的是「这门课讲到哪了、还差几次」：
 * 每一行是一次课，带着它绑的模式与备课进度。排完课次，下一步就是备课。
 *
 * 为什么把「备课进度」放进课程页，而不是只留在备课台：
 *   教师排课次时的顺序是「第 1 次…第 8 次」，备课的缺口也是按这个顺序出现的。
 *   分到另一张表里看，就得在两处之间来回对「第 5 次到底备了没有」。
 */
export default async function CourseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  const db = await getDb()

  const data = await loadCourse({ tenantId: auth.tenant.id, courseId: id })
  if (!data) notFound()

  // 教师看全校的课（平行班共用课次），但只能改自己开的课
  const seesAll = can(auth.role, 'course.read_all')
  if (!seesAll && data.course.ownerId !== auth.user.id) notFound()

  const modeRows = await db
    .select({
      key: schema.modes.key,
      name: schema.modes.name,
      stages: schema.modes.stages,
      world: schema.modes.world,
    })
    .from(schema.modes)
    .where(and(eq(schema.modes.status, 'active'), visibleScope(schema.modes.tenant_id, auth.tenant.id)))
    .orderBy(asc(schema.modes.name))

  const modes = modeRows
    .map((row) => {
      const stages = ((row.stages ?? []) as { media?: string[] }[]).filter(Boolean)
      return {
        key: row.key,
        name: row.name,
        hasWorld: Boolean(row.world),
        stageCount: stages.length,
        mediumCount: stages.reduce((total, stage) => total + (stage.media ?? []).length, 0),
      }
    })
    // 一幕都没排的模式绑上去也是空课，不给它出现在下拉里
    .filter((mode) => mode.stageCount > 0)

  const progress = await loadPrepProgress({ tenantId: auth.tenant.id, lessons: data.lessons })
  const progressOf = new Map(progress.map((row) => [row.lessonId, row]))

  // 能不能改课次：有 course.manage，并且（是自己的课 或 不是普通教师）。
  // 光有权限不够——教师不该能在同事的课上排课次；校管与课程负责人可以。
  const canEdit = can(auth.role, 'course.manage')
    && (data.course.ownerId === auth.user.id || auth.role !== 'teacher')
  const sorted = [...data.lessons].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))

  // 备课口径统一从 loadPrepProgress 来：分母是可备判据现算的，
  // 页面上任何地方再算一遍都会出现两个分母。
  const lessonViews = sorted.map((lesson) => {
    const stat = progressOf.get(lesson.id)
    return {
      id: lesson.id,
      seq: lesson.seq,
      title: lesson.title,
      summary: lesson.summary,
      modeKey: lesson.modeKey,
      modeName: lesson.modeName,
      status: lesson.status,
      total: stat?.total ?? 0,
      generated: stat?.generated ?? 0,
      studyTotal: stat?.studyTotal ?? 0,
      studyGenerated: stat?.studyGenerated ?? 0,
      runtimeOnly: stat?.runtimeOnly ?? 0,
      running: stat?.running ?? false,
      // 课次内容三列：生成器读的就是它们。没有它们，编辑表单就只能改标题，
      // 而「改了标题，备出来的材料还是老样子」是教师最难查的一类问题。
      coreContent: lesson.coreContent,
      theoryRefs: lesson.theoryRefs,
      caseRefs: lesson.caseRefs,
    }
  })

  const totalPreparable = lessonViews.reduce((total, lesson) => total + lesson.total, 0)
  const totalGenerated = lessonViews.reduce((total, lesson) => total + lesson.generated, 0)
  const totalStudy = lessonViews.reduce((total, lesson) => total + lesson.studyTotal, 0)
  const totalStudyDone = lessonViews.reduce((total, lesson) => total + lesson.studyGenerated, 0)

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6">
        <Link className="text-xs text-gray-400 hover:underline" href="/courses">
          ← 返回课程
        </Link>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl">{data.course.name}</h1>
            <p className="mt-1 text-sm text-gray-500">
              {[data.course.term, data.course.description].filter(Boolean).join(' · ') || '未填学期与简介'}
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-4 text-xs text-gray-500">
              <span>{data.lessons.length} 次课（可上 {data.course.readyCount} 次）</span>
              <span className="flex items-center gap-1">
                <Users aria-hidden="true" size={12} />
                {data.course.classCount} 个班在修
              </span>
              <span>
                课堂介质 {totalGenerated}/{totalPreparable} 份
              </span>
              {totalStudy ? (
                <span>
                  学习介质 {totalStudyDone}/{totalStudy} 份
                </span>
              ) : null}
            </p>
          </div>
          <Link className="soft-btn soft-btn-secondary min-h-10 shrink-0 px-4 text-sm" href="/prep">
            去备课台
            <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </div>
      </header>

      {canEdit ? (
        <LessonsPanel courseId={data.course.id} lessons={lessonViews} modes={modes} />
      ) : (
        <div className="soft-card p-6 text-sm text-gray-600">
          <p>你的角色只能查看这门课的编排，不能改课次。</p>
          <ul className="mt-3 grid gap-2">
            {lessonViews.map((lesson) => (
              <li key={lesson.id} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-gray-400">{lesson.seq ?? '—'}</span>
                <span className="text-sm">{lesson.title}</span>
                <span className="text-xs text-gray-500">{lesson.modeName ?? '未绑定模式'}</span>
                <Link className="text-xs text-indigo-700 hover:underline" href={`/prep/${lesson.id}`}>
                  材料册
                </Link>
              </li>
            ))}
            {!lessonViews.length ? <li className="text-gray-500">这门课还没有课次。</li> : null}
          </ul>
        </div>
      )}

      <section className="mt-8 soft-card p-5">
        <h2 className="text-base">这门课怎么用</h2>
        <ol className="mt-2 grid gap-1.5 text-sm leading-relaxed text-gray-600">
          <li>1. 在这里排好 N 次课，每次绑一个教学模式（阶段与介质清单由模式声明）。</li>
          <li>2. 到班级页把班挂到这门课上——班级上的是同一串课次。</li>
          <li>3. 每次课点「去备课」，一键成套生成这次课的介质；课堂上学生直接读成品。</li>
          <li>4. 上课台按课次发码：学生扫进来进的就是这次课，材料、进度、成绩都对得上。</li>
        </ol>
      </section>
    </main>
  )
}
