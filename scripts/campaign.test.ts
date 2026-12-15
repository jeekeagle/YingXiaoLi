// ---------------------------------------------------------------------------
// 营销方案结算引擎的测试
//
// 重点不是「函数返回了数字」，而是三条不能被破坏的教学性质：
//   1. 确定性——同市场同方案必然同结果，否则课堂上无法对账
//   2. 归因正确——降价该让价格类流失减少，换渠道该让渠道类流失减少
//   3. 三向守恒——买我 + 竞品 + 退出 恰好等于总人数
// 第 2 条最关键：如果归因是摆设，学生就会照着错误的诊断改方案。
// ---------------------------------------------------------------------------

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settleCampaign, CLAIMS, CHANNELS, channelFit, type CampaignPlan } from '../src/core/settle/campaign'
import type { CrowdMember, WorldState } from '../src/core/types'

function member(id: string, overrides: Partial<CrowdMember> = {}): CrowdMember {
  return {
    id,
    label: id,
    stratum: 'price_hunter',
    priceSensitivity: 0.8,
    brandLoyalty: 0.3,
    channelPref: 0.6,
    conformity: 0.5,
    income: 0.35,
    dimensions: { channel: 'convenience', age: 'gen_z', health: 'low', income: 'low', city: 'tier3' },
    ...overrides,
  }
}

const market = {
  basePrice: 100,
  baseDemand: 2000,
  unitCost: 45,
  budget: 60000,
  seed: 20261213,
  rivalPrice: 95,
  rivalStrength: 0.5,
}

const emptyState: WorldState = { round: 0, variables: {}, history: [] }

function plan(overrides: Partial<CampaignPlan> = {}): CampaignPlan {
  return {
    price: 100,
    campaignSpend: 20000,
    serviceQuality: 0.5,
    channel: 'convenience',
    claim: 'value',
    ...overrides,
  }
}

/** 300 人：三个阶层各 100，属性不同，足以让归因分化 */
function crowd(): CrowdMember[] {
  return [
    ...Array.from({ length: 100 }, (_, i) =>
      member(`h-${i}`, {
        stratum: 'price_hunter',
        priceSensitivity: 0.86,
        brandLoyalty: 0.28,
        income: 0.3,
        dimensions: { channel: 'convenience', age: 'gen_z', health: 'low', income: 'low', city: 'tier3' },
      }),
    ),
    ...Array.from({ length: 100 }, (_, i) =>
      member(`q-${i}`, {
        stratum: 'quality_seeker',
        priceSensitivity: 0.42,
        brandLoyalty: 0.58,
        income: 0.66,
        dimensions: { channel: 'delivery', age: 'millennial', health: 'high', income: 'high', city: 'tier1' },
      }),
    ),
    ...Array.from({ length: 100 }, (_, i) =>
      member(`b-${i}`, {
        stratum: 'brand_loyal',
        priceSensitivity: 0.24,
        brandLoyalty: 0.88,
        income: 0.78,
        dimensions: { channel: 'supermarket', age: 'mature', health: 'mid', income: 'high', city: 'tier2' },
      }),
    ),
  ]
}

// ---------------------------------------------------------------------------

test('确定性：同市场同方案两次结算，逐成员选择完全一致', () => {
  const a = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan())
  const b = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan())
  assert.equal(a.accepted, true)
  assert.deepEqual(a.choices, b.choices)
  assert.deepEqual(a.metrics, b.metrics)
})

test('换 seed 会改变选择：市场不是死的', () => {
  const a = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan())
  const b = settleCampaign(emptyState, { ...market, seed: 7, crowd: crowd() }, plan())
  assert.notDeepEqual(a.choices.map((c) => c.choice), b.choices.map((c) => c.choice))
})

test('三向守恒：买我 + 竞品 + 退出 恰好等于总人数', () => {
  const out = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan())
  const total = out.segments.reduce((acc, s) => acc + s.me + s.rival + s.exit, 0)
  assert.equal(total, out.choices.length)
  assert.equal(out.choices.length, 300)
  const counted = out.choices.filter((c) => c.choice === 'me').length
  assert.equal(counted, Math.round(out.metrics.meShare * 300))
})

test('每个没选我的人都有且只有一个流失原因', () => {
  const out = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan())
  for (const choice of out.choices) {
    if (choice.choice === 'me') assert.equal(choice.reason, undefined)
    else assert.ok(choice.reason, `${choice.memberId} 没有流失原因`)
  }
  const lost = out.choices.filter((c) => c.choice !== 'me').length
  const attributed = out.reasons.reduce((acc, r) => acc + r.count, 0)
  assert.equal(attributed, lost, '流失原因的计数之和必须等于流失总人数')
})

test('降价：价格类流失减少、转化率上升', () => {
  const high = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan({ price: 130 }))
  const low = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan({ price: 85 }))
  const priceLoss = (out: typeof high) => out.reasons.find((r) => r.reason === 'price')?.count ?? 0
  assert.ok(low.metrics.conversionRate > high.metrics.conversionRate, '降价应当提高转化率')
  assert.ok(priceLoss(low) < priceLoss(high), '降价应当减少「价格太高」这类流失')
})

test('加投放：没认知到的流失减少', () => {
  const thin = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan({ campaignSpend: 0 }))
  const heavy = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan({ campaignSpend: 60000 }))
  const blind = (out: typeof thin) => out.reasons.find((r) => r.reason === 'awareness')?.count ?? 0
  assert.ok(heavy.diagnosis.awareness > thin.diagnosis.awareness, '加钱应当提高认知度')
  assert.ok(blind(heavy) < blind(thin), '加投放应当减少「没认知到」这类流失')
})

test('投放边际递减：同样的钱，后半段买到的认知更少', () => {
  const a = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan({ campaignSpend: 0 }))
  const b = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan({ campaignSpend: 20000 }))
  const c = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan({ campaignSpend: 40000 }))
  const firstHalf = b.diagnosis.awareness - a.diagnosis.awareness
  const secondHalf = c.diagnosis.awareness - b.diagnosis.awareness
  assert.ok(secondHalf < firstHalf, `前半段 ${firstHalf} 应大于后半段 ${secondHalf}`)
})

test('换渠道：渠道覆盖率变化，渠道类流失随之变化', () => {
  // 上一版这个测试是错的：三个阶层各 100 人、各自只占一个渠道，
  // 于是任何渠道的覆盖率都恒为 1/3，「商超覆盖的人更多」永远不可能成立。
  // 测渠道必须用渠道分布不均的人群，否则测的是人群构造而不是引擎。
  const mixed = [
    // 便利店 150 人、商超 100 人、外卖 50 人
    ...Array.from({ length: 150 }, (_, i) => member(`c-${i}`, { dimensions: { channel: 'convenience' } })),
    ...Array.from({ length: 100 }, (_, i) => member(`s-${i}`, { dimensions: { channel: 'supermarket' } })),
    ...Array.from({ length: 50 }, (_, i) => member(`d-${i}`, { dimensions: { channel: 'delivery' } })),
  ]
  const mk = { ...market, crowd: mixed }
  const onChannel = settleCampaign(emptyState, mk, plan({ channel: 'convenience' }))
  const offChannel = settleCampaign(emptyState, mk, plan({ channel: 'delivery' }))

  assert.equal(onChannel.diagnosis.channelCoverage, Number((150 / 300).toFixed(4)), '便利店覆盖 150/300')
  assert.equal(offChannel.diagnosis.channelCoverage, Number((50 / 300).toFixed(4)), '外卖只覆盖 50/300')
  assert.ok(offChannel.diagnosis.channelCoverage < onChannel.diagnosis.channelCoverage)

  const loss = (out: typeof onChannel) => out.reasons.find((r) => r.reason === 'channel')?.count ?? 0
  assert.ok(loss(offChannel) > loss(onChannel), '换成覆盖更窄的渠道，渠道类流失应当变多')
  assert.ok(offChannel.metrics.meShare < onChannel.metrics.meShare, '渠道买不到的人多了，转化就该下来')
})

test('主张错配：对健康人群讲性价比，不如讲健康', () => {
  const healthy = crowd().filter((m) => m.dimensions?.health === 'high')
  const market1 = { ...market, crowd: healthy }
  const wrong = settleCampaign(emptyState, market1, plan({ claim: 'value' }))
  const right = settleCampaign(emptyState, market1, plan({ claim: 'health' }))
  assert.ok(right.diagnosis.claimFit > wrong.diagnosis.claimFit, '对的人讲对的主张，契合度更高')
  assert.ok(right.metrics.conversionRate >= wrong.metrics.conversionRate, '主张对路至少不该降低转化')
})

test('竞品压价：抢走的人变多', () => {
  const strong = settleCampaign(emptyState, { ...market, rivalPrice: 70, rivalStrength: 0.9, crowd: crowd() }, plan())
  const weak = settleCampaign(emptyState, { ...market, rivalPrice: 110, rivalStrength: 0.2, crowd: crowd() }, plan())
  assert.ok(strong.metrics.rivalShare > weak.metrics.rivalShare, '竞品更狠时抢走的人更多')
  assert.ok(strong.metrics.meShare < weak.metrics.meShare, '被抢走的人多了，我的份额就少')
})

test('无投放 + 高价：必然亏损', () => {
  const out = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan({ price: 60, campaignSpend: 30000 }))
  assert.ok(out.metrics.profit < 0, `利润 ${out.metrics.profit} 应为负`)
})

test('非法输入被拒，且不改变世界状态', () => {
  const state: WorldState = { round: 2, variables: { price: 100 }, history: [] }
  const cases: [Partial<CampaignPlan>, RegExp][] = [
    [{ price: 0 }, /价格/],
    [{ price: -5 }, /价格/],
    [{ campaignSpend: 999999 }, /预算/],
    [{ serviceQuality: 2 }, /服务质量/],
    [{ claim: 'nonsense' }, /价值主张/],
    [{ channel: 'nowhere' }, /渠道/],
  ]
  for (const [override, pattern] of cases) {
    const out = settleCampaign(state, { ...market, crowd: crowd() }, plan(override))
    assert.equal(out.accepted, false, `${JSON.stringify(override)} 应当被拒`)
    assert.match(out.reason, pattern)
    assert.deepEqual(out.nextState, state, '被拒时世界状态不能被改动')
    assert.equal(out.choices.length, 0, '被拒时不应产生任何选择')
  }
})

test('空人群与超大人群被拒', () => {
  const empty = settleCampaign(emptyState, { ...market, crowd: [] }, plan())
  assert.equal(empty.accepted, false)
  const huge = settleCampaign(emptyState, { ...market, crowd: Array.from({ length: 100_001 }, (_, i) => member(`x-${i}`)) }, plan())
  assert.equal(huge.accepted, false)
})

test('渠道与主张的取值表自洽', () => {
  assert.equal(new Set(CLAIMS.map((c) => c.key)).size, CLAIMS.length, '主张 key 不能重复')
  assert.equal(new Set(CHANNELS.map((c) => c.key)).size, CHANNELS.length, '渠道 key 不能重复')
  for (const claim of CLAIMS) {
    for (const m of crowd()) {
      const fit = claim.fit(m)
      assert.ok(fit >= 0 && fit <= 1, `${claim.key} 对 ${m.id} 的契合度 ${fit} 越界`)
    }
  }
})

test('渠道匹配：常买渠道命中得 1，否则 0.35；没有渠道维度的旧人群得中性值', () => {
  assert.equal(channelFit(member('a', { dimensions: { channel: 'delivery' } }), 'delivery'), 1)
  assert.equal(channelFit(member('b', { dimensions: { channel: 'delivery' } }), 'supermarket'), 0.35)
  assert.equal(channelFit(member('c', { dimensions: undefined }), 'convenience'), 0.7)
})

test('结算推进轮次并写入历史', () => {
  const out = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan())
  assert.equal(out.nextState.round, 1)
  assert.equal(out.nextState.history.length, 1)
  assert.equal(out.nextState.history[0].round, 1)
  const second = settleCampaign(out.nextState, { ...market, crowd: crowd() }, plan({ price: 90 }))
  assert.equal(second.nextState.round, 2)
  assert.equal(second.nextState.history.length, 2)
})

test('选择机制是概率选择而非 argmax：同质人群不会整批翻面', () => {
  // 这条测试锁的是机制本身。argmax 的结果只能是 0% 或 100%——
  // 人群同质时，只要买我效用高 0.05，300 人就整批翻面。
  // 扫参 23328 组、93312 组全部零达标、输出清一色 0/100/0，就是这个原因。
  // 谁要是把这里改回 argmax，教学价值就没了，而且不会报错。
  //
  // 只断言「买我」必须落在中间值，不要求三项都平均：
  // 竞品或退出占比很低是市场的合理结果（竞品 95 元对 100 元 + 2 万投放，
  // 竞品效用确实低），argmax 退化则表现为三项**全部**极端。
  const homogeneous = Array.from({ length: 300 }, (_, i) => member(`h-${i}`, { dimensions: { channel: 'convenience' } }))
  const out = settleCampaign(emptyState, { ...market, crowd: homogeneous }, plan())
  const { meShare, rivalShare, exitShare } = out.metrics

  assert.ok(meShare > 0.05 && meShare < 0.95, `买我占比 ${meShare} 是全有全无，说明选择退化成了 argmax`)

  const extreme = [meShare, rivalShare, exitShare].filter((s) => s < 0.02 || s > 0.98).length
  assert.ok(extreme < 3, '三项全部是极端值：选择退化成 argmax 了')
})

test('流向占比之和为 1（容许四舍五入误差）', () => {
  const out = settleCampaign(emptyState, { ...market, crowd: crowd() }, plan())
  const sum = out.metrics.meShare + out.metrics.rivalShare + out.metrics.exitShare
  assert.ok(Math.abs(sum - 1) < 0.001, `三向占比之和 ${sum} 应为 1`)
})
