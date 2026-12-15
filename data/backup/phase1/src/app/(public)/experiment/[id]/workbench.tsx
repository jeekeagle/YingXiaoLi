'use client'

import { useActionState, useMemo, useRef } from 'react'
import { decide, type DecideState } from '../actions'
import type { RoundRecord, WorldState } from '@/core/types'
import type { SessionScenario } from '@/core/experiment/scenario'
import { BinaryDots } from './reaction-dots'

const initialDecide: DecideState = {}

interface MessageView {
  id: string
  role: string
  speaker: string | null
  content: string
  kind: string
  payload: Record<string, unknown> | null
}

const CNY = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })

export function Workbench({
  sessionId,
  status,
  scenario,
  state,
  totalRounds,
  crowdSize,
  stageGuidance,
  acceptsDecision = true,
  messages,
}: {
  sessionId: string
  status: string
  scenario: SessionScenario
  state: WorldState
  totalRounds: number
  crowdSize: number
  stageGuidance: string
  /** 当前阶段是否接收决策。没挂人群的阶段（读题、诊断、复盘）不该出现表单 */
  acceptsDecision?: boolean
  messages: MessageView[]
}) {
  const [decideState, decideAction, pending] = useActionState(decide, initialDecide)
  const formRef = useRef<HTMLFormElement>(null)

  const cumulative = useMemo(() => {
    const history = (state.history ?? []) as RoundRecord[]
    const profit = history.reduce((acc, record) => acc + Number(record.after.profit ?? 0), 0)
    const revenue = history.reduce((acc, record) => acc + Number(record.after.revenue ?? 0), 0)
    const units = history.reduce((acc, record) => acc + Number(record.after.units ?? 0), 0)
    return { profit, revenue, units, history }
  }, [state.history])

  const last = cumulative.history[cumulative.history.length - 1]
  const lastConversion = last ? Number(last.after.conversionRate ?? 0) : 0
  const finished = status === 'completed' || state.round >= totalRounds

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
      <aside className="space-y-5 lg:sticky lg:top-6 lg:self-start">
        <section className="soft-card p-5">
          <h2 className="text-base">市场现状</h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-gray-500">累计利润</dt>
              <dd className={`mt-1 text-xl ${cumulative.profit >= 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                ¥{CNY.format(cumulative.profit)}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">上轮转化率</dt>
              <dd className="mt-1 text-xl text-gray-800">{(lastConversion * 100).toFixed(1)}%</dd>
            </div>
            <div>
              <dt className="text-gray-500">累计销量</dt>
              <dd className="mt-1 text-gray-800">{CNY.format(cumulative.units)} 件</dd>
            </div>
            <div>
              <dt className="text-gray-500">市场人数</dt>
              <dd className="mt-1 text-gray-800">{crowdSize} 人</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-gray-400">
            基准价 {scenario.basePrice} · 单位成本 {scenario.unitCost} · 每轮预算 {CNY.format(scenario.budget)}
          </p>
          {state.round > 0 ? (
            <a href={`/experiment/${sessionId}/review`} className="mt-3 inline-block text-xs text-indigo-700 hover:underline">
              查看已完成的 {state.round} 轮复盘 →
            </a>
          ) : null}
        </section>

        {!acceptsDecision ? (
          // 读题、诊断、复盘这类阶段没有挂人群，也就没有结算。
          // 这时给一张表单只会让学生以为「这里也要交决策」——点了也只会被拒。
          <section className="soft-card p-5">
            <h2 className="text-base">本阶段不接收决策</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              这一步没有数字人做选择，所以没有可提交的方案。上面写着你这一步要做什么；
              做完了进入下一阶段。
            </p>
          </section>
        ) : finished ? (
          <section className="soft-card p-5">
            <h2 className="text-base">实验已结束</h2>
            <p className="mt-2 text-sm text-gray-600">
              四轮决策已全部结算。右侧保留了每一轮的事实、发言与理论；把利润曲线和自己当初的假设对照着看。
            </p>
            <a href={`/experiment/${sessionId}/review`} className="soft-btn soft-btn-primary mt-4 inline-flex min-h-10 items-center px-4 text-sm">
              查看复盘与能力画像
            </a>
          </section>
        ) : (
          <section className="soft-card p-5">
            <h2 className="text-base">第 {state.round + 1} 轮决策</h2>
            {stageGuidance ? <p className="mt-1 text-xs leading-relaxed text-gray-500">{stageGuidance}</p> : null}
            <form ref={formRef} action={decideAction} className="mt-4 space-y-4">
              <input type="hidden" name="sessionId" value={sessionId} />
              <label className="block text-sm text-gray-600">
                定价（元）
                <input
                  name="price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="soft-input mt-1 w-full"
                  defaultValue={state.variables.price ?? scenario.basePrice}
                  required
                />
              </label>
              <label className="block text-sm text-gray-600">
                投放花费（本轮预算上限 {CNY.format(scenario.budget)}）
                <input
                  name="campaignSpend"
                  type="number"
                  step="100"
                  min="0"
                  max={scenario.budget}
                  className="soft-input mt-1 w-full"
                  // 默认值必须落在 step=100 的整数倍上，否则浏览器原生校验会拦下
                  // 整个表单的提交（26667 不是 100 的倍数）。而提交按钮不会变灰、
                  // 也没有任何提示出现在按钮附近——学生只会以为「点了没反应」。
                  // 预算不整除时向下取整到 step 的倍数：宁可少一点，也不能卡住提交。
                  defaultValue={Math.floor(scenario.budget / 3 / 100) * 100 || 100}
                  required
                />
              </label>
              <label className="block text-sm text-gray-600">
                服务质量（0–1，0.5 为行业平均）
                <input
                  name="serviceQuality"
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  className="soft-input mt-1 w-full"
                  defaultValue="0.5"
                  required
                />
              </label>
              <button className="soft-btn soft-btn-primary min-h-11 w-full" type="submit" disabled={pending}>
                {pending ? '结算中，消费者正在反应…' : '提交并结算'}
              </button>
              <span role={decideState.error ? 'alert' : undefined} aria-live="polite" className="block text-sm text-red-600">
                {decideState.error ?? ''}
              </span>
            </form>
          </section>
        )}

        {cumulative.history.length ? (
          <section className="soft-card overflow-hidden">
            <h2 className="px-5 pt-5 text-base">决策序列</h2>
            <table className="mt-3 w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr>
                  <th className="px-5 py-2 font-normal">轮</th>
                  <th className="px-2 py-2 font-normal">定价</th>
                  <th className="px-2 py-2 font-normal">销量</th>
                  <th className="px-5 py-2 font-normal">利润</th>
                </tr>
              </thead>
              <tbody>
                {cumulative.history.map((record) => (
                  <tr key={record.round} className="border-t border-gray-100">
                    <td className="px-5 py-2 text-gray-500">{record.round}</td>
                    <td className="px-2 py-2">{String(record.decision.price ?? '—')}</td>
                    <td className="px-2 py-2">{CNY.format(Number(record.after.units ?? 0))}</td>
                    <td className={`px-5 py-2 ${Number(record.after.profit ?? 0) >= 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      ¥{CNY.format(Number(record.after.profit ?? 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </aside>

      <section aria-label="实验过程" className="soft-card flex max-h-[80vh] flex-col p-4 sm:p-6">
        <h2 className="mb-4 text-base">实验过程</h2>
        <ol className="flex-1 space-y-3 overflow-y-auto pr-1">
          {messages.map((message) => (
            <MessageItem key={message.id} message={message} />
          ))}
        </ol>
        <p aria-live="polite" className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-400">
          {decideState.ok ? `第 ${decideState.round} 轮已结算${decideState.completed ? '，实验结束。' : '。'}` : '数值由引擎结算，人物由智能体扮演。'}
        </p>
      </section>
    </div>
  )
}

function MessageItem({ message }: { message: MessageView }) {
  const payload = message.payload ?? {}

  if (message.kind === 'decide') {
    return (
      <li className="ml-auto max-w-[85%] rounded-2xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
        <p className="text-xs font-medium text-indigo-700">你的决策</p>
        <p className="mt-1">{message.content}</p>
      </li>
    )
  }

  if (message.kind === 'settle') {
    const metrics = (payload.metrics ?? {}) as Record<string, number>
    const strata = (payload.strata ?? []) as { label: string; rate: number; population: number }[]
    const mixed = typeof payload.flow === 'string' ? payload.flow : ''
    return (
      <li className="max-w-[92%] rounded-2xl bg-slate-50 px-4 py-3">
        <p className="text-xs font-medium text-gray-500">结算结果</p>

        {/* 点阵在最前：它是这条里唯一能看出「谁」的部分。
            转化率 47% 与「这 282 个人成交」在课堂上是两件事——
            后者才能让学生在下一轮看到「同一批人里先变的是哪一片」。 */}
        {mixed ? (
          <div className="mt-2 rounded-xl bg-white/70 px-3 py-3">
            <BinaryDots flow={mixed} caption={`这一轮，${mixed.length} 个人里有谁买单`} />
          </div>
        ) : null}

        <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Metric label="转化率" value={`${(Number(metrics.conversionRate ?? 0) * 100).toFixed(1)}%`} />
          <Metric label="销量" value={`${CNY.format(Number(metrics.units ?? 0))}`} />
          <Metric label="收入" value={`¥${CNY.format(Number(metrics.revenue ?? 0))}`} />
          <Metric label="利润" value={`¥${CNY.format(Number(metrics.profit ?? 0))}`} danger={Number(metrics.profit ?? 0) < 0} />
        </div>
        {strata.length ? (
          <ul className="mt-3 space-y-1 text-xs text-gray-500">
            {strata.map((item) => (
              <li key={item.label}>
                {item.label}：转化 {(item.rate * 100).toFixed(0)}%（{item.population} 人）
              </li>
            ))}
          </ul>
        ) : null}
      </li>
    )
  }

  if (message.kind === 'event') {
    return (
      <li className="max-w-[92%] rounded-2xl border border-amber-100 bg-amber-50/70 px-4 py-3 text-sm">
        <p className="text-xs font-medium text-amber-700">市场变化</p>
        <p className="mt-1 text-gray-800">{message.content}</p>
        {typeof payload.cause === 'string' ? (
          <p className="mt-2 border-t border-amber-100 pt-2 text-xs text-amber-800">为什么会发生：{payload.cause}</p>
        ) : null}
      </li>
    )
  }

  if (message.kind === 'validity') {
    const byDimension = (payload.byDimension ?? []) as {
      key: string
      name: string
      tvd: number
      status: string
      buckets: { key: string; label: string; target: number; actual: number }[]
    }[]
    return (
      <li className="max-w-[92%] rounded-2xl border border-sky-100 bg-sky-50/50 px-4 py-3 text-sm">
        <p className="text-xs font-medium text-sky-700">人群代表性校验</p>
        <p className="mt-1 leading-relaxed text-gray-800">{message.content}</p>
        {byDimension.length ? (
          <ul className="mt-3 space-y-2">
            {byDimension.map((dimension) => (
              <li key={dimension.key}>
                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-gray-600">{dimension.name}</span>
                  <span className={dimension.status === 'good' ? 'text-emerald-700' : dimension.status === 'tolerable' ? 'text-amber-700' : 'text-rose-700'}>
                    偏离 {dimension.tvd}
                  </span>
                </div>
                <div className="mt-1 flex gap-1">
                  {dimension.buckets.map((bucket) => (
                    <div key={bucket.key} className="flex-1" title={`${bucket.label}：目标 ${(bucket.target * 100).toFixed(0)}%，实际 ${(bucket.actual * 100).toFixed(0)}%`}>
                      <div className="flex h-1.5 overflow-hidden rounded-full bg-gray-200">
                        <div className="bg-sky-400/60" style={{ width: `${Math.min(100, bucket.actual * 100)}%` }} />
                      </div>
                      <p className="mt-1 truncate text-[10px] text-gray-400">
                        {bucket.label} {(bucket.actual * 100).toFixed(0)}%/{((bucket.target * 100) | 0)}%
                      </p>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-3 text-[11px] leading-relaxed text-sky-800/70">
          实际值来自这 600 人的真实构成，目标值来自人群画像。偏离越小，后面的转化率越能代表那个市场。
        </p>
      </li>
    )
  }

  if (message.kind === 'theory') {
    return (
      <li className="max-w-[92%] rounded-2xl border border-indigo-100 bg-white px-4 py-3 text-sm shadow-[var(--soft-shadow-sm)]">
        <p className="text-xs font-medium text-indigo-700">理论浮现</p>
        <p className="mt-1 whitespace-pre-line leading-relaxed text-gray-800">{message.content}</p>
      </li>
    )
  }

  if (message.kind === 'chat') {
    const name = typeof payload.name === 'string' ? payload.name : message.speaker?.startsWith('crowd:') ? '消费者' : '发言者'
    const isCrowd = message.speaker?.startsWith('crowd:') ?? false
    return (
      <li className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm ${isCrowd ? 'bg-emerald-50/60' : 'bg-rose-50/60'}`}>
        <p className={`text-xs font-medium ${isCrowd ? 'text-emerald-700' : 'text-rose-700'}`}>
          {name}
          {typeof payload.stance === 'string' && payload.stance ? ` · ${payload.stance}` : ''}
        </p>
        <p className="mt-1 leading-relaxed text-gray-800">{message.content}</p>
      </li>
    )
  }

  return (
    <li className="max-w-[92%] rounded-2xl bg-white px-4 py-3 text-sm text-gray-600 ring-1 ring-gray-100">
      {message.content}
    </li>
  )
}

function Metric({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div>
      <p className="text-xs text-gray-400">{label}</p>
      <p className={`mt-0.5 ${danger ? 'text-emerald-700' : 'text-gray-800'}`}>{value}</p>
    </div>
  )
}
