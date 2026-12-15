'use client'

import { useActionState, useEffect, useMemo, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { decide, type DecideState } from '../actions'
import type { RoundRecord, WorldState } from '@/core/types'
import type { SessionScenario } from '@/core/experiment/scenario'
import { CHANNEL_OPTIONS, CLAIM_OPTIONS, FLOW_STYLES, PLAN_PRESETS, REASON_HINTS } from './campaign-options'
import { ReactionDots } from './reaction-dots'
import { DiagnosisBars } from '@/components/quant-bar'

const initialDecide: DecideState = {}
const CNY = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })

interface SegmentFlowView {
  segment: string
  label: string
  size: number
  me: number
  rival: number
  exit: number
}

interface ReasonView {
  reason: string
  label: string
  count: number
  share: number
}

interface DiagnosisView {
  awareness: number
  channelCoverage: number
  claimFit: number
  priceGap: number
}

interface MessageView {
  id: string
  role: string
  speaker: string | null
  content: string
  kind: string
  payload: Record<string, unknown> | null
}

/**
 * 营销方案模式的学生端。
 *
 * 与定价实验的 workbench 的区别不在于多了两个表单控件，而在于**结果的呈现方式**：
 * 定价实验给一个转化率；这里给三向流向 + 流失归因 + 每个归因对应的下一步动作。
 * 学生来这里不是为了看「卖了多少」，是为了知道「下一轮该改什么」。
 */
export function CampaignWorkbench({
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

  const history = (state.history ?? []) as RoundRecord[]
  const last = history[history.length - 1]
  const finished = status === 'completed' || state.round >= totalRounds

  // 上一轮的方案：让表单默认沿用，学生只改要改的那一项
  const lastPlan = useMemo(() => {
    const decision = last?.decision as Record<string, unknown> | undefined
    return {
      price: Number(decision?.price ?? scenario.basePrice),
      // 与 step=100 对齐（详见定价工作台同字段的注释）：不整除的默认值
      // 会被浏览器原生校验静默拦下整个提交。
      campaignSpend: Number(decision?.campaignSpend ?? (Math.floor(scenario.budget / 3 / 100) * 100 || 100)),
      serviceQuality: Number(decision?.serviceQuality ?? 0.5),
      channel: String(decision?.channel ?? 'convenience'),
      claim: String(decision?.claim ?? 'value'),
    }
  }, [last, scenario.basePrice, scenario.budget])

  // ---------------------------------------------------------------------
  // 表单是受控的，因为一键预设要一次改五个字段（含两组单选）。
  // 用 QuickFill 那种「找到 DOM 元素再赋值」的做法在这里不成立：
  // 单选组的 namedItem 返回的是 RadioNodeList，不是单个元素，填不进去。
  //
  // 每次结算后表单要跟着上一轮的值更新，所以用一个「轮次」做 key 重置 state：
  // 不用 useEffect 回灌——那会在渲染后多触发一次更新，且容易和用户输入打架。
  // ---------------------------------------------------------------------
  const [form, setForm] = useState(lastPlan)
  const [formRound, setFormRound] = useState(state.round)
  const [presetNote, setPresetNote] = useState('')
  if (formRound !== state.round) {
    setFormRound(state.round)
    setForm(lastPlan)
  }

  const applyPreset = (preset: (typeof PLAN_PRESETS)[number]) => {
    setForm({
      price: preset.price,
      campaignSpend: Math.min(preset.campaignSpend, scenario.budget),
      serviceQuality: preset.serviceQuality,
      channel: preset.channel,
      claim: preset.claim,
    })
    setPresetNote(preset.note)
  }

  // ---------------------------------------------------------------------
  // 提交后滚到本轮「结算结果」卡
  //
  // 三张卡是一起讲的：结算（三向流向 + 分群）→ 归因（去了哪里 + 下一步）→ 辅助信息。
  // 所以滚动锚点取结算卡，而不是最底部的归因卡（那样会把结算挤出去），
  // 也不是滚到底（那里是每轮都不变的「人群代表性校验」，没有信息量）。
  // 没有结算卡时（第一轮前）退回到滚到底。
  // ---------------------------------------------------------------------
  const listRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    // 两帧：第一帧里新卡片可能还没完成布局（字体、行高、分群条宽度都会影响高度），
    // 量出来的位置是旧的。等一帧再算，位置才准。
    const scroll = () => {
      const cards = list.querySelectorAll('[data-settle]')
      const target = cards[cards.length - 1] as HTMLElement | undefined
      if (!target) {
        list.scrollTop = list.scrollHeight
        return
      }
      const delta = target.getBoundingClientRect().top - list.getBoundingClientRect().top
      list.scrollTop += delta - 8
    }
    const frame = requestAnimationFrame(() => requestAnimationFrame(scroll))
    return () => cancelAnimationFrame(frame)
  }, [messages.length])


  // 上一轮诊断：表单上方直接告诉学生「上一轮哪里没做够」
  const lastDiagnosis = useMemo(() => {
    if (!last) return null
    const diagnosis = (last.after ?? {}) as Record<string, unknown>
    return {
      awareness: Number(diagnosis.awareness ?? 0),
      meShare: Number(diagnosis.meShare ?? 0),
      rivalShare: Number(diagnosis.rivalShare ?? 0),
      exitShare: Number(diagnosis.exitShare ?? 0),
    }
  }, [last])

  return (
    // 桌面端锁成视口高度、两栏各自内部滚动。
    //
    // 为什么必须这样：左栏有五个字段 + 两组单选，整体比视口高。
    // 用页面滚动的话，主持人点「提交」时浏览器已经把页面滚下去了，
    // 右侧的结果卡跟着滚出视口——提交完看不到结果，得手动往回滚。
    // 实测 pageScrollY 会被顶到 700 多像素，右栏的 ol 再怎么滚都没用。
    // 小屏保持普通文档流，那里本来就要竖着滚。
    <div className="grid gap-6 lg:h-[calc(100vh-11rem)] lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
      <aside className="space-y-5 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
        <section className="soft-card p-5">
          <h2 className="text-base">市场现状</h2>
          {lastDiagnosis ? (
            <>
              <div className="mt-4">
                <div className="flex h-3 overflow-hidden rounded-full bg-gray-100">
                  <div className={FLOW_STYLES.me.bar} style={{ width: `${lastDiagnosis.meShare * 100}%` }} title={`买我 ${(lastDiagnosis.meShare * 100).toFixed(1)}%`} />
                  <div className={FLOW_STYLES.rival.bar} style={{ width: `${lastDiagnosis.rivalShare * 100}%` }} title={`买竞品 ${(lastDiagnosis.rivalShare * 100).toFixed(1)}%`} />
                  <div className={FLOW_STYLES.exit.bar} style={{ width: `${lastDiagnosis.exitShare * 100}%` }} title={`都不买 ${(lastDiagnosis.exitShare * 100).toFixed(1)}%`} />
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  {(['me', 'rival', 'exit'] as const).map((key) => (
                    <div key={key}>
                      <dt className="text-xs text-gray-500">{FLOW_STYLES[key].label}</dt>
                      <dd className={`mt-0.5 text-lg ${FLOW_STYLES[key].text}`}>
                        {(lastDiagnosis[`${key}Share` as 'meShare'] * 100).toFixed(1)}%
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-gray-400">
                基准价 {scenario.basePrice} · 单位成本 {scenario.unitCost} · 每轮预算 {CNY.format(scenario.budget)} · 认知度{' '}
                {lastDiagnosis.awareness.toFixed(2)}
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-gray-500">
              还没有结算过。提交第一份方案后，这里会显示 {crowdSize} 个数字人的三向流向。
            </p>
          )}
          {state.round > 0 ? (
            <a href={`/experiment/${sessionId}/review`} className="mt-3 inline-block text-xs text-indigo-700 hover:underline">
              查看已完成的 {state.round} 轮复盘 →
            </a>
          ) : null}
        </section>

        {!acceptsDecision ? (
          // 读题、诊断、复盘这类阶段没有挂人群，也就没有结算。
          // 这时给一张方案表单只会让学生以为「这里也要交方案」——点了也只会被拒。
          <section className="soft-card p-5">
            <h2 className="text-base">本阶段不接收方案</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              这一步没有数字人做选择，所以没有可提交的方案。上面写着你这一步要做什么；
              做完了进入下一阶段。
            </p>
          </section>
        ) : finished ? (
          <section className="soft-card p-5">
            <h2 className="text-base">实验已结束</h2>
            <p className="mt-2 text-sm text-gray-600">
              四轮方案已全部结算。右侧保留了每一轮的方案、去向与理论；对照着看：哪一轮的诊断读对了。
            </p>
            <a href={`/experiment/${sessionId}/review`} className="soft-btn soft-btn-primary mt-4 inline-flex min-h-10 items-center px-4 text-sm">
              查看复盘与能力画像
            </a>
          </section>
        ) : (
          <section className="soft-card p-5">
            <h2 className="text-base">第 {state.round + 1} 轮方案</h2>
            {stageGuidance ? <p className="mt-1 text-xs leading-relaxed text-gray-500">{stageGuidance}</p> : null}

            {/* 一键预设：不自动提交，改完由主持人自己点提交——
                提交会真的结算并推进世界状态，点错退不回来 */}
            <div className="mt-4 rounded-2xl bg-indigo-50/60 p-3">
              <div className="flex items-center gap-1.5">
                <Sparkles aria-hidden="true" size={14} className="text-indigo-600" />
                <p className="text-xs font-medium text-indigo-900">一键填入这一轮</p>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PLAN_PRESETS.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs text-indigo-800 hover:bg-indigo-100"
                  >
                    {preset.title.split('：')[0]}
                  </button>
                ))}
              </div>
              {presetNote ? (
                <p role="status" className="mt-2 text-[11px] leading-relaxed text-indigo-900">
                  {presetNote}
                </p>
              ) : null}
            </div>

            {/* key={state.round}：每轮强制重建表单 DOM。
                React 19 在 server action 提交后会重置表单元素，
                但受控输入的 state 没变就不会重渲染——结果是单选按钮被清回第一个选项，
                而 state 里还是上一轮的值。现场表现是「提交完渠道自己变回便利店」，
                演示时会被当成 bug 讲。换 key 重挂载，DOM 和 state 永远一致。 */}
            <form key={state.round} action={decideAction} className="mt-4 space-y-4">
              <input type="hidden" name="sessionId" value={sessionId} />

              <label className="block text-sm text-gray-600">
                定价（元）
                <input
                  name="price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="soft-input mt-1 w-full"
                  value={form.price}
                  onChange={(event) => setForm({ ...form, price: Number(event.target.value) })}
                  required
                />
              </label>

              <fieldset>
                <legend className="text-sm text-gray-600">主力渠道</legend>
                <p className="mt-0.5 text-xs text-gray-400">不在他们常买的地方铺货，他们想买也买不到。</p>
                <div className="mt-2 space-y-2">
                  {CHANNEL_OPTIONS.map((option) => (
                    <label key={option.key} className="flex cursor-pointer gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm hover:border-indigo-200">
                      <input
                        type="radio"
                        name="channel"
                        value={option.key}
                        checked={form.channel === option.key}
                        onChange={() => setForm({ ...form, channel: option.key })}
                        className="mt-0.5"
                        required
                      />
                      <span>
                        <span className="font-medium text-gray-800">{option.label}</span>
                        <span className="mt-0.5 block text-xs text-gray-500">{option.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm text-gray-600">价值主张</legend>
                <p className="mt-0.5 text-xs text-gray-400">你说的话只对一部分人有效；对错的人说，再多投放也是浪费。</p>
                <div className="mt-2 space-y-2">
                  {CLAIM_OPTIONS.map((option) => (
                    <label key={option.key} className="flex cursor-pointer gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm hover:border-indigo-200">
                      <input
                        type="radio"
                        name="claim"
                        value={option.key}
                        checked={form.claim === option.key}
                        onChange={() => setForm({ ...form, claim: option.key })}
                        className="mt-0.5"
                        required
                      />
                      <span>
                        <span className="font-medium text-gray-800">{option.label}</span>
                        <span className="mt-0.5 block text-xs text-gray-500">{option.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <label className="block text-sm text-gray-600">
                投放花费（上限 {CNY.format(scenario.budget)}）
                <input
                  name="campaignSpend"
                  type="number"
                  step="100"
                  min="0"
                  max={scenario.budget}
                  className="soft-input mt-1 w-full"
                  value={form.campaignSpend}
                  onChange={(event) => setForm({ ...form, campaignSpend: Number(event.target.value) })}
                  required
                />
                <span className="mt-1 block text-xs text-gray-400">前三分之一的预算买到大部分认知，之后加钱收益很小。</span>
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
                  value={form.serviceQuality}
                  onChange={(event) => setForm({ ...form, serviceQuality: Number(event.target.value) })}
                  required
                />
              </label>

              <button className="soft-btn soft-btn-primary min-h-11 w-full" type="submit" disabled={pending}>
                {pending ? '结算中，数字人正在做选择…' : '提交方案并结算'}
              </button>
              <span role={decideState.error ? 'alert' : undefined} aria-live="polite" className="block text-sm text-red-600">
                {decideState.error ?? ''}
              </span>
            </form>
          </section>
        )}

        {history.length ? (
          <section className="soft-card overflow-hidden">
            <h2 className="px-5 pt-5 text-base">方案序列</h2>
            <table className="mt-3 w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr>
                  <th className="px-5 py-2 font-normal">轮</th>
                  <th className="px-2 py-2 font-normal">买我</th>
                  <th className="px-2 py-2 font-normal">竞品</th>
                  <th className="px-2 py-2 font-normal">退出</th>
                  <th className="px-5 py-2 font-normal">利润</th>
                </tr>
              </thead>
              <tbody>
                {history.map((record) => (
                  <tr key={record.round} className="border-t border-gray-100">
                    <td className="px-5 py-2 text-gray-500">{record.round}</td>
                    <td className={`px-2 py-2 ${FLOW_STYLES.me.text}`}>{(Number(record.after.meShare ?? 0) * 100).toFixed(0)}%</td>
                    <td className="px-2 py-2 text-gray-600">{(Number(record.after.rivalShare ?? 0) * 100).toFixed(0)}%</td>
                    <td className="px-2 py-2 text-amber-700">{(Number(record.after.exitShare ?? 0) * 100).toFixed(0)}%</td>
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

      <section aria-label="实验过程" className="soft-card flex flex-col p-4 sm:p-6 lg:min-h-0">
        <h2 className="mb-4 text-base">实验过程</h2>
        <ol ref={listRef} className="flex-1 space-y-3 overflow-y-auto pr-1 lg:min-h-0">
          {messages.map((message) => (
            <CampaignMessageItem key={message.id} message={message} />
          ))}
        </ol>
        <p aria-live="polite" className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-400">
          {decideState.ok
            ? `第 ${decideState.round} 轮已结算${decideState.completed ? '，实验结束。' : '。看看没买的人去了哪里。'}`
            : '选择与归因由引擎结算，人物由智能体扮演。'}
        </p>
      </section>
    </div>
  )
}

function CampaignMessageItem({ message }: { message: MessageView }) {
  const payload = message.payload ?? {}

  if (message.kind === 'decide') {
    return (
      <li className="ml-auto max-w-[85%] rounded-2xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
        <p className="text-xs font-medium text-indigo-700">你的方案</p>
        <p className="mt-1">{message.content}</p>
      </li>
    )
  }

  if (message.kind === 'settle') {
    const metrics = (payload.metrics ?? {}) as Record<string, number>
    const segments = (payload.segments ?? []) as SegmentFlowView[]
    const diagnosis = (payload.diagnosis ?? {}) as Partial<DiagnosisView>
    const flow = typeof payload.flow === 'string' ? payload.flow : ''
    return (
      <li data-settle className="max-w-[92%] rounded-2xl bg-slate-50 px-4 py-3">
        <p className="text-xs font-medium text-gray-500">结算结果</p>

        {/* 点阵放在最前面：它是这一条里唯一能看出「谁」的部分。
            百分比与堆叠条已经在别处出现过很多次，先给点阵，读者才不会跳过。 */}
        {flow ? (
          <div className="mt-2 rounded-xl bg-white/70 px-3 py-3">
            <ReactionDots
              flow={flow}
              caption={`这一轮，${flow.length} 个人各自选了谁`}
            />
          </div>
        ) : null}

        <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-gray-200 sm:hidden">
          {(['me', 'rival', 'exit'] as const).map((key) => (
            <div
              key={key}
              className={FLOW_STYLES[key].bar}
              style={{ width: `${Number(metrics[`${key}Share` as 'meShare'] ?? 0) * 100}%` }}
              title={`${FLOW_STYLES[key].label} ${(Number(metrics[`${key}Share` as 'meShare'] ?? 0) * 100).toFixed(1)}%`}
            />
          ))}
        </div>
        {/* 三向百分比紧跟在下面。桌面上不再画堆叠条：点阵已经把那 600 个人的
            分布画出来了，再叠一条同义的色带是第三次重复（左栏「市场现状」还有一条）。
            手机上点阵只有 24 列，分区不如色带明显，所以小屏保留。 */}
        <dl className={`grid grid-cols-3 gap-2 text-sm ${flow ? 'mt-3' : 'mt-2'}`}>
          {(['me', 'rival', 'exit'] as const).map((key) => (
            <div key={key}>
              <dt className="text-xs text-gray-400">{FLOW_STYLES[key].label}</dt>
              <dd className={`mt-0.5 text-lg ${FLOW_STYLES[key].text}`}>
                {(Number(metrics[`${key}Share` as 'meShare'] ?? 0) * 100).toFixed(1)}%
              </dd>
            </div>
          ))}
        </dl>

        {/* 四维量化反馈：紧跟点阵，因为这两块讲的是同一件事——
            点阵是「谁」，四维条是「为什么是他们」。
            原来这里是四个数挤在一行小字里（认知度 0.71 · 渠道 62% · …），
            学生得在脑子里把它们排成条形才能比；换成渐变轨道后，
            每一项「离满格还差多少」是看得见的，这正是下一轮该改哪一项的依据。
            刻意不给合计、不给等级：这四项方向不一致，合成一个分数就又变回考试了。 */}
        {diagnosis.awareness !== undefined ? (
          <div className="mt-3 border-t border-gray-200/70 pt-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs text-gray-400">这一轮，在四个维度上</p>
              <p className="font-mono text-[10.5px] text-gray-400">不是评分，是定位</p>
            </div>
            <div className="mt-2.5">
              <DiagnosisBars
                compact
                diagnosis={{
                  awareness: Number(diagnosis.awareness ?? 0),
                  channelCoverage: Number(diagnosis.channelCoverage ?? 0),
                  claimFit: Number(diagnosis.claimFit ?? 0),
                  priceGap: Number(diagnosis.priceGap ?? 0),
                }}
              />
            </div>
          </div>
        ) : null}

        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-gray-200/70 pt-3 text-sm sm:grid-cols-3">
          <Metric label="销量" value={`${CNY.format(Number(metrics.units ?? 0))} 件`} />
          <Metric label="收入" value={`¥${CNY.format(Number(metrics.revenue ?? 0))}`} />
          <Metric label="利润" value={`¥${CNY.format(Number(metrics.profit ?? 0))}`} danger={Number(metrics.profit ?? 0) < 0} />
        </div>

        {segments.length ? (
          <div className="mt-3 border-t border-gray-200/70 pt-3">
            <p className="text-xs text-gray-400">分群流向</p>
            <ul className="mt-2 space-y-1.5">
              {segments.map((segment) => (
                <li key={segment.segment}>
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-gray-600">{segment.label}</span>
                    <span className="text-gray-400">
                      {segment.size} 人：买我 {segment.me} · 竞品 {segment.rival} · 都不买 {segment.exit}
                    </span>
                  </div>
                  <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-gray-200">
                    <div className={FLOW_STYLES.me.bar} style={{ width: `${(segment.me / segment.size) * 100}%` }} />
                    <div className={FLOW_STYLES.rival.bar} style={{ width: `${(segment.rival / segment.size) * 100}%` }} />
                    <div className={FLOW_STYLES.exit.bar} style={{ width: `${(segment.exit / segment.size) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </li>
    )
  }

  // 流失归因：这个模式的核心。单独成条，而且每条都带「下一步该动什么」。
  if (message.kind === 'attribution') {
    const reasons = (payload.reasons ?? []) as ReasonView[]
    return (
      <li data-attribution className="max-w-[92%] rounded-2xl border border-rose-100 bg-rose-50/40 px-4 py-3">
        <p className="text-xs font-medium text-rose-700">没买的人去了哪里</p>
        <ul className="mt-2 space-y-2.5">
          {reasons.map((reason) => (
            <li key={reason.reason}>
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-medium text-gray-800">{reason.label}</span>
                <span className="text-xs text-gray-500">
                  {reason.count} 人 · 占流失 {(reason.share * 100).toFixed(0)}%
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-200">
                <div className="h-full bg-rose-400/70" style={{ width: `${reason.share * 100}%` }} />
              </div>
              {REASON_HINTS[reason.reason] ? (
                <p className="mt-1 text-xs leading-relaxed text-gray-600">{REASON_HINTS[reason.reason]}</p>
              ) : null}
            </li>
          ))}
        </ul>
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
    return (
      <li className="max-w-[92%] rounded-2xl border border-sky-100 bg-sky-50/50 px-4 py-3 text-sm">
        <p className="text-xs font-medium text-sky-700">人群代表性校验</p>
        <p className="mt-1 leading-relaxed text-gray-800">{message.content}</p>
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
