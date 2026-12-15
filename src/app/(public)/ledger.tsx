'use client'

// ---------------------------------------------------------------------------
// 首页的账本点阵（客户端）
//
// 这一块是首页唯一的交互件，所以要严格控制它「只做一件事」：
// 换一个策略，就看同一批 600 人怎么变。
//
// 为什么把结算挪到服务端、组件只负责切换：
//   结算引擎是纯函数，但它是教学主张的一部分（数字不可商量）。
//   若放到浏览器里算，任何人改一下参数就能得到「全员购买」的漂亮图，
//   这张图的证据力就没了。服务端算好、这里只画，图的含义才保得住。
//
// 为什么用同一批人：
//   换策略时若连人群一起换，学生看到的是「另一群人买了」，而不是
//   「同一群人对不同策略的反应变了」。前者学不到东西，后者才是实验。
//
// 配色只用主题靛蓝的三档明度，不引入绿/红：
//   绿红在这张图里会被读成「好/坏」的道德判断，而这三类人没有好坏——
//   「这次不买」的人可能只是本来就不需要这个品类，
//   把他画成红色等于告诉学生「他错了」，这与整页的教学主张相反。
// ---------------------------------------------------------------------------

import { useState } from 'react'
import { DiagnosisBars } from '@/components/quant-bar'

export interface LedgerStrategy {
  key: string
  /** 按钮上的短名 */
  name: string
  /** 一句话说明这个策略押的是什么 */
  note: string
  /** 方案摘要，图注里显示 */
  plan: string
  /** 每个人落在网格上的位置（已按收入重排） */
  me: number[]
  rival: number[]
  exit: number[]
  meCount: number
  rivalCount: number
  exitCount: number
  conversionRate: number
  profit: number
  /** 方案诊断：认知度、渠道覆盖、主张契合、价格偏离——四个可对照的量化反馈 */
  diagnosis: { awareness: number; channelCoverage: number; claimFit: number; priceGap: number }
  /** 流失归因，按人数降序 */
  reasons: { label: string; count: number; share: number }[]
  /** 分群流向 */
  segments: { segment: string; size: number; me: number; rival: number; exit: number }[]
}

const DOTS = 600
/** 点间距（SVG 单位）。两种列数共用，屏幕上的密度靠列数调 */
const STEP = 15
/** 点的半径。切换策略时由它做缩放过渡，所以留一份在 CSS 变量里 */
const R = 4

/**
 * 三档明度。
 *
 * 用同一色相（靛蓝 243）分三档，而不是三个色相：
 * 同色相下这三类是「同一群人的三种去向」，不同色相会读成「三个不同的群体」。
 * 明度差还要够大，缩到手机宽度时 600 个点仍在 4px 左右，太接近就看不出分区。
 *
 * 竞品那一档（#7d76df）实测过三版：原来用 #a5a0e8，在 1440 宽的截图里
 * 与浅灰底几乎分不开，「被抢走」这一类就读不出来。压深一档后仍是同色相，
 * 但与底色的明度差足够，且不会跟「接受」撞。
 */
const TONE = {
  me: '#4f46e5',
  rival: '#7d76df',
  // 「不买」不能画得太浅。这一档原来的 #ddd8cf 与纸底 #fbfaf8 只差两档明度，
  // 在手机上（点只有 3px）几乎只剩两个蓝色区，读起来像「只有两类人」——
  // 而「这次不买」是这套设计里必须有存在感的一类，否则三向选择就退化成二元。
  exit: '#cfc8ba',
} as const

function Ledger({
  data,
  cols,
  className,
}: {
  data: LedgerStrategy
  cols: number
  className?: string
}) {
  const rows = Math.ceil(DOTS / cols)
  const width = 8 + (cols - 1) * STEP + 8
  const height = 8 + (rows - 1) * STEP + 8
  const cx = (i: number) => 8 + (i % cols) * STEP
  const cy = (i: number) => 8 + Math.floor(i / cols) * STEP

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      role="img"
      aria-label={`600 位消费者对这个策略的选择分布：${data.meCount} 人接受，${data.rivalCount} 人选择竞品，${data.exitCount} 人这一轮不买`}
    >
      {/* 三种结果各成一个 <g>：fill 只声明三次，DOM 仍然只有 600 个圆。
          key 带上策略 key，React 才会在切换时重建节点、重播动画——
          只在原节点上改 fill 的话，点的位置会从旧策略跳到新策略，中间没有过渡。 */}
      <g fill={TONE.exit}>
        {data.exit.map((i) => (
          <circle key={`x${i}`} cx={cx(i)} cy={cy(i)} r={R} />
        ))}
      </g>
      <g fill={TONE.rival}>
        {data.rival.map((i) => (
          <circle key={`r${i}`} cx={cx(i)} cy={cy(i)} r={R} />
        ))}
      </g>
      <g fill={TONE.me}>
        {data.me.map((i) => (
          <circle key={`m${i}`} cx={cx(i)} cy={cy(i)} r={R} />
        ))}
      </g>
    </svg>
  )
}

export function LedgerBoard({ strategies }: { strategies: LedgerStrategy[] }) {
  const [active, setActive] = useState(0)
  const current = strategies[active] ?? strategies[0]
  if (!current) return null

  const lost = current.rivalCount + current.exitCount

  return (
    <div>
      {/* 策略按钮：一排等宽标签，不用大按钮——它们不是主行动号召，
          是这张图的「变量开关」，视觉重量应当低于图本身。 */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <span className="lp-mono mr-1">换一个策略</span>
        {strategies.map((item, index) => {
          const on = index === active
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActive(index)}
              aria-pressed={on}
              className={`rounded-full border px-3 py-1.5 text-[12.5px] transition-colors ${
                on
                  ? 'border-[#4f46e5] bg-[#4f46e5] text-white'
                  : 'border-[#ddd8cf] bg-transparent text-[#4a4f57] hover:border-[#a5a0e8] hover:text-[#101317]'
              }`}
            >
              {item.name}
            </button>
          )
        })}
      </div>

      <p className="mt-3 max-w-[46em] text-[12.5px] leading-[1.8] text-[#6b7078]">
        {current.note}
      </p>

      {/* 点阵本体。key 挂在包裹层上，换策略时整块重播淡入，
          比逐个点做动画省得多——600 个点各自过渡就不是数据，是烟花。 */}
      <div key={current.key} className="lp-ledger-swap mt-5">
        <Ledger data={current} cols={24} className="w-full sm:hidden" />
        <Ledger data={current} cols={50} className="hidden w-full sm:block" />
      </div>

      <div className="lp-rule mt-6 grid gap-8 border-t pt-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-12">
        <div>
          <p className="lp-mono">
            接受 {current.meCount} · 买竞品 {current.rivalCount} · 都不买 {current.exitCount}
          </p>
          <p className="mt-3 max-w-[46em] text-[13px] leading-[1.9] text-[#6b7078] text-pretty">
            上面每一个点，是一次真实结算里的一个消费者，按收入由低到高排开。
            他们各自比较了接受你、买竞品、或者这次不买，哪一个更值。
            <span className="text-[#101317]">没有一个人按平均值思考</span>
            ——这正是课堂里最容易被教丢的一件事。
          </p>
          <p className="mt-3 max-w-[46em] text-[13px] leading-[1.9] text-[#6b7078] text-pretty">
            当前方案：{current.plan}。同一批 600 人、同一副市场参数，
            只换了这一组决策——所以图上任何一处变化，都只能是这个决策造成的。
          </p>
        </div>

        {/* 流失归因：这一栏才是本平台与「报一个转化率」的根本差别 */}
        <div className="lp-rule border-t pt-5 lg:border-t-0 lg:border-l lg:pl-10 lg:pt-0">
          <p className="lp-mono">没买的人去了哪里</p>
          <ul className="mt-4 grid gap-3">
            {current.reasons.map((item) => (
              <li key={item.label}>
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="text-[#2c3138]">{item.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#6b7078]">{item.count} 人</span>
                </div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#ebe7df]">
                  <div
                    className="h-full rounded-full bg-[#4f46e5] transition-[width] duration-500"
                    style={{ width: `${Math.max(item.share * 100, 2)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12.5px] leading-[1.85] text-[#6b7078]">
            系统不报「转化率 {(current.conversionRate * 100).toFixed(0)}%」，
            报「{current.reasons[0]?.count ?? 0} 人{current.reasons[0]?.label ?? ''}」。
            只有后者能指导下一个动作。
          </p>
        </div>
      </div>

      {/* 分群流向：同一套方案对不同人群的说服力并不一样 */}
      {current.segments.length ? (
        <div className="lp-rule mt-8 border-t pt-5">
          <p className="lp-mono">同一套方案，在不同人群里</p>
          <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {current.segments.map((item) => (
              <div key={item.segment}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] text-[#2c3138]">{item.segment}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#6b7078]">{item.size} 人</span>
                </div>
                {/* 三段堆叠条：一眼看出这个人群是「被说服了」还是「根本够不着」 */}
                <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-[#ebe7df]">
                  <div
                    className="bg-[#4f46e5] transition-[width] duration-500"
                    style={{ width: `${(item.me / item.size) * 100}%` }}
                  />
                  <div
                    className="bg-[#7d76df] transition-[width] duration-500"
                    style={{ width: `${(item.rival / item.size) * 100}%` }}
                  />
                </div>
                <p className="mt-1.5 font-mono text-[11px] tabular-nums text-[#6b7078]">
                  接受 {item.me} · 竞品 {item.rival} · 不买 {item.exit}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 四维反馈：把「方案好不好」拆成四根可以分别读的条。
          这四根条不是评分，方向也不一致——认知度高不等于好（可能是烧钱烧出来的），
          价格偏离为负也不等于差（低价策略本来就该低）。它们的作用是定位问题在哪一格，
          不是给一个总分。所以这里不给合计、不给等级、不上色到红色。 */}
      <div className="lp-rule mt-8 border-t pt-5">
        <p className="lp-mono">这组决策，在四个维度上</p>
        <div className="mt-4">
          <DiagnosisBars diagnosis={current.diagnosis} paper />
        </div>
      </div>

      <p className="mt-5 font-mono text-[10.5px] leading-relaxed tracking-[0.06em] text-[#8b8578]">
        同一种子 · 同一批人 · 确定性结算 · 共 {lost} 人未成交
      </p>
    </div>
  )
}
