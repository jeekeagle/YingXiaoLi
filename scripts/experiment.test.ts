import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateCrowd, sampleMembers, aggregateByStratum, type StratumSpec } from '../src/core/crowd/crowd'
import { deriveEvents } from '../src/core/experiment/events'
import { runExperimentRound } from '../src/core/experiment/round'
import { evaluateCondition, shouldSpeak } from '../src/core/roles/role-turn'
import type { CrowdMember, ResolvedAgent, Role, WorldState } from '../src/core/types'

const strata: StratumSpec[] = [
  { key: 'low', label: '价格敏感型', share: 0.5, traits: '比价', profile: { priceSensitivity: 0.85, brandLoyalty: 0.3, channelPref: 0.6, conformity: 0.5, income: 0.3 } },
  { key: 'high', label: '品质型', share: 0.5, traits: '看品质', profile: { priceSensitivity: 0.4, brandLoyalty: 0.7, channelPref: 0.7, conformity: 0.4, income: 0.7 } },
]

test('人群生成确定性：同 seed 同结果，不同 seed 不同结果', () => {
  const a = generateCrowd({ size: 50, strata, seed: 'x' })
  const b = generateCrowd({ size: 50, strata, seed: 'x' })
  const c = generateCrowd({ size: 50, strata, seed: 'y' })
  assert.deepEqual(a, b)
  assert.notDeepEqual(a.map((m) => m.priceSensitivity), c.map((m) => m.priceSensitivity))
  assert.equal(a[0].priceSensitivity >= 0 && a[0].priceSensitivity <= 1, true)
})

test('分层抽样：抽样数受 K 限制，且两个阶层都能被听见', () => {
  const members = generateCrowd({ size: 200, strata, seed: 'sample' })
  const picked = sampleMembers(members, { speakPerRound: 6, strategy: 'stratified' }, 'sample', 0)
  assert.equal(picked.length, 6)
  const keys = new Set(picked.map((m) => m.stratum))
  assert.equal(keys.size, 2)
  // 轮次推进后换人，避免同一批人反复发言
  const next = sampleMembers(members, { speakPerRound: 6, strategy: 'stratified' }, 'sample', 1)
  assert.notDeepEqual(picked.map((m) => m.id), next.map((m) => m.id))
})

test('事件由状态异常触发，并给出可追溯原因', () => {
  const state: WorldState = { round: 1, variables: { price: 160, conversionRate: 0.05 }, history: [] }
  const events = deriveEvents({
    round: 1,
    totalRounds: 4,
    before: state,
    after: state,
    metrics: { revenue: 100, profit: -2000, conversionRate: 0.05, units: 10, campaignSpend: 5000 },
    strata: [{ key: 'low', label: '价格敏感型', population: 100, converted: 4, rate: 0.04, avgPriceSensitivity: 0.86, avgLoyalty: 0.3 }],
    basePrice: 100,
    budget: 60000,
  })
  assert.equal(events.length > 0, true)
  assert.equal(events.every((event) => Boolean(event.cause)), true)
  assert.equal(events.some((event) => event.kind === 'consumer'), true)
})

test('角色触发条件只支持变量比较', () => {
  assert.equal(evaluateCondition('price > 108', { price: 120 }), true)
  assert.equal(evaluateCondition('price > 108', { price: 99 }), false)
  assert.equal(evaluateCondition('price > 108', {}), false)
  assert.equal(evaluateCondition('process.exit(1)', { price: 1 }), false)

  const role: Role = {
    key: 'partner', name: '渠道商', kind: 'stakeholder', agentKey: 'channel_partner',
    trigger: { when: 'on_decision', condition: 'price > 108' },
  }
  assert.equal(shouldSpeak(role, 'on_decision', { price: 120 }), true)
  assert.equal(shouldSpeak(role, 'on_event', { price: 120 }), false)

  const rival: Role = { key: 'rival', name: '竞品', kind: 'stakeholder', agentKey: 'rival_pm', trigger: { when: 'on_event', condition: 'event:competitor' } }
  assert.equal(shouldSpeak(rival, 'on_event', {}, 'competitor'), true)
  assert.equal(shouldSpeak(rival, 'on_event', {}, 'consumer'), false)
})

const crowdAgent: ResolvedAgent = {
  key: 'crowd_voice', name: '人群发声者', kind: 'crowd', version: 1, source: 'db',
  systemPrompt: '你是消费者', userPrompt: '{{roster}}|{{world}}|{{decision}}|{{outcome}}',
  forcePrompt: '只输出 JSON', contractVersion: 1, params: {}, contractSchema: null,
}

const theoryAgent: ResolvedAgent = {
  key: 'theory_tutor', name: '理论解释者', kind: 'teaching', version: 1, source: 'db',
  systemPrompt: '你是助教', userPrompt: '{{library}}|{{decision}}|{{outcome}}|{{strata}}',
  forcePrompt: '只输出 JSON', contractVersion: 1, params: {}, contractSchema: null,
}

test('一轮编排：结算先于语言，人物只解释已发生的结果', async () => {
  const members = generateCrowd({ size: 100, strata, seed: 'round' })
  const seen: string[] = []
  const result = await runExperimentRound(
    {
      seed: 7,
      state: { round: 0, variables: {}, history: [] },
      totalRounds: 4,
      decision: { price: 120, campaignSpend: 20000, serviceQuality: 0.6 },
      market: { basePrice: 100, baseDemand: 1000, unitCost: 45, budget: 60000 },
      crowd: members,
      sampling: { speakPerRound: 3, strategy: 'stratified' },
      roles: [{ key: 'partner', name: '渠道商', kind: 'stakeholder', agentKey: 'channel_partner', trigger: { when: 'on_decision', condition: 'price > 108' } }],
      crowdAgent,
      theoryAgent,
      theoryCandidates: [{ name: '价格歧视理论', concepts: [{ name: '三级价格歧视', definition: '按群体特征定价' }] }],
      worldNarrative: '气泡茶饮市场',
    },
    {
      loadAgent: async (key) => {
        if (key === 'channel_partner') {
          return { ...crowdAgent, key, name: '渠道商', kind: 'role', systemPrompt: '你是渠道商', userPrompt: '{{context}}|{{facts}}|{{persona}}' }
        }
        throw new Error('缺少角色')
      },
      invoke: async (messages) => {
        const prompt = messages.map((message) => message.content).join('\n')
        const system = messages[0]?.content ?? ''
        seen.push(prompt)
        if (system.includes('你是消费者')) {
          // 人群发声：必须引用已结算的数字
          assert.match(prompt, /转化率/)
          return { content: JSON.stringify({ voices: [] }), endpointName: 't', endpointAttempts: 1, durationMs: 1 }
        }
        if (system.includes('你是助教')) {
          return {
            content: JSON.stringify({
              explanations: [{ theory: '价格歧视理论', point: '高价把低支付意愿客群挡在外面', counterfactual: '降到 100 再看转化' }],
              takeaway: '先估支付意愿分层，再定价',
            }),
            endpointName: 't', endpointAttempts: 1, durationMs: 1,
          }
        }
        return { content: JSON.stringify({ text: '这个价我不好推。', stance: '压价' }), endpointName: 't', endpointAttempts: 1, durationMs: 1 }
      },
    },
  )

  assert.equal(result.accepted, true)
  assert.equal(result.nextState.round, 1)
  assert.equal(result.roleTurns.length, 1)
  assert.equal(result.roleTurns[0].name, '渠道商')
  assert.equal(result.theory.length, 1)
  assert.equal(result.theory[0].theory, '价格歧视理论')
  assert.equal(result.strata.reduce((acc, item) => acc + item.population, 0), 100)
  assert.equal(seen.length >= 2, true)
})

test('越界决策不推进轮次，也不调用任何模型', async () => {
  let called = 0
  const result = await runExperimentRound(
    {
      seed: 1,
      state: { round: 0, variables: {}, history: [] },
      totalRounds: 4,
      decision: { price: 120, campaignSpend: 999999, serviceQuality: 0.5 },
      market: { basePrice: 100, baseDemand: 1000, unitCost: 45, budget: 60000 },
      crowd: generateCrowd({ size: 20, strata, seed: 'reject' }),
      sampling: { speakPerRound: 3, strategy: 'stratified' },
      worldNarrative: '测试',
    },
    {
      loadAgent: async () => crowdAgent,
      invoke: async () => {
        called++
        return { content: '{}', endpointName: 't', endpointAttempts: 1, durationMs: 1 }
      },
    },
  )
  assert.equal(result.accepted, false)
  assert.equal(result.nextState.round, 0)
  assert.equal(called, 0)
})

test('分群聚合：转化率按阶层分别计算', () => {
  const members: CrowdMember[] = [
    { id: 'a', label: 'A', priceSensitivity: 0.9, brandLoyalty: 0.2, channelPref: 0.5, conformity: 0.5, income: 0.2, stratum: 'low' },
    { id: 'b', label: 'B', priceSensitivity: 0.3, brandLoyalty: 0.8, channelPref: 0.6, conformity: 0.4, income: 0.8, stratum: 'high' },
  ]
  const stats = aggregateByStratum(members, [
    { memberId: 'a', converted: false },
    { memberId: 'b', converted: true },
  ])
  const low = stats.find((item) => item.key === 'low')
  const high = stats.find((item) => item.key === 'high')
  assert.equal(low?.rate, 0)
  assert.equal(high?.rate, 1)
})
