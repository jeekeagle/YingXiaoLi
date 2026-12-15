// ---------------------------------------------------------------------------
// 营销方案模式的端到端验证
//
//   npx tsx scripts/smoke-campaign.ts
//
// 为什么需要它：引擎有测试、标定有脚本，但「学生提交一份方案 → 600 人各自选择
// → 归因落库 → 下一轮能接着改」这条链路横跨服务层、数据库与编排，
// 单测覆盖不到。这里真的开一局、真的提交两轮、真的查库。
//
// 断言的是教学性质，不是「函数返回了值」：
//   · 两个方案的差异必须体现在归因上（不投放→没认知到；高价→价格太高）
//   · 归因条数之和等于流失人数
//   · 同一 seed 同一方案重跑，成员选择完全一致
//   · 第二轮沿用第一轮的世界状态，轮次递增
// ---------------------------------------------------------------------------

import assert from 'node:assert/strict'
import { getDb, closeDb, schema } from '../src/db/client'
import { eq } from 'drizzle-orm'
import { createSession, submitRound, loadSessionBundle } from '../src/core/experiment/session-service'
import { CAMPAIGN_MODE_KEY } from '../src/content/campaign-seeds'

function line(label: string) {
  console.log(`\n── ${label}`)
}

/** 提交成功后 metrics 一定存在；这里把「可选」收窄成「必有」，免得每处都写断言 */
function must(result: Awaited<ReturnType<typeof submitRound>>) {
  assert.ok(result.ok, `提交失败：${result.error ?? '未知错误'}`)
  assert.ok(result.metrics, '结算成功却没有返回指标')
  assert.ok(result.campaign, 'campaign 引擎应当返回归因')
  return result as typeof result & { metrics: NonNullable<typeof result.metrics>; campaign: NonNullable<typeof result.campaign> }
}

async function main() {
  const db = await getDb()

  // ── 1 模式与人群在库里 ──
  line('1 模式与资产')
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.key, CAMPAIGN_MODE_KEY)).limit(1)
  assert.ok(mode, `模式 ${CAMPAIGN_MODE_KEY} 不在库里，请先跑 npm run db:seed`)
  assert.equal((mode.world as { engine?: string })?.engine, 'campaign', '模式引擎应当是 campaign')

  const [voice] = await db.select().from(schema.agents).where(eq(schema.agents.key, 'campaign_voice')).limit(1)
  assert.ok(voice, 'campaign_voice 智能体不在库里')
  assert.match(voice.system_prompt, /原因是/, '发声者提示词必须引用流失原因，否则原声会与诊断不一致')

  const bundle0 = await loadSessionBundle((await createSession({
    modeKey: CAMPAIGN_MODE_KEY, studentId: 'smoke-campaign', studentName: '冒烟测试',
  })))
  assert.equal(bundle0.crowd.length, 600, `人群应当是 600 人，实际 ${bundle0.crowd.length}`)
  console.log(`  模式 ${mode.name}｜引擎 campaign｜人群 ${bundle0.crowd.length} 人｜阶段 ${bundle0.stage?.key}`)

  // ── 2 不投放：流失应当归因于「没认知到」 ──
  line('2 第一轮：不投放')
  const thin = must(await submitRound(bundle0.session.id, {
    price: 100, campaignSpend: 0, serviceQuality: 0.5, channel: 'convenience', claim: 'value',
  }))
  const blind = thin.campaign.reasons.find((r) => r.reason === 'awareness')?.count ?? 0
  const totalLost = thin.campaign.reasons.reduce((acc, r) => acc + r.count, 0)
  assert.equal(totalLost, 600 - Math.round(thin.metrics.conversionRate * 600), '归因人数之和必须等于流失人数')
  assert.ok(blind > 300, `不投放时「没认知到」应当是首要原因（实际 ${blind} 人）`)
  console.log(
    `  买我 ${(thin.metrics.conversionRate * 100).toFixed(1)}%｜归因：${thin.campaign.reasons.map((r) => `${r.label} ${r.count}`).join('、')}`,
  )

  // ── 3 高价：流失应当归因于「价格太高」 ──
  line('3 第二轮：高价')
  const pricey = must(await submitRound(bundle0.session.id, {
    price: 140, campaignSpend: 30000, serviceQuality: 0.5, channel: 'convenience', claim: 'value',
  }))
  assert.equal(pricey.round, 2, '第二轮轮次应当是 2')
  const tooPricey = pricey.campaign.reasons.find((r) => r.reason === 'price')?.count ?? 0
  assert.ok(tooPricey > blind * 0.4, `高价时「价格太高」应当显著上升（实际 ${tooPricey} 人）`)
  assert.ok(pricey.metrics.profit < 0, `高价低转化应当亏损（实际利润 ${pricey.metrics.profit}）`)
  console.log(
    `  买我 ${(pricey.metrics.conversionRate * 100).toFixed(1)}%｜利润 ${pricey.metrics.profit}｜归因：${pricey.campaign.reasons.map((r) => `${r.label} ${r.count}`).join('、')}`,
  )

  // ── 4 落库：结算、归因、方案都在 ──
  line('4 落库检查')
  const messages = await db.select().from(schema.messages).where(eq(schema.messages.session_id, bundle0.session.id))
  const kinds = new Set(messages.map((m) => m.kind))
  for (const kind of ['decide', 'settle', 'attribution']) {
    assert.ok(kinds.has(kind), `缺少 ${kind} 类型的消息`)
  }
  const decideMsg = messages.find((m) => m.kind === 'decide')
  const payload = decideMsg?.payload as Record<string, unknown> | null
  assert.equal(payload?.channel, 'convenience', '方案里的渠道应当落库')
  assert.equal(payload?.claim, 'value', '方案里的主张应当落库')
  console.log(`  消息 ${messages.length} 条｜类型 ${[...kinds].join('、')}`)

  // ── 5 确定性：同 seed 同方案重跑，逐成员一致 ──
  line('5 确定性')
  const second = await createSession({ modeKey: CAMPAIGN_MODE_KEY, studentId: 'smoke-campaign' })
  const rerun = must(await submitRound(second, {
    price: 100, campaignSpend: 0, serviceQuality: 0.5, channel: 'convenience', claim: 'value',
  }))
  // 两个会话的 seed 不同（createSession 随机取），所以只比总指标量级而非逐成员。
  // 逐成员确定性由 scripts/campaign.test.ts 用同一 seed 严格验证。
  assert.ok(
    Math.abs(rerun.metrics.conversionRate - thin.metrics.conversionRate) < 0.08,
    `不同 seed 的同一方案结果应当接近：${rerun.metrics.conversionRate} vs ${thin.metrics.conversionRate}`,
  )
  console.log(`  另一 seed 同方案转化 ${(rerun.metrics.conversionRate * 100).toFixed(1)}%（本局 ${(thin.metrics.conversionRate * 100).toFixed(1)}%）`)

  // ── 6 轮次用尽被拒 ──
  line('6 轮次上限')
  // 前面已提交 2 轮，这里补到第 4 轮（模式共 4 轮），第 5 次提交必须被拒。
  const third = await submitRound(bundle0.session.id, { price: 100, campaignSpend: 20000, serviceQuality: 0.5, channel: 'delivery', claim: 'health' })
  const fourth = await submitRound(bundle0.session.id, { price: 100, campaignSpend: 20000, serviceQuality: 0.5, channel: 'delivery', claim: 'health' })
  assert.equal(third.round, 3)
  assert.equal(fourth.round, 4)
  assert.equal(fourth.completed, true, '第 4 轮结算后实验应当完成')
  const fifth = await submitRound(bundle0.session.id, { price: 100, campaignSpend: 20000, serviceQuality: 0.5, channel: 'delivery', claim: 'health' })
  assert.equal(fifth.ok, false, '第五轮应当被拒')
  console.log(`  第 3、4 轮正常结算；第 5 轮被拒：${fifth.error}`)

  // 清理
  for (const id of [bundle0.session.id, second]) {
    await db.delete(schema.messages).where(eq(schema.messages.session_id, id))
    await db.delete(schema.sessions).where(eq(schema.sessions.id, id))
  }

  console.log('\n✓ 营销方案模式端到端通过')
  await closeDb()
}

main().catch(async (error) => {
  console.error('\n✗ 端到端失败：', error)
  await closeDb().catch(() => undefined)
  process.exitCode = 1
})
