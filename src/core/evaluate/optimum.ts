// ---------------------------------------------------------------------------
// 理论最优：给「你赚了多少」一个客观参照系
//
// 没有参照系的利润数字是没有教学意义的——赚 8 万是多是少，取决于这个市场本来能赚多少。
// 这里用与结算引擎**完全相同**的转化公式，只是把随机项换成期望值，
// 遍历价格 × 投放 × 服务的网格，求单轮利润上界。
//
// 因此这个上界不是「另一个模型猜的答案」，而是同一套规则下的数学极限：
// 学生没达到，一定是决策问题，不是运气问题。
// ---------------------------------------------------------------------------

import type { CrowdMember } from '../types'

export interface MarketShape {
  basePrice: number
  baseDemand: number
  unitCost: number
  budget: number
}

export interface PricingOptimum {
  price: number
  campaignSpend: number
  serviceQuality: number
  /** 单轮最大期望利润 */
  unitProfit: number
  /** 该决策下的期望转化率 */
  expectedConversion: number
  /** 同样的市场下，最优决策的平均转化率与利润 */
  grid: { price: number; profit: number; conversion: number }[]
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/**
 * 与 settlePricing 同构的期望转化率。
 * 唯一差别：noise(member) < propensity 被替换为 propensity 本身。
 */
export function expectedConversion(
  market: MarketShape,
  crowd: CrowdMember[],
  price: number,
  campaignSpend: number,
  serviceQuality: number,
): number {
  const awareness = clamp(0.45 + 0.38 * (1 - Math.exp(-campaignSpend / Math.max(1, market.budget * 0.3))), 0, 0.92)
  const serviceLift = (serviceQuality - 0.5) * 0.18
  const priceGap = price / market.basePrice - 1

  let sum = 0
  for (const member of crowd) {
    const priceResponse = Math.exp(-Math.max(-0.75, priceGap) * (1.4 + member.priceSensitivity * 2.8))
    const loyalty = 1 + member.brandLoyalty * 0.16
    const channel = 0.86 + member.channelPref * 0.28
    const influence = 0.92 + member.conformity * (awareness - 0.45) * 0.45
    sum += clamp(awareness * priceResponse * loyalty * channel * influence + serviceLift, 0.01, 0.94)
  }
  return crowd.length ? sum / crowd.length : 0
}

const SPEND_RATIOS = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9]
const SERVICE_LEVELS = [0.4, 0.6, 0.8]
const PRICE_STEPS = 21

/**
 * 求单轮最优。刻意用较粗的网格（21×7×3 = 441 组）：
 * 给学生的参照系要「可解释」，一个跳到小数点后两位的最优价反而不可信，
 * 而且更细的网格不会改变结论的量级。
 */
export function computeOptimum(market: MarketShape, crowd: CrowdMember[]): PricingOptimum {
  const min = market.basePrice * 0.6
  const max = market.basePrice * 1.8
  const prices = Array.from({ length: PRICE_STEPS }, (_, i) => Number((min + ((max - min) * i) / (PRICE_STEPS - 1)).toFixed(1)))

  let best: PricingOptimum | null = null
  const grid: PricingOptimum['grid'] = []

  for (const price of prices) {
    let bestAtPrice = { profit: Number.NEGATIVE_INFINITY, campaignSpend: 0, serviceQuality: 0.6 }
    for (const ratio of SPEND_RATIOS) {
      const campaignSpend = Math.round(market.budget * ratio)
      for (const serviceQuality of SERVICE_LEVELS) {
        const conversion = expectedConversion(market, crowd, price, campaignSpend, serviceQuality)
        const units = market.baseDemand * conversion
        const profit = units * (price - market.unitCost) - campaignSpend
        if (profit > bestAtPrice.profit) bestAtPrice = { profit, campaignSpend, serviceQuality }
      }
    }
    const conversion = expectedConversion(market, crowd, price, bestAtPrice.campaignSpend, bestAtPrice.serviceQuality)
    grid.push({ price, profit: Number(bestAtPrice.profit.toFixed(2)), conversion: Number(conversion.toFixed(4)) })

    if (!best || bestAtPrice.profit > best.unitProfit) {
      best = {
        price,
        campaignSpend: bestAtPrice.campaignSpend,
        serviceQuality: bestAtPrice.serviceQuality,
        unitProfit: Number(bestAtPrice.profit.toFixed(2)),
        expectedConversion: Number(conversion.toFixed(4)),
        grid: [],
      }
    }
  }

  const result = best ?? {
    price: market.basePrice,
    campaignSpend: 0,
    serviceQuality: 0.6,
    unitProfit: 0,
    expectedConversion: 0,
    grid: [],
  }
  return { ...result, grid }
}

/**
 * 给定价一条「安全区间」而不是单点。
 * 网格上利润不低于最优点 92% 的价格区间——落在里面就算判断正确，
 * 这比要求命中某一个数字更符合真实经营，也更公平。
 */
export function optimalPriceBand(optimum: PricingOptimum): { low: number; high: number } {
  const threshold = optimum.unitProfit * 0.92
  const inside = optimum.grid.filter((item) => item.profit >= threshold).map((item) => item.price)
  if (!inside.length) return { low: optimum.price, high: optimum.price }
  return { low: Math.min(...inside), high: Math.max(...inside) }
}
