import Link from 'next/link'
import { ArrowRight, Download, FlaskConical, LogOut, MessagesSquare, Scale } from 'lucide-react'
import { clearStudent } from './actions'
import { LookupForm } from './lookup-form'
import { rememberedStudent } from '@/core/auth/student'
import { loadStudentOverview, type StudentSessionRow } from '@/core/student/service'

export const dynamic = 'force-dynamic'

export const metadata = { title: '我的实验记录 · 营小理' }

function formatTime(value: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (input: number) => String(input).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 会话该往哪儿点：没做完回工作台，做完了进复盘 */
function sessionTarget(row: StudentSessionRow): { href: string; label: string } {
  if (row.kind === 'case') {
    return { href: `/case/${row.id}`, label: row.hasReview ? '查看评审结果' : '召集评审团' }
  }
  if (row.kind === 'seminar') return { href: `/seminar/${row.id}`, label: '回到讨论' }
  const finished = row.status === 'completed' || (row.totalRounds > 0 && row.round >= row.totalRounds)
  if (!finished) return { href: `/experiment/${row.id}`, label: '继续实验' }
  return { href: `/experiment/${row.id}/review`, label: row.hasReview ? '查看复盘' : '生成复盘' }
}

const KIND_ICON = { experiment: FlaskConical, case: Scale, seminar: MessagesSquare }

function SessionCard({ row }: { row: StudentSessionRow }) {
  const target = sessionTarget(row)
  const Icon = KIND_ICON[row.kind]
  const progress = row.kind === 'experiment'
    ? `第 ${row.round} / ${row.totalRounds} 轮`
    : row.kind === 'case'
      ? row.hasReview ? '评审已完成' : '方案已提交，待评审'
      : row.stageTitle || '对话进行中'

  return (
    <article className="soft-card soft-card-hover flex h-full flex-col p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Icon aria-hidden="true" size={16} className="text-indigo-600" />
        <h3 className="text-base">{row.modeName}</h3>
        <span className={`soft-badge ml-auto ${row.status === 'completed' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
          {row.status === 'completed' ? '已完成' : '进行中'}
        </span>
      </div>

      <p className="mt-1 text-xs text-gray-400">{progress}</p>

      <p className="mt-3 line-clamp-2 min-h-10 text-sm leading-relaxed text-gray-600">
        {row.problem?.trim() || '（这次没有写下想验证的问题）'}
      </p>

      <dl className="mt-4 grid grid-cols-2 gap-2 text-xs text-gray-400">
        <div>
          <dt className="inline">开始 </dt>
          <dd className="inline text-gray-600">{formatTime(row.createdAt)}</dd>
        </div>
        <div>
          <dt className="inline">最近 </dt>
          <dd className="inline text-gray-600">{formatTime(row.updatedAt)}</dd>
        </div>
      </dl>

      <Link className="soft-btn soft-btn-secondary mt-4 min-h-10 px-4 text-sm" href={target.href}>
        {target.label}
        <ArrowRight aria-hidden="true" size={15} />
      </Link>
    </article>
  )
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint: string }) {
  return (
    <div className="soft-card p-4">
      <p className="text-xs text-gray-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-gray-800">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-gray-400">{hint}</p>
    </div>
  )
}

export default async function MePage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const query = await searchParams
  const remembered = await rememberedStudent()
  const studentId = (query.id ?? remembered ?? '').trim()

  const overview = studentId ? await loadStudentOverview(studentId) : null

  const running = overview?.sessions.filter((row) => row.status !== 'completed') ?? []
  const finished = overview?.sessions.filter((row) => row.status === 'completed') ?? []

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <p className="text-sm font-medium text-indigo-700">我的记录</p>
        <h1 className="mt-2 text-3xl">{overview?.studentName ? `${overview.studentName}的实验档案` : '我的实验档案'}</h1>
        <p className="mt-4 max-w-3xl leading-relaxed">
          这里按学号汇总你在这个平台上做过的全部事情：做到第几轮、哪些还没收尾、复盘有没有生成。
          换设备、换浏览器都不影响——只要学号对得上。
        </p>
      </header>

      {!studentId ? <LookupForm /> : null}

      {studentId && overview ? (
        <>
          <section aria-label="档案概览" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="进行过的会话" value={overview.totals.total} hint={`实验 ${overview.totals.experiments} · 方案评审 ${overview.totals.cases}`} />
            <Stat label="已完成" value={overview.totals.completed} hint="走完全部环节的场次" />
            <Stat label="累计决策轮次" value={overview.totals.rounds} hint="所有实验加总" />
            <Stat label="已生成复盘/评审" value={overview.totals.reviewed} hint="含能力画像与评审报告" />
          </section>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <span className="text-sm text-gray-500">
              当前档案：<span className="font-medium text-gray-800">{studentId}</span>
            </span>
            <a className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" href={`/api/student/${encodeURIComponent(studentId)}`}>
              <Download aria-hidden="true" size={15} />
              导出全部记录（JSON）
            </a>
            <form action={clearStudent}>
              <button type="submit" className="soft-btn soft-btn-ghost min-h-10 px-4 text-sm">
                <LogOut aria-hidden="true" size={15} />
                换一个学号
              </button>
            </form>
          </div>

          {overview.sessions.length === 0 ? (
            <div className="soft-card mt-8 p-6">
              <h2 className="text-base">这个学号下面还没有任何记录</h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-600">
                可能是第一次用，也可能是学号输错了——平台按原样匹配，多一个空格就算另一个人。
                先去开一局实验，回来这里就有了。
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link className="soft-btn soft-btn-primary min-h-11 px-4" href="/experiment">
                  开始定价实验
                </Link>
                <Link className="soft-btn soft-btn-secondary min-h-11 px-4" href="/seminar">
                  找一个理论聊一聊
                </Link>
              </div>
            </div>
          ) : null}

          {running.length > 0 ? (
            <section aria-label="进行中的会话" className="mt-10">
              <h2 className="text-xl">还没收尾的</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
                这些局停在中途。工作台会从你上次提交的那一轮接着往下走，seed 不变，市场也不会重掷。
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {running.map((row) => <SessionCard key={row.id} row={row} />)}
              </div>
            </section>
          ) : null}

          {finished.length > 0 ? (
            <section aria-label="已完成的会话" className="mt-10">
              <h2 className="text-xl">已经走完的</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
                每一局都能回看四轮决策、当时的市场反应，以及根据你的实际决策算出来的能力画像。
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {finished.map((row) => <SessionCard key={row.id} row={row} />)}
              </div>
            </section>
          ) : null}

          <p className="mt-10 max-w-3xl text-xs leading-relaxed text-gray-400">
            关于隐私：平台不设登录，任何人知道学号都能打开这份档案。这里只用于个人找回记录和课堂讨论，
            请不要用真实敏感信息当学号。
          </p>
        </>
      ) : null}
    </main>
  )
}
