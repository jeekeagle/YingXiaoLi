import type { CapabilityProfile } from '@/core/evaluate/profile'

/**
 * 价格轨迹与利润对照。
 *
 * 刻意画在一张图上而不是两张：因为教学要点是「价格偏离 → 利润下降」这一条因果，
 * 分开看两张图，学生会以为是两件事。
 */
export function TrajectoryChart({ profile }: { profile: CapabilityProfile }) {
  const rounds = profile.rounds
  if (!rounds.length) return null

  const width = 660
  const height = 220
  const padLeft = 12
  const padRight = 12
  const padTop = 16
  const padBottom = 34
  const innerW = width - padLeft - padRight
  const innerH = height - padTop - padBottom

  const prices = rounds.map((round) => round.decision.price)
  const yMin = Math.min(profile.band.low, ...prices) * 0.94
  const yMax = Math.max(profile.band.high, ...prices) * 1.06
  const yOf = (price: number) => padTop + innerH - ((price - yMin) / Math.max(0.01, yMax - yMin)) * innerH
  const xOf = (index: number) => padLeft + (rounds.length === 1 ? innerW / 2 : (innerW * index) / (rounds.length - 1))

  const linePath = rounds.map((round, index) => `${index === 0 ? 'M' : 'L'} ${xOf(index).toFixed(1)} ${yOf(round.decision.price).toFixed(1)}`).join(' ')
  const bandTop = yOf(profile.band.high)
  const bandHeight = Math.max(2, yOf(profile.band.low) - bandTop)

  return (
    <div className="soft-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base">价格轨迹</h2>
        <p className="text-xs text-gray-500">
          绿色区间 {profile.band.low}–{profile.band.high} 元 · 虚线为最优价 {profile.optimum.price} 元
        </p>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 w-full" role="img" aria-label="各轮定价与利润安全区间">
        <rect x={padLeft} y={bandTop} width={innerW} height={bandHeight} rx={6} fill="#d1fae5" opacity={0.75} />
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={yOf(profile.optimum.price)}
          y2={yOf(profile.optimum.price)}
          stroke="#6366f1"
          strokeWidth={1.5}
          strokeDasharray="6 4"
          opacity={0.8}
        />
        <text x={width - padRight} y={yOf(profile.optimum.price) - 6} textAnchor="end" className="fill-indigo-700" fontSize={11}>
          最优 {profile.optimum.price} 元
        </text>

        <path d={linePath} fill="none" stroke="#4f46e5" strokeWidth={2.5} strokeLinejoin="round" />
        {rounds.map((round, index) => {
          const x = xOf(index)
          const y = yOf(round.decision.price)
          const good = round.priceDistance === 0
          return (
            <g key={round.round}>
              <circle cx={x} cy={y} r={5} fill={good ? '#059669' : '#e11d48'} stroke="#fff" strokeWidth={2} />
              <text x={x} y={y - 11} textAnchor="middle" fontSize={11} className={good ? 'fill-emerald-700' : 'fill-rose-600'}>
                {round.decision.price}
              </text>
              <text x={x} y={height - 14} textAnchor="middle" fontSize={11} className="fill-gray-500">
                第 {round.round} 轮
              </text>
              <text x={x} y={height - 3} textAnchor="middle" fontSize={10} className="fill-gray-400">
                利润 {Math.round(round.profit)}
              </text>
            </g>
          )
        })}
      </svg>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {profile.rounds.map((round) => (
          <div key={round.round} className="rounded-xl bg-slate-50 px-3 py-2">
            <p className="text-[11px] text-gray-500">第 {round.round} 轮 · 达最优 {Math.round(round.efficiency * 100)}%</p>
            <p className="mt-1 text-sm text-gray-800">
              实际转化 {(round.actualConversion * 100).toFixed(1)}%
              <span className="text-gray-400"> / 期望 {(round.expectedConversion * 100).toFixed(1)}%</span>
            </p>
            <p className="mt-0.5 text-[11px] text-gray-400">
              投放 {round.decision.campaignSpend} · 服务 {round.decision.serviceQuality}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

/** 分数条：只用于有客观基准的指标 */
export function ScoreBar({ label, value, basis, hint }: { label: string; value: number; basis: string; hint: string }) {
  const tone = value >= 80 ? 'bg-emerald-500' : value >= 60 ? 'bg-indigo-500' : value >= 40 ? 'bg-amber-500' : 'bg-rose-500'
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm text-gray-700">{label}</p>
        <p className="text-sm tabular-nums text-gray-800">{value}</p>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-gray-500">{basis}</p>
      <p className="mt-1 text-[11px] leading-relaxed text-gray-400">{hint}</p>
    </div>
  )
}
