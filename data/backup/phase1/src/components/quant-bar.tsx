// ---------------------------------------------------------------------------
// 一根量化反馈条（首页与实验工作台共用）
//
// 为什么是渐变轨道而不是纯色填充：
//   纯填充只能读「走了多长」，读不出「还剩多少」。渐变把整条轴画出来，
//   指标落在 30% 还是 70%，不用读数字就能比。
//
// 为什么价格偏离要单独一条轨道：
//   它是双向的（负=比基准价低）。塞进 0–100% 的单向条里，低价策略会被
//   读成「这个指标很差」——而低价本来就是那套方案的选择，不是失误。
//   所以用一条以中点为原点的轨道，往左往右都成立。
//
// 为什么两条都注掉「不给总分、不上红色」：
//   这四个数方向不一致，认知度高可能是烧钱烧出来的，价格偏离为负可能是
//   刻意的低价。合成为一个分数会把「定位问题在哪一格」变成「我得了多少分」，
//   那就退回考试了。这里只回答问题「哪一格没做够」。
// ---------------------------------------------------------------------------

export interface QuantBarProps {
  label: string
  value: number
  /** pct：0–1 单向；gap：留正负的双向偏离 */
  format: 'pct' | 'gap'
  hint: string
  /**
   * 纸色（首页纸底）还是素色（应用内卡片底）。
   * 只影响轨道的底色与遮罩色，不影响语义——语义必须两处一致。
   */
  paper?: boolean
}

const PALETTE = {
  paper: {
    track: '#ebe7df',
    ink: '#2c3138',
    dim: '#6b7078',
    faint: '#8b8578',
  },
  plain: {
    track: '#e5e7eb',
    ink: '#1f2937',
    dim: '#6b7280',
    faint: '#9ca3af',
  },
} as const

export function QuantBar({ label, value, format, hint, paper = false }: QuantBarProps) {
  const skin = paper ? PALETTE.paper : PALETTE.plain
  const isGap = format === 'gap'

  // 偏离按 ±30% 截断：引擎的偏离很少超过这个量级，超出部分压到端点，
  // 否则一个极端价格会把整条轨道拉爆，别的策略全挤在中点附近看不出差别。
  const GAP_SPAN = 0.3
  const norm = isGap ? Math.min(1, Math.abs(value) / GAP_SPAN) : Math.min(1, Math.max(0, value))
  const display = isGap
    ? `${value > 0 ? '+' : ''}${(value * 100).toFixed(0)}%`
    : `${(value * 100).toFixed(0)}%`

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px]" style={{ color: skin.ink }}>
          {label}
        </span>
        <span className="font-mono text-[11px] tabular-nums" style={{ color: skin.dim }}>
          {display}
        </span>
      </div>

      {/* 轨道画法：底色轨道 + 渐变进度。
          反过来的做法（整条铺渐变、再用遮罩盖住未达到的部分）看着更「满」，
          但有一个致命的误读：价格偏离为 0 时进度宽度是 0，整条却仍是彩色渐变，
          读者会以为「这一项拉满了」。而 0 恰恰是「和基准价持平」，不是满分。
          所以渐变必须只出现在进度上——轨道的长度用底色说，达到多少用渐变的长度说。 */}
      <div
        className="relative mt-2 h-1.5 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: skin.track }}
        role="img"
        aria-label={`${label} ${display}`}
      >
        {isGap ? (
          <>
            <div
              className="absolute top-0 h-full transition-[width] duration-500"
              style={{
                left: value >= 0 ? '50%' : `${50 - norm * 50}%`,
                width: `${norm * 50}%`,
                // 偏离超过基准用实靛蓝，低于基准用浅靛蓝：同一件事的两个方向，
                // 靠浓淡区分，不引入红绿——低价不是错误，只是另一个选择。
                backgroundColor: value >= 0 ? '#4f46e5' : '#8b87e0',
              }}
            />
            {/* 中点竖线：没有它，读者不知道 0 在哪，「+12%」看起来会和「24%」一样长 */}
            <div
              className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2"
              style={{ backgroundColor: '#ffffff' }}
            />
          </>
        ) : (
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#c9c5f2] to-[#4f46e5] transition-[width] duration-500"
            style={{ width: `${norm * 100}%` }}
          />
        )}
      </div>

      <p className="mt-1.5 text-[11px] leading-[1.7]" style={{ color: skin.faint }}>
        {hint}
      </p>
    </div>
  )
}

/** 四维诊断条的统一入口。顺序固定：先「有没有人知道你」，再「买不买得到」，再「话对不对」，最后「价」。 */
export function DiagnosisBars({
  diagnosis,
  paper = false,
  compact = false,
}: {
  diagnosis: { awareness: number; channelCoverage: number; claimFit: number; priceGap: number }
  paper?: boolean
  compact?: boolean
}) {
  return (
    <div className={compact ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4'}>
      <QuantBar label="认知度" value={diagnosis.awareness} format="pct" hint="投放买到了多少人的注意" paper={paper} />
      <QuantBar label="渠道覆盖" value={diagnosis.channelCoverage} format="pct" hint="常买的渠道里买不买得到" paper={paper} />
      <QuantBar label="主张契合" value={diagnosis.claimFit} format="pct" hint="说法打动了多少该被打动的人" paper={paper} />
      <QuantBar label="价格偏离" value={diagnosis.priceGap} format="gap" hint="相对基准价偏高还是偏低" paper={paper} />
    </div>
  )
}