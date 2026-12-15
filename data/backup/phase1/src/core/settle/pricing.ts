import type { CrowdMember, WorldState } from '../types'

export interface PricingDecision {
  price: number
  campaignSpend: number
  serviceQuality: number
}

export interface PricingMarket {
  basePrice: number
  baseDemand: number
  unitCost: number
  budget: number
  crowd: CrowdMember[]
  seed: number
}

export interface PricingOutcome {
  accepted: boolean
  reason: string
  metrics: { revenue: number; profit: number; conversionRate: number; units: number; campaignSpend: number }
  nextState: WorldState
  segmentResults: { segment: string; size: number; conversionRate: number; units: number }[]
  /** 逐成员结果：供人群发声与分群聚合使用，不暴露到学生端明细 */
  outcomes: { memberId: string; converted: boolean }[]
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Deterministic 32-bit hash used only to produce reproducible simulation variation. */
function noise(seed: number, round: number, memberId: string): number {
  let h = (seed ^ Math.imul(round + 1, 0x9e3779b1)) >>> 0
  for (const ch of memberId) h = Math.imul(h ^ ch.charCodeAt(0), 0x45d9f3b) >>> 0
  h ^= h >>> 16
  h = Math.imul(h, 0x45d9f3b) >>> 0
  h ^= h >>> 16
  // ^ 运算符返回有符号 32 位，必须先归一到无符号域，否则噪声会出现负值
  return (h >>> 0) / 0xffffffff
}

/**
 * Price experiment settlement. All numerical outcomes are computed in deterministic code,
 * never by a language model. Same market, seed, state and decision produce the same outcome.
 */
export function settlePricing(state: WorldState, market: PricingMarket, decision: PricingDecision): PricingOutcome {
  if (!Number.isFinite(decision.price) || decision.price <= 0 || decision.price > 1_000_000) return reject(state, '价格必须在 0 到 1,000,000 之间。')
  if (!Number.isFinite(decision.campaignSpend) || decision.campaignSpend < 0 || decision.campaignSpend > market.budget) return reject(state, `投放预算不得超过可用预算 ${market.budget}。`)
  if (!Number.isFinite(decision.serviceQuality) || decision.serviceQuality < 0 || decision.serviceQuality > 1) return reject(state, '服务质量应在 0 到 1 之间。')
  if (market.crowd.length === 0 || market.crowd.length > 100_000) return reject(state, '人群规模为空或超过单次实验上限。')
  if (!(market.basePrice > 0) || !(market.baseDemand >= 0) || !(market.unitCost >= 0)) return reject(state, '实验的市场基线配置无效。')

  const round = state.round + 1
  const totalDemand = market.baseDemand
  const awareness = clamp(0.45 + 0.38 * (1 - Math.exp(-decision.campaignSpend / Math.max(1, market.budget * 0.3))), 0, 0.92)
  const serviceLift = (decision.serviceQuality - 0.5) * 0.18
  const segments = new Map<string, { size: number; converted: number }>()
  const outcomes: { memberId: string; converted: boolean }[] = []

  for (const member of market.crowd) {
    const priceGap = decision.price / market.basePrice - 1
    const priceResponse = Math.exp(-Math.max(-0.75, priceGap) * (1.4 + member.priceSensitivity * 2.8))
    const loyalty = 1 + member.brandLoyalty * 0.16
    const channel = 0.86 + member.channelPref * 0.28
    const influence = 0.92 + member.conformity * (awareness - 0.45) * 0.45
    const propensity = clamp(awareness * priceResponse * loyalty * channel * influence + serviceLift, 0.01, 0.94)
    const converts = noise(market.seed, round, member.id) < propensity
    const key = member.stratum || '总体人群'
    const record = segments.get(key) ?? { size: 0, converted: 0 }
    record.size += 1
    if (converts) record.converted += 1
    segments.set(key, record)
    outcomes.push({ memberId: member.id, converted: converts })
  }

  const conversionRate = [...segments.values()].reduce((a, x) => a + x.converted, 0) / market.crowd.length
  const demand = Math.round(totalDemand * conversionRate)
  const units = demand
  const revenue = units * decision.price
  const profit = revenue - units * market.unitCost - decision.campaignSpend
  const variables = { ...state.variables, price: decision.price, conversionRate, units, revenue, profit, campaignSpend: decision.campaignSpend }
  const record = { round, decision: { ...decision }, before: { ...state.variables }, after: variables, delta: Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, value - (state.variables[key] ?? 0)])) }

  return {
    accepted: true, reason: '本轮决策已结算。',
    metrics: { revenue, profit, conversionRate, units, campaignSpend: decision.campaignSpend },
    nextState: { round, variables, history: [...state.history, record] },
    segmentResults: [...segments.entries()].map(([segment, x]) => ({ segment, size: x.size, conversionRate: x.converted / x.size, units: Math.round(totalDemand * x.converted / x.size) })),
    outcomes,
  }
}

function reject(state: WorldState, reason: string): PricingOutcome {
  return { accepted: false, reason, metrics: { revenue: 0, profit: 0, conversionRate: 0, units: 0, campaignSpend: 0 }, nextState: state, segmentResults: [], outcomes: [] }
}
