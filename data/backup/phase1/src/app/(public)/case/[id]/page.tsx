import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CheckCircle2, Download, AlertTriangle, CircleSlash } from 'lucide-react'
import { loadCaseBundle } from '@/core/casereview/service'
import { describePlan, objectiveChecks, rubricTable, REVIEWER_AUTHORITY } from '@/core/casereview/rubric'
import { PinnedAgents } from '@/app/_components/pinned-agents'
import { PanelButton } from './panel-button'

export const dynamic = 'force-dynamic'

const LEVEL_STYLE: Record<string, { label: string; className: string; Icon: typeof CheckCircle2 }> = {
  pass: { label: '通过', className: 'bg-emerald-50 text-emerald-700', Icon: CheckCircle2 },
  warn: { label: '待修正', className: 'bg-amber-50 text-amber-700', Icon: AlertTriangle },
  blocker: { label: '硬伤', className: 'bg-rose-50 text-rose-700', Icon: CircleSlash },
}

const GRADE_STYLE: Record<string, string> = {
  A: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  B: 'bg-indigo-50 text-indigo-700 ring-indigo-100',
  C: 'bg-amber-50 text-amber-700 ring-amber-100',
  D: 'bg-rose-50 text-rose-700 ring-rose-100',
}

export default async function CaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const bundle = await loadCaseBundle(id).catch(() => null)
  if (!bundle) notFound()

  const plan = bundle.plan
  // 硬检查不依赖模型，任何时候都能给学生看
  const { findings, economics } = objectiveChecks(plan)
  const review = bundle.review
  const verdict = review?.verdict ?? null
  const chair = review?.chair ?? null

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <p className="text-sm font-medium text-indigo-700">方案评审课</p>
        <h1 className="mt-2 text-3xl">{plan.brand}</h1>
        <p className="mt-3 max-w-3xl leading-relaxed">{plan.positioning}</p>
        <p className="mt-2 text-sm text-gray-500">
          {bundle.session.student_name ?? bundle.session.student_id}
          {plan.caseName ? `｜案例《${plan.caseName}》` : ''}
        </p>
      </header>

      <section aria-label="方案与硬检查" className="grid gap-6 lg:grid-cols-5">
        <article className="soft-card p-6 lg:col-span-2">
          <h2 className="text-base">方案原文</h2>
          <pre className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-600">{describePlan(plan)}</pre>
        </article>

        <article className="soft-card p-6 lg:col-span-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base">平台的硬检查</h2>
            <span className="soft-badge bg-slate-100 text-gray-600">确定性计算，不看模型</span>
          </div>
          <ul className="mt-4 space-y-3">
            {findings.map((finding) => {
              const style = LEVEL_STYLE[finding.level] ?? LEVEL_STYLE.pass
              const { Icon } = style
              return (
                <li key={finding.key} className="flex gap-3">
                  <span className={`soft-badge mt-0.5 shrink-0 ${style.className}`}>
                    <Icon aria-hidden="true" size={12} />
                    {style.label}
                  </span>
                  <div>
                    <p className="text-sm text-gray-700">
                      <span className="font-medium">{finding.label}：</span>
                      {finding.detail}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
          <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-gray-100 pt-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-gray-400">单件贡献毛利</dt>
              <dd className="mt-0.5 font-medium text-gray-800">{economics.contribution} 元</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-400">获客成本</dt>
              <dd className="mt-0.5 font-medium text-gray-800">{economics.cac} 元 / 人</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-400">回本所需购买次数</dt>
              <dd className="mt-0.5 font-medium text-gray-800">{economics.paybackOrders === null ? '不可能回本' : `${economics.paybackOrders} 次`}</dd>
            </div>
          </dl>
        </article>
      </section>

      <section aria-label="评审结果" className="mt-10">
        {review ? (
          <div className="flex flex-wrap items-center gap-3">
            <PanelButton sessionId={id} hasReview />
            <a className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" href={`/api/case/${id}`}>
              <Download aria-hidden="true" size={15} />
              导出评审报告（JSON）
            </a>
            {review.scored ? null : (
              <span className="text-xs text-amber-700">这次没有评审给出可用分数，综合分不成立，只有硬检查结论有效。</span>
            )}
          </div>
        ) : (
          <div className="soft-card p-6">
            <h2 className="text-base">还没有召集评审团</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-600">
              四位评审会同时读这份方案，各管一段职权：财务看经济性与风险，消费者看洞察与定位，竞品看定位守不守得住，
              渠道看执行与止损。主持人不重新打分，只负责把冲突整理成下一步。
            </p>
            <div className="mt-4">
              <PanelButton sessionId={id} hasReview={false} />
            </div>
          </div>
        )}
      </section>

      {review && verdict && chair ? (
        <>
          <section aria-label="综合结论" className="mt-6 grid gap-6 lg:grid-cols-3">
            <article className="soft-card flex flex-col p-6">
              <p className="text-xs text-gray-400">综合分（按公开权重复算）</p>
              {review.scored ? (
                <>
                  <p className="mt-1 text-4xl font-semibold text-gray-800">{verdict.total}</p>
                  <span className={`soft-badge mt-3 w-fit ring-1 ${GRADE_STYLE[verdict.grade]}`}>
                    {verdict.grade} · {verdict.gradeLabel}
                  </span>
                  {verdict.cappedBy ? <p className="mt-2 text-xs leading-relaxed text-amber-700">{verdict.cappedBy}</p> : null}
                </>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-gray-500">评审团未给出分数，本次不计算综合分。</p>
              )}
            </article>

            <article className="soft-card p-6 lg:col-span-2">
              <h2 className="text-base">维度得分</h2>
              <ul className="mt-4 space-y-3">
                {verdict.dimensions.map((dimension) => (
                  <li key={dimension.key}>
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="text-gray-700">
                        {dimension.label}
                        <span className="ml-2 text-xs text-gray-400">权重 {(dimension.weight * 100).toFixed(0)}%</span>
                      </span>
                      <span className="font-medium text-gray-800">{dimension.score}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-indigo-500"
                        style={{ width: `${Math.max(0, Math.min(100, dimension.score))}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          </section>

          <section aria-label="主持人总评" className="mt-6 soft-card p-6">
            <h2 className="text-lg">主持人总评</h2>
            <p className="mt-2 max-w-3xl leading-relaxed text-gray-700">{chair.headline}</p>
            <ol className="mt-5 space-y-4">
              {chair.topFixes.map((fix, index) => (
                <li key={`${fix.fix}-${index}`} className="flex gap-3">
                  <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-gray-800">{fix.fix}</p>
                    {fix.why ? <p className="mt-1 text-xs leading-relaxed text-gray-500">{fix.why}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
            {chair.clash ? (
              <p className="mt-5 rounded-2xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-gray-600">
                <span className="font-medium text-gray-700">评审之间的分歧：</span>
                {chair.clash}
              </p>
            ) : null}
            <div className="mt-5 grid gap-4 border-t border-gray-100 pt-5 sm:grid-cols-2">
              <div>
                <p className="text-xs text-gray-400">对应理论</p>
                <p className="mt-1 text-sm font-medium text-gray-800">{chair.theory.name}</p>
                <p className="mt-1 text-xs leading-relaxed text-gray-500">{chair.theory.why}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400">下一步只做一件事</p>
                <p className="mt-1 text-sm leading-relaxed text-gray-700">{chair.nextStep}</p>
              </div>
            </div>
            {review.source === 'fallback' ? (
              <p className="mt-4 text-xs text-amber-700">本次主持汇总退回模板：模型未配置或调用失败，上面只有硬检查结论可用。</p>
            ) : null}
          </section>

          <section aria-label="评审团" className="mt-6 grid gap-4 sm:grid-cols-2">
            {review.panel.map((opinion) => (
              <article key={opinion.reviewer} className="soft-card p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base">{opinion.reviewerName}</h2>
                  <span className="soft-badge ml-auto bg-slate-100 text-gray-600">
                    职权 {Object.keys(REVIEWER_AUTHORITY[opinion.reviewer].remit).length} 项
                  </span>
                </div>
                {opinion.degraded ? (
                  <p className="mt-3 text-sm text-amber-700">这位评审没有给出意见（模型不可用或未按契约返回）。</p>
                ) : (
                  <>
                    <p className="mt-2 text-sm leading-relaxed text-gray-700">{opinion.verdict}</p>
                    <ul className="mt-3 flex flex-wrap gap-2">
                      {opinion.scores.map((score) => (
                        <li key={score.dimension} className="rounded-xl bg-slate-50 px-3 py-1.5 text-xs text-gray-600">
                          {score.dimension} <span className="font-semibold text-gray-800">{score.score}</span>
                        </li>
                      ))}
                    </ul>
                    <ul className="mt-3 space-y-2">
                      {opinion.points.map((point, index) => (
                        <li key={`${opinion.reviewer}-${index}`} className="text-sm leading-relaxed text-gray-600">
                          · {point.point}
                          {point.evidence ? <span className="mt-0.5 block text-xs text-gray-400">依据：{point.evidence}</span> : null}
                        </li>
                      ))}
                    </ul>
                    {opinion.question ? (
                      <p className="mt-3 rounded-xl bg-indigo-50/60 px-3 py-2 text-xs leading-relaxed text-indigo-900">
                        追问：{opinion.question}
                      </p>
                    ) : null}
                  </>
                )}
              </article>
            ))}
          </section>

          <section aria-label="评分表" className="mt-6 soft-card p-6">
            <h2 className="text-base">评分表（可以自己复算）</h2>
            <p className="mt-1 text-sm text-gray-500">
              维度得分 = Σ（评审打分 × 该评审在此维度的职权权重）。每位评审的职权权重在同一维度上合计为 1，所以不会因为某位评审缺席而被稀释。
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-400">
                    <th className="pb-2 font-normal">维度</th>
                    <th className="pb-2 font-normal">权重</th>
                    <th className="pb-2 font-normal">打分来源</th>
                    <th className="pb-2 font-normal">得分</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rubricTable().map((row) => (
                    <tr key={row.dimension.key}>
                      <td className="py-2 text-gray-700">{row.dimension.label}</td>
                      <td className="py-2 text-gray-500">{(row.dimension.weight * 100).toFixed(0)}%</td>
                      <td className="py-2 text-xs text-gray-500">
                        {row.authority.map((item) => `${item.reviewer} ${(item.weight * 100).toFixed(0)}%`).join(' / ')}
                      </td>
                      <td className="py-2 font-medium text-gray-800">
                        {verdict.dimensions.find((item) => item.key === row.dimension.key)?.score ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}

      <PinnedAgents versions={bundle.session.agent_versions} sessionId={id} className="mt-8" />

      <div className="mt-10 flex flex-wrap gap-3">
        <Link className="soft-btn soft-btn-secondary min-h-11 px-4" href="/case">
          再交一份方案
        </Link>
        <Link className="soft-btn soft-btn-ghost min-h-11 px-4" href="/me">
          我的全部记录
        </Link>
      </div>
    </main>
  )
}
