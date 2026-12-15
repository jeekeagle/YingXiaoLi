'use server'

// ---------------------------------------------------------------------------
// 班级与名册
//
// 班级码是学生的入场券：学生不建账号，凭「班级码 + 学号 + 姓名」进入。
// 名册决定「谁能进来」：不在名册的学生要么被拒绝，要么进入待批准状态。
// ---------------------------------------------------------------------------

import { revalidatePath } from 'next/cache'
import { randomInt } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requirePermission } from '@/core/auth/context'
import { logAdminAction } from '@/core/auth/audit'
import { claimGuest } from '@/core/tenant/checkin'
import { newId } from '@/core/util/id'

export interface ClassState {
  error?: string
  ok?: string
}

/** 去掉了 0/O、1/I/L 等易混字符：这几个字符在课堂投影上会念错，学生输不进去 */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

function newClassCode(): string {
  let code = ''
  for (let index = 0; index < 7; index += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return code
}

export async function createClass(_prev: ClassState, formData: FormData): Promise<ClassState> {
  const auth = await requirePermission('class.create')
  const name = String(formData.get('name') ?? '').trim()
  const courseId = String(formData.get('courseId') ?? '').trim()
  const term = String(formData.get('term') ?? '').trim()

  if (!name) return { error: '请填写班级名称' }
  if (!courseId) return { error: '请选这门班上哪门课：班级上的就是那门课排好的几次课' }

  const db = await getDb()
  // 课程必须属于本校且没归档：挂一个别的学校的课程 id，
  // 这个班会永远看不到课次，而界面上一切正常。
  const [course] = await db
    .select({ id: schema.courses.id, name: schema.courses.name, term: schema.courses.term })
    .from(schema.courses)
    .where(
      and(
        eq(schema.courses.id, courseId),
        eq(schema.courses.tenant_id, auth.tenant.id),
        eq(schema.courses.status, 'active'),
      ),
    )
    .limit(1)
  if (!course) return { error: '找不到这门课程，或它已归档' }
  const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, auth.tenant.id)).limit(1)
  const quota = (tenant?.quota ?? {}) as { maxClasses?: number }
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.classes)
    .where(eq(schema.classes.tenant_id, auth.tenant.id))
  if (quota.maxClasses && Number(count) >= quota.maxClasses) {
    return { error: `已达本校班级上限（${quota.maxClasses} 个）。请联系平台运营方调整配额。` }
  }

  // 班级码必须唯一：撞了就重生成，最多试 5 次
  let code = newClassCode()
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [clash] = await db.select({ id: schema.classes.id }).from(schema.classes)
      .where(eq(schema.classes.code, code)).limit(1)
    if (!clash) break
    code = newClassCode()
  }

  const id = newId()
  await db.insert(schema.classes).values({
    id,
    tenant_id: auth.tenant.id,
    name,
    course_id: course.id,
    // 学期没填就跟着课程走：同一个班一学期一份，填重复了反而对不上成绩导出
    term: term || course.term || null,
    code,
    owner_id: auth.user.id,
    status: 'open',
  })

  await logAdminAction({
    tenantId: auth.tenant.id,
    userId: auth.user.id,
    actorName: auth.user.name,
    action: 'class.create',
    targetType: 'class',
    targetId: id,
    detail: { name, courseId: course.id, courseName: course.name, code },
  })

  revalidatePath('/admin/classes')
  revalidatePath('/teach/classes')
  return { ok: `已建班：${name}（${course.name}），班级码 ${code}` }
}

export async function resetClassCode(_prev: ClassState, formData: FormData): Promise<ClassState> {
  const auth = await requirePermission('class.manage')
  const classId = String(formData.get('classId') ?? '')
  if (!classId) return { error: '参数不完整' }

  const db = await getDb()
  const [row] = await db.select().from(schema.classes)
    .where(and(eq(schema.classes.id, classId), eq(schema.classes.tenant_id, auth.tenant.id))).limit(1)
  if (!row) return { error: '找不到这个班级' }

  const code = newClassCode()
  await db.update(schema.classes).set({ code, updated_at: new Date() }).where(eq(schema.classes.id, classId))

  await logAdminAction({
    tenantId: auth.tenant.id, userId: auth.user.id, actorName: auth.user.name,
    action: 'class.code_reset', targetType: 'class', targetId: classId,
    detail: { before: row.code, after: code },
  })

  revalidatePath('/admin/classes')
  return { ok: `班级码已重置为 ${code}（旧码立即失效）` }
}

/**
 * 批量导入名册。
 * 每行一条，支持「学号 姓名」「学号,姓名」「学号<TAB>姓名」。
 * 已存在的学号跳过（不覆盖姓名），这样教师改过一次名字后重复导入不会被打回。
 */
export async function importRoster(_prev: ClassState, formData: FormData): Promise<ClassState> {
  const auth = await requirePermission('class.manage')
  const classId = String(formData.get('classId') ?? '')
  const raw = String(formData.get('roster') ?? '')
  if (!classId) return { error: '参数不完整' }
  if (!raw.trim()) return { error: '名册为空' }

  const db = await getDb()
  const [row] = await db.select().from(schema.classes)
    .where(and(eq(schema.classes.id, classId), eq(schema.classes.tenant_id, auth.tenant.id))).limit(1)
  if (!row) return { error: '找不到这个班级' }

  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const parsed: { studentNo: string; name: string }[] = []
  const bad: string[] = []

  for (const line of lines) {
    const parts = line.split(/[\t,，]|\s{2,}|\s/).map((part) => part.trim()).filter(Boolean)
    if (parts.length < 2) {
      bad.push(line)
      continue
    }
    parsed.push({ studentNo: parts[0].slice(0, 64), name: parts.slice(1).join(' ').slice(0, 64) })
  }

  if (!parsed.length) return { error: '没有解析出有效行。每行格式：学号 姓名' }

  let added = 0
  for (const student of parsed) {
    // 用 returning 判断是否真的插入：onConflictDoNothing 时不返回行
    const inserted = await db.insert(schema.enrollments).values({
      id: newId(), tenant_id: auth.tenant.id, class_id: classId,
      student_no: student.studentNo, student_name: student.name, status: 'active',
    }).onConflictDoNothing({ target: [schema.enrollments.class_id, schema.enrollments.student_no] })
      .returning({ id: schema.enrollments.id })
    if (inserted.length) added += 1
  }

  await logAdminAction({
    tenantId: auth.tenant.id, userId: auth.user.id, actorName: auth.user.name,
    action: 'class.roster_import', targetType: 'class', targetId: classId,
    detail: { lines: lines.length, added, skipped: parsed.length - added, bad: bad.length },
  })

  revalidatePath('/admin/classes')
  const skipped = parsed.length - added
  return {
    ok: `导入完成：新增 ${added} 人${skipped ? `，跳过已存在 ${skipped} 人` : ''}` +
      (bad.length ? `；${bad.length} 行无法解析（已忽略）` : ''),
  }
}

export async function removeEnrollment(_prev: ClassState, formData: FormData): Promise<ClassState> {
  const auth = await requirePermission('class.manage')
  const enrollmentId = String(formData.get('enrollmentId') ?? '')
  if (!enrollmentId) return { error: '参数不完整' }

  const db = await getDb()
  const [row] = await db.select().from(schema.enrollments)
    .where(and(eq(schema.enrollments.id, enrollmentId), eq(schema.enrollments.tenant_id, auth.tenant.id))).limit(1)
  if (!row) return { error: '找不到这条名册记录' }

  await db.update(schema.enrollments).set({ status: 'removed' })
    .where(eq(schema.enrollments.id, enrollmentId))

  await logAdminAction({
    tenantId: auth.tenant.id, userId: auth.user.id, actorName: auth.user.name,
    action: 'class.roster_remove', targetType: 'enrollment', targetId: enrollmentId,
    detail: { studentNo: row.student_no, name: row.student_name },
  })

  revalidatePath('/admin/classes')
  return { ok: `已移出：${row.student_name}` }
}

/** 批准/拒绝名册外的入班申请 */
export async function decideEnrollment(_prev: ClassState, formData: FormData): Promise<ClassState> {
  const auth = await requirePermission('class.manage')
  const enrollmentId = String(formData.get('enrollmentId') ?? '')
  const decision = String(formData.get('decision') ?? '')
  if (!enrollmentId || !['active', 'removed'].includes(decision)) return { error: '参数不完整' }

  const db = await getDb()
  const [row] = await db.select().from(schema.enrollments)
    .where(and(eq(schema.enrollments.id, enrollmentId), eq(schema.enrollments.tenant_id, auth.tenant.id))).limit(1)
  if (!row) return { error: '找不到这条申请' }

  await db.update(schema.enrollments).set({ status: decision })
    .where(eq(schema.enrollments.id, enrollmentId))

  await logAdminAction({
    tenantId: auth.tenant.id, userId: auth.user.id, actorName: auth.user.name,
    action: decision === 'active' ? 'class.roster_approve' : 'class.roster_reject',
    targetType: 'enrollment', targetId: enrollmentId,
    detail: { studentNo: row.student_no, name: row.student_name },
  })

  revalidatePath('/admin/classes')
  revalidatePath('/teach/classes')
  return { ok: decision === 'active' ? `已批准 ${row.student_name}` : `已拒绝 ${row.student_name}` }
}

/**
 * 认领扫码进来的临时身份。
 *
 * 扫码入场为了「零输入」，先发了一个 G-xx 的临时身份。课后必须有人把它
 * 变回真实学生，否则这个班永远不知道自己有几个人、成绩也算不到人头上。
 *
 * 两种认领方式都是必要的，因为课堂上有两种真实情况：
 *   并入  学生本来在名册上，只是没输学号 —— 把会话迁过去
 *   转正  学生不在名册上（旁听、转专业）—— 就地变成正式学生
 *
 * 只给「删掉」一个选项是不行的：删了，学生做的那一整局实验就没了。
 */
export async function claimGuestRow(_prev: ClassState, formData: FormData): Promise<ClassState> {
  const auth = await requirePermission('class.manage')
  const classId = String(formData.get('classId') ?? '')
  const guestEnrollmentId = String(formData.get('guestEnrollmentId') ?? '')
  const targetEnrollmentId = String(formData.get('targetEnrollmentId') ?? '').trim()
  const studentNo = String(formData.get('studentNo') ?? '').trim()
  const studentName = String(formData.get('studentName') ?? '').trim()
  if (!classId || !guestEnrollmentId) return { error: '参数不完整' }

  try {
    const result = await claimGuest({
      tenantId: auth.tenant.id,
      classId,
      guestEnrollmentId,
      targetEnrollmentId: targetEnrollmentId || undefined,
      studentNo: studentNo || undefined,
      studentName: studentName || undefined,
    })

    await logAdminAction({
      tenantId: auth.tenant.id, userId: auth.user.id, actorName: auth.user.name,
      action: targetEnrollmentId ? 'class.guest_merge' : 'class.guest_claim',
      targetType: 'enrollment', targetId: guestEnrollmentId,
      detail: { targetEnrollmentId: result.targetEnrollmentId, movedSessions: result.movedSessions },
    })

    revalidatePath(`/teach/classes/${classId}`)
    revalidatePath('/admin/classes')
    return {
      ok: targetEnrollmentId
        ? `已并入 ${studentNo || '已有学生'}，迁移 ${result.movedSessions} 局实验`
        : `已转正：${studentName}（${studentNo}）`,
    }
  } catch (error) {
    // claimGuest 的错误信息是给人看的（学号撞了会说「请改用并入」），原样透出
    return { error: error instanceof Error ? error.message : '认领失败' }
  }
}
