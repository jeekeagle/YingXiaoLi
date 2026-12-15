import Link from 'next/link'
import type { Metadata } from 'next'
import { and, desc, eq } from 'drizzle-orm'
import { ArrowRight, BookOpen, ClipboardList, LogOut, Plus } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { currentStudent, hasClass } from '@/core/auth/student'
import { lessonsForClass } from '@/core/course/service'
import { modeEntryHref, modeNature } from '@/core/modes/routes'
import { loadSettings } from '@/core/settings/service'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '我的班级' }

export default async function StudentHome() {
  const identity = await currentStudent()
  const settings = await loadSettings()

  if (!identity || !hasClass(identity)) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-12">
        <div className="soft-card p-7 sm:p-9">
          <div className="soft-icon mb-5 size-12">
            <BookOpen aria-hidden="true" size={22} />
          </div>
          <h1 className="text-2xl">还没有进入班级</h1>
          <p className="mt-3 leading-relaxed text-gray-600">
            学生在 {settings.platformName} 不需要注册账号。向任课教师索取班级码，输入一次即可开始，
            之后系统会记住你所在的班级。
          </p>
          <Link className="soft-btn soft-btn-primary mt-6 min-h-11 px-4" href="/join">
            输入班级码
            <ArrowRight aria-hidden="true" size={16} />
          </Link>
        </div>
      </main>
    )
  }

  const db = await getDb()
  const [klass] = await db
    .select()
    .from(schema.classes)
    .where(eq(schema.classes.id, identity.classId!))
    .limit(1)

  if (!klass) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-12">
        <div className="soft-card p-7">
          <h1 className="text-xl">班级已不存在</h1>
          <p className="mt-2 text-sm text-gray-600">这个班可能已被归档或删除，请向教师索取新的班级码。</p>
          <Link className="soft-btn soft-btn-primary mt-5 min-h-11 px-4" href="/join">重新进入班级</Link>
        </div>
      </main>
    )
  }

  // 学生看到的是「这门课排好的那几次课」，不是「本校所有教学模式」。
  //
  // 改之前这里列的是模式：一个班七八个模式并排，学生不知道今天该点哪个，
  // 而教师要说的「今天做第三次」在界面上根本不存在。现在按课次列，
  // 每一次课带着它是第几次、叫什么、绑的什么模式——和学生手里的进度对得上。
  const { courseName, lessons } = await lessonsForClass({ tenantId: klass.tenant_id, classId: klass.id })

  const sessions = await db
    .select({
      id: schema.sessions.id,
      modeId: schema.sessions.mode_id,
      topicId: schema.sessions.topic_id,
      status: schema.sessions.status,
      currentStage: schema.sessions.current_stage,
      worldState: schema.sessions.world_state,
      review: schema.sessions.review,
      createdAt: schema.sessions.created_at,
    })
    .from(schema.sessions)
    .where(and(eq(schema.sessions.class_id, klass.id), eq(schema.sessions.student_id, identity.studentNo)))
    .orderBy(desc(schema.sessions.created_at))
    .limit(12)

  // 这次课我上过几次、完成几次：课次卡片上要能看出「我做到哪了」
  const mineOf = new Map<string, { total: number; completed: number }>()
  for (const row of sessions) {
    if (!row.topicId) continue
    const acc = mineOf.get(row.topicId) ?? { total: 0, completed: 0 }
    acc.total += 1
    if (row.status === 'completed') acc.completed += 1
    mineOf.set(row.topicId, acc)
  }

  const nextLesson = lessons.find((lesson) => (mineOf.get(lesson.id)?.completed ?? 0) === 0) ?? lessons[0] ?? null

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-indigo-700">{settings.platformName} · 学生</p>
          <h1 className="mt-1 text-2xl">{klass.name}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {[courseName, klass.term].filter(Boolean).join(' · ')} · {identity.studentName ?? identity.studentNo}
            （学号 {identity.studentNo}）
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link className="soft-btn soft-btn-ghost min-h-10 px-3 text-sm" href="/join">
            <Plus aria-hidden="true" size={15} />
            切换班级
          </Link>
          {klass.code ? (
            <span className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-gray-500">
              班级码 <code className="font-mono text-gray-800">{klass.code}</code>
            </span>
          ) : null}
        </div>
      </header>

      <section className="mt-8">
        <h2 className="text-lg">这门课要进行 {lessons.length} 次</h2>
        <p className="mt-1 text-sm text-gray-500">
          按顺序往下做。每一次课都是独立的，前一次的结果不会替你决定后一次——
          但教师能看到你在每一次里的选择。
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {lessons.map((lesson) => {
            const nature = modeNature({ key: lesson.modeKey ?? '', world: lesson.hasWorld ? {} : null })
            const mine = mineOf.get(lesson.id)
            const isNext = nextLesson?.id === lesson.id
            return (
              <Link
                key={lesson.id}
                href={modeEntryHref({ key: lesson.modeKey ?? '', world: lesson.hasWorld ? {} : null })}
                className="soft-card soft-card-hover flex h-full flex-col p-5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="grid h-6 min-w-6 place-items-center rounded-md bg-slate-100 px-1.5 font-mono text-[11px] text-slate-600">
                    {lesson.seq ?? '—'}
                  </span>
                  <h3 className="text-base">{lesson.title}</h3>
                  <span className="soft-badge">{nature.label}</span>
                  {isNext ? (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-800">该做这次</span>
                  ) : null}
                </div>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-gray-500">
                  {lesson.summary ?? lesson.modeName ?? nature.hint}
                </p>
                <span className="mt-4 flex items-center justify-between gap-2 text-sm text-indigo-700">
                  <span className="flex items-center gap-1.5">
                    {mine?.total ? '再做一次' : '开始'}
                    <ArrowRight aria-hidden="true" size={15} />
                  </span>
                  {mine?.total ? (
                    <span className="text-[11px] text-gray-400">
                      做过 {mine.total} 次{mine.completed ? ` · 完成 ${mine.completed}` : ''}
                    </span>
                  ) : null}
                </span>
              </Link>
            )
          })}
          {!lessons.length ? (
            <p className="soft-card p-6 text-sm text-gray-500">
              这门课还没有排定可以上的课次。教师排好之后，这里会出现第 1 次、第 2 次……
            </p>
          ) : null}
        </div>
      </section>

      <section className="mt-10">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg">我在这个班的记录</h2>
          <Link className="text-sm text-indigo-700 hover:underline" href="/me">查看完整档案</Link>
        </div>
        <div className="mt-4 grid gap-3">
          {sessions.map((row) => {
            const lesson = lessons.find((item) => item.id === row.topicId)
            return (
              <Link
                key={row.id}
                href={modeEntryHref({ key: lesson?.modeKey ?? '', world: lesson?.hasWorld ? {} : null })}
                className="soft-card soft-card-hover flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800">{lesson?.title ?? '课堂会话'}</p>
                  <p className="mt-0.5 text-xs text-gray-400">
                    {new Date(row.createdAt).toLocaleString('zh-CN')} · 第 {row.currentStage + 1} 阶段
                  </p>
                </div>
                <span className={row.status === 'completed' ? 'soft-badge' : 'rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-700'}>
                  {row.status === 'completed' ? '已完成' : '进行中'}
                </span>
              </Link>
            )
          })}
          {!sessions.length ? (
            <div className="soft-card flex items-start gap-3 p-6 text-sm text-gray-500">
              <ClipboardList aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-gray-400" />
              <span>还没有记录。从第 1 次课开始，你的决策与结果都会留在这里。</span>
            </div>
          ) : null}
        </div>
      </section>

      <footer className="mt-10 border-t border-gray-100 pt-4">
        <p className="flex items-start gap-2 text-xs leading-relaxed text-gray-400">
          <LogOut aria-hidden="true" size={14} className="mt-0.5 shrink-0" />
          <span>
            你在这里没有密码。凭班级码与学号进入，意味着知道这两样的人可以看到你的记录——
            我们不做权限假象，这套机制只用于课堂上找回自己的实验与成绩。
          </span>
        </p>
      </footer>
    </main>
  )
}
