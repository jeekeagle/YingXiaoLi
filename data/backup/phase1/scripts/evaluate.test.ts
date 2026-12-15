import assert from 'node:assert/strict'
import test from 'node:test'
import { computeOptimum, expectedConversion, optimalPriceBand } from '../src/core/evaluate/optimum'
import { buildCapabilityProfile } from '../src/core/evaluate/profile'
import { fallbackReview, buildFacts } from '../src/core/evaluate/review'
import { toJson, toMarkdown } from '../src/core/evaluate/export'
import { generateCrowdFromProfile } from '../src/core/crowd/sampling'
import { EXPERIMENT_CROWD_PROFILE } from '../src/content/experiment-seeds'
import { settlePricing } from '../src/core/settle/pricing'
import type { RoundRecord, WorldState } from '../src/core/types'

const market = { basePrice: 100, baseDemand: 2000, unitCost: 45, budget: 60000 }
const crowd = generateCrowdFromProfile(EXPERIMENT_CROWD_PROFILE, 600, 'evaluate').members

/** 用同一套结算连续跑 n 轮，返回终态 */
function playRounds(
  decisions: { price: number; campaignSpend: number; serviceQuality: number }[],
  seed = 7,
): WorldState {
  let state: WorldState = { round: 0, variables: { price: market.basePrice }, history: [] }
  for (const decision of decisions) {
    const result = settlePricing(state, { ...market, crowd, seed }, decision)
    assert.equal(result.accepted, true, result.reason)
    state = result.nextState
  }
  return state
}

test('理论最优：网格最优点应为内部解，利润曲线单峰', () => {
  const optimum = computeOptimum(market, crowd)
  assert.ok(optimum.unitProfit > 0, '最优利润应为正数')
  assert.ok(optimum.price > market.basePrice * 0.6, '最优价不应贴在下界')
  assert.ok(optimum.price < market.basePrice * 1.8, '最优价不应贴在上界')

  const grid = optimum.grid
  const bestIndex = grid.findIndex((item) => item.price === optimum.price)
  assert.ok(bestIndex > 0 && bestIndex < grid.length - 1, '最优点应位于网格内部')
  // 最优点附近利润必须高于两端
  assert.ok(grid[bestIndex].profit > grid[0].profit)
  assert.ok(grid[bestIndex].profit > grid[grid.length - 1].profit)

  const band = optimalPriceBand(optimum)
  assert.ok(band.low <= optimum.price && optimum.price <= band.high)
})

test('期望转化率与多次实际结算的均值一致（同一套公式，只去掉随机项）', () => {
  const price = 108
  const spend = 18000
  const service = 0.6
  const expected = expectedConversion(market, crowd, price, spend, service)

  let total = 0
  const trials = 6
  for (let i = 0; i < trials; i++) {
    const state: WorldState = { round: 0, variables: {}, history: [] }
    const result = settlePricing(state, { ...market, crowd, seed: 1000 + i * 37 }, { price, campaignSpend: spend, serviceQuality: service })
    total += result.metrics.conversionRate
  }
  const observed = total / trials
  assert.ok(Math.abs(observed - expected) < 0.02, `期望 ${expected.toFixed(4)} 与实际均值 ${observed.toFixed(4)} 偏差过大`)
})

test('能力画像：全用最优决策时效率接近 1', () => {
  const optimum = computeOptimum(market, crowd)
  const decisions = Array.from({ length: 4 }, () => ({
    price: optimum.price,
    campaignSpend: optimum.campaignSpend,
    serviceQuality: optimum.serviceQuality,
  }))
  const state = playRounds(decisions)
  const profile = buildCapabilityProfile({ history: state.history, market, crowd, seed: 7, optimum })

  assert.equal(profile.rounds.length, 4)
  assert.ok(profile.totals.efficiency > 0.85, `效率应接近 1，实际 ${profile.totals.efficiency}`)
  assert.equal(profile.totals.optimalProfit, Number((optimum.unitProfit * 4).toFixed(2)))

  const priceScore = profile.scores.find((score) => score.key === 'priceAccuracy')
  assert.ok(priceScore && priceScore.value >= 75, '全用最优价时定价命中率应很高')
})

test('能力画像：糟糕决策的分数显著更低，且不出现 NaN', () => {
  const optimum = computeOptimum(market, crowd)
  const good = playRounds(
    Array.from({ length: 4 }, () => ({ price: optimum.price, campaignSpend: optimum.campaignSpend, serviceQuality: optimum.serviceQuality })),
  )
  const bad = playRounds(Array.from({ length: 4 }, () => ({ price: market.basePrice * 1.9, campaignSpend: market.budget * 0.95, serviceQuality: 0.2 })))

  const goodProfile = buildCapabilityProfile({ history: good.history, market, crowd, seed: 7, optimum })
  const badProfile = buildCapabilityProfile({ history: bad.history, market, crowd, seed: 7, optimum })

  assert.ok(badProfile.totals.efficiency < goodProfile.totals.efficiency)
  for (const profile of [goodProfile, badProfile]) {
    for (const score of profile.scores) {
      assert.ok(Number.isFinite(score.value) && score.value >= 0 && score.value <= 100, `${score.label} 分数越界：${score.value}`)
      assert.ok(score.basis.length > 0)
    }
    for (const tendency of profile.tendencies) {
      assert.ok(tendency.verdict.length > 0)
    }
    assert.ok(profile.narrative.length > 0)
  }
  // 极端决策应被识别为「溢价试探」而不是「贴近最优」
  const posture = badProfile.tendencies.find((item) => item.key === 'pricePosture')
  assert.equal(posture?.verdict, '溢价试探')
})

test('能力画像：分层对照基于逐成员结果，不按 stratum 近似', () => {
  const optimum = computeOptimum(market, crowd)
  const state = playRounds(Array.from({ length: 2 }, () => ({ price: 120, campaignSpend: 20000, serviceQuality: 0.5 })))
  const profile = buildCapabilityProfile({ history: state.history, market, crowd, seed: 7, optimum })

  const [loyal, sensitive] = profile.segmentContrast
  assert.ok(loyal.share > 0 && loyal.share < 1)
  assert.ok(sensitive.share > 0 && sensitive.share < 1)
  // 高价下价格敏感层的转化必然低于高忠诚层
  assert.ok(sensitive.conversion < loyal.conversion, `敏感层 ${sensitive.conversion} 应低于忠诚层 ${loyal.conversion}`)
  assert.ok(loyal.conversion > 0)
})

test('复盘兜底与导出：无模型也能产出完整材料', () => {
  const optimum = computeOptimum(market, crowd)
  const state = playRounds([
    { price: 110, campaignSpend: 20000, serviceQuality: 0.6 },
    { price: 118, campaignSpend: 20000, serviceQuality: 0.6 },
  ])
  const profile = buildCapabilityProfile({ history: state.history, market, crowd, seed: 7, optimum })
  const facts = buildFacts(profile, { studentName: '测试同学', rounds: 2 })
  assert.ok(facts.includes('累计利润'))
  assert.ok(facts.includes('逐轮明细'))

  const review = fallbackReview(profile)
  assert.ok(review.headline.length > 0)
  assert.ok(review.wins.length > 0 && review.gaps.length > 0)
  assert.ok(review.nextStep.length > 0)

  const meta = {
    modeName: '定价决策实验',
    studentName: '测试同学',
    studentId: 'S001',
    sessionId: 'abcdef1234567890',
    seed: 7,
    problem: '新品定价多少合适',
  }
  const markdown = toMarkdown(meta, { generatedAt: new Date().toISOString(), profile, review, source: 'fallback', facts })
  for (const keyword of ['# 实验复盘', '## 逐轮明细', '## 能力分数', '## 倾向画像', '## 事实包']) {
    assert.ok(markdown.includes(keyword), `Markdown 缺少「${keyword}」`)
  }
  const json = JSON.parse(toJson(meta, { generatedAt: new Date().toISOString(), profile, review, source: 'fallback', facts }))
  assert.equal(json.meta.studentId, 'S001')
  assert.equal(json.review.profile.rounds.length, 2)
})

test('空历史：不生成画像也不崩', () => {
  const optimum = computeOptimum(market, crowd)
  const profile = buildCapabilityProfile({ history: [] as RoundRecord[], market, crowd, seed: 7, optimum })
  assert.equal(profile.rounds.length, 0)
  assert.equal(profile.totals.profit, 0)
  assert.ok(profile.narrative.length > 0)
  assert.equal(profile.totals.optimalProfit, Number(optimum.unitProfit.toFixed(2)))
})
