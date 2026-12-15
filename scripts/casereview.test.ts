// 方案评审 · 评分规则测试
//
// 这里测的全部是确定性部分：硬检查与加权汇总。
// 评审智能体的文本质量不在这里测——那是提示词的事，跑不跑得通由运行时契约兜底。

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeVerdict, describePlan, objectiveChecks, unitEconomics, rubricTable, gradeOf,
  DIMENSIONS, REVIEWER_AUTHORITY, REVIEWERS,
  type PlanSpec, type ReviewerScore,
} from '../src/core/casereview/rubric'

const healthy: PlanSpec = {
  brand: '清汀 0 糖气泡茶',
  audience: '加班到十点、想喝甜的又怕胖的一线城市白领',
  positioning: '加班到十点的人，喝不胖的甜',
  price: 60,
  unitCost: 15,
  channelCut: 0.2,
  budget: 300_000,
  allocation: { content: 100_000, ads: 150_000, channel: 50_000 },
  targetCustomers: 20_000,
  expectedRepeat: 1,
  risks: '最大假设是白领愿意为 0 糖支付 60 元；用首月复购率 25% 作为判断标准。',
}

function withPlan(patch: Partial<PlanSpec>): PlanSpec {
  return { ...healthy, ...patch }
}

test('单位经济：贡献毛利、获客成本、回本次数按定义算', () => {
  const economics = unitEconomics(healthy)
  // 60 × (1 - 0.2) - 15 = 33
  assert.equal(economics.contribution, 33)
  // 300000 / 20000 = 15
  assert.equal(economics.cac, 15)
  // 首单就能回本
  assert.equal(economics.firstOrderMargin, 18)
  assert.equal(economics.paybackOrders, 1)
  // 33 × (1+1) × 20000 - 300000
  assert.equal(economics.totalContribution, 1_020_000)
})

test('硬检查：健康方案全部通过，不产生硬伤', () => {
  const { findings } = objectiveChecks(healthy)
  assert.equal(findings.filter((item) => item.level === 'blocker').length, 0)
  assert.equal(findings.filter((item) => item.level === 'warn').length, 0)
  assert.ok(findings.some((item) => item.key === 'cac_payback' && item.level === 'pass'))
})

test('硬检查：价格不高于成本时是硬伤，且不算出正毛利', () => {
  const { findings, economics } = objectiveChecks(withPlan({ price: 12, unitCost: 15 }))
  assert.ok(economics.contribution <= 0)
  assert.equal(findings.find((item) => item.key === 'price_vs_cost')?.level, 'blocker')
  assert.equal(findings.find((item) => item.key === 'contribution')?.level, 'blocker')
})

test('硬检查：预算拆分与总预算不一致要报警，不是硬伤', () => {
  const { findings } = objectiveChecks(withPlan({ allocation: { content: 50_000, ads: 50_000, channel: 0 } }))
  const budget = findings.find((item) => item.key === 'budget')
  assert.equal(budget?.level, 'warn')
  assert.ok(budget?.detail.includes('差'))
  // 渠道项为 0 → 资源结构也要报警
  assert.equal(findings.find((item) => item.key === 'allocation_spread')?.level, 'warn')
})

test('硬检查：获客成本收不回来时按“需要几次复购”判断严重程度', () => {
  // 获客成本 300000/5000 = 60，毛利 33 → 需要 2 次购买；方案里预计复购 0 次（共 1 次购买）
  const severe = objectiveChecks(withPlan({ targetCustomers: 5_000, expectedRepeat: 0 }))
  assert.equal(severe.findings.find((item) => item.key === 'cac_payback')?.level, 'blocker')
  // 复购 5 次就足以覆盖，只算待修正
  const mild = objectiveChecks(withPlan({ targetCustomers: 5_000, expectedRepeat: 5 }))
  assert.equal(mild.findings.find((item) => item.key === 'cac_payback')?.level, 'warn')
})

test('权重表：每个维度的职权权重合计为 1，缺席不会被稀释', () => {
  for (const row of rubricTable()) {
    const total = row.authority.reduce((acc, item) => acc + item.weight, 0)
    assert.equal(Math.round(total * 100) / 100, 1, `${row.dimension.label} 职权权重合计应为 1`)
  }
  // 只给财务总监一个分，经济性维度仍应是 90，而不是 90×0.6 被摊薄
  const onlyCfo: ReviewerScore[] = [{ reviewer: 'cfo', dimension: 'economics', score: 90 }]
  const verdict = computeVerdict(onlyCfo, objectiveChecks(healthy).findings)
  const economics = verdict.dimensions.find((item) => item.key === 'economics')
  assert.equal(economics?.score, 90)
  assert.equal(verdict.total, 90)
})

test('汇总：四位评审的分按职权权重合成维度分', () => {
  const scores: ReviewerScore[] = [
    { reviewer: 'cfo', dimension: 'risk', score: 50 },
    { reviewer: 'channel', dimension: 'risk', score: 100 },
    { reviewer: 'consumer_rep', dimension: 'insight', score: 70 },
    { reviewer: 'rival', dimension: 'insight', score: 50 },
  ]
  const verdict = computeVerdict(scores, [])
  // 风险：50×0.4 + 100×0.6 = 80
  assert.equal(verdict.dimensions.find((item) => item.key === 'risk')?.score, 80)
  // 洞察：70×0.6 + 50×0.4 = 62
  assert.equal(verdict.dimensions.find((item) => item.key === 'insight')?.score, 62)
})

test('等级：硬伤把高分压到 C，两条待修正把 A 压到 B', () => {
  const perfect: ReviewerScore[] = REVIEWERS.flatMap((reviewer) =>
    Object.keys(REVIEWER_AUTHORITY[reviewer].remit).map((dimension) => ({
      reviewer, dimension: dimension as ReviewerScore['dimension'], score: 92,
    })),
  )
  const clean = computeVerdict(perfect, objectiveChecks(healthy).findings)
  assert.equal(clean.total, 92)
  assert.equal(clean.grade, 'A')

  const blocked = computeVerdict(perfect, objectiveChecks(withPlan({ price: 12, unitCost: 15 })).findings)
  assert.equal(blocked.grade, 'C')
  assert.ok(blocked.cappedBy?.includes('硬伤'))

  const warned = computeVerdict(perfect, objectiveChecks(withPlan({
    allocation: { content: 50_000, ads: 50_000, channel: 0 },
  })).findings)
  assert.equal(warned.grade, 'B')
})

test('等级分界：85 / 75 / 60 三档', () => {
  assert.equal(gradeOf(85), 'A')
  assert.equal(gradeOf(84.99), 'B')
  assert.equal(gradeOf(75), 'B')
  assert.equal(gradeOf(74.99), 'C')
  assert.equal(gradeOf(60), 'C')
  assert.equal(gradeOf(59.99), 'D')
})

test('方案文本：把评审要看的数字全部写进去，四个评审看到同一份', () => {
  const text = describePlan({ ...healthy, caseName: '元气森林：气泡水赛道的差异化切入' })
  for (const piece of ['清汀 0 糖气泡茶', '60 元', '15 元', '20%', '300,000', '20,000', '元气森林']) {
    assert.ok(text.includes(piece), `方案文本里应当出现 ${piece}`)
  }
  assert.equal(text.split('\n').length >= 7, true)
})

test('维度定义齐全：五个维度权重合计为 1', () => {
  const total = DIMENSIONS.reduce((acc, item) => acc + item.weight, 0)
  assert.equal(Math.round(total * 100) / 100, 1)
  for (const dimension of DIMENSIONS) assert.equal(dimension.anchors.length, 3)
})
