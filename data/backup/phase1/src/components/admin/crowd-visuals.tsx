// ---------------------------------------------------------------------------
// 模拟人群的可视化零件
//
// 这些零件只画数据、不碰数据库也不碰权限，方便单测与复用。
// 共同原则：每一个图都要能回答「为什么是这样」，所以凡是有目标的图，
// 目标与实际必须并排画——只画实际分布，学生看到的是「这批人长这样」，
// 并排画才能看到「画像想要的长这样，差在哪」。
// ---------------------------------------------------------------------------

import type { DimensionValidity, QuotaValidity } from '@/core/crowd/validity'

/** 状态色：贴合=绿、可接受=琥珀、不足=红。三处用法统一，避免同一状态两套颜色 */
export function statusTone(status: 'good' | 'tolerable' | 'poor') {
  return status === 'good'
    ? { badge: 'bg-emerald-50 text-emerald-800', bar: 'bg-emerald-500', text: 'text-emerald-700' }
    : status === 'tolerable'
      ? { badge: 'bg-amber-50 text-amber-800', bar: 'bg-amber-500', text: 'text-amber-700' }
      : { badge: 'bg-rose-50 text-rose-800', bar: 'bg-rose-500', text: 'text-rose-700' }
}

export const STATUS_LABEL: Record<'good' | 'tolerable' | 'poor', string> = {
  good: '贴合',
  tolerable: '可接受',
  poor: '不足',
}

const pct = (value: number) => `${Math.round(value * 100)}%`

/**
 * 维度分布条：目标占比（浅色底）与实际占比（实色）叠在一起。
 *
 * 两者叠在同一条上才能看出偏差方向：实色比浅色长说明这一档超了，短说明没够。
 * 并排两条反而看不出来——人眼比长度还行，比两个分开的条就吃力了。
 */
export function DimensionBar({ dimension }: { dimension: DimensionValidity }) {
  const tone = statusTone(dimension.status)
  return (
    <div className="rounded-xl bg-white p-3.5 ring-1 ring-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-gray-700">{dimension.name}</p>
        <span className={`soft-badge ${tone.badge}`}>
          偏离 {dimension.tvd} · {STATUS_LABEL[dimension.status]}
        </span>
      </div>

      <ul className="mt-3 space-y-2">
        {dimension.buckets.map((bucket) => (
          <li key={bucket.key}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-gray-600">{bucket.label}</span>
              <span className="tabular-nums text-gray-500">
                实际 <strong className={tone.text}>{pct(bucket.actual)}</strong>
                <span className="mx-1 text-gray-300">/</span>
                目标 {pct(bucket.target)}
              </span>
            </div>
            {/* 浅色底 = 目标，实色 = 实际。同一坐标轴，偏差一眼可见 */}
            <div className="relative mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="absolute inset-y-0 left-0 rounded-full bg-indigo-100" style={{ width: pct(bucket.target) }} />
              <div className={`absolute inset-y-0 left-0 rounded-full ${tone.bar}`} style={{ width: pct(bucket.actual) }} />
            </div>
          </li>
        ))}
      </ul>

      <p className="mt-2.5 text-[11px] text-gray-400">
        卡方 p = {dimension.chiSquareP}
        {dimension.chiSquareP < 0.05
          ? '（偏离显著：不是抽样波动能解释的，多半是偏好倍率把分布带偏了）'
          : '（偏离不显著：在抽样波动范围内）'}
      </p>
    </div>
  )
}

/**
 * 五维连续画像：每层一条横杠，五维并排。
 *
 * 用横杠而不是雷达图：雷达图在小尺寸下面积会被误读（数值高的那维看起来
 * 「更大」，但真正要看的是同一个维度上三层的相对位置），横杠可以直接比长度。
 */
export function ProfileBars({
  profile,
}: {
  profile: { priceSensitivity: number; brandLoyalty: number; channelPref: number; conformity: number; income: number }
}) {
  const items: { key: keyof typeof profile; label: string; hint: string }[] = [
    { key: 'priceSensitivity', label: '价格敏感', hint: '越高越容易被低价带走' },
    { key: 'brandLoyalty', label: '品牌忠诚', hint: '越高越不容易被竞品截流' },
    { key: 'channelPref', label: '渠道偏好', hint: '影响他能不能买到你' },
    { key: 'conformity', label: '从众', hint: '受认知度影响的程度' },
    { key: 'income', label: '收入', hint: '影响价格容忍空间' },
  ]
  return (
    <ul className="space-y-1.5">
      {items.map((item) => {
        const value = profile[item.key]
        return (
          <li key={item.key} title={item.hint}>
            <div className="flex items-baseline justify-between gap-2 text-[11px]">
              <span className="text-gray-500">{item.label}</span>
              <span className="tabular-nums text-gray-400">{value.toFixed(2)}</span>
            </div>
            <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.round(value * 100)}%` }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * 交叉配额：条件 → 组合 → 实际 vs 下限。
 *
 * 配额是「联合分布的显式补丁」：单看维度分布永远满足不了它，
 * 所以这一块必须单独画，且必须把「条件成立的有多少人」写出来——
 * 条件池子太小（几个人）时达标与否都是噪声，读者要知道这一点。
 */
export function QuotaList({ quotas, labels }: { quotas: QuotaValidity[]; labels: Record<string, string> }) {
  const read = (record: Record<string, string>) =>
    Object.entries(record)
      .map(([key, value]) => `${labels[key] ?? key}=${labels[`${key}.${value}`] ?? value}`)
      .join(' 且 ')

  if (!quotas.length) {
    return <p className="text-xs text-gray-400">画像没有声明交叉配额：只约束各维度的边际分布，不约束组合。</p>
  }

  return (
    <ul className="space-y-2">
      {quotas.map((quota, index) => (
        <li
          key={index}
          className={`rounded-xl p-3 text-xs ring-1 ${quota.ok ? 'bg-emerald-50/50 ring-emerald-100' : 'bg-rose-50/50 ring-rose-100'}`}
        >
          <p className="text-gray-600">
            当 <span className="font-medium text-gray-800">{read(quota.when)}</span> 时，至少{' '}
            <span className="font-medium text-gray-800">{pct(quota.minShare)}</span> 的人同时满足{' '}
            <span className="font-medium text-gray-800">{read(quota.then)}</span>
          </p>
          <p className={`mt-1.5 tabular-nums ${quota.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
            实际 {pct(quota.actualShare)}（条件成立 {quota.size} 人）
            {quota.ok ? ' · 达标' : ' · 未达标'}
            {quota.size === 0 ? ' · 条件池为空，这一项没有意义' : quota.size < 20 ? ' · 池子太小，读数不稳定' : ''}
          </p>
        </li>
      ))}
    </ul>
  )
}

/**
 * 三步采样的流程条。
 *
 * 把「骨架 → 边际 → 修补」画成一条线，并在每一步下面写实际数字：
 * 名额怎么分的、修补改了多少人。抽象描述谁都会写，数字才能证明它真在跑。
 */
export function PipelineSteps({
  steps,
}: {
  steps: { title: string; detail: string; numbers: string }[]
}) {
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {steps.map((step, index) => (
        <li key={step.title} className="relative rounded-xl bg-slate-50 p-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-medium text-white">
              {index + 1}
            </span>
            <p className="text-sm font-medium text-gray-800">{step.title}</p>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-gray-600">{step.detail}</p>
          <p className="mt-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] tabular-nums text-gray-500 ring-1 ring-slate-100">
            {step.numbers}
          </p>
        </li>
      ))}
    </ol>
  )
}

/** 个体样本表：让「数字人」具体到能看见一个人 */
export function MemberTable({
  members,
  dimensionNames,
  labels,
}: {
  members: {
    id: string
    label: string
    stratum?: string
    traits?: string
    priceSensitivity: number
    brandLoyalty: number
    channelPref: number
    conformity: number
    income: number
    dimensions?: Record<string, string>
  }[]
  dimensionNames: { key: string; name: string }[]
  labels: Record<string, string>
}) {
  if (!members.length) return <p className="text-xs text-gray-400">还没有生成成员。</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-left text-gray-400">
            <th className="py-2 pr-3 font-normal">这个人</th>
            <th className="py-2 pr-3 font-normal">分层</th>
            {dimensionNames.map((dimension) => (
              <th key={dimension.key} className="py-2 pr-3 font-normal">
                {dimension.name}
              </th>
            ))}
            <th className="py-2 pr-3 font-normal">价格敏感</th>
            <th className="py-2 pr-3 font-normal">品牌忠诚</th>
            <th className="py-2 pr-3 font-normal">从众</th>
            <th className="py-2 font-normal">收入</th>
          </tr>
        </thead>
        <tbody>
          {members.map((member) => (
            <tr key={member.id} className="border-b border-slate-100 text-gray-600">
              <td className="py-2 pr-3">
                <span className="font-medium text-gray-700">{member.label}</span>
                {member.traits ? <span className="mt-0.5 block max-w-52 text-[11px] text-gray-400">{member.traits}</span> : null}
              </td>
              <td className="py-2 pr-3 whitespace-nowrap">{labels[member.stratum ?? ''] ?? member.stratum ?? '—'}</td>
              {dimensionNames.map((dimension) => {
                const value = member.dimensions?.[dimension.key]
                return (
                  <td key={dimension.key} className="py-2 pr-3 whitespace-nowrap">
                    {value ? (labels[`${dimension.key}.${value}`] ?? value) : '—'}
                  </td>
                )
              })}
              <td className="py-2 pr-3 tabular-nums">{member.priceSensitivity.toFixed(2)}</td>
              <td className="py-2 pr-3 tabular-nums">{member.brandLoyalty.toFixed(2)}</td>
              <td className="py-2 pr-3 tabular-nums">{member.conformity.toFixed(2)}</td>
              <td className="py-2 tabular-nums">{member.income.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
