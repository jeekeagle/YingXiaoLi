'use server'

// ---------------------------------------------------------------------------
// 学生扫码入场
//
// 这一屏的目标是「零输入」：学生扫完码，不填学号、不填姓名、不注册，
// 直接进到这门课的第一幕。所有需要他填的东西都推到课后教师认领那一步。
//
// 为什么这一步值得单独写一个 action：
//   如果让他自己填学号，一个班 60 人就是 60 次手输，课堂上要耗十分钟，
//   而且一定有人填错学号——错的那个人的成绩会记到别人名下，课后才发现。
//   先发一个临时身份，让「进入课堂」这件事当场完成，
//   把「你是谁」这个问题留给课后，是唯一能让一节课准时开始的顺序。
// ---------------------------------------------------------------------------

import { redirect } from 'next/navigation'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { issueGuestPass } from '@/core/tenant/checkin'
import { visibleScope } from '@/core/tenant/scope'
import { currentStudent, rememberStudent } from '@/core/auth/student'
import { createSession } from '@/core/experiment/session-service'
import { DEFAULT_SCENARIO } from '@/core/experiment/scenario'

export type EnterState = { error?: string }

/**
 * 这个人在这门课里有没有一局还没做完。
 *
 * 必须有这一步：学生锁屏、切后台、手滑退回，重扫一次码是很常见的。
 * 每次重扫都开一局的话，他的成绩页里会有一堆做到一半的实验，
 * 教师看数据时分不清哪一局是他真正交的。
 */
async function findUnfinishedSession(enrollmentId: string, modeKey: string, tenantId: string) {
  const db = await getDb()
  const modeRows = await db
    .select({ id: schema.modes.id })
    .from(schema.modes)
    .where(
      and(
        eq(schema.modes.key, modeKey),
        eq(schema.modes.status, 'active'),
        visibleScope(schema.modes.tenant_id, tenantId),
      ),
    )
  if (!modeRows.length) return null

  const [row] = await db
    .select({ id: schema.sessions.id })
    .from(schema.sessions)
    .where(
      and(
        eq(schema.sessions.enrollment_id, enrollmentId),
        eq(schema.sessions.status, 'active'),
        inArray(schema.sessions.mode_id, modeRows.map((item) => item.id)),
      ),
    )
    .orderBy(desc(schema.sessions.created_at))
    .limit(1)
  return row?.id ?? null
}

export async function enterClassroom(_previous: EnterState, form: FormData): Promise<EnterState> {
  const code = String(form.get('code') ?? '').trim()
  if (!code) return { error: '缺少签到码' }

  // 已经在这个班里的人（刷新、重扫、手机锁屏后重开）复用原身份：
  // 每次都发新 guest 的话，一节课下来名册里会多出几十条无人认领的记录。
  const identity = await currentStudent()

  let sessionId: string
  try {
    const pass = await issueGuestPass(code, identity)

    // 身份先落 cookie 再开局：开局要读它算归属（学校 / 班级 / 名册）。
    // 顺序反过来的话，这一局会落成一条没有班级归属的孤儿会话——
    // 学生在做，教师的数据页里看不到。
    await rememberStudent({
      enrollmentId: pass.enrollmentId,
      classId: pass.classId,
      tenantId: pass.tenantId,
      studentNo: pass.studentNo,
      studentName: pass.studentName,
    })

    // 已经有一局没做完就回到那一局，不再新开。
    // 先查再建，而不是「建完再丢掉」：每次重扫都写一条废会话的话，
    // 学生的日额度和班级的数据页都会多出一堆做了一半的记录。
    const unfinished = await findUnfinishedSession(pass.enrollmentId, pass.modeKey, pass.tenantId)
    sessionId = unfinished ?? await createSession({
      modeKey: pass.modeKey,
      studentId: pass.studentNo,
      studentName: pass.studentName,
      // 扫码进来没有情境参数。用默认情境而不是留空：
      // 空的 basePrice 会让第一轮结算算出 NaN，而学生看到的是一个「看起来正常」的结果。
      scenario: DEFAULT_SCENARIO,
      scope: { tenantId: pass.tenantId, classId: pass.classId, enrollmentId: pass.enrollmentId },
      // 签到码绑的是具体一次课：这一局因此能读到教师为那次课备好的材料
      topicId: pass.topicId,
    })
  } catch (error) {
    // redirect() 抛的是 NEXT_REDIRECT，不会被这里捕获（它在 try 外）
    return { error: error instanceof Error ? error.message : '进入课堂失败，请再扫一次' }
  }

  redirect(`/experiment/${sessionId}`)
}
