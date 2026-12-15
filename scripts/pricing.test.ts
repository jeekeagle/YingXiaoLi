import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settlePricing, type PricingMarket } from '../src/core/settle/pricing'
import type { WorldState } from '../src/core/types'

const crowd = Array.from({ length: 120 }, (_, i) => ({
  id: `consumer-${i}`, label: `消费者 ${i}`, priceSensitivity: (i % 10) / 10,
  brandLoyalty: (i * 7 % 10) / 10, channelPref: (i * 3 % 10) / 10,
  conformity: (i * 9 % 10) / 10, income: 3000 + (i % 6) * 1500,
  stratum: i < 30 ? '价格敏感' : i < 75 ? '品牌偏好' : '机会型',
}))
const market: PricingMarket = { basePrice: 100, baseDemand: 300, unitCost: 40, budget: 10000, crowd, seed: 9142 }
const initial: WorldState = { round: 0, variables: { profit: 0, units: 0 }, history: [] }

test('定价结算确定性：同 seed 和决策完全相同', () => {
  const decision = { price: 120, campaignSpend: 1500, serviceQuality: 0.8 }
  assert.deepEqual(settlePricing(initial, market, decision), settlePricing(initial, market, decision))
})

test('不同定价会改变消费者转化和利润', () => {
  const low = settlePricing(initial, market, { price: 80, campaignSpend: 1500, serviceQuality: 0.8 })
  const high = settlePricing(initial, market, { price: 160, campaignSpend: 1500, serviceQuality: 0.8 })
  assert.equal(low.accepted, true)
  assert.equal(high.accepted, true)
  assert.notEqual(low.metrics.units, high.metrics.units)
  assert.equal(low.segmentResults.reduce((n, x) => n + x.size, 0), crowd.length)
})

test('预算或字段越界时拒绝决策且不推进世界状态', () => {
  const result = settlePricing(initial, market, { price: 100, campaignSpend: 10001, serviceQuality: 0.8 })
  assert.equal(result.accepted, false)
  assert.equal(result.nextState, initial)
})
