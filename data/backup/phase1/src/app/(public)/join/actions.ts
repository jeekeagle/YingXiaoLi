'use server'

// ---------------------------------------------------------------------------
// 学生入场：班级码 → 名册 → 进入
//
// 为什么分两步：
//   第一步只验班级码，第二步才验学号姓名。合并成一步的话，
//   学生输错一个字符就要把两个字段都重填，课堂上很挫败。
//
// 名册外的人怎么办：
//   不直接拒绝，而是建一条 pending 名册记录，等教师批准。
//   直接拒绝会让「转专业补选」「临时旁听」这些真实情况全部卡死在第一节课。
// ---------------------------------------------------------------------------

import { redirect } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { rememberStudent } from '@/core/auth/student'
import { logAdminAction } from '@/core/auth/audit'
import { newId } from '@/core/util/id'

export interface JoinState {
  error?: string
  notice?: string
  code?: string
}

const normalizeCode = (value: FormDataEntryValue | null) =>
  typeof value === 'string' ? value.trim().toUpperCase().replace(/\s+/g, '') : ''

export async function joinClass(_prev: JoinState, formData: FormData): Promise<JoinState> {
  const intent = String(formData.get('intent') ?? '')

  // ── 第一步：验证班级码 ──
  if (intent === 'code') {
    const code = normalizeCode(formData.get('code'))
    if (!code) return { error: '请输入班级码' }

    const db = await getDb()
    const [row] = await db
      .select({ id: schema.classes.id, name: schema.classes.name, status: schema.classes.status })
      .from(schema.classes)
      .where(eq(schema.classes.code, code))
      .limit(1)

    if (!row) return { error: '没有找到这个班级码，请向任课教师确认' }
    if (row.status !== 'open') return { error: '这个班级已归档，暂不能进入' }

    redirect(`/join?code=${encodeURIComponent(code)}`)
  }

  // ── 第二步：核对名册 ──
  const code = normalizeCode(formData.get('code'))
  const studentNo = String(formData.get('studentNo') ?? '').trim().slice(0, 64)
  const studentName = String(formData.get('studentName') ?? '').trim().slice(0, 64)

  if (!code || !studentNo || !studentName) return { error: '请填写学号与姓名', code }
  if (studentNo.length < 3) return { error: '学号看起来太短了，请再确认', code }

  const db = await getDb()
  const [klass] = await db
    .select()
    .from(schema.classes)
    .where(eq(schema.classes.code, code))
    .limit(1)
  if (!klass) return { error: '班级码已失效，请重新输入' }
  if (klass.status !== 'open') return { error: '这个班级已归档，暂不能进入' }

  const [enrollment] = await db
    .select()
    .from(schema.enrollments)
    .where(and(eq(schema.enrollments.class_id, klass.id), eq(schema.enrollments.student_no, studentNo)))
    .limit(1)

  if (enrollment?.status === 'removed') {
    return { error: '你已被移出这个班级的名册，请联系任课教师', code }
  }
  if (enrollment?.status === 'pending') {
    return { notice: '你的入班申请已提交，等待教师批准后即可开始。', code }
  }

  if (!enrollment) {
    // 名册外：建一条待批准记录。学号已存在时上面已命中，这里是真正的新人。
    await db.insert(schema.enrollments).values({
      id: newId(), tenant_id: klass.tenant_id, class_id: klass.id,
      student_no: studentNo, student_name: studentName, status: 'pending',
    }).onConflictDoNothing({ target: [schema.enrollments.class_id, schema.enrollments.student_no] })

    await logAdminAction({
      tenantId: klass.tenant_id,
      action: 'class.roster_request',
      targetType: 'class',
      targetId: klass.id,
      detail: { studentNo, studentName },
    })

    return { notice: '你不在现有名册中，入班申请已提交。教师批准后即可开始。', code }
  }

  await rememberStudent({
    enrollmentId: enrollment.id,
    classId: klass.id,
    tenantId: klass.tenant_id,
    studentNo: enrollment.student_no,
    // 以名册上的姓名为准：学生自己填的可能是昵称，成绩单要对得上
    studentName: enrollment.student_name,
  })

  redirect('/app')
}
