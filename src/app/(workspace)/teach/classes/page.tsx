import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { ClassesPanel } from '../../admin/classes/classes-panel'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '我的班级' }

/**
 * 教师视角的班级与名册。
 *
 * 与 /admin/classes 是同一块面板、同一个写动作，区别只有两处：
 *   1. 收窄到「我带的班」（校管与课程负责人不受限）
 *   2. 不要求 class.read_all——教师有这个权限，但这一页本来就能进，
 *      真正该拦的是「能不能改别人的班」，那件事由面板内部的 canManage 管
 *
 * 为什么它还在 /teach 下面而不并进 /admin：/admin 的布局只放行校管与课程负责人，
 * 教师进去会被挡在门口。而建班、导名册是教师开学第一件要做的事。
 */
export default async function TeachClassesPage() {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  const db = await getDb()

  const seesAll = can(auth.role, 'audit.read')
  const classRows = await db
    .select({
      id: schema.classes.id,
      name: schema.classes.name,
      term: schema.classes.term,
      courseId: schema.classes.course_id,
      courseName: schema.courses.name,
      code: schema.classes.code,
      status: schema.classes.status,
      ownerId: schema.classes.owner_id,
      ownerName: schema.users.name,
    })
    .from(schema.classes)
    .leftJoin(schema.users, eq(schema.users.id, schema.classes.owner_id))
    .leftJoin(schema.courses, eq(schema.courses.id, schema.classes.course_id))
    .where(
      seesAll
        ? eq(schema.classes.tenant_id, auth.tenant.id)
        : and(eq(schema.classes.tenant_id, auth.tenant.id), eq(schema.classes.owner_id, auth.user.id)),
    )
    .orderBy(asc(schema.classes.created_at))

  // 建班必须选一门课程，所以课程下拉框在这里也是必需的
  const courseRows = await db
    .select({
      id: schema.courses.id,
      name: schema.courses.name,
      term: schema.courses.term,
      lessonCount: sql<number>`(select count(*)::int from ${schema.topics} t where t.course_id = ${schema.courses.id})`,
    })
    .from(schema.courses)
    .where(and(eq(schema.courses.tenant_id, auth.tenant.id), eq(schema.courses.status, 'active')))
    .orderBy(asc(schema.courses.name))

  const classIds = classRows.map((row) => row.id)
  const students = classIds.length
    ? await db
      .select({
        id: schema.enrollments.id,
        classId: schema.enrollments.class_id,
        studentNo: schema.enrollments.student_no,
        studentName: schema.enrollments.student_name,
        status: schema.enrollments.status,
      })
      .from(schema.enrollments)
      .where(inArray(schema.enrollments.class_id, classIds))
      .orderBy(asc(schema.enrollments.student_no))
    : []

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6">
        <h1 className="text-2xl">我的班级</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          班级码是学生的入场券，名册决定谁能进来、成绩按谁出。
          建班时要选一门课程——班上的就是那门课排好的那几次课。
          备课与发码在
          <Link href="/prep" className="mx-1 text-indigo-700 hover:underline">备课台</Link>
          与
          <Link href="/class" className="mx-1 text-indigo-700 hover:underline">上课台</Link>
          里做。
        </p>
      </header>
      <ClassesPanel
        classes={classRows.map((row) => ({
          id: row.id,
          name: row.name,
          term: row.term,
          courseName: row.courseName,
          code: row.code,
          status: row.status,
          ownerName: row.ownerName ?? '—',
          students: students
            .filter((student) => student.classId === row.id)
            .map((student) => ({
              id: student.id,
              studentNo: student.studentNo,
              studentName: student.studentName,
              status: student.status,
            })),
        }))}
        courses={courseRows.map((row) => ({
          id: row.id,
          name: row.name,
          term: row.term,
          lessonCount: Number(row.lessonCount ?? 0),
        }))}
        canManage={can(auth.role, 'class.manage')}
      />
    </main>
  )
}
