'use client'

import { useActionState, useState } from 'react'
import { placeBetAction, type BetActionState } from '../bet-actions'
import type { BetRecord } from '@/content/belief-betting-seed'

const initial: BetActionState = {}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

function biasText(bias: number): string {
  const points = bias * 100
  if (Math.abs(points) < 0.05) return '几乎为零'
  return `${points > 0 ? '押高' : '押低'} ${Math.abs(points).toFixed(1)} 个百分点`
}

/**
 * 下注面板。
 *
 * 页面上的提示语刻意不写「建议区间」——一旦给出建议，学生就会照抄，
 * 偏差恒为零，这一课就废了。所以这里只说规则与宽度限制，不给任何数值暗示。
 */
export function BetPanel({
  sessionId,
  round,
  totalRounds,
  strata,
  pending,
  records,
  disabled,
}: {
  sessionId: string
  round: number
  totalRounds: number
  strata: { key: string; label: string }[]
  pending: { low: number; high: number; stratum: string | null } | null
  records: BetRecord[]
  disabled?: boolean
}) {
  const [state, action, pendingAction] = useActionState(placeBetAction, initial)
  const [low, setLow] = useState(pending ? String(pending.low) : '')
  const [high, setHigh] = useState(pending ? String(pending.high) : '')
  const [stratum, setStratum] = useState(pending?.stratum ?? '')

  const width = (Number(high) || 0) - (Number(low) || 0)
  const widthNote =
    !low || !high
      ? '填了上下界才知道宽度。'
      : width <= 0
        ? '上界必须大于下界。'
        : width < 0.02
          ? `宽度 ${(width * 100).toFixed(1)} 个百分点：太窄，几乎不可能命中。`
          : width > 0.5
            ? `宽度 ${(width * 100).toFixed(1)} 个百分点：太宽，等于没押。`
            : `宽度 ${(width * 100).toFixed(1)} 个百分点。`

  const current = pending ?? state.bet ?? null

  return (
    <section className="soft-card mb-6 p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg">
          第 {Math.min(round, totalRounds)} 轮 · 先下注
        </h2>
        <span className="text-xs text-gray-500">没有下注，这一轮的决策不会被结算。</span>
      </div>
      <p className="mt-1 text-sm text-gray-500">
        写下你赌哪一群人、转化率会落在哪个区间。区间宽度本身是一项判断：太宽等于没押，太窄是过度自信。
      </p>

      {current ? (
        <div className="mt-4 rounded-2xl bg-indigo-50/70 p-4 text-sm">
          <p className="font-medium text-indigo-900">
            本轮已下注：{current.stratum ? `「${strata.find((item) => item.key === current.stratum)?.label ?? current.stratum}」` : '总体'}转化率落在{' '}
            {pct(current.low)}–{pct(current.high)}
          </p>
          <p className="mt-1 text-gray-600">宽度 {((current.high - current.low) * 100).toFixed(1)} 个百分点。现在可以提交决策了。</p>
        </div>
      ) : null}

      {disabled ? null : (
        <form action={action} className="mt-4 grid gap-3">
          <input type="hidden" name="sessionId" value={sessionId} />
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-sm text-gray-600">
              赌哪一群人
              <select name="stratum" className="soft-input" value={stratum} onChange={(event) => setStratum(event.target.value)}>
                <option value="">总体转化率</option>
                {strata.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm text-gray-600">
              下界（0-1）
              <input
                name="low"
                className="soft-input"
                type="number"
                step="0.01"
                min={0}
                max={1}
                required
                value={low}
                onChange={(event) => setLow(event.target.value)}
                placeholder="例如 0.30"
              />
            </label>
            <label className="grid gap-1 text-sm text-gray-600">
              上界（0-1）
              <input
                name="high"
                className="soft-input"
                type="number"
                step="0.01"
                min={0}
                max={1}
                required
                value={high}
                onChange={(event) => setHigh(event.target.value)}
                placeholder="例如 0.45"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button className="soft-btn soft-btn-primary min-h-10 px-5" disabled={pendingAction}>
              {pendingAction ? '正在登记…' : current ? '改这一注' : '下这一注'}
            </button>
            <span className="text-sm text-gray-500">{widthNote}</span>
            <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
              {state.error ?? ''}
            </span>
          </div>
        </form>
      )}

      {records.length ? (
        <div className="mt-6">
          <h3 className="text-sm font-medium text-gray-700">已结算的下注</h3>
          <ul className="mt-2 grid gap-2">
            {records.map((record) => (
              <li key={record.round} className="rounded-xl bg-gray-50 px-3 py-2 text-sm">
                <span className="mr-2 font-mono text-xs text-gray-400">第 {record.round} 轮</span>
                <span className="text-gray-700">
                  {record.stratum ? `「${strata.find((item) => item.key === record.stratum)?.label ?? record.stratum}」` : '总体'}押{' '}
                  {pct(record.low)}–{pct(record.high)}
                </span>
                <span className="ml-2 text-gray-600">实际 {pct(record.actual)}</span>
                <span className={`ml-2 font-medium ${record.hit ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {record.hit ? '落在区间内' : '没落在区间内'}
                </span>
                <span className="ml-2 text-gray-500">偏差 {biasText(record.bias)}</span>
                <span className="ml-2 text-gray-500">宽度 {(record.width * 100).toFixed(1)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

/** 偏差序列的一句话结论（确定性算出的，供复盘与总结引用） */
export function BetSummaryView({ reading }: { reading: string }) {
  return (
    <section className="soft-card mb-6 p-6">
      <h2 className="text-lg">偏差序列</h2>
      <p className="mt-2 text-sm leading-relaxed text-gray-700">{reading}</p>
      <p className="mt-2 text-xs text-gray-400">
        这句话由系统按你的下注记录算出，可逐条复算。押得对可以靠运气，押得准不能——同一种子下人人面对同一批人。
      </p>
    </section>
  )
}
