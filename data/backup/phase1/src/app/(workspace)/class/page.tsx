import Link from 'next/link'
import type { Metadata } from 'next'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { ArrowRight, BookOpen, QrCode } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { visibleScope } from '@/core/tenant/scope'
import { isCheckinLive, isScannableMode } from '@/core/tenant/checkin'
import { checkinQrSvg } from '@/core/tenant/checkin-qr'
import { checkinUrl, siteOrigin } from '@/core/util/site-url'
import { listLessons } from '@/core/course/service'
import { modeEntryHref } from '@/core/modes/routes'
import { CheckinBoard, type ClassEnvelope, type CheckinSlot, type LiveCheckin, type UnscannableLesson } from './checkin-board'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '上课台' }

/**
 * 上课台：「上课」这条工作线的落地页。
 *
 * 拆线之前，「发码上课」这件事在系统里根本没有界面——服务层的
 * openCheckin / issueGuestPass 早就写好了，但教师找不到入口，
 * 于是课堂上只能让学生挨个输学号，一个班耗掉十分钟。
 *
 * ── 改版：一个班不再有「一排模式」，只有一串课次 ──
 *
 * 旧页面每个班下面列的是「布置给这个班的模式」，教师点哪个就发哪个模式的码。
 * 于是「今天上第几次课」这件事系统不知道：第 3 次课和第 7 次课都是同一个
 * 「定价实验」，码、材料、进度全都指向同一个东西。
 *
 * 现在每个班下面是它那门课程里排好的课次：第 1 次、第 2 次……已上的排在后面，
 * 教师打开页面，第一个要按的按钮是「下一节该上的课」。
 *
 * 这一页的排序就是课堂的时间顺序：
 *   正在上课的（有活码）→ 可以开课的 → 还没排课的
 */
export default async function ClassHomePage() {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher', 'assistant')
  const db = await getDb()

  const seesAll = can(auth.role, 'class.read_all')
  const classRows = await db
    .select({
      id: schema.classes.id,
      name: schema.classes.name,
      code: schema.classes.code,
      term: schema.classes.term,
      courseId: schema.classes.course_id,
      courseName: schema.courses.name,
    })
    .from(schema.classes)
    .leftJoin(schema.courses, eq(schema.courses.id, schema.classes.course_id))
    .where(
      seesAll
        ? and(eq(schema.classes.tenant_id, auth.tenant.id), eq(schema.classes.status, 'open'))
        : and(
            eq(schema.classes.tenant_id, auth.tenant.id),
            eq(schema.classes.status, 'open'),
            eq(schema.classes.owner_id, auth.user.id),
          ),
    )
    .orderBy(asc(schema.classes.created_at))

  const modeRows = await db
    .select({ key: schema.modes.key, name: schema.modes.name, world: schema.modes.world })
    .from(schema.modes)
    .where(and(eq(schema.modes.status, 'active'), visibleScope(schema.modes.tenant_id, auth.tenant.id)))
    .orderBy(asc(schema.modes.name))

  // 只留能扫码直通的模式。案例评审与理论研讨要学生先写一整份方案 / 先提一个问题，
  // 扫码进来只会看到一个空表单——发码列表里出现它们，等于给教师挖坑。
  const scannable = modeRows.filter((row) => isScannableMode(row))
  const modeNameOf = new Map(scannable.map((row) => [row.key, row.name]))
  const scannableKeys = new Set(scannable.map((row) => row.key))
  // 不发码的课次不能凭空消失：一门课 8 次、上课台只列 6 次，教师只会以为排课丢了。
  // 所以它们要列出来，写清为什么没有码、学生从哪进。
  const modeNameAll = new Map(modeRows.map((row) => [row.key, row.name]))
  const modeRowOf = new Map(modeRows.map((row) => [row.key, row]))

  const courseIds = [...new Set(classRows.map((row) => row.courseId).filter((id): id is string => Boolean(id)))]
  // 课次一次查全：按课程分组，省掉「每个班查一次」的 N 次往返
  const allLessons = courseIds.length ? await listLessons({ tenantId: auth.tenant.id, onlyReady: true }) : []
  const lessonsOfCourse = new Map<string, typeof allLessons>()
  for (const lesson of allLessons) {
    if (!lesson.courseId || !courseIds.includes(lesson.courseId)) continue
    const list = lessonsOfCourse.get(lesson.courseId) ?? []
    list.push(lesson)
    lessonsOfCourse.set(lesson.courseId, list)
  }

  const classIds = classRows.map((row) => row.id)
  const pendingOf = new Map<string, number>()
  const guestsOf = new Map<string, number>()
  const runningOf = new Map<string, number>()
  const liveOf = new Map<string, LiveCheckin>()

  if (classIds.length) {
    const enrollmentCounts = await db
      .select({
        classId: schema.enrollments.class_id,
        status: schema.enrollments.status,
        c: sql<number>`count(*)::int`,
      })
      .from(schema.enrollments)
      .where(and(eq(schema.enrollments.tenant_id, auth.tenant.id), inArray(schema.enrollments.class_id, classIds)))
      .groupBy(schema.enrollments.class_id, schema.enrollments.status)

    for (const row of enrollmentCounts) {
      if (!row.classId) continue
      if (row.status === 'pending') pendingOf.set(row.classId, Number(row.c))
      if (row.status === 'guest') guestsOf.set(row.classId, Number(row.c))
    }

    const runningCounts = await db
      .select({ classId: schema.sessions.class_id, c: sql<number>`count(*)::int` })
      .from(schema.sessions)
      .where(
        and(
          eq(schema.sessions.tenant_id, auth.tenant.id),
          eq(schema.sessions.status, 'active'),
          inArray(schema.sessions.class_id, classIds),
        ),
      )
      .groupBy(schema.sessions.class_id)
    for (const row of runningCounts) {
      if (!row.classId) continue
      runningOf.set(row.classId, Number(row.c))
    }

    // 一张班可能同时有多张历史码，只有「状态 open 且没过期」的那张算数
    const checkinRows = await db
      .select()
      .from(schema.checkins)
      .where(
        and(
          eq(schema.checkins.tenant_id, auth.tenant.id),
          eq(schema.checkins.status, 'open'),
          inArray(schema.checkins.class_id, classIds),
        ),
      )
      .orderBy(asc(schema.checkins.created_at))

    const origin = await siteOrigin()
    for (const row of checkinRows) {
      if (!isCheckinLive({ status: row.status, expiresAt: row.expires_at })) continue
      // 课次维度：一张码只对一次课有效，键里必须带 topic_id。
      // 只按班级+模式记，第三次课与第七次课的码会互相覆盖。
      if (!row.topic_id) continue
      const url = checkinUrl(origin, row.code)
      liveOf.set(`${row.class_id}|${row.topic_id}`, {
        id: row.id,
        classId: row.class_id,
        topicId: row.topic_id,
        modeKey: row.mode_key,
        code: row.code,
        title: row.title,
        expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
        url,
        qrSvg: checkinQrSvg(url, { moduleSize: 4 }),
      })
    }
  }

  const envelopes: ClassEnvelope[] = classRows.map((row) => {
    const lessons = row.courseId ? (lessonsOfCourse.get(row.courseId) ?? []) : []
    // 只有能扫码直通的课次才出现在发码列表里；其余的（案例评审、理论研讨）
    // 走学生端进入，教师在这里看到它们也做不了什么。
    const slots: CheckinSlot[] = lessons
      .filter((lesson) => lesson.modeKey && scannableKeys.has(lesson.modeKey))
      .map((lesson) => ({
        classId: row.id,
        topicId: lesson.id,
        lessonLabel: `${lesson.seq ? `第 ${lesson.seq} 次课 · ` : ''}${lesson.title}`,
        modeName: modeNameOf.get(lesson.modeKey!) ?? lesson.modeName ?? '未绑定模式',
        live: liveOf.get(`${row.id}|${lesson.id}`) ?? null,
      }))

    // 排了但发不了码的课次：列出来，并指向学生端的入口。
    const unscannable: UnscannableLesson[] = lessons
      .filter((lesson) => lesson.modeKey && !scannableKeys.has(lesson.modeKey))
      .map((lesson) => {
        const modeRow = modeRowOf.get(lesson.modeKey!)
        return {
          topicId: lesson.id,
          lessonLabel: `${lesson.seq ? `第 ${lesson.seq} 次课 · ` : ''}${lesson.title}`,
          modeName: modeNameAll.get(lesson.modeKey!) ?? lesson.modeName ?? '未绑定模式',
          entryHref: modeRow ? modeEntryHref(modeRow) : '/join',
        }
      })

    return {
      id: row.id,
      name: row.name,
      courseName: row.courseName ?? null,
      term: row.term ?? null,
      code: row.code,
      slots,
      unscannable,
      pending: pendingOf.get(row.id) ?? 0,
      guests: guestsOf.get(row.id) ?? 0,
      running: runningOf.get(row.id) ?? 0,
    }
  })

  // 有活码的排最前：那才是「正在上的这节课」
  const liveClasses = envelopes.filter((item) => item.slots.some((slot) => slot.live))
  const readyClasses = envelopes.filter((item) => !item.slots.some((slot) => slot.live) && item.slots.length)
  const blockedClasses = envelopes.filter((item) => !item.slots.length)
  const canOpen = can(auth.role, 'class.assign')

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6">
        <h1 className="text-2xl">上课台</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          每个班下面是它那门课排好的课次：点「发码上课」，学生扫码就进这一次课，
          不用输学号、不用登录。点「全屏投影」，二维码退到右上角，教室大屏的主体
          显示这一次课此刻的进度、关键讨论问题、当堂互动与要形成的理论内容。
          下课记得关码，否则昨天的码今天还能进。
        </p>
      </header>

      {!classRows.length ? (
        <section className="soft-card p-6">
          <h2 className="text-base">你还没有班级</h2>
          <p className="mt-1 text-sm leading-relaxed text-gray-600">
            班级上的是一门课程——先建课程、排好课次，再把班挂到那门课上。
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link className="soft-btn soft-btn-primary min-h-10 px-4" href="/courses">
              去建课程
              <ArrowRight aria-hidden="true" size={14} />
            </Link>
            <Link className="soft-btn soft-btn-secondary min-h-10 px-4" href="/teach/classes">
              去看我的班级
            </Link>
          </div>
        </section>
      ) : null}

      {liveClasses.length ? (
        <section className="mb-7">
          <h2 className="mb-3 flex items-center gap-2 text-base">
            <QrCode aria-hidden="true" size={16} className="text-emerald-600" />
            正在上课
            <span className="text-xs font-normal text-gray-400">{liveClasses.length} 个班</span>
          </h2>
          <CheckinBoard classes={liveClasses} canOpen={canOpen} />
        </section>
      ) : null}

      {readyClasses.length ? (
        <section className="mb-7">
          <h2 className="mb-3 text-base">
            可以开课
            <span className="ml-2 text-xs font-normal text-gray-400">{readyClasses.length} 个班</span>
          </h2>
          <CheckinBoard classes={readyClasses} canOpen={canOpen} />
        </section>
      ) : null}

      {blockedClasses.length ? (
        <section>
          <h2 className="mb-3 text-base">
            还没排好能扫码的课
            <span className="ml-2 text-xs font-normal text-gray-400">{blockedClasses.length} 个班</span>
          </h2>
          <p className="mb-3 max-w-2xl text-xs leading-relaxed text-gray-500">
            原因通常是这三种：这个班还没挂课程、课程里还没排课次，或者排的课次用的是
            不支持扫码直通的模式（案例评审与理论研讨要学生先写方案、先提问题，扫码进来只会看到一个空表单）。
          </p>
          <div className="soft-card divide-y divide-slate-100">
            {blockedClasses.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-900">{item.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {[item.courseName, item.term].filter(Boolean).join(' · ') || '还没挂课程'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Link
                    href="/courses"
                    className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                  >
                    <BookOpen aria-hidden="true" size={13} />
                    去排课次
                  </Link>
                  <Link
                    href={`/teach/classes/${item.id}`}
                    className="soft-btn min-h-9 px-3 text-xs"
                  >
                    看这个班
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {classRows.length && !canOpen ? (
        <p className="mt-5 text-xs text-amber-700">
          你的角色只能查看课堂情况，不能发码或关码。
        </p>
      ) : null}
    </main>
  )
}
