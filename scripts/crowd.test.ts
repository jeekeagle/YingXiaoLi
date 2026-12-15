import assert from 'node:assert/strict'
import test from 'node:test'
import { EXPERIMENT_CROWD_PROFILE, EXPERIMENT_CROWD_SIZE, EXPERIMENT_STRATA } from '../src/content/experiment-seeds'
import { allocateSlots, generateCrowdFromProfile, sampleConsistent } from '../src/core/crowd/sampling'
import { chiSquareP, reportValidity, reportValidityForMembers, tvd } from '../src/core/crowd/validity'
import { hasBlockingIssue, validateProfile } from '../src/core/crowd/dimension'

test('名额分配：最大余数法保证总人数与比例都不漂移', () => {
  const slots = allocateSlots(EXPERIMENT_STRATA, 600)
  const total = slots.reduce((acc, item) => acc + item.size, 0)
  assert.equal(total, 600)
  const byKey = Object.fromEntries(slots.map((item) => [item.spec.key, item.size]))
  assert.equal(byKey.price_hunter, 270)
  assert.equal(byKey.quality_seeker, 210)
  assert.equal(byKey.brand_loyal, 120)

  // 不能被整除的规模也必须精确补齐
  const odd = allocateSlots(EXPERIMENT_STRATA, 7)
  assert.equal(odd.reduce((acc, item) => acc + item.size, 0), 7)
})

test('确定性：同 seed 同结果，换 seed 换结果', () => {
  const a = sampleConsistent(EXPERIMENT_CROWD_PROFILE, 200, 'fixed')
  const b = sampleConsistent(EXPERIMENT_CROWD_PROFILE, 200, 'fixed')
  const c = sampleConsistent(EXPERIMENT_CROWD_PROFILE, 200, 'other')
  assert.deepEqual(a.members, b.members)
  assert.notDeepEqual(a.members, c.members)
})

test('分布忠实：抽样偏离落在可接受区间', () => {
  const sampled = sampleConsistent(EXPERIMENT_CROWD_PROFILE, EXPERIMENT_CROWD_SIZE, 'validity')
  const report = reportValidity(sampled.members.map((member) => member.values), EXPERIMENT_CROWD_PROFILE)
  assert.equal(report.size, EXPERIMENT_CROWD_SIZE)
  assert.equal(report.byDimension.length, EXPERIMENT_CROWD_PROFILE.dimensions.length)
  // 每维度都应好于「不可接受」阈值，整体均值应落在可接受区
  for (const dimension of report.byDimension) {
    assert.ok(dimension.tvd < 0.12, `${dimension.name} 偏离 ${dimension.tvd} 过大`)
    assert.ok(dimension.chiSquareP >= 0 && dimension.chiSquareP <= 1)
  }
  assert.ok(report.meanTvd < 0.12, `平均偏离 ${report.meanTvd} 过大`)
  assert.ok(report.summary.length > 0)
})

test('相关性生效：高城市等级的低收入成员被显著压下来', () => {
  const sampled = sampleConsistent(EXPERIMENT_CROWD_PROFILE, EXPERIMENT_CROWD_SIZE, 'assoc')
  const dimension = EXPERIMENT_CROWD_PROFILE.dimensions
  const city = dimension.find((item) => item.key === 'city')!
  const income = dimension.find((item) => item.key === 'income')!
  const pTier1 = city.values.find((item) => item.key === 'tier1')!.share
  const pLow = income.values.find((item) => item.key === 'low')!.share
  const independent = pTier1 * pLow

  const joint =
    sampled.members.filter((member) => member.values.city === 'tier1' && member.values.income === 'low').length /
    sampled.members.length

  assert.ok(
    joint < independent * 0.75,
    `一线×低收入 占比 ${joint.toFixed(3)} 应明显低于独立假设 ${independent.toFixed(3)}`,
  )
})

test('交叉配额：生成后必须满足下限', () => {
  const sampled = sampleConsistent(EXPERIMENT_CROWD_PROFILE, EXPERIMENT_CROWD_SIZE, 'quota')
  const report = reportValidity(sampled.members.map((member) => member.values), EXPERIMENT_CROWD_PROFILE)
  assert.ok(report.quotas.length > 0)
  for (const quota of report.quotas) {
    assert.ok(quota.ok, `配额 ${JSON.stringify(quota.when)} → ${JSON.stringify(quota.then)} 未达标（${quota.actualShare} < ${quota.minShare}）`)
  }
})

test('偏离度量：TVD 与卡方 p 值符合定义', () => {
  assert.equal(tvd([0.5, 0.5], [0.5, 0.5]), 0)
  assert.equal(tvd([1, 0], [0, 1]), 1)
  assert.equal(tvd([0.6, 0.4], [0.4, 0.6]), 0.2)

  // 观测完全等于期望 → 卡方统计量为 0 → p 值为 1
  const expected = [100, 100, 100, 100]
  // Wilson–Hilferty 近似在 χ²=0 处收敛到 1，允许近似误差
  assert.ok(chiSquareP(expected, expected) > 0.99)
  // 极端偏离 → p 值接近 0
  assert.ok(chiSquareP([400, 0, 0, 0], expected) < 0.001)
  // 轻微偏离 → p 值不应判为极端
  assert.ok(chiSquareP([110, 95, 105, 90], expected) > 0.05)
})

test('画像自检：结构性错误被拦下，小偏差只报警', () => {
  assert.equal(hasBlockingIssue(validateProfile(EXPERIMENT_CROWD_PROFILE)), false)

  const broken = {
    ...EXPERIMENT_CROWD_PROFILE,
    dimensions: [{ key: 'd', name: '维度', values: [] }],
    archetypes: [],
  }
  const issues = validateProfile(broken)
  assert.equal(hasBlockingIssue(issues), true)

  const skewed = {
    ...EXPERIMENT_CROWD_PROFILE,
    dimensions: [{ key: 'd', name: '维度', values: [{ key: 'a', label: 'A', share: 0.6 }, { key: 'b', label: 'B', share: 0.2 }] }],
    associations: [],
    quotas: [],
  }
  const warnIssues = validateProfile(skewed)
  assert.equal(hasBlockingIssue(warnIssues), false)
  assert.ok(warnIssues.some((issue) => issue.level === 'warn'))
})

test('全链路：画像生成到成员，携带分类属性与连续画像', () => {
  const result = generateCrowdFromProfile(EXPERIMENT_CROWD_PROFILE, 300, 'pipeline')
  assert.equal(result.members.length, 300)
  const member = result.members[0]
  assert.ok(member.dimensions && Object.keys(member.dimensions).length === EXPERIMENT_CROWD_PROFILE.dimensions.length)
  for (const key of ['priceSensitivity', 'brandLoyalty', 'channelPref', 'conformity', 'income']) {
    const value = Number((member as unknown as Record<string, number>)[key])
    assert.ok(value >= 0 && value <= 1, `${key} 越界：${value}`)
  }
  assert.equal(result.allocation.reduce((acc, item) => acc + item.size, 0), 300)

  const report = reportValidityForMembers(result.members, EXPERIMENT_CROWD_PROFILE)
  assert.equal(report.size, 300)
})
