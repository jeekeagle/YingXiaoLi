// 探针：直接打引擎，核验案例二、案例三剧本的方案数值。
//
// 剧本里写的每个数字都必须来自这里，不能凭推测。
// 案例一剧本就是靠推测写错过一次：文案说「换渠道会涨」，引擎算出来是跌。
// 用法：npx tsx scripts/probe-case-plans.ts
import './load-env'
import { closeDb, getDb, schema } from '../src/db/client'
import { eq } from 'drizzle-orm'
import { settleCampaign, type CampaignPlan } from '../src/core/settle/campaign'
import { settlePricing } from '../src/core/settle/pricing'
import type { CrowdMember, WorldState } from '../src/core/types'
import type { CrowdProfile } from '../src/core/crowd/dimension'
import { reportValidityForMembers } from '../src/core/crowd/validity'

const SEEDS = [7, 42, 123, 2026, 8888]
const empty = (): WorldState => ({ round: 0, variables: {}, history: [] })

async function crowdOf(key: string) {
  const db = await getDb()
  const [row] = await db.select().from(schema.crowds).where(eq(schema.crowds.key, key)).limit(1)
  if (!row) throw new Error(`人群 ${key} 不存在`)
  return { members: (row.members ?? []) as CrowdMember[], profile: row.profile as CrowdProfile }
}

function avg(list: number[]) {
  return list.reduce((a, b) => a + b, 0) / list.length
}

async function probeCase2() {
  console.log('\n=========== 案例二 · 便利店自有品牌（campaign，3 轮） ===========')
  const { members, profile } = await crowdOf('convenience_regulars')
  console.log(`人群规模 ${members.length}`)
  const ch: Record<string, number> = {}
  for (const m of members) {
    const c = m.dimensions?.channel ?? '?'
    ch[c] = (ch[c] ?? 0) + 1
  }
  console.log('渠道分布：', JSON.stringify(ch))

  const plans: CampaignPlan[] = [
    { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'convenience', claim: 'value' },
    { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'convenience', claim: 'health' },
    { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'delivery', claim: 'health' },
    { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'supermarket', claim: 'health' },
    { price: 100, campaignSpend: 30000, serviceQuality: 0.9, channel: 'convenience', claim: 'health' },
    { price: 100, campaignSpend: 60000, serviceQuality: 0.6, channel: 'convenience', claim: 'value' },
    { price: 100, campaignSpend: 60000, serviceQuality: 0.6, channel: 'convenience', claim: 'health' },
    { price: 100, campaignSpend: 15000, serviceQuality: 0.6, channel: 'convenience', claim: 'health' },
    { price: 100, campaignSpend: 30000, serviceQuality: 0.9, channel: 'convenience', claim: 'value' },
    { price: 110, campaignSpend: 30000, serviceQuality: 0.6, channel: 'convenience', claim: 'health' },
  ]
  const marketBase = { basePrice: 100, baseDemand: 2000, unitCost: 45, budget: 60000, rivalPrice: 95, rivalStrength: 0.5 }

  for (const plan of plans) {
    const convs: number[] = []
    const profits: number[] = []
    const reasons: Record<string, number[]> = {}
    const covs: number[] = []
    for (const seed of SEEDS) {
      const out = settleCampaign(empty(), { ...marketBase, crowd: members, seed }, plan)
      convs.push(out.metrics.conversionRate)
      profits.push(out.metrics.profit)
      covs.push(out.diagnosis.channelCoverage)
      for (const r of out.reasons) {
        ;(reasons[r.label] ??= []).push(r.count)
      }
    }
    const top = Object.entries(reasons)
      .map(([label, arr]) => [label, Math.round(avg(arr))] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
    console.log(
      `${plan.channel.padEnd(11)} ${plan.claim.padEnd(6)} 投${String(plan.campaignSpend).padEnd(5)} 服务${plan.serviceQuality}` +
        ` → 转化 ${(avg(convs) * 100).toFixed(1)}%　利润 ${Math.round(avg(profits))}　覆盖 ${(avg(covs) * 100).toFixed(0)}%` +
        `　归因 ${top.map(([l, c]) => `${l}${c}`).join('、')}`,
    )
  }
  console.log('\n--- 效度偏离（效度教练读的就是这组数）---')
  const report = reportValidityForMembers(members, profile)
  console.log(`样本 ${report.size}，平均偏离 ${report.meanTvd}，结论：${report.summary}`)
  for (const dim of report.byDimension) {
    console.log(`  ${dim.name}：偏离 ${dim.tvd}，p=${dim.chiSquareP}（${dim.status}）`)
    for (const b of dim.buckets) {
      if (Math.abs(b.actual - b.target) > 0.02) {
        console.log(`     ${b.label}：目标 ${(b.target * 100).toFixed(0)}% 实际 ${(b.actual * 100).toFixed(1)}%`)
      }
    }
  }
  for (const quota of report.quotas) console.log(`  配额 ${JSON.stringify(quota)}`)
}

async function probeCase3() {
  console.log('\n=========== 案例三 · 涨价与流失（pricing，4 轮，unitCost=82） ===========')
  const { members } = await crowdOf('mass_market')
  console.log(`人群规模 ${members.length}`)
  const market = { basePrice: 100, baseDemand: 2000, unitCost: 82, budget: 60000 }
  for (const price of [90, 100, 105, 110, 115, 120, 125, 130, 140, 150, 160, 170, 180]) {
    const convs: number[] = []
    const profits: number[] = []
    for (const seed of SEEDS) {
      const out = settlePricing(empty(), { ...market, crowd: members, seed }, { price, campaignSpend: 20000, serviceQuality: 0.6 })
      convs.push(out.metrics.conversionRate)
      profits.push(out.metrics.profit)
    }
    console.log(`定价 ${String(price).padEnd(4)} → 转化 ${(avg(convs) * 100).toFixed(1)}%　利润 ${Math.round(avg(profits))}`)
  }
}

async function main() {
  await probeCase2()
  await probeCase3()
}
main().then(() => closeDb()).catch((e) => { console.error(e); process.exit(1) })
