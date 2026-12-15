import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadSessionBundle } from '@/core/experiment/session-service'
import { computeProfileOnly } from '@/core/evaluate/service'
import type { SessionReview } from '@/core/evaluate/service'
import type { WorldState } from '@/core/types'
import { GenerateReviewButton } from './generate-button'
import { ScoreBar, TrajectoryChart } from './charts'

export const dynamic = 'force-dynamic'

const pct = (value: number, digits = 0) => `${(value * 100).toFixed(digits)}%`
const money = (value: number) => `¥${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(Math.round(value))}`

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let bundle
  try {
    bundle = await loadSessionBundle(id)
  } catch {
    notFound()
  }

  const state = (bundle.session.world_state ?? { round: 0, variables: {}, history: [] }) as WorldState
  const profile = computeProfileOnly(bundle)
  const review = (bundle.session.review ?? null) as SessionReview | null
  const finished = state.round >= (bundle.world?.rounds ?? 4)

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 lg:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href={`/experiment/${id}`} className="text-sm text-indigo-700 hover:underline">
            ← 返回工作台
          </Link>
          <h1 className="mt-2 text-2xl">复盘 · {bundle.mode.name}</h1>
          <p className="mt-2 text-sm text-gray-500">
            {bundle.session.student_name ?? bundle.session.student_id} · 已完成 {state.round} / {bundle.world?.rounds ?? 4} 轮
            {bundle.session.problem ? ` · 原始问题：${bundle.session.problem}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link className="soft-btn soft-btn-primary min-h-10 px-4 text-sm" href={`/experiment/${id}`}>
            去课程总结
          </Link>
          <a className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" href={`/api/review/${id}?format=md`} download>
            导出 Markdown
          </a>
          <a className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" href={`/api/review/${id}?format=json`} download>
            导出 JSON
          </a>
        </div>
      </header>

      {!profile ? (
        <section className="soft-card p-6">
          <h2 className="text-base">还没有可以复盘的内容</h2>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            完成至少一轮决策后，这里会给出价格轨迹、能力画像与点评。现在回到工作台提交第一轮。
          </p>
          <Link href={`/experiment/${id}`} className="soft-btn soft-btn-primary mt-4 inline-flex min-h-10 items-center px-4 text-sm">
            去工作台
          </Link>
        </section>
      ) : (
        <div className="space-y-6">
          <section className="soft-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base">一句话结论</h2>
              <span className="soft-badge bg-slate-100 text-gray-600">
                {review ? (review.source === 'llm' ? '模型点评（基于事实包）' : '纯计算兜底（未配置模型）') : '尚未生成点评'}
              </span>
            </div>
            <p className="mt-3 text-lg leading-relaxed text-gray-800">
              {review?.review.headline ?? profile.narrative[0]}
            </p>
            <ul className="mt-4 space-y-1.5 text-sm leading-relaxed text-gray-600">
              {profile.narrative.slice(1).map((line, index) => (
                <li key={index}>· {line}</li>
              ))}
            </ul>
            <div className="mt-4 border-t border-gray-100 pt-4">
              <GenerateReviewButton sessionId={id} hasReview={Boolean(review)} />
              {!finished ? (
                <p className="mt-2 text-xs text-gray-400">实验还没结束，现在的画像基于已完成的 {state.round} 轮，结束后可以重新生成。</p>
              ) : null}
            </div>
          </section>

          <TrajectoryChart profile={profile} />

          <section className="soft-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base">结果概览</h2>
              <p className="text-xs text-gray-500">参照系 = 同一市场的数学上界，不是另一个模型的猜测</p>
            </div>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-xs text-gray-500">累计利润</dt>
                <dd className={`mt-1 text-xl ${profile.totals.profit >= 0 ? 'text-red-600' : 'text-emerald-700'}`}>{money(profile.totals.profit)}</dd>
                <p className="mt-1 text-[11px] text-gray-400">上界 {money(profile.totals.optimalProfit)}</p>
              </div>
              <div>
                <dt className="text-xs text-gray-500">利润效率</dt>
                <dd className="mt-1 text-xl text-gray-800">{pct(profile.totals.efficiency)}</dd>
                <p className="mt-1 text-[11px] text-gray-400">100% = 每轮都用最优决策</p>
              </div>
              <div>
                <dt className="text-xs text-gray-500">累计销量</dt>
                <dd className="mt-1 text-xl text-gray-800">{new Intl.NumberFormat('zh-CN').format(profile.totals.units)} 件</dd>
                <p className="mt-1 text-[11px] text-gray-400">累计投放 {money(profile.totals.spend)}</p>
              </div>
              <div>
                <dt className="text-xs text-gray-500">最优价格区间</dt>
                <dd className="mt-1 text-xl text-gray-800">
                  {profile.band.low}–{profile.band.high} 元
                </dd>
                <p className="mt-1 text-[11px] text-gray-400">利润不低于最优 92%</p>
              </div>
            </dl>
          </section>

          <section className="soft-card p-5">
            <h2 className="text-base">能力分数</h2>
            <p className="mt-1 text-xs text-gray-500">只有能用数学模型判定的维度才给分。没有好坏之分的倾向放在下一节。</p>
            <div className="mt-5 grid gap-6 sm:grid-cols-2">
              {profile.scores.map((score) => (
                <ScoreBar key={score.key} label={score.label} value={score.value} basis={score.basis} hint={score.hint} />
              ))}
            </div>
          </section>

          <section className="soft-card p-5">
            <h2 className="text-base">倾向画像</h2>
            <p className="mt-1 text-xs text-gray-500">这些不是分数，是风格。稳健与进取都能赚钱，取决于市场结构。</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {profile.tendencies.map((tendency) => (
                <div key={tendency.key} className="rounded-xl bg-slate-50 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm text-gray-700">{tendency.label}</p>
                    <span className="soft-badge bg-white text-indigo-800">{tendency.verdict}</span>
                  </div>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-gray-600">{tendency.description}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {profile.segmentContrast.map((segment) => (
                <div key={segment.key} className="rounded-xl border border-gray-100 px-4 py-3">
                  <p className="text-xs text-gray-500">
                    {segment.label} · 占人群 {pct(segment.share)}
                  </p>
                  <p className="mt-1 text-lg text-gray-800">{(segment.conversion * 100).toFixed(0)}%</p>
                  <p className="mt-0.5 text-[11px] text-gray-400">最后两轮的平均转化率</p>
                </div>
              ))}
            </div>
          </section>

          {review ? (
            <>
              <section className="soft-card p-5">
                <h2 className="text-base">亮点</h2>
                <ul className="mt-3 space-y-3">
                  {review.review.wins.map((item, index) => (
                    <li key={index} className="rounded-xl bg-emerald-50/60 px-4 py-3">
                      <p className="text-sm text-gray-800">{item.point}</p>
                      {item.evidence ? <p className="mt-1 text-[11px] text-emerald-800/80">依据：{item.evidence}</p> : null}
                    </li>
                  ))}
                </ul>
              </section>

              <section className="soft-card p-5">
                <h2 className="text-base">待改进</h2>
                <ul className="mt-3 space-y-3">
                  {review.review.gaps.map((item, index) => (
                    <li key={index} className="rounded-xl bg-amber-50/60 px-4 py-3">
                      <p className="text-sm text-gray-800">{item.point}</p>
                      {item.evidence ? <p className="mt-1 text-[11px] text-amber-800/80">依据：{item.evidence}</p> : null}
                    </li>
                  ))}
                </ul>
              </section>

              <section className="soft-card p-5">
                <h2 className="text-base">下一步</h2>
                <p className="mt-2 text-sm leading-relaxed text-gray-800">{review.review.nextStep}</p>
                {review.review.theory.name ? (
                  <div className="mt-4 rounded-xl border border-indigo-100 bg-white px-4 py-3">
                    <p className="text-xs font-medium text-indigo-700">相关理论 · {review.review.theory.name}</p>
                    <p className="mt-1 text-sm leading-relaxed text-gray-700">{review.review.theory.why}</p>
                  </div>
                ) : null}
              </section>

              <details className="soft-card p-5">
                <summary className="cursor-pointer text-sm text-gray-600">查看事实包（点评的输入，用于核对是否编造）</summary>
                <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-[11px] leading-relaxed text-gray-600">
                  {review.facts}
                </pre>
              </details>
            </>
          ) : (
            <section className="soft-card p-5">
              <h2 className="text-base">点评还没生成</h2>
              <p className="mt-2 text-sm leading-relaxed text-gray-600">
                上面的价格轨迹、能力分数与倾向画像都是纯计算结果，已经可用。点击「生成复盘」会再让模型基于这些事实写一段点评；
                未配置模型时系统会自动用纯计算兜底，不会失败。
              </p>
            </section>
          )}
        </div>
      )}
    </main>
  )
}
