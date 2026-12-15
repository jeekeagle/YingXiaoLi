'use client'

// ---------------------------------------------------------------------------
// 实验过程 sheet（按轮次切换的结果面板）
//
// 原来右栏是一条聊天气泡式的时间线：每轮结算卡片各带一张点阵图，
// 四轮下来图分散在四张卡片里，学生要来回滚动才能对比。
// 这一块把它改成「工作表」：
//   - 顶部一排轮次按键（第一次 / 第二次 / 第三次 / 第四次），点哪个看哪一轮；
//   - 点阵图钉在按键下方、正文上方的固定位置，切轮次时这块不重建、位置不动，
//     只有点的颜色变了；
//   - 其余内容（决策、指标、归因、角色发言、理论）在下方独立滚动。
//
// 点阵位置稳定的前提是服务端已按收入排好（session-service 的 sortByIncome），
// 这里不做任何重排；同一批人每轮的第 i 个点永远在同一个坐标上。
// ---------------------------------------------------------------------------

import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { BinaryDots, DotsPlaceholder, ReactionDots } from './reaction-dots'

export interface SheetMessage {
  id: string
  role: string
  speaker: string | null
  content: string
  kind: string
  payload: Record<string, unknown> | null
}

export interface RoundBucket {
  round: number
  messages: SheetMessage[]
  flow: string
  metrics: Record<string, number>
  settled: boolean
}

const CNY = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })
const ORDINALS = ['第一次', '第二次', '第三次', '第四次', '第五次', '第六次', '第七次', '第八次']
/**
 * 固定区点阵的列数。
 *
 * 比消息流里的默认 40 列更宽：600 人从 15 行压到 10 行，点阵高度少了约 1/3，
 * 固定区不挤压下方 sheet 正文，同时仍能看出按收入分层的横向条带。
 * 这个值在切轮次时保持不变——列数一变，点的坐标就全变了。
 */
const SHEET_COLS = 60

export function roundLabel(round: number): string {
  return ORDINALS[round - 1] ?? `第 ${round} 次`
}

/**
 * 把消息流按轮次切开。
 *
 * messages 表没有轮次列，轮次只写在 decide 消息的正文里（「第 N 轮决策：…」/
 * 「第 N 轮方案：…」）。所以按 decide 切段：一条 decide 之后、下一条 decide
 * 之前的所有消息（结算、归因、事件、发言、理论、校验）都属于这一轮。
 * 第一条 decide 之前的消息（开局的「实验已开始」）单独放进 opening，挂在第一轮前面。
 */
export function splitRounds(messages: SheetMessage[], totalRounds: number) {
  const count = Math.max(1, totalRounds)
  const rounds: RoundBucket[] = Array.from({ length: count }, (_, index) => ({
    round: index + 1,
    messages: [],
    flow: '',
    metrics: {},
    settled: false,
  }))
  const opening: SheetMessage[] = []
  let current = 0
  for (const message of messages) {
    if (message.kind === 'decide') {
      const matched = /^第\s*(\d+)\s*轮/.exec(message.content.trim())
      const parsed = matched ? Number(matched[1]) : current + 1
      current = Math.min(count, Math.max(1, parsed))
    }
    if (current === 0) {
      opening.push(message)
      continue
    }
    const bucket = rounds[current - 1]
    bucket.messages.push(message)
    if (message.kind === 'settle') {
      const payload = message.payload ?? {}
      bucket.settled = true
      if (typeof payload.flow === 'string') bucket.flow = payload.flow
      if (payload.metrics && typeof payload.metrics === 'object') {
        bucket.metrics = payload.metrics as Record<string, number>
      }
    }
  }
  return { opening, rounds }
}

export function RoundSheet({
  totalRounds,
  settledRounds,
  crowdSize,
  messages,
  variant,
  renderMessage,
  footer,
}: {
  totalRounds: number
  /** 已结算的轮数（state.round）。新结算一轮时自动切到那一轮 */
  settledRounds: number
  crowdSize: number
  messages: SheetMessage[]
  variant: 'binary' | 'reaction'
  renderMessage: (message: SheetMessage) => ReactNode
  footer?: ReactNode
}) {
  const { opening, rounds } = useMemo(() => splitRounds(messages, totalRounds), [messages, totalRounds])

  const clamp = (round: number) => Math.max(1, Math.min(rounds.length, round))
  const [selected, setSelected] = useState(() => clamp(settledRounds > 0 ? settledRounds : 1))
  // 新结算一轮时自动跟到那一轮（与营销工作台表单重置用同一个「渲染期同步」写法：
  // 不用 useEffect，避免先画旧轮再跳一次的闪烁）
  const [tracked, setTracked] = useState(settledRounds)
  if (tracked !== settledRounds) {
    setTracked(settledRounds)
    if (settledRounds > 0) setSelected(clamp(settledRounds))
  }

  const bucket = rounds[clamp(selected) - 1]
  const label = roundLabel(bucket.round)
  // 开局的「实验已开始」挂到第一轮前面，其它轮次不重复
  const body = bucket.round === 1 ? [...opening, ...bucket.messages] : bucket.messages

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="text-base">实验过程</h2>
          <p className="text-[11px] text-gray-400">切换轮次，散点图停在原地——变的只有颜色</p>
        </div>

        <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${rounds.length}, minmax(0, 1fr))` }}>
          {rounds.map((item) => {
            const active = item.round === bucket.round
            const meta = item.settled
              ? variant === 'reaction'
                ? `买我 ${(Number(item.metrics.meShare ?? 0) * 100).toFixed(0)}%`
                : `利润 ¥${CNY.format(Number(item.metrics.profit ?? 0))}`
              : '未结算'
            return (
              <button
                key={item.round}
                type="button"
                aria-pressed={active}
                aria-label={`${roundLabel(item.round)}${item.settled ? '' : '，未结算'}`}
                onClick={() => setSelected(item.round)}
                className={
                  active
                    ? 'rounded-xl border border-indigo-500 bg-indigo-600 px-2.5 py-2 text-left text-white shadow-[var(--soft-shadow-sm)] transition'
                    : item.settled
                      ? 'rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-left text-gray-700 transition hover:border-indigo-300 hover:bg-indigo-50/40'
                      : 'rounded-xl border border-dashed border-gray-200 bg-gray-50/60 px-2.5 py-2 text-left text-gray-400 transition hover:border-gray-300'
                }
              >
                <span className="block text-xs font-medium">{roundLabel(item.round)}</span>
                <span
                  className={`mt-0.5 block truncate font-mono text-[10.5px] tabular-nums ${
                    active ? 'text-indigo-100' : item.settled ? 'text-gray-500' : 'text-gray-400'
                  }`}
                >
                  {meta}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 固定位置的点阵：不在滚动区里，切轮次时这块不重建、位置不动 */}
      <div className="mt-3 shrink-0 rounded-2xl bg-slate-50/80 px-3 py-3 ring-1 ring-gray-100">
        {bucket.flow ? (
          variant === 'reaction' ? (
            <ReactionDots cols={SHEET_COLS} flow={bucket.flow} caption={`${label}，${bucket.flow.length} 个人各自选了谁`} />
          ) : (
            <BinaryDots cols={SHEET_COLS} flow={bucket.flow} caption={`${label}，${bucket.flow.length} 个人里有谁买单`} />
          )
        ) : (
          <DotsPlaceholder
            cols={SHEET_COLS}
            count={crowdSize}
            caption={`${label}，${crowdSize} 个人${variant === 'reaction' ? '各自选了谁' : '里有谁买单'}`}
          />
        )}
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
        {body.length ? (
          <ol className="space-y-3">
            {body.map((message) => (
              <Fragment key={message.id}>{renderMessage(message)}</Fragment>
            ))}
          </ol>
        ) : null}
        {!bucket.settled ? (
          <div
            className={`rounded-2xl border border-dashed border-gray-200 bg-white/60 px-4 py-8 text-center text-sm leading-relaxed text-gray-500 ${
              body.length ? 'mt-3' : ''
            }`}
          >
            {label}还没有结算。
            <br />
            在左边提交这一轮的决策后，结果会出现在这里；散点图也会跟着换颜色。
          </div>
        ) : null}
      </div>

      {footer ? <div className="shrink-0">{footer}</div> : null}
    </div>
  )
}
