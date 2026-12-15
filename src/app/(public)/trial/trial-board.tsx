'use client'

import { useActionState, useMemo, useState } from 'react'
import { submitTrialRound, decideTrialChallenges, settleTrialSession, type TrialState } from './actions'
import type { Challenge } from '@/core/trial/service'
import { CHALLENGE_KINDS, FLAW_LABEL, MAX_CHALLENGES_PER_ROUND, type FlawKind } from '@/content/evidence-trial-seed'

const initial: TrialState = {}

export interface PublicSentenceView {
  id: string
  section: string
  text: string
  cites: string[]
  sampleScopeLabel: string
}

/** 报告 + 数据表：只读，学生质证时的全部依据 */
export function ReportView({
  report,
  dataTable,
  challengedIds,
}: {
  report: PublicSentenceView[]
  dataTable: string
  challengedIds: string[]
}) {
  const sections = useMemo(() => {
    const map = new Map<string, PublicSentenceView[]>()
    for (const sentence of report) map.set(sentence.section, [...(map.get(sentence.section) ?? []), sentence])
    return [...map.entries()]
  }, [report])

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
      <section className="soft-card p-6">
        <h2 className="text-lg">结论报告</h2>
        <p className="mt-1 text-sm text-gray-500">句首的编号是你指认时要用的。括号里是这句话依据的数据口径。</p>
        <div className="mt-4 grid gap-4">
          {sections.map(([section, sentences]) => (
            <div key={section}>
              <h3 className="text-sm font-medium text-gray-700">{section}</h3>
              <ul className="mt-2 grid gap-2">
                {sentences.map((sentence) => {
                  const challenged = challengedIds.includes(sentence.id)
                  return (
                    <li
                      key={sentence.id}
                      className={`rounded-xl px-3 py-2 text-sm leading-relaxed ${
                        challenged ? 'bg-indigo-50/80 ring-1 ring-indigo-200' : 'bg-gray-50'
                      }`}
                    >
                      <span className="mr-2 font-mono text-xs text-gray-400">{sentence.id}</span>
                      <span>{sentence.text}</span>
                      <span className="ml-2 text-xs text-gray-400">
                        （依据：{sentence.cites.join('、')}｜{sentence.sampleScopeLabel}）
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="soft-card p-6">
        <h2 className="text-lg">数据表</h2>
        <p className="mt-1 text-sm text-gray-500">
          这是唯一可核对的事实来源。报告里每一句话的证据都在这里——找不到的、或者找到了但撑不起那句话的，就是你指认的对象。
        </p>
        <pre className="mt-4 max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-xl bg-gray-50 p-4 text-xs leading-relaxed text-gray-700">
          {dataTable}
        </pre>
      </section>
    </div>
  )
}

/** 一行指认输入 */
interface Draft {
  sentenceId: string
  kind: FlawKind
  reason: string
}

export function ChallengeForm({
  sessionId,
  report,
  challengedIds,
  round,
  totalRounds,
}: {
  sessionId: string
  report: PublicSentenceView[]
  challengedIds: string[]
  round: number
  totalRounds: number
}) {
  const [state, action, pending] = useActionState(submitTrialRound, initial)
  const [drafts, setDrafts] = useState<Draft[]>([{ sentenceId: '', kind: 'observation_as_inference', reason: '' }])

  const available = report.filter((sentence) => !challengedIds.includes(sentence.id))
  const full = drafts.length >= MAX_CHALLENGES_PER_ROUND

  const items = useMemo(
    () => drafts.filter((draft) => draft.sentenceId && draft.reason.trim().length >= 4),
    [drafts],
  )

  if (round > totalRounds) {
    return (
      <section className="soft-card p-6">
        <h2 className="text-lg">回合已用尽</h2>
        <p className="mt-2 text-sm text-gray-600">进入下一步：逐条决定坚持还是撤回。</p>
      </section>
    )
  }

  return (
    <section className="soft-card p-6">
      <h2 className="text-lg">
        第 {round} / {totalRounds} 回合 · 指认
      </h2>
      <p className="mt-1 text-sm text-gray-500">
        每回合最多 {MAX_CHALLENGES_PER_ROUND} 条。每提交一条，报告作者会立刻拿数据表反驳——他的反驳只引用数据表。
      </p>

      <form action={action} className="mt-5 grid gap-4">
        <input type="hidden" name="sessionId" value={sessionId} />
        <input type="hidden" name="items" value={JSON.stringify(items)} />

        {drafts.map((draft, index) => (
          <div key={index} className="rounded-2xl border border-gray-100 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm text-gray-600">
                指认哪一句
                <select
                  className="soft-input"
                  value={draft.sentenceId}
                  onChange={(event) =>
                    setDrafts((prev) => prev.map((item, i) => (i === index ? { ...item, sentenceId: event.target.value } : item)))
                  }
                >
                  <option value="">选择一句…</option>
                  {available.map((sentence) => (
                    <option key={sentence.id} value={sentence.id}>
                      {sentence.id}　{sentence.text.slice(0, 26)}…
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm text-gray-600">
                它属于哪一类问题
                <select
                  className="soft-input"
                  value={draft.kind}
                  onChange={(event) =>
                    setDrafts((prev) => prev.map((item, i) => (i === index ? { ...item, kind: event.target.value as FlawKind } : item)))
                  }
                >
                  {CHALLENGE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {FLAW_LABEL[kind]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="mt-3 grid gap-1 text-sm text-gray-600">
              理由：这句话缺的是哪一个事实
              <textarea
                className="soft-input min-h-20"
                value={draft.reason}
                maxLength={400}
                placeholder="例如：B 店同期也降了价，销量却下降，所以「降价导致销量高」不成立。"
                onChange={(event) =>
                  setDrafts((prev) => prev.map((item, i) => (i === index ? { ...item, reason: event.target.value } : item)))
                }
              />
            </label>
            {drafts.length > 1 ? (
              <button
                type="button"
                className="mt-2 text-xs text-gray-400 hover:text-red-600"
                onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== index))}
              >
                去掉这一条
              </button>
            ) : null}
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-3">
          {full ? null : (
            <button
              type="button"
              className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm"
              onClick={() => setDrafts((prev) => [...prev, { sentenceId: '', kind: 'observation_as_inference', reason: '' }])}
            >
              再指认一条
            </button>
          )}
          <button className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending || !items.length}>
            {pending ? '作者正在反驳…' : `提交本回合（${items.length} 条）`}
          </button>
          <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
            {state.error ?? ''}
          </span>
        </div>
      </form>
    </section>
  )
}

/** 已提交的指认 + 作者的反驳 */
export function ChallengeList({
  challenges,
  mode,
}: {
  challenges: Challenge[]
  mode: 'read' | 'cross'
}) {
  if (!challenges.length) {
    return (
      <section className="soft-card p-6">
        <h2 className="text-lg">你的指认</h2>
        <p className="mt-2 text-sm text-gray-500">还没有指认任何句子。</p>
      </section>
    )
  }
  return (
    <section className="soft-card p-6">
      <h2 className="text-lg">你的指认与作者的反驳</h2>
      <ul className="mt-4 grid gap-4">
        {challenges.map((challenge) => (
          <li key={challenge.id} className="rounded-2xl border border-gray-100 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-600">
                {challenge.sentenceId}
              </span>
              <span className="rounded-lg bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">
                {FLAW_LABEL[challenge.kind]}
              </span>
              <span className="text-xs text-gray-400">第 {challenge.round} 回合</span>
              {challenge.withdrawn ? (
                <span className="rounded-lg bg-gray-200 px-2 py-0.5 text-xs text-gray-600">已撤回</span>
              ) : null}
            </div>
            <p className="mt-2 text-sm leading-relaxed text-gray-700">你的理由：{challenge.reason}</p>
            <div className="mt-3 rounded-xl bg-gray-50 px-3 py-2 text-sm leading-relaxed text-gray-600">
              <span className="font-medium text-gray-700">作者反驳：</span>
              {challenge.degraded ? '（这一次作者没有给出辩护。）' : challenge.rebuttal || '（作者没有给出辩护。）'}
              {challenge.question ? <span className="mt-1 block text-gray-500">他问你：{challenge.question}</span> : null}
            </div>
            {mode === 'cross' ? null : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** 交叉质证：逐条决定坚持还是撤回 */
export function CrossForm({ sessionId, challenges }: { sessionId: string; challenges: Challenge[] }) {
  const [state, action, pending] = useActionState(decideTrialChallenges, initial)
  // 每条都必须显式选「坚持」或「撤回」。不用默认值：
  // 默认「坚持」等于替他做了判断，而这一步恰恰是这一课唯一要他自己做的判断。
  const [decided, setDecided] = useState<Record<string, boolean>>({})

  const decisions = challenges.map((challenge) => ({
    challengeId: challenge.id,
    withdraw: decided[challenge.id] ?? Boolean(challenge.withdrawn),
  }))
  const pendingCount = challenges.filter((challenge) => decided[challenge.id] === undefined && !challenge.withdrawn).length

  return (
    <section className="soft-card p-6">
      <h2 className="text-lg">坚持还是撤回</h2>
      <p className="mt-1 text-sm text-gray-500">
        看过作者的反驳之后，逐条决定。撤回的指认不计分——误判的撤回不扣分，命中的撤回会丢掉得分。这一步没有人替你判断。
      </p>

      <form action={action} className="mt-5 grid gap-4">
        <input type="hidden" name="sessionId" value={sessionId} />
        <input type="hidden" name="decisions" value={JSON.stringify(decisions)} />

        <ul className="grid gap-3">
          {challenges.map((challenge) => {
            const value = decided[challenge.id]
            const chosen = value === undefined ? (challenge.withdrawn ? 'withdraw' : null) : value ? 'withdraw' : 'keep'
            return (
              <li key={challenge.id} className="rounded-2xl border border-gray-100 p-4">
                <p className="text-sm text-gray-700">
                  <span className="mr-2 font-mono text-xs text-gray-400">{challenge.sentenceId}</span>
                  {FLAW_LABEL[challenge.kind]}
                </p>
                <p className="mt-1 text-sm text-gray-500">{challenge.reason}</p>
                {challenge.rebuttal ? (
                  <p className="mt-2 rounded-xl bg-gray-50 px-3 py-2 text-sm text-gray-600">
                    <span className="font-medium text-gray-700">作者反驳：</span>
                    {challenge.rebuttal}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`${challenge.sentenceId} 的决定`}>
                  <button
                    type="button"
                    aria-pressed={chosen === 'keep'}
                    className={`soft-btn min-h-9 px-4 text-sm ${
                      chosen === 'keep' ? 'soft-btn-primary' : 'soft-btn-secondary'
                    }`}
                    onClick={() => setDecided((prev) => ({ ...prev, [challenge.id]: false }))}
                  >
                    坚持这条指认
                  </button>
                  <button
                    type="button"
                    aria-pressed={chosen === 'withdraw'}
                    className={`soft-btn min-h-9 px-4 text-sm ${
                      chosen === 'withdraw' ? 'soft-btn-primary' : 'soft-btn-secondary'
                    }`}
                    onClick={() => setDecided((prev) => ({ ...prev, [challenge.id]: true }))}
                  >
                    撤回
                  </button>
                </div>
              </li>
            )
          })}
        </ul>

        <div className="flex flex-wrap items-center gap-3">
          <button className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending || pendingCount > 0}>
            {pending ? '正在记录…' : pendingCount > 0 ? `还有 ${pendingCount} 条没决定` : '确认这些决定'}
          </button>
          <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
            {state.error ?? ''}
          </span>
        </div>
      </form>
    </section>
  )
}

/** 结算按钮 */
export function SettleForm({ sessionId }: { sessionId: string }) {
  const [state, action, pending] = useActionState(settleTrialSession, initial)
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="sessionId" value={sessionId} />
      <button className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
        {pending ? '正在判分…' : '判分'}
      </button>
      <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
        {state.error ?? ''}
      </span>
    </form>
  )
}
