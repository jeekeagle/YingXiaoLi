import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadCounterfactual, listCounterfactualMessages } from '@/core/counterfactual/service'
import { RunForm, DiffView, AttributionForm, ProbeForm, type RunView } from '../cf-board'

export const dynamic = 'force-dynamic'

export default async function CounterfactualSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let bundle
  try {
    bundle = await loadCounterfactual(id)
  } catch {
    notFound()
  }

  const { session, stages, stageIndex, shift, runs, attributions, crowdSize } = bundle
  const messages = await listCounterfactualMessages(id)
  const probes = messages.filter((message) => message.role === 'agent' || message.role === 'student').filter((message) => message.kind === 'chat')

  const runViews: RunView[] = runs.map((run) => ({
    round: run.round,
    shiftLabel: run.shift.label,
    base: {
      meShare: run.base.metrics.meShare,
      profit: run.base.metrics.profit,
      units: run.base.metrics.units,
      conversionRate: run.base.metrics.conversionRate,
    },
    shifted: {
      meShare: run.shifted.metrics.meShare,
      profit: run.shifted.metrics.profit,
      units: run.shifted.metrics.units,
      conversionRate: run.shifted.metrics.conversionRate,
    },
    structural: run.structural,
    alt: run.alt ? { meShare: run.alt.metrics.meShare, profit: run.alt.metrics.profit } : null,
    decision: run.decision,
  }))

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">反事实拆解课</p>
        <h1 className="mt-2 text-2xl">
          {shift ? `改动条件：${shift.label}` : bundle.mode.name}
        </h1>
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
        {shift ? (
          <section className="soft-card p-6">
            <h2 className="text-lg">两个世界</h2>
            <p className="mt-1 text-sm text-gray-600">{shift.describe}</p>
            <p className="mt-2 text-sm text-gray-500">
              人群 {crowdSize || '—'} 人、本局随机种子 {session.seed}、你的决策——三样完全相同。
            </p>
          </section>
        ) : null}

        <RunForm sessionId={id} shiftLabel={shift?.label ?? '未指定'} />

        <DiffView runs={runViews} />

        {runs.length ? <AttributionForm sessionId={id} rounds={runs.map((run) => run.round)} /> : null}

        {attributions.length ? (
          <section className="soft-card p-6">
            <h2 className="text-lg">你已经写下的归因</h2>
            <ul className="mt-3 grid gap-3">
              {attributions.map((item) => (
                <li key={item.round} className="rounded-xl bg-gray-50 px-4 py-3 text-sm">
                  <p className="font-medium text-gray-700">第 {item.round} 次</p>
                  <p className="mt-1 text-gray-700">{item.judgment}</p>
                  {item.structuralNote ? <p className="mt-1 text-gray-600">结构性：{item.structuralNote}</p> : null}
                  {item.decisionNote ? <p className="mt-1 text-gray-600">决策性：{item.decisionNote}</p> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <ProbeForm sessionId={id} />

        {probes.length ? (
          <section className="soft-card p-6">
            <h2 className="text-lg">追问记录</h2>
            <ul className="mt-3 grid gap-3">
              {probes.map((message) => (
                <li key={message.id} className="rounded-xl bg-gray-50 px-4 py-3 text-sm">
                  <span className="font-medium text-gray-700">{message.role === 'student' ? '你' : '追问者'}：</span>
                  <span className="text-gray-700">{message.content}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p className="text-sm text-gray-400">
          <Link className="hover:underline" href="/counterfactual">
            回到反事实拆解课
          </Link>
        </p>
      </div>
    </main>
  )
}
