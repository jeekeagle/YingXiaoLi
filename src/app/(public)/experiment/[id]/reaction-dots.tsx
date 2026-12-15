'use client'

// ---------------------------------------------------------------------------
// 数字人反应点阵（实验工作台用）
//
// 学生在工作台里已经能看到「买我 47% / 竞品 22% / 都不买 31%」这一行字，
// 但那三个数字看不出**谁**被说服了。这一块补的正是那一层：
// 600 个人一个点，位置固定，换一轮只换颜色。
//
// 为什么位置要固定：
//   如果每轮重排，学生看到的是「另一群人」，而不是「同一群人的想法变了」。
//   固定位置之后，第二轮那一小片从左下角变红，含义就很具体——
//   「原来那批拒绝我的人里，有一部分被这轮投放拉回来了」。
//   这是这一块存在的全部理由；位置一乱，它就只是装饰。
//
// 为什么按收入排：
//   收入是这群人身上最稳定的差异轴。按它排序后，图上会出现可见的横向分层，
//   学生能直接看出「我的方案对哪一档收入的人有效」——这正是分群转化率想教的事。
//   按 id 或加入顺序排，得到的是噪点。
//
// 配色沿用工作台已有的 FLOW_STYLES（me=玫红 / rival=灰 / exit=琥珀）：
//   同一页面上两处表达同一件事却用两套颜色，学生会以为是不同的东西。
// ---------------------------------------------------------------------------

import { useMemo } from 'react'

export type FlowChoice = 'me' | 'rival' | 'exit'

/** 与 FLOW_STYLES 一致的取色（这里要的是 SVG 的 fill 值，不能直接用 Tailwind 类名） */
const FILL: Record<FlowChoice, string> = {
  me: '#f43f5e', // rose-500
  rival: '#94a3b8', // slate-400
  exit: '#fbbf24', // amber-400
}

const DOT = 4
const STEP = 13

/**
 * 二元流向（定价实验用）。
 *
 * 定价实验只有「买 / 不买」，没有竞品这一档——它不是一个缺失，是两种实验的
 * 差别：定价问「这个价他们接不接受」，营销问「同一批人会在你、竞品、不买之间
 * 挑谁」。所以这里不能复用三向配色，否则学生会以为定价实验也有竞品。
 * 二元用主题靛蓝（接受）对暖灰（没接受）：不给「不买」一个刺眼的颜色，
 * 因为「这次不需要」不是错误答案，只是没成交。
 */
export interface BinaryDotsProps {
  /** 每人一个字符：1 成交 / 0 未成交，已按收入升序 */
  flow: string
  cols?: number
  caption?: string
}

const BINARY_FILL = {
  yes: '#4f46e5',
  no: '#cfc8ba',
} as const

export function BinaryDots({ flow, cols = 40, caption }: BinaryDotsProps) {
  const counts = useMemo(() => {
    const chars = flow.split('')
    if (!chars.length) return null
    const yes: number[] = []
    const no: number[] = []
    chars.forEach((ch, index) => (ch === '1' ? yes : no).push(index))
    return { yes, no, count: chars.length }
  }, [flow])

  if (!counts) return null

  const rows = Math.ceil(counts.count / cols)
  const width = 6 + (cols - 1) * STEP + 6
  const height = 6 + (rows - 1) * STEP + 6
  const cx = (i: number) => 6 + (i % cols) * STEP
  const cy = (i: number) => 6 + Math.floor(i / cols) * STEP

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-xs text-gray-500">{caption ?? '这一轮，哪些人买单'}</p>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] tabular-nums text-gray-500">
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: BINARY_FILL.yes }} />
            成交 {counts.yes.length}
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: BINARY_FILL.no }} />
            未成交 {counts.no.length}
          </span>
        </p>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 w-full"
        role="img"
        aria-label={`${counts.count} 位消费者中 ${counts.yes.length} 人成交、${counts.no.length} 人未成交`}
      >
        <g fill={BINARY_FILL.no}>
          {counts.no.map((i) => (
            <circle key={`n${i}`} cx={cx(i)} cy={cy(i)} r={DOT} />
          ))}
        </g>
        <g fill={BINARY_FILL.yes}>
          {counts.yes.map((i) => (
            <circle key={`y${i}`} cx={cx(i)} cy={cy(i)} r={DOT} />
          ))}
        </g>
      </svg>

      <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">
        每个点是一个人，按收入由低到高排开。换一轮再看：位置不动，只有颜色变了——
        <span className="text-gray-600">变的那片，就是这一轮定价说服到的人。</span>
      </p>
    </div>
  )
}

export interface ReactionDotsProps {
  /**
   * 每人一个字符：m / r / x。
   *
   * 顺序已由服务端按收入排好（见 session-service 的 sortByIncome），
   * 这里不再排序——前端拿不到这一轮人群的收入分布，重排需要重新抽样 600 人，
   * 既慢又可能与服务端不一致。
   */
  flow: string
  /** 桌面列数 */
  cols?: number
  /** 这一轮的说明，比如「第 2 轮 · 定价 92 元」 */
  caption?: string
}

export function ReactionDots({ flow, cols = 40, caption }: ReactionDotsProps) {
  const dots = useMemo(() => {
    const chars = flow.split('')
    if (!chars.length) return null
    const bucket: Record<FlowChoice, number[]> = { me: [], rival: [], exit: [] }
    chars.forEach((ch, index) => {
      const choice: FlowChoice = ch === 'm' ? 'me' : ch === 'r' ? 'rival' : 'exit'
      bucket[choice].push(index)
    })
    return { ...bucket, count: chars.length }
  }, [flow])

  if (!dots) return null

  const rows = Math.ceil(dots.count / cols)
  const width = 6 + (cols - 1) * STEP + 6
  const height = 6 + (rows - 1) * STEP + 6
  const cx = (i: number) => 6 + (i % cols) * STEP
  const cy = (i: number) => 6 + Math.floor(i / cols) * STEP

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-xs text-gray-500">{caption ?? '这一轮，600 个人各自选了谁'}</p>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] tabular-nums text-gray-500">
          {(
            [
              ['me', '买我', dots.me.length],
              ['rival', '竞品', dots.rival.length],
              ['exit', '不买', dots.exit.length],
            ] as const
          ).map(([key, label, value]) => (
            <span key={key} className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: FILL[key] }} />
              {label} {value}
            </span>
          ))}
        </p>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 w-full"
        role="img"
        aria-label={`${dots.count} 位消费者的选择：${dots.me.length} 人买我，${dots.rival.length} 人买竞品，${dots.exit.length} 人不买`}
      >
        {/* 先画「都不买」，再画「竞品」，最后画「买我」：
            视觉上让买我的一层压在最上面，学生第一眼看到的是「有多少人接受」，
            再往下才看被谁抢走。顺序反过来会让图看起来比实际更糟。 */}
        <g fill={FILL.exit}>
          {dots.exit.map((i) => (
            <circle key={`x${i}`} cx={cx(i)} cy={cy(i)} r={DOT} />
          ))}
        </g>
        <g fill={FILL.rival}>
          {dots.rival.map((i) => (
            <circle key={`r${i}`} cx={cx(i)} cy={cy(i)} r={DOT} />
          ))}
        </g>
        <g fill={FILL.me}>
          {dots.me.map((i) => (
            <circle key={`m${i}`} cx={cx(i)} cy={cy(i)} r={DOT} />
          ))}
        </g>
      </svg>

      <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">
        每个点是一个人，按收入由低到高排开（左下最便宜，右下最贵）。
        换一轮再看这张图：位置不动，只有颜色变了——
        <span className="text-gray-600">变的那些点，就是你的方案说服到的人。</span>
      </p>
    </div>
  )
}

/**
 * 未结算轮次的占位点阵。
 *
 * 尺寸与真实点阵完全一致（同一个 cols / STEP / 人数），切到还没结算的轮次时
 * 固定区高度不变，正文不会跟着上下跳。点全是灰的——不预先涂任何颜色，
 * 免得学生把占位当成「这一轮没人买」。
 */
export function DotsPlaceholder({
  count,
  cols = 40,
  caption,
}: {
  count: number
  cols?: number
  caption?: string
}) {
  const total = Math.max(1, count)
  const rows = Math.ceil(total / cols)
  const width = 6 + (cols - 1) * STEP + 6
  const height = 6 + (rows - 1) * STEP + 6
  const cx = (i: number) => 6 + (i % cols) * STEP
  const cy = (i: number) => 6 + Math.floor(i / cols) * STEP

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-xs text-gray-500">{caption ?? '这一轮还没结算'}</p>
        <p className="font-mono text-[11px] text-gray-400">等待结算</p>
      </div>
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="这一轮还没有结算结果">
          <g fill="#e7e5e4">
            {Array.from({ length: total }, (_, i) => (
              <circle key={i} cx={cx(i)} cy={cy(i)} r={DOT} />
            ))}
          </g>
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-white/90 px-3 py-1 text-xs text-gray-500 ring-1 ring-gray-200">
            这一轮还没结算
          </span>
        </div>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">
        提交这一轮的决策后，同一批人的位置不变，颜色会告诉你他们选了谁。
      </p>
    </div>
  )
}