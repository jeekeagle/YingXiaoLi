import Link from 'next/link'
import type { Metadata } from 'next'
import { and, eq } from 'drizzle-orm'
import { QrCode, TriangleAlert } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { findCheckinByCode, isCheckinLive } from '@/core/tenant/checkin'
import { currentStudent } from '@/core/auth/student'
import { EnterButton } from './enter-button'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '进入课堂' }

/**
 * 学生扫码后的落地页。
 *
 * 这一页只有一个按钮，而且不需要学生填任何东西。这不是「简化流程」，
 * 而是课堂现实：一屋子人同时扫同一张码，任何一步多余的操作都会在
 * 排队中被放大——60 个人各多花 10 秒，第一个决定就晚了一分钟。
 *
 * 页面上必须让学生确认「我没走错班」：签到码可能被转发到群里，
 * 学生手上那张码属于哪门课、哪个班，得一进来就看见。
 */
export default async function CheckinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const normalized = decodeURIComponent(code).trim().toUpperCase()
  const checkin = await findCheckinByCode(normalized)

  if (!checkin) {
    return (
      <Shell>
        <TriangleAlert aria-hidden="true" size={22} className="text-amber-600" />
        <h1 className="mt-3 text-xl">这个签到码不存在</h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">
          六位码区分不了形近字符，容易看错——请向任课教师确认，或者重新扫一次投影上的二维码。
        </p>
        <Link className="soft-btn soft-btn-secondary mt-6 min-h-10 px-4" href="/join">
          用班级码进入
        </Link>
      </Shell>
    )
  }

  const db = await getDb()
  const [klass] = await db
    .select({ name: schema.classes.name, status: schema.classes.status, courseName: schema.courses.name })
    .from(schema.classes)
    .leftJoin(schema.courses, eq(schema.courses.id, schema.classes.course_id))
    .where(eq(schema.classes.id, checkin.classId))
    .limit(1)

  const [mode] = await db
    .select({ name: schema.modes.name })
    .from(schema.modes)
    .where(and(eq(schema.modes.key, checkin.modeKey), eq(schema.modes.status, 'active')))
    .limit(1)

  const identity = await currentStudent().catch(() => null)
  const inThisClass = Boolean(identity?.classId && identity.classId === checkin.classId)

  const dead = !isCheckinLive(checkin)
  const archived = klass?.status !== 'open'

  if (dead || archived) {
    return (
      <Shell>
        <TriangleAlert aria-hidden="true" size={22} className="text-amber-600" />
        <h1 className="mt-3 text-xl">{archived ? '这个班级已归档' : '这张签到码已失效'}</h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">
          {archived
            ? '班级归档后不能再进入课堂，请联系任课教师。'
            : '教师已经下课，或者这张码超过了有效期。签到码不会一直有效——昨天的码今天还能进，等于班级码泄露。'}
        </p>
        <p className="mt-3 text-xs text-gray-400">如果课还在上，请向教师确认新的签到码。</p>
      </Shell>
    )
  }

  return (
    <Shell>
      <span className="soft-icon mx-auto size-11">
        <QrCode aria-hidden="true" size={18} />
      </span>

      <p className="mt-4 text-xs font-medium tracking-wide text-indigo-700">课堂签到</p>
      <h1 className="mt-1 text-2xl">{checkin.title}</h1>
      <p className="mt-1.5 text-sm text-gray-500">
        {[klass?.name, klass?.courseName].filter(Boolean).join(' · ') || '课堂'} ·{' '}
        <span className="font-mono text-xs text-gray-400">{checkin.code}</span>
      </p>

      {/* 标题里已经带了模式名时不再重复一行：签到标题默认就是「班级 · 模式名」，
          照抄一遍只会让学生多看一行字去确认「这两个是不是同一件事」。 */}
      {mode && !checkin.title.includes(mode.name) ? (
        <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-gray-700">
          这次要上的课：<strong className="font-medium">{mode.name}</strong>
        </p>
      ) : null}

      {/* 已经在班里的人先报出身份：不然学生会怀疑「我上次是访客 07，这次会不会又变成 08」 */}
      {inThisClass ? (
        <p className="mt-3 text-xs leading-relaxed text-gray-500">
          你在这个班里的身份是{' '}
          <strong className="font-medium text-gray-700">{identity?.studentName ?? identity?.studentNo}</strong>。
          重扫不会重复占位，会继续用这个身份。
        </p>
      ) : (
        <p className="mt-3 text-xs leading-relaxed text-gray-500">
          不用登录、不用填学号。系统会先给你一个临时身份，课后教师可以把它并到你的学号上，
          这节课做的所有决定都不会丢。
        </p>
      )}

      <EnterButton code={checkin.code} resuming={inThisClass} />
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-6 py-12">
      <div className="soft-card p-7 text-center">{children}</div>
    </main>
  )
}
