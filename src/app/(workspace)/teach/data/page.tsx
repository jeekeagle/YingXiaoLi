import Link from 'next/link'
import type { Metadata } from 'next'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '班级数据' }

export default async function TeachDataPage() {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher', 'assistant')
  const db = await getDb()
  const seesAll = can(auth.role, 'audit.read')

  const classes = await db
    .select({
      id: schema.classes.id,
      name: schema.classes.name,
      code: schema.classes.code,
      ownerId: schema.classes.owner_id,
    })
    .from(schema.classes)
    .where(
      seesAll
        ? eq(schema.classes.tenant_id, auth.tenant.id)
        : and(eq(schema.classes.tenant_id, auth.tenant.id), eq(schema.classes.owner_id, auth.user.id)),
    )
    .orderBy(asc(schema.classes.created_at))

  const classIds = classes.map((item) => item.id)
  const students = classIds.length
    ? await db
      .select({
        classId: schema.enrollments.class_id,
        studentNo: schema.enrollments.student_no,
        studentName: schema.enrollments.student_name,
        status: schema.enrollments.status,
      })
      .from(schema.enrollments)
      .where(inArray(schema.enrollments.class_id, classIds))
      .orderBy(asc(schema.enrollments.student_no))
    : []

  const sessions = classIds.length
    ? await db
      .select({
        classId: schema.sessions.class_id,
        studentId: schema.sessions.student_id,
        status: schema.sessions.status,
      })
      .from(schema.sessions)
      .where(inArray(schema.sessions.class_id, classIds))
    : []

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6">
        <h1 className="text-2xl">班级数据</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          按班看每位学生的参与情况。成绩与复盘分数由确定性函数算出，不在这里临时生成——
          同一份决策重算必须同分。
        </p>
      </header>

      <div className="grid gap-6">
        {classes.map((klass) => {
          const roster = students.filter((student) => student.classId === klass.id && student.status === 'active')
          const own = sessions.filter((session) => session.classId === klass.id)
          // 扫码进来的临时身份也开了局，但他们不在名册上（没有学号可算）。
          // 不在这一行里点出来，教师会看到「名册 4 人 / 会话 6 局」而对不上账。
          const rosterNos = new Set(roster.map((student) => student.studentNo))
          const unclaimed = own.filter((session) => !rosterNos.has(session.studentId)).length
          return (
            <section key={klass.id} className="soft-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
                <h2 className="text-base">{klass.name}</h2>
                <div className="flex items-center gap-3 text-xs text-gray-500">
                  <span>名册 {roster.length} 人</span>
                  <span>
                    会话 {own.length} 局
                    {unclaimed ? (
                      <Link
                        className="ml-1 text-amber-700 hover:underline"
                        href={`/teach/classes/${klass.id}#guests`}
                      >
                        （{unclaimed} 局待认领）
                      </Link>
                    ) : null}
                  </span>
                  <Link className="text-indigo-700 hover:underline" href={`/teach/classes/${klass.id}`}>
                    班级详情
                  </Link>
                </div>
              </div>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs text-gray-500">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">学号</th>
                    <th className="px-5 py-2.5 font-medium">姓名</th>
                    <th className="px-5 py-2.5 font-medium">已开局</th>
                    <th className="px-5 py-2.5 font-medium">已完成</th>
                    <th className="px-5 py-2.5 font-medium">参与状态</th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((student) => {
                    const personal = own.filter((session) => session.studentId === student.studentNo)
                    const done = personal.filter((session) => session.status === 'completed').length
                    return (
                      <tr key={student.studentNo} className="border-t border-gray-100">
                        <td className="px-5 py-2.5 font-mono text-xs text-gray-600">{student.studentNo}</td>
                        <td className="px-5 py-2.5 text-gray-800">{student.studentName}</td>
                        <td className="px-5 py-2.5 text-gray-700">{personal.length}</td>
                        <td className="px-5 py-2.5 text-gray-700">{done}</td>
                        <td className="px-5 py-2.5 text-xs">
                          {personal.length === 0 ? (
                            <span className="text-gray-400">未参与</span>
                          ) : done > 0 ? (
                            <span className="soft-badge">已产出复盘</span>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">进行中</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {!roster.length ? (
                    <tr>
                      <td className="px-5 py-6 text-center text-xs text-gray-400" colSpan={5}>
                        这个班还没有名册。
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </section>
          )
        })}
        {!classes.length ? (
          <div className="soft-card p-8 text-center text-sm text-gray-500">
            还没有班级。先到<Link className="mx-1 text-indigo-700 hover:underline" href="/teach/classes">班级与名册</Link>建一个。
          </div>
        ) : null}
      </div>
    </main>
  )
}
