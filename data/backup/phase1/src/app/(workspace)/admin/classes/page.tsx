import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requirePermission } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { ClassesPanel } from './classes-panel'

export const dynamic = 'force-dynamic'

export default async function ClassesPage() {
  const auth = await requirePermission('class.read_all')
  const db = await getDb()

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
    .where(eq(schema.classes.tenant_id, auth.tenant.id))
    .orderBy(asc(schema.classes.created_at))

  // 课程列表：建班时必须选一门课程——「先有课程，才有班级」落在这个下拉框上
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

  const classes = classRows.map((row) => ({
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
  }))

  return (
    <main className="grid gap-6">
      <header>
        <h1 className="text-2xl">班级与名册</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          学生不需要账号：把班级码发给学生，他们输入班级码和学号姓名就能进入。
          名册决定谁能进来、成绩按谁出。班级码泄露时重置即可，旧码立即失效。
        </p>
      </header>
      <ClassesPanel
        classes={classes}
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
