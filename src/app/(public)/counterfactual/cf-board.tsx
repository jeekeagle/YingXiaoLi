'use client'

import { useActionState, useState } from 'react'
import { runCfRound, saveAttribution, askProbe, type CfState } from './actions'
import { CHANNEL_OPTIONS, CLAIM_OPTIONS } from '@/app/(public)/experiment/[id]/campaign-options'

const initial: CfState = {}

interface PlanDraft {
  price: string
  campaignSpend: string
  serviceQuality: string
  channel: string
  claim: string
}

const DEFAULT_PLAN: PlanDraft = {
  price: '100',
  campaignSpend: '20000',
  serviceQuality: '0.5',
  channel: 'convenience',
  claim: 'value',
}

function PlanFields({
  legend,
  draft,
  onChange,
}: {
  legend: string
  draft: PlanDraft
  onChange: (next: PlanDraft) => void
}) {
  return (
    <fieldset className="rounded-2xl border border-gray-100 p-4">
      <legend className="px-1 text-sm font-medium text-gray-700">{legend}</legend>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm text-gray-600">
          定价（元）
          <input
            className="soft-input"
            type="number"
            min={1}
            max={100000}
            value={draft.price}
            onChange={(event) => onChange({ ...draft, price: event.target.value })}
          />
        </label>
        <label className="grid gap-1 text-sm text-gray-600">
          投放（元）
          <input
            className="soft-input"
            type="number"
            min={0}
            max={10000000}
            value={draft.campaignSpend}
            onChange={(event) => onChange({ ...draft, campaignSpend: event.target.value })}
          />
        </label>
        <label className="grid gap-1 text-sm text-gray-600">
          服务质量 0-1
          <input
            className="soft-input"
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={draft.serviceQuality}
            onChange={(event) => onChange({ ...draft, serviceQuality: event.target.value })}
          />
        </label>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm text-gray-600">
          主力渠道
          <select
            className="soft-input"
            value={draft.channel}
            onChange={(event) => onChange({ ...draft, channel: event.target.value })}
          >
            {CHANNEL_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}　{option.hint}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-gray-600">
          价值主张
          <select
            className="soft-input"
            value={draft.claim}
            onChange={(event) => onChange({ ...draft, claim: event.target.value })}
          >
            {CLAIM_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}　{option.hint}
              </option>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  )
}

function toPlan(draft: PlanDraft) {
  return {
    price: Number(draft.price) || 0,
    campaignSpend: Number(draft.campaignSpend) || 0,
    serviceQuality: Number(draft.serviceQuality) || 0,
    channel: draft.channel,
    claim: draft.claim,
  }
}

/** 提交一套方案，在两个世界各结算一次 */
export function RunForm({ sessionId, shiftLabel }: { sessionId: string; shiftLabel: string }) {
  const [state, action, pending] = useActionState(runCfRound, initial)
  const [plan, setPlan] = useState<PlanDraft>(DEFAULT_PLAN)
  const [withAlt, setWithAlt] = useState(false)
  const [alt, setAlt] = useState<PlanDraft>(DEFAULT_PLAN)

  return (
    <section className="soft-card p-6">
      <h2 className="text-lg">同一个决策，结算两次</h2>
      <p className="mt-1 text-sm text-gray-500">
        真实世界与改动世界（{shiftLabel}）用同一批人、同一个随机种子、同一套决策各结算一次。
      </p>

      <form action={action} className="mt-5 grid gap-4">
        <input type="hidden" name="sessionId" value={sessionId} />
        <input type="hidden" name="plan" value={JSON.stringify(toPlan(plan))} />
        <input type="hidden" name="altPlan" value={withAlt ? JSON.stringify(toPlan(alt)) : ''} />

        <PlanFields legend="这套决策" draft={plan} onChange={setPlan} />

        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" className="h-4 w-4" checked={withAlt} onChange={(event) => setWithAlt(event.target.checked)} />
          同时提交另一套决策（只在改动世界里跑），用来拆出「决策性」那一部分
        </label>

        {withAlt ? <PlanFields legend="另一套决策（只在改动世界里跑）" draft={alt} onChange={setAlt} /> : null}

        <div className="flex flex-wrap items-center gap-3">
          <button className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
            {pending ? '两个世界正在结算…' : '在两个世界里结算'}
          </button>
          <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
            {state.error ?? ''}
          </span>
        </div>
        {state.controlledNote ? <p className="text-sm text-gray-500">{state.controlledNote}</p> : null}
      </form>
    </section>
  )
}

/** 两条曲线与差值 */
export interface RunView {
  round: number
  shiftLabel: string
  base: { meShare: number; profit: number; units: number; conversionRate: number }
  shifted: { meShare: number; profit: number; units: number; conversionRate: number }
  structural: { conversionRate: number; profit: number; units: number }
  alt: { meShare: number; profit: number } | null
  decision: { conversionRate: number; profit: number } | null
}

function points(value: number): string {
  const p = value * 100
  if (Math.abs(p) < 0.05) return '持平'
  return `${p > 0 ? '+' : ''}${p.toFixed(1)} 个百分点`
}

function yuan(value: number): string {
  if (value === 0) return '持平'
  return `${value > 0 ? '+' : ''}${Math.round(value).toLocaleString('zh-CN')} 元`
}

export function DiffView({ runs }: { runs: RunView[] }) {
  if (!runs.length) {
    return (
      <section className="soft-card p-6">
        <h2 className="text-lg">两条曲线</h2>
        <p className="mt-2 text-sm text-gray-500">还没有结算结果。</p>
      </section>
    )
  }

  return (
    <section className="soft-card p-6">
      <h2 className="text-lg">两条曲线与它们的差</h2>
      <p className="mt-1 text-sm text-gray-500">
        差值是代码算的。你要做的是把这条差归到自己判断里的某一条上，而不是把它再念一遍。
      </p>

      <div className="mt-4 grid gap-4">
        {runs.map((run) => (
          <div key={run.round} className="rounded-2xl border border-gray-100 p-4">
            <p className="text-sm font-medium text-gray-700">
              第 {run.round} 次 · 改动条件：{run.shiftLabel}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-gray-50 p-3 text-sm">
                <p className="font-medium text-gray-700">真实世界</p>
                <p className="mt-1 text-gray-600">买我 {(run.base.meShare * 100).toFixed(1)}%</p>
                <p className="text-gray-600">利润 {Math.round(run.base.profit).toLocaleString('zh-CN')} 元</p>
                <p className="text-gray-600">销量 {run.base.units}</p>
              </div>
              <div className="rounded-xl bg-indigo-50/60 p-3 text-sm">
                <p className="font-medium text-indigo-900">改动世界（同一决策）</p>
                <p className="mt-1 text-gray-700">买我 {(run.shifted.meShare * 100).toFixed(1)}%</p>
                <p className="text-gray-700">利润 {Math.round(run.shifted.profit).toLocaleString('zh-CN')} 元</p>
                <p className="text-gray-700">销量 {run.shifted.units}</p>
              </div>
            </div>
            <p className="mt-3 text-sm text-gray-700">
              <span className="font-medium">结构性差值</span>（条件本身造成的，你改不了）：转化率 {points(run.structural.conversionRate)}，利润 {yuan(run.structural.profit)}
            </p>
            {run.alt && run.decision ? (
              <>
                <p className="mt-2 text-sm text-gray-700">
                  <span className="font-medium">改动世界里换一套决策</span>：买我 {(run.alt.meShare * 100).toFixed(1)}%，利润 {Math.round(run.alt.profit).toLocaleString('zh-CN')} 元
                </p>
                <p className="mt-1 text-sm text-gray-700">
                  <span className="font-medium">决策性差值</span>（你自己本可以改变的）：转化率 {points(run.decision.conversionRate)}，利润 {yuan(run.decision.profit)}
                </p>
              </>
            ) : (
              <p className="mt-2 text-xs text-gray-400">（没有提交另一套决策，因此拆不出决策性部分。）</p>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

/** 把差值归到一条判断上 */
export function AttributionForm({ sessionId, rounds }: { sessionId: string; rounds: number[] }) {
  const [state, action, pending] = useActionState(saveAttribution, initial)
  const [round, setRound] = useState(rounds[rounds.length - 1] ?? 1)

  if (!rounds.length) return null

  return (
    <section className="soft-card p-6">
      <h2 className="text-lg">把差值归到一条判断上</h2>
      <p className="mt-1 text-sm text-gray-500">
        「成本高了所以差了」只是一句复述，不是一条判断。要回答的是：你原来哪一条判断在这两个世界里给出了不同的答案？
      </p>
      <form action={action} className="mt-4 grid gap-4">
        <input type="hidden" name="sessionId" value={sessionId} />
        <label className="grid gap-1 text-sm text-gray-600">
          归哪一次的差值
          <select className="soft-input" name="round" value={round} onChange={(event) => setRound(Number(event.target.value))}>
            {rounds.map((item) => (
              <option key={item} value={item}>
                第 {item} 次
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm text-gray-600">
          这条差值对应你原来判断里的哪一条
          <textarea name="judgment" className="soft-input min-h-24" required maxLength={600} placeholder="写清是哪一条判断，而不是把差值再念一遍" />
        </label>
        <label className="grid gap-1 text-sm text-gray-600">
          多大一部分是结构性的（条件本身决定的）
          <input name="structuralNote" className="soft-input" maxLength={400} placeholder="例如：单位成本 +8 元直接吃掉了每件 8 元，这一部分与我的决策无关" />
        </label>
        <label className="grid gap-1 text-sm text-gray-600">
          多大一部分是你自己决策造成的
          <input name="decisionNote" className="soft-input" maxLength={400} placeholder="例如：我仍然按原价卖，没有把成本转嫁到价格上" />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
            {pending ? '正在记录…' : '提交归因'}
          </button>
          <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
            {state.error ?? ''}
          </span>
        </div>
      </form>
    </section>
  )
}

/** 追问者（不许替学生归因） */
export function ProbeForm({ sessionId }: { sessionId: string }) {
  const [state, action, pending] = useActionState(askProbe, initial)
  return (
    <section className="soft-card p-6">
      <h2 className="text-lg">被追问</h2>
      <p className="mt-1 text-sm text-gray-500">追问者不会替你归因，也不会说这个差「主要是 X 造成的」——那一步只能你自己走。</p>
      <form action={action} className="mt-4 grid gap-3">
        <input type="hidden" name="sessionId" value={sessionId} />
        <textarea name="message" className="soft-input min-h-20" required maxLength={2000} placeholder="写下你的判断，追问者会就它追问" />
        <div className="flex flex-wrap items-center gap-3">
          <button className="soft-btn soft-btn-secondary min-h-10 px-5" disabled={pending}>
            {pending ? '追问者正在回应…' : '让追问者看看'}
          </button>
          <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
            {state.error ?? ''}
          </span>
        </div>
      </form>
    </section>
  )
}
