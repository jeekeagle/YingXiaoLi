import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadTrial, VERDICT_LABEL } from '@/core/trial/service'
import { FLAW_LABEL } from '@/content/evidence-trial-seed'
import { ReportView, ChallengeForm, ChallengeList, CrossForm, SettleForm } from '../trial-board'

export const dynamic = 'force-dynamic'

export default async function TrialSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let bundle
  try {
    bundle = await loadTrial(id)
  } catch {
    notFound()
  }

  const { session, stages, stageIndex, report, dataTable, challenges, round, totalRounds, score, referee } = bundle
  const challengedIds = challenges.map((challenge) => challenge.sentenceId)
  const stageKey = stages[stageIndex]?.key ?? 'read'
  const settled = session.status === 'completed' || Boolean(score)

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">证据质证课</p>
        <h1 className="mt-2 text-2xl">{bundle.mode.name}</h1>
        <ol className="mt-4 flex flex-wrap gap-2 text-xs">
          {stages.map((stage, index) => (
            <li
              key={stage.key}
              className={`rounded-full px-3 py-1 ${
                index === stageIndex ? 'bg-indigo-600 text-white' : index < stageIndex ? 'bg-indigo-50 text-indigo-700' : 'bg-gray-100 text-gray-500'
              }`}
            >
              {stage.title}
            </li>
          ))}
        </ol>
        {stages[stageIndex]?.guidance ? (
          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-gray-600">{stages[stageIndex].guidance}</p>
        ) : null}
      </header>

      <div className="grid gap-6">
        <ReportView report={report} dataTable={dataTable} challengedIds={challengedIds} />

        {settled ? null : stageKey === 'challenge' || stageKey === 'read' ? (
          <ChallengeForm
            sessionId={id}
            report={report}
            challengedIds={challengedIds}
            round={round}
            totalRounds={totalRounds}
          />
        ) : null}

        <ChallengeList challenges={challenges} mode={stageKey === 'cross' ? 'cross' : 'read'} />

        {settled ? null : stageKey === 'cross' ? <CrossForm sessionId={id} challenges={challenges} /> : null}

        {/* 还在指认回合里、但已经指认过的：允许提前进入交叉质证——
            学生觉得「我已经有把握了」也是判断，不该逼他凑满三回合。 */}
        {settled ? null : (stageKey === 'read' || stageKey === 'challenge') && challenges.length ? (
          <section className="soft-card p-6">
            <h2 className="text-lg">进入交叉质证</h2>
            <p className="mt-1 text-sm text-gray-500">指认够了就进入下一步：逐条决定坚持还是撤回，然后判分。</p>
            <div className="mt-4">
              <CrossForm sessionId={id} challenges={challenges} />
            </div>
          </section>
        ) : null}

        {settled ? null : stageKey === 'verdict' ? (
          <section className="soft-card p-6">
            <h2 className="text-lg">判分</h2>
            <p className="mt-1 text-sm text-gray-500">确认过坚持与撤回之后，就可以判分。</p>
            <div className="mt-4">
              <SettleForm sessionId={id} />
            </div>
          </section>
        ) : null}

        {score ? (
          <section className="soft-card p-6">
            <h2 className="text-lg">
              判分：{score.total} / {score.max} 分
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              命中 {score.hits} 条、半命中 {score.halves} 条、误判 {score.misses} 条、撤回 {score.withdrawn} 条、漏报 {score.missed.length} 条。
              判分由公开规则计算，可逐项复算。
            </p>

            {referee ? (
              <div className="mt-4 rounded-2xl bg-indigo-50/70 p-4 text-sm leading-relaxed">
                <p className="font-medium text-indigo-900">{referee.headline}</p>
                <p className="mt-2 text-gray-700">{referee.pattern}</p>
                <p className="mt-2 text-gray-700">下一步：{referee.nextStep}</p>
              </div>
            ) : null}

            <h3 className="mt-6 text-sm font-medium text-gray-700">逐条判定</h3>
            <ul className="mt-2 grid gap-2">
              {score.items.map((item) => (
                <li key={item.challengeId} className="rounded-xl bg-gray-50 px-3 py-2 text-sm">
                  <span className="mr-2 font-mono text-xs text-gray-400">
                    {item.sentenceId}｜第 {item.round} 回合
                  </span>
                  <span className="font-medium text-gray-700">{VERDICT_LABEL[item.verdict]}</span>
                  <span className="ml-2 text-gray-500">（{item.score > 0 ? `+${item.score}` : item.score} 分）</span>
                  <p className="mt-1 text-gray-600">{item.note}</p>
                </li>
              ))}
            </ul>

            {score.missed.length ? (
              <>
                <h3 className="mt-6 text-sm font-medium text-gray-700">漏报（这几句话确实有问题）</h3>
                <ul className="mt-2 grid gap-2">
                  {score.missed.map((item) => (
                    <li key={item.sentenceId} className="rounded-xl bg-amber-50/70 px-3 py-2 text-sm">
                      <span className="mr-2 font-mono text-xs text-gray-500">{item.sentenceId}</span>
                      <span className="font-medium text-amber-900">{FLAW_LABEL[item.flaw]}</span>
                      <p className="mt-1 text-gray-700">原句：{item.sentence}</p>
                      <p className="mt-1 text-gray-600">为什么站不住：{item.whyFlawed}</p>
                      <p className="mt-1 text-gray-600">要补上什么：{item.needToFix}</p>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            {score.wrong.length ? (
              <>
                <h3 className="mt-6 text-sm font-medium text-gray-700">误判（这些句子站得住）</h3>
                <ul className="mt-2 grid gap-2">
                  {score.wrong.map((item) => (
                    <li key={item.sentenceId} className="rounded-xl bg-gray-50 px-3 py-2 text-sm">
                      <span className="mr-2 font-mono text-xs text-gray-500">{item.sentenceId}</span>
                      <span>{item.sentence}</span>
                      <p className="mt-1 text-gray-600">它撑得起：{item.whatItSupports}</p>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        ) : null}

        <p className="text-sm text-gray-400">
          <Link className="hover:underline" href="/trial">
            回到证据质证课
          </Link>
        </p>
      </div>
    </main>
  )
}
