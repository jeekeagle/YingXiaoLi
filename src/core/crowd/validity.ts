// ---------------------------------------------------------------------------
// 偏离校验：回答「这 600 个人，够像那个市场吗」
//
// 这是整套人群生成里唯一「不可被模型话术掩盖」的部分：
// 目标分布是画像里写死的，实际分布是从生成结果里数出来的，
// 两者的差用 TVD 量化，显著性用卡方检验给出。
//
// 教学价值在于可解释：学生调一次画像，就能看到偏离是变好还是变坏。
// 如果只有一个数，学生会记住数字；如果给逐维度拆解，学生会看见原因。
// ---------------------------------------------------------------------------

import { normalizeDimensions, type CrowdProfile } from './dimension'

/** 抽样偏离的容忍阈值。0.05 以内视为贴合，0.12 以内视为可接受 */
export const TVD_GOOD = 0.05
export const TVD_TOLERABLE = 0.12

export type ValidityStatus = 'good' | 'tolerable' | 'poor'

export interface DimensionValidity {
  key: string
  name: string
  /** 每一档的目标占比 vs 实际占比 */
  buckets: { key: string; label: string; target: number; actual: number }[]
  /** 总变差距离，0 = 完全一致，1 = 完全不相交 */
  tvd: number
  /** 卡方检验 p 值，越小说明「不是随机波动能解释的偏差」 */
  chiSquareP: number
  status: ValidityStatus
}

export interface QuotaValidity {
  when: Record<string, string>
  then: Record<string, string>
  minShare: number
  /** 条件成立的人中，实际满足组合的比例 */
  actualShare: number
  size: number
  ok: boolean
}

export interface CrowdValidityReport {
  /** 参与校验的样本量 */
  size: number
  byDimension: DimensionValidity[]
  quotas: QuotaValidity[]
  /** 各维度 TVD 的均值，作为整体代表性指标 */
  meanTvd: number
  worst: DimensionValidity | null
  status: ValidityStatus
  /** 一句给人看的结论 */
  summary: string
}

/** 总变差距离：δ(P,Q) = ½·Σ|P(x)−Q(x)| */
export function tvd(target: readonly number[], actual: readonly number[]): number {
  const length = Math.max(target.length, actual.length)
  let sum = 0
  for (let i = 0; i < length; i++) {
    sum += Math.abs((target[i] ?? 0) - (actual[i] ?? 0))
  }
  return Number((sum / 2).toFixed(4))
}

/**
 * 正态分布累积分布（Abramowitz–Stegun 7.1.26，误差 < 1e-7）。
 * 用来把卡方统计量换算成 p 值，避免引入统计库。
 */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z))
  const density = 0.3989422804 * Math.exp((-z * z) / 2)
  const poly = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  const tail = density * poly
  return z >= 0 ? 1 - tail : tail
}

/**
 * 卡方检验 p 值（Wilson–Hilferty 近似）。
 * 手写而非调库：与整体方案一致，纯计算、零依赖、可单测。
 */
export function chiSquareP(observed: readonly number[], expected: readonly number[]): number {
  let chi2 = 0
  let df = 0
  for (let i = 0; i < observed.length; i++) {
    const exp = expected[i] ?? 0
    if (exp <= 0) continue
    const diff = (observed[i] ?? 0) - exp
    chi2 += (diff * diff) / exp
    df += 1
  }
  df -= 1
  if (df <= 0) return 1

  const k = df
  const z = (Math.cbrt(chi2 / k) - (1 - 2 / (9 * k))) / Math.sqrt(2 / (9 * k))
  return Number(Math.min(1, Math.max(0, 1 - normalCdf(z))).toFixed(4))
}

function statusOf(value: number): ValidityStatus {
  if (value <= TVD_GOOD) return 'good'
  if (value <= TVD_TOLERABLE) return 'tolerable'
  return 'poor'
}

/**
 * 代表性报告：逐维度算偏离，再汇总。
 * 传入的是「已生成的成员」，因此指标反映的是这张画像真实的产出，
 * 而不是理论上的期望值——这是它区别于「自己声明没问题」的关键。
 */
export function reportValidity(memberValues: Record<string, string>[], profile: CrowdProfile): CrowdValidityReport {
  const dimensions = normalizeDimensions(profile.dimensions)
  const size = memberValues.length
  const byDimension: DimensionValidity[] = []

  for (const dimension of dimensions) {
    const counts = new Map<string, number>()
    for (const values of memberValues) {
      const value = values[dimension.key]
      if (value === undefined) continue
      counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    const target = dimension.values.map((value) => value.share)
    const actual = dimension.values.map((value) => (size ? (counts.get(value.key) ?? 0) / size : 0))
    const expectedCounts = dimension.values.map((value) => value.share * size)
    const observedCounts = dimension.values.map((value) => counts.get(value.key) ?? 0)
    const deviation = tvd(target, actual)
    byDimension.push({
      key: dimension.key,
      name: dimension.name,
      buckets: dimension.values.map((value, index) => ({
        key: value.key,
        label: value.label,
        target: Number(value.share.toFixed(4)),
        actual: Number((actual[index] ?? 0).toFixed(4)),
      })),
      tvd: deviation,
      chiSquareP: chiSquareP(observedCounts, expectedCounts),
      status: statusOf(deviation),
    })
  }

  const quotas: QuotaValidity[] = (profile.quotas ?? []).map((quota) => {
    const pool = memberValues.filter((values) =>
      Object.entries(quota.when).every(([key, value]) => values[key] === value),
    )
    const hit = pool.filter((values) =>
      Object.entries(quota.then).every(([key, value]) => values[key] === value),
    ).length
    const actualShare = pool.length ? Number((hit / pool.length).toFixed(4)) : 0
    return {
      when: quota.when,
      then: quota.then,
      minShare: quota.minShare,
      actualShare,
      size: pool.length,
      ok: pool.length === 0 || actualShare >= quota.minShare - 1e-6,
    }
  })

  const meanTvd = byDimension.length
    ? Number((byDimension.reduce((acc, item) => acc + item.tvd, 0) / byDimension.length).toFixed(4))
    : 0
  const worst = byDimension.length
    ? [...byDimension].sort((a, b) => b.tvd - a.tvd)[0]
    : null
  const status = statusOf(meanTvd)

  const summary = (() => {
    if (!size) return '尚未生成人群，无法校验代表性。'
    if (status === 'good') return `代表性良好：${size} 人的平均偏离 ${meanTvd}，画像执行到位。`
    if (status === 'tolerable') {
      return `代表性可接受：平均偏离 ${meanTvd}${worst ? `，偏差最大的是「${worst.name}」（${worst.tvd}）` : ''}。`
    }
    return `代表性不足：平均偏离 ${meanTvd}${worst ? `，「${worst.name}」偏差达 ${worst.tvd}` : ''}，建议检查该维度的取值偏好倍率是否把分布带偏。`
  })()

  return { size, byDimension, quotas, meanTvd, worst, status, summary }
}

/**
 * 从已落库的成员直接算代表性（成员只带 dimensions 字段）。
 * 生成时与展示时走同一个函数，避免「生成时合格、展示时好看」两套口径。
 */
export function reportValidityForMembers(
  members: { dimensions?: Record<string, string> }[],
  profile: CrowdProfile,
): CrowdValidityReport {
  return reportValidity(
    members.map((member) => member.dimensions ?? {}),
    profile,
  )
}
