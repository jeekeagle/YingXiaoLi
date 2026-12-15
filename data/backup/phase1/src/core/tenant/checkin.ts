// ---------------------------------------------------------------------------
// 课堂签到：扫码免填入场
//
// 解决的是一个很具体的时间问题：60 个学生在手机上输学号再输姓名，
// 一个班要耗掉十分钟，而这十分钟本来该用来做第一个决策。
//
// 所以这里做成「先入场、后认领」：
//
//   教师开课 → 生成签到码（班级 + 模式）
//        ↓  学生扫码
//   系统发一条 guest 名册记录（学号形如 G-7F3K，姓名形如「访客 07」）
//        ↓  直接开一局该模式的实验
//   课后教师在名册里把 guest 并入真实学生 → 会话与成绩一起迁移
//
// 关键约束：
//   1. 签到码必须短到能口头念、能手输（老人机、投影看不清二维码时用得上）。
//   2. 签到码必须会过期。昨天的码今天还能进，等于班级码泄露。
//   3. guest 身份不能进正式成绩统计 —— 它是待认领的，不是学生。
//   4. 认领必须是「并入已有学生」或「就地转正」二选一，不能只是删掉，
//      否则学生做完的整局实验就丢了。
// ---------------------------------------------------------------------------

import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { randomBytes } from 'node:crypto'
import { getDb, schema } from '@/db/client'
import { newId } from '@/core/util/id'
import { visibleScope } from '@/core/tenant/scope'
import type { StudentIdentity } from '@/core/auth/student'

/** 签到码字母表：去掉 0/O/1/I/L 这些在投影和手输时容易混的字符 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export const CHECKIN_CODE_LENGTH = 6
/** 默认有效期：从发码起 4 小时，覆盖一节连堂课 */
export const DEFAULT_TTL_MS = 4 * 60 * 60 * 1000

/**
 * 能扫码直通的结算引擎。
 *
 * 扫码入场的价值在于「零输入」，而零输入只对「学生一进来就要做决策」的模式成立：
 * 定价与营销方案模式的全部输入就是几个数字，可以由模式自带的刻度兜住。
 * 案例评审要学生写一整份方案、理论研讨要学生先提一个问题——
 * 这两种模式没有输入就开不了局，扫码进来只会看到一个空表单，
 * 比让他们走班级码自己填更糟。所以它们不出现在发码列表里。
 */
export const SCANNABLE_ENGINES = new Set(['pricing', 'campaign'])

/** 这个模式能不能扫码直通（带可结算的世界，且引擎受支持） */
export function isScannableMode(row: { world?: unknown }): boolean {
  const engine = ((row.world ?? null) as { engine?: string } | null)?.engine ?? ''
  return SCANNABLE_ENGINES.has(engine)
}

export type CheckinStatus = 'open' | 'closed'

export interface CheckinRow {
  id: string
  tenantId: string
  classId: string
  /** 这张码绑的是哪一次课（topics.id）。发码时就定下来，学生扫进来进的是具体那一次 */
  topicId: string | null
  modeKey: string
  code: string
  title: string
  status: CheckinStatus
  createdBy: string | null
  expiresAt: Date | null
  closedAt: Date | null
  createdAt: Date
}

/** 签到码是否还在有效期（状态与时间两道门） */
export function isCheckinLive(row: {
  status: string
  expiresAt?: Date | string | null
}): boolean {
  if (row.status !== 'open') return false
  if (!row.expiresAt) return true
  return new Date(row.expiresAt).getTime() > Date.now()
}

function randomCode(length = CHECKIN_CODE_LENGTH): string {
  const bytes = randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length]
  return out
}

const toRow = (row: typeof schema.checkins.$inferSelect): CheckinRow => ({
  id: row.id,
  tenantId: row.tenant_id,
  classId: row.class_id,
  topicId: row.topic_id ?? null,
  modeKey: row.mode_key,
  code: row.code,
  title: row.title,
  status: row.status as CheckinStatus,
  createdBy: row.created_by ?? null,
  expiresAt: row.expires_at ?? null,
  closedAt: row.closed_at ?? null,
  createdAt: row.created_at,
})

// ---------------------------------------------------------------------------
// 教师侧：发码 / 关码 / 列表
// ---------------------------------------------------------------------------

/**
 * 为一次课发一张签到码。
 *
 * 码绑的是「第几次课」，不是「哪个模式」：同一个定价实验在第 3 次课和第 7 次课
 * 是两节不同的课，材料、目标、进度都不同。旧模型只能指到模式，于是
 * 「今天上第几次」这件事只能靠教师自己记——而学生扫进来拿到的材料，
 * 系统也只能按模式猜。
 *
 * 同班同课次重复发码时返回已存在的那张（仍有效的话），而不是叠一摞——
 * 教师连点两次「开始上课」不应该制造两个都有效的码。
 */
export async function openCheckin(input: {
  tenantId: string
  classId: string
  /** 这次课上的是哪一次课；由它决定模式与材料 */
  topicId: string
  title?: string
  createdBy?: string | null
  ttlMs?: number
}): Promise<CheckinRow> {
  const db = await getDb()

  const [klass] = await db
    .select()
    .from(schema.classes)
    .where(and(eq(schema.classes.id, input.classId), eq(schema.classes.tenant_id, input.tenantId)))
    .limit(1)
  if (!klass) throw new Error('班级不存在或不属于本校')
  if (klass.status !== 'open') throw new Error('这个班级已归档，不能再开课签到')

  // 这次课必须是「这个班那门课程里、已经排定」的课次。
  // 三条一起判：属于本校、属于这个班的课程、状态是 ready。
  // 少一条就会出现「A 班的教师给 B 班的课次发码」或「给还在草稿的课发码」。
  const [lesson] = await db
    .select({
      id: schema.topics.id,
      title: schema.topics.title,
      seq: schema.topics.seq,
      modeKey: schema.topics.mode_key,
      status: schema.topics.status,
      courseId: schema.topics.course_id,
    })
    .from(schema.topics)
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))
    .limit(1)
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (lesson.status !== 'ready') throw new Error('这次课还在排（草稿），先到课程页把它设为可上')
  if (!lesson.courseId || lesson.courseId !== klass.course_id) {
    throw new Error('这次课不属于这个班的课程')
  }
  if (!lesson.modeKey) throw new Error('这次课还没绑定教学模式')

  // 模式必须在本校可见范围内（平台内置 + 本校），且是能扫码直通的引擎。
  // 不加租户范围的话，A 校教师可以给 B 校自建的同名模式发码——
  // key 相同、tenant 不同，学生扫进来上的是别的学校那门课。
  const modeRows = await db
    .select({ key: schema.modes.key, name: schema.modes.name, world: schema.modes.world })
    .from(schema.modes)
    .where(
      and(
        eq(schema.modes.key, lesson.modeKey),
        eq(schema.modes.status, 'active'),
        visibleScope(schema.modes.tenant_id, input.tenantId),
      ),
    )
    .limit(2)
  const mode = modeRows.find((row) => isScannableMode(row))
  if (!mode) throw new Error('这个模式不能扫码直通（只支持定价实验与营销方案实验）')

  // 已有有效码：直接复用
  const existing = await db
    .select()
    .from(schema.checkins)
    .where(and(eq(schema.checkins.class_id, input.classId), eq(schema.checkins.topic_id, input.topicId)))
    .orderBy(desc(schema.checkins.created_at))
    .limit(5)
  const live = existing.find(isCheckinLive)
  if (live) return toRow(live)

  const ttl = input.ttlMs ?? DEFAULT_TTL_MS
  const expiresAt = new Date(Date.now() + ttl)

  // 撞码重试：6 位码在本班范围内撞上的概率极低，但唯一索引不该靠运气
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = randomCode()
    const inserted = await db
      .insert(schema.checkins)
      .values({
        id: newId(),
        tenant_id: input.tenantId,
        class_id: input.classId,
        topic_id: lesson.id,
        mode_key: lesson.modeKey,
        code,
        title:
          (input.title ?? '').trim() ||
          `${klass.name} · ${lesson.seq ? `第 ${lesson.seq} 次课 · ` : ''}${lesson.title || mode.name}`,
        status: 'open',
        created_by: input.createdBy ?? null,
        expires_at: expiresAt,
      })
      .onConflictDoNothing({ target: schema.checkins.code })
      .returning()
    if (inserted.length) return toRow(inserted[0])
  }
  throw new Error('签到码生成失败，请重试')
}

/** 下课关码：之后扫到不再放行，但已入场的 guest 身份不受影响 */
export async function closeCheckin(input: { tenantId: string; checkinId: string }): Promise<void> {
  const db = await getDb()
  await db
    .update(schema.checkins)
    .set({ status: 'closed', closed_at: new Date() })
    .where(and(eq(schema.checkins.id, input.checkinId), eq(schema.checkins.tenant_id, input.tenantId)))
}

export async function listCheckins(tenantId: string, classId: string): Promise<CheckinRow[]> {
  const db = await getDb()
  const rows = await db
    .select()
    .from(schema.checkins)
    .where(and(eq(schema.checkins.tenant_id, tenantId), eq(schema.checkins.class_id, classId)))
    .orderBy(desc(schema.checkins.created_at))
    .limit(20)
  return rows.map(toRow)
}

/** 按码查签到（学生扫码时用）。码统一大写去空格。 */
export async function findCheckinByCode(code: string): Promise<CheckinRow | null> {
  const normalized = code.trim().toUpperCase().replace(/\s+/g, '')
  if (!normalized) return null
  const db = await getDb()
  const [row] = await db
    .select()
    .from(schema.checkins)
    .where(eq(schema.checkins.code, normalized))
    .limit(1)
  return row ? toRow(row) : null
}

// ---------------------------------------------------------------------------
// 学生侧：扫码入场
// ---------------------------------------------------------------------------

export interface GuestPass {
  enrollmentId: string
  classId: string
  tenantId: string
  studentNo: string
  studentName: string
  modeKey: string
  /** 这次入场进的是哪一次课；学生开局时要把它带进会话 */
  topicId: string | null
  /** 本班 guest 的序号，界面上显示「访客 07」；正式学生复用时为 0 */
  guestIndex: number
  /**
   * 这次入场到底发的是什么身份。
   *
   *   guest   新发的临时身份，等教师认领
   *   member  扫码的人本来就在名册上，直接用真实学号——不再造一个访客
   *
   * 区分它是必要的：教师课后认领时只会看到 guest，
   * 而一个已经在册的学生如果被扫成访客，他的成绩就凭空多出一条待认领记录。
   */
  kind: 'guest' | 'member'
}

/** 从 `G-07-XXXX` / `访客 07` 里取回序号，复用身份时要显示原编号 */
function guestIndexOf(studentNo: string, studentName: string): number {
  const fromNo = /^G-(\d+)/.exec(studentNo)
  if (fromNo) return Number(fromNo[1])
  const fromName = /(\d+)\s*$/.exec(studentName)
  return fromName ? Number(fromName[1]) : 0
}

/**
 * 扫码入场。
 *
 * 三条分支，顺序不能换：
 *   1. 这个浏览器已经在这个班里有 guest 身份 → 复用（刷新页面、重扫都不该多一个人）
 *   2. 这个浏览器已经在名册上（active）→ 用真实身份，不造访客
 *   3. 都不是 → 发一条新的 guest 名册记录
 *
 * 第 1 条是课堂现实：学生会反复扫同一张码（扫错、刷新、手机锁屏后重开）。
 * 每次都发新身份的话，一节课下来名册里会多出几十条无人认领的记录，
 * 教师课后要认领的不是 60 条而是 200 条。
 *
 * 学号用 `G-` 前缀，与真实学号天然区分开——
 * 成绩导出时看到 G- 开头就知道这是待认领的，不是学生。
 */
export async function issueGuestPass(
  code: string,
  existing?: StudentIdentity | null,
): Promise<GuestPass> {
  const checkin = await findCheckinByCode(code)
  if (!checkin) throw new Error('签到码不存在，请向任课教师确认')
  if (!isCheckinLive(checkin)) throw new Error('这个签到码已失效（教师已下课或已过期）')

  const db = await getDb()

  const [klass] = await db
    .select({ id: schema.classes.id, tenant_id: schema.classes.tenant_id, status: schema.classes.status })
    .from(schema.classes)
    .where(eq(schema.classes.id, checkin.classId))
    .limit(1)
  if (!klass) throw new Error('班级不存在')
  if (klass.status !== 'open') throw new Error('这个班级已归档')

  // ── 分支 1 / 2：这个浏览器在本班已经有身份 ──
  if (existing?.enrollmentId && existing.classId === klass.id) {
    const [mine] = await db
      .select()
      .from(schema.enrollments)
      .where(and(eq(schema.enrollments.id, existing.enrollmentId), eq(schema.enrollments.class_id, klass.id)))
      .limit(1)

    if (mine?.status === 'guest') {
      return {
        enrollmentId: mine.id,
        classId: klass.id,
        tenantId: klass.tenant_id,
        studentNo: mine.student_no,
        studentName: mine.student_name,
        modeKey: checkin.modeKey,
        topicId: checkin.topicId,
        guestIndex: guestIndexOf(mine.student_no, mine.student_name),
        kind: 'guest',
      }
    }
    if (mine?.status === 'active') {
      return {
        enrollmentId: mine.id,
        classId: klass.id,
        tenantId: klass.tenant_id,
        studentNo: mine.student_no,
        studentName: mine.student_name,
        modeKey: checkin.modeKey,
        topicId: checkin.topicId,
        guestIndex: 0,
        kind: 'member',
      }
    }
    if (mine?.status === 'pending') {
      throw new Error('你的入班申请还在等教师批准，批准后就能进课堂。')
    }
    if (mine?.status === 'removed') {
      throw new Error('你已被移出这个班级的名册，请联系任课教师。')
    }
    // 查不到或状态对不上：当作没有身份，走下面新建分支
  }

  // ── 分支 3：发一条新的 guest ──
  //
  // 学号里带 4 位随机串：同一堂课两个班、或者重开签到，序号会重，
  // 唯一索引 (class_id, student_no) 不允许重号。
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const counted = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(schema.enrollments)
      .where(and(eq(schema.enrollments.class_id, klass.id), eq(schema.enrollments.status, 'guest')))
    const guestIndex = Number(counted[0]?.c ?? 0) + 1
    const studentNo = `G-${guestIndex.toString().padStart(2, '0')}-${randomCode(4)}`
    const studentName = `访客 ${guestIndex.toString().padStart(2, '0')}`

    const enrollmentId = newId()
    const inserted = await db
      .insert(schema.enrollments)
      .values({
        id: enrollmentId,
        tenant_id: klass.tenant_id,
        class_id: klass.id,
        student_no: studentNo,
        student_name: studentName,
        status: 'guest',
      })
      .onConflictDoNothing({ target: [schema.enrollments.class_id, schema.enrollments.student_no] })
      .returning({ id: schema.enrollments.id })
    if (!inserted.length) continue // 撞了唯一索引：换一组随机串重来

    return {
      enrollmentId,
      classId: klass.id,
      tenantId: klass.tenant_id,
      studentNo,
      studentName,
      modeKey: checkin.modeKey,
      topicId: checkin.topicId,
      guestIndex,
      kind: 'guest',
    }
  }
  throw new Error('临时身份发放失败，请再扫一次。')
}

// ---------------------------------------------------------------------------
// 教师侧：认领
// ---------------------------------------------------------------------------

/**
 * 认领 guest：把临时身份并入一个真实学生，或就地转正。
 *
 * 两种语义必须都支持，因为课堂上有两种真实情况：
 *   · merge  学生其实在名册上（只是没输学号）：把会话迁过去，guest 记录删掉
 *   · claim  学生不在名册上（旁听、转专业）：guest 就地变成正式学生，改名改学号
 */
export async function claimGuest(input: {
  tenantId: string
  classId: string
  guestEnrollmentId: string
  /** merge 时必填：并入哪一条真实名册 */
  targetEnrollmentId?: string
  /** claim 时必填：就地转正后的学号与姓名 */
  studentNo?: string
  studentName?: string
}): Promise<{ movedSessions: number; targetEnrollmentId: string }> {
  const db = await getDb()

  const [guest] = await db
    .select()
    .from(schema.enrollments)
    .where(
      and(
        eq(schema.enrollments.id, input.guestEnrollmentId),
        eq(schema.enrollments.class_id, input.classId),
        eq(schema.enrollments.tenant_id, input.tenantId),
      ),
    )
    .limit(1)
  if (!guest) throw new Error('找不到这条临时身份')
  if (guest.status !== 'guest') throw new Error('这条记录已经不是临时身份了')

  // ── merge：并入已有学生 ──
  if (input.targetEnrollmentId) {
    if (input.targetEnrollmentId === guest.id) throw new Error('不能并入自己')
    const [target] = await db
      .select()
      .from(schema.enrollments)
      .where(
        and(
          eq(schema.enrollments.id, input.targetEnrollmentId),
          eq(schema.enrollments.class_id, input.classId),
          eq(schema.enrollments.tenant_id, input.tenantId),
        ),
      )
      .limit(1)
    if (!target) throw new Error('目标名册记录不存在')
    if (target.status === 'removed') throw new Error('目标学生已被移出名册，不能并入')

    const moved = await db
      .update(schema.sessions)
      .set({
        enrollment_id: target.id,
        student_id: target.student_no,
        student_name: target.student_name,
      })
      .where(eq(schema.sessions.enrollment_id, guest.id))
      .returning({ id: schema.sessions.id })

    // 名册记录本身要留着：它是「谁认领的、什么时候」的凭据，
    // 直接删掉的话，审计里就查不到这段历史。置为 removed 而不是物理删除。
    await db.update(schema.enrollments).set({ status: 'removed' }).where(eq(schema.enrollments.id, guest.id))

    return { movedSessions: moved.length, targetEnrollmentId: target.id }
  }

  // ── claim：就地转正 ──
  const studentNo = (input.studentNo ?? '').trim().slice(0, 64)
  const studentName = (input.studentName ?? '').trim().slice(0, 64)
  if (!studentNo || !studentName) throw new Error('就地转正需要填写学号与姓名')
  if (studentNo.length < 3) throw new Error('学号看起来太短了')

  // 学号撞了真实学生：这不是错误，而是应该走 merge —— 但这里不自动改主意，
  // 直接报错让教师选，悄悄合并会让成绩归错人。
  const [conflict] = await db
    .select()
    .from(schema.enrollments)
    .where(and(eq(schema.enrollments.class_id, input.classId), eq(schema.enrollments.student_no, studentNo)))
    .limit(1)
  if (conflict && conflict.id !== guest.id) {
    throw new Error(`学号 ${studentNo} 已在名册上（${conflict.student_name}）。请改用「并入已有学生」，否则成绩会归错人。`)
  }

  await db
    .update(schema.enrollments)
    .set({ student_no: studentNo, student_name: studentName, status: 'active' })
    .where(eq(schema.enrollments.id, guest.id))

  await db
    .update(schema.sessions)
    .set({ student_id: studentNo, student_name: studentName })
    .where(eq(schema.sessions.enrollment_id, guest.id))

  return { movedSessions: 0, targetEnrollmentId: guest.id }
}

/** 本班待认领的临时身份（含各自开了几局） */
export async function listGuests(
  tenantId: string,
  classId: string,
): Promise<{ id: string; studentNo: string; studentName: string; sessions: number; joinedAt: Date }[]> {
  const db = await getDb()
  const rows = await db
    .select({
      id: schema.enrollments.id,
      studentNo: schema.enrollments.student_no,
      studentName: schema.enrollments.student_name,
      joinedAt: schema.enrollments.joined_at,
    })
    .from(schema.enrollments)
    .where(
      and(
        eq(schema.enrollments.tenant_id, tenantId),
        eq(schema.enrollments.class_id, classId),
        eq(schema.enrollments.status, 'guest'),
      ),
    )
    .orderBy(desc(schema.enrollments.joined_at))

  if (!rows.length) return []

  const ids = rows.map((row) => row.id)
  const counts = await db
    .select({ enrollmentId: schema.sessions.enrollment_id, c: sql<number>`count(*)::int` })
    .from(schema.sessions)
    .where(inArray(schema.sessions.enrollment_id, ids))
  const map = new Map(counts.map((row) => [row.enrollmentId, Number(row.c)]))

  return rows.map((row) => ({
    id: row.id,
    studentNo: row.studentNo,
    studentName: row.studentName,
    sessions: map.get(row.id) ?? 0,
    joinedAt: row.joinedAt,
  }))
}
