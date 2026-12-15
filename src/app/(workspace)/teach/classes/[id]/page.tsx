import Link from 'next/link'
import { notFound } from 'next/navigation'
import { and, asc, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { lessonsForClass } from '@/core/course/service'
import { ClassDetail } from '../class-detail'

export const dynamic = 'force-dynamic'

/**
 * 一个班的详情：这个班要上哪几次课、名册是谁、访客怎么认领。
 *
 * 「布置模式」那套已经删掉了。改之前班级自己挂一串模式（classes.assignments），
 * 于是「这个班在上什么」和「这门课讲到第几次」是两件事，谁也不管谁。
 * 现在班只挂一门课程，要上的就是那门课排好的那几次——
 * 这一页只负责把它们列出来，并给出「材料册」的入口。
 */
export default async function ClassDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher', 'assistant')
  const db = await getDb()

  const [klass] = await db
    .select({
      id: schema.classes.id,
      name: schema.classes.name,
      term: schema.classes.term,
      code: schema.classes.code,
      ownerId: schema.classes.owner_id,
      courseId: schema.classes.course_id,
      courseName: schema.courses.name,
    })
    .from(schema.classes)
    .leftJoin(schema.courses, eq(schema.courses.id, schema.classes.course_id))
    .where(and(eq(schema.classes.id, id), eq(schema.classes.tenant_id, auth.tenant.id)))
    .limit(1)
  if (!klass) notFound()

  // 教师只能看自己的班（学校管理员与课程负责人看全校）
  const seesAll = can(auth.role, 'audit.read')
  if (!seesAll && klass.ownerId !== auth.user.id) notFound()

  const students = await db
    .select({
      id: schema.enrollments.id,
      studentNo: schema.enrollments.student_no,
      studentName: schema.enrollments.student_name,
      status: schema.enrollments.status,
    })
    .from(schema.enrollments)
    .where(eq(schema.enrollments.class_id, id))
    .orderBy(asc(schema.enrollments.student_no))

  // 会话按「课次」数，不再按模式数：这个班在第 3 次课上开了几局，
  // 是教师真正要看的东西；压在模式上会把第 3 次和第 7 次的局混成一堆。
  const sessionRows = await db
    .select({
      topicId: schema.sessions.topic_id,
      studentId: schema.sessions.student_id,
      status: schema.sessions.status,
    })
    .from(schema.sessions)
    .where(eq(schema.sessions.class_id, id))

  const { lessons } = await lessonsForClass({ tenantId: auth.tenant.id, classId: id })
  const lessonRows = lessons.map((lesson) => {
    const own = sessionRows.filter((row) => row.topicId === lesson.id)
    return {
      id: lesson.id,
      seq: lesson.seq,
      title: lesson.title,
      modeName: lesson.modeName,
      status: lesson.status,
      sessions: own.length,
      completed: own.filter((row) => row.status === 'completed').length,
      live: own.some((row) => row.status !== 'completed'),
    }
  })

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link className="text-xs text-gray-400 hover:underline" href="/teach/classes">← 返回班级列表</Link>
          <h1 className="mt-1 text-2xl">{klass.name}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {[klass.courseName, klass.term].filter(Boolean).join(' · ')} · 班级码{' '}
            <code className="font-mono text-gray-800">{klass.code}</code>
          </p>
        </div>
        {/* 发码与上课在上课台：那里按课次发码，学生扫进来进的就是那一次课 */}
        <Link
          href="/class"
          className="rounded-xl bg-indigo-600 px-4 py-2 text-sm text-white transition hover:bg-indigo-700"
        >
          去上课台发码
        </Link>
      </header>

      <ClassDetail
        classId={klass.id}
        classCode={klass.code}
        courseId={klass.courseId}
        courseName={klass.courseName}
        lessons={lessonRows}
        students={students.map((student) => {
          // sessions.student_id 存的是学号（学生没有账号，只有班内学号）
          const own = sessionRows.filter((session) => session.studentId === student.studentNo)
          return {
            id: student.id,
            studentNo: student.studentNo,
            studentName: student.studentName,
            status: student.status,
            sessions: own.length,
            completed: own.filter((session) => session.status === 'completed').length,
          }
        })}
        canManage={can(auth.role, 'class.manage')}
      />
    </main>
  )
}
