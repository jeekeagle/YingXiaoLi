// ---------------------------------------------------------------------------
// 自动扫参：找到一组让实验「有教学价值」的标定参数
//
//   npx tsx scripts/sweep-campaign.ts
//
// 手调效用函数参数基本是猜：这个脚本把「有教学价值」写成可判定的目标，
// 然后在参数网格里搜索满足全部目标的组合，并按好坏排序打印前几名。
// 找到之后把参数写回 campaign.ts 的 CALIBRATION，再用 calibrate-campaign.ts 复核。
// ---------------------------------------------------------------------------

import { settleCampaign, CALIBRATION, type Calibration, type CampaignPlan } from '../src/core/settle/campaign'
import { generateCrowdFromProfile } from '../src/core/crowd/sampling'
import { EXPERIMENT_CROWD_PROFILE } from '../src/content/experiment-seeds'
import type { WorldState } from '../src/core/types'

const crowd = generateCrowdFromProfile(EXPERIMENT_CROWD_PROFILE, 600, 'calibrate').members
const state: WorldState = { round: 0, variables: {}, history: [] }
const market = {
  basePrice: 100, baseDemand: 2000, unitCost: 45, budget: 60000,
  seed: 20261213, rivalPrice: 95, rivalStrength: 0.5, crowd,
}

const PLANS: { label: string; plan: CampaignPlan; expect: 'low' | 'mid' | 'high' }[] = [
  { label: '不投放', plan: { price: 100, campaignSpend: 0, serviceQuality: 0.5, channel: 'convenience', claim: 'value' }, expect: 'low' },
  { label: '高价', plan: { price: 140, campaignSpend: 30000, serviceQuality: 0.5, channel: 'convenience', claim: 'value' }, expect: 'low' },
  { label: '基准', plan: { price: 100, campaignSpend: 20000, serviceQuality: 0.5, channel: 'convenience', claim: 'value' }, expect: 'mid' },
  { label: '对价对路', plan: { price: 100, campaignSpend: 20000, serviceQuality: 0.5, channel: 'convenience', claim: 'health' }, expect: 'mid' },
  { label: '做对A', plan: { price: 92, campaignSpend: 40000, serviceQuality: 0.7, channel: 'convenience', claim: 'value' }, expect: 'high' },
  { label: '做对B', plan: { price: 118, campaignSpend: 40000, serviceQuality: 0.8, channel: 'delivery', claim: 'quality' }, expect: 'high' },
  // 做砸与做对A 只差渠道：这是唯一能干净测出「选错渠道代价」的对子。
  // （第一版做砸定 70 元，比做对A 便宜 22 元——价格优势盖过了渠道劣势，
  //   扫参报「渠道选错无代价」，其实是对照没做好。）
  { label: '做砸', plan: { price: 92, campaignSpend: 40000, serviceQuality: 0.7, channel: 'supermarket', claim: 'value' }, expect: 'mid' },
]

interface Score {
  cal: Calibration
  failures: string[]
  /** 越小越好：各目标违反程度的合计 */
  penalty: number
  detail: string
}

function score(cal: Calibration): Score {
  const rows = PLANS.map((item) => ({ ...item, out: settleCampaign(state, market, item.plan, cal) }))
  const get = (label: string) => rows.find((r) => r.label === label)!.out
  const failures: string[] = []
  let penalty = 0

  const base = get('基准').metrics.meShare
  if (base < 0.2) { failures.push('基准太低'); penalty += (0.2 - base) * 3 }
  if (base > 0.45) { failures.push('基准太高'); penalty += (base - 0.45) * 3 }

  const highs = rows.filter((r) => r.expect === 'high').map((r) => r.out.metrics.meShare)
  const best = Math.max(...highs)
  if (best < 0.55) { failures.push('好方案回报不足'); penalty += (0.55 - best) * 2 }

  const lows = rows.filter((r) => r.expect === 'low').map((r) => r.out.metrics.meShare)
  const worst = Math.min(...lows)
  if (worst > 0.08) { failures.push('坏方案代价不足'); penalty += (worst - 0.08) * 4 }

  if (best - worst < 0.45) { failures.push('差距拉不开'); penalty += (0.45 - (best - worst)) * 2 }

  const minExit = Math.min(...rows.map((r) => r.out.metrics.exitShare))
  if (minExit < 0.08) { failures.push('退出选项形同虚设'); penalty += (0.08 - minExit) * 4 }

  // 归因必须随方案变化
  const chWrong = get('做砸').reasons.find((r) => r.reason === 'channel')?.count ?? 0
  const chRight = get('做对A').reasons.find((r) => r.reason === 'channel')?.count ?? 0
  if (chWrong <= chRight) { failures.push('渠道归因不敏感'); penalty += 0.5 }

  const clWrong = get('基准').reasons.find((r) => r.reason === 'claim')?.count ?? 0
  const clRight = get('对价对路').reasons.find((r) => r.reason === 'claim')?.count ?? 0
  if (clWrong <= clRight) { failures.push('主张归因不敏感'); penalty += 0.5 }

  // 做对B（高价+外卖+品质）也该有像样的转化：否则「高价」这条路被堵死
  const b = get('做对B').metrics.meShare
  if (b < 0.3) { failures.push('高价高质路线无回报'); penalty += (0.3 - b) * 2 }

  // 渠道错配的真实代价上限 = 两个渠道的覆盖率之差（这份人群里便利店 35%、
  // 商超 25%，只差 10 个点）。所以判定标准不能定 15 点——那是在要求人群
  // 做不到的事。合理的门槛是「错渠道必然变差，且降幅不小于覆盖率之差」。
  // （之前零达标的 15 点是照搬做对A/做砸的价格差，参数没问题，是门槛定错了。）
  const smash = get('做砸').metrics.meShare
  const goodA = get('做对A').metrics.meShare
  if (goodA - smash < 0.06) { failures.push('渠道选错无代价'); penalty += (0.06 - (goodA - smash)) * 5 }

  const detail = rows
    .map((r) => `${r.label} ${(r.out.metrics.meShare * 100).toFixed(0)}/${(r.out.metrics.rivalShare * 100).toFixed(0)}/${(r.out.metrics.exitShare * 100).toFixed(0)}`)
    .join('  ')

  return { cal, failures, penalty, detail }
}

// ---------------------------------------------------------------------------
// 网格
// ---------------------------------------------------------------------------

const GRID = {
  // logitScale 是决定「转化率能落在哪」的关键维度，网格要密
  logitScale: [0.06, 0.1, 0.14, 0.18, 0.24, 0.32, 0.45],
  // channelFloor 要放得够低：渠道错配的人不是「不方便」，是根本买不到。
  // 0.4 时扫参显示选错渠道只少 5 个百分点，等于没代价。
  channelFloor: [0.05, 0.12, 0.2, 0.3, 0.4],
  meScale: [1, 1.3, 1.6, 2, 2.4, 2.8],
  exitBase: [0.1, 0.18, 0.26, 0.34],
  exitIncomeWeight: [0.1, 0.2, 0.3],
  exitCategoryWeight: [0.3, 0.6, 0.9, 1.2],
  rivalAwareness: [0.25, 0.35, 0.45],
  priceCeiling: [1.15, 1.3, 1.5],
  priceBaseElasticity: [0.8, 1.2, 1.6],
  priceSensitivityElasticity: [1.5, 2.5, 3.5],
  rivalLoyaltyBonus: [0.2, 0.35],
  awarenessFloor: [0.12, 0.18],
}

const results: Score[] = []
let tried = 0

// 网格太大（7×3×6×4×3×4×3×3×3×3×2×2 = 1306368 组），全扫太慢。
// 分两步：先固定其他维度扫 logitScale 找可行区间，再在可行区间内全扫。
const COARSE = process.argv.includes('--coarse')

if (COARSE) {
  for (const logitScale of GRID.logitScale)
    for (const channelFloor of GRID.channelFloor)
      for (const meScale of GRID.meScale)
        for (const exitBase of GRID.exitBase)
          for (const rivalAwareness of GRID.rivalAwareness)
            for (const priceBaseElasticity of GRID.priceBaseElasticity) {
              tried += 1
              const cal: Calibration = {
                ...CALIBRATION,
                logitScale, channelFloor, meScale, exitBase, rivalAwareness, priceBaseElasticity,
              }
              results.push(score(cal))
            }
} else {
  for (const logitScale of GRID.logitScale)
    for (const channelFloor of GRID.channelFloor)
      for (const meScale of GRID.meScale)
        for (const exitBase of GRID.exitBase)
          for (const exitIncomeWeight of GRID.exitIncomeWeight)
            for (const exitCategoryWeight of GRID.exitCategoryWeight)
              for (const rivalAwareness of GRID.rivalAwareness)
                for (const priceCeiling of GRID.priceCeiling)
                  for (const priceBaseElasticity of GRID.priceBaseElasticity)
                    for (const priceSensitivityElasticity of GRID.priceSensitivityElasticity)
                      for (const rivalLoyaltyBonus of GRID.rivalLoyaltyBonus)
                        for (const awarenessFloor of GRID.awarenessFloor) {
                          tried += 1
                          const cal: Calibration = {
                            ...CALIBRATION,
                            logitScale, channelFloor, meScale, exitBase, exitIncomeWeight,
                            exitCategoryWeight, rivalAwareness, priceCeiling, priceBaseElasticity,
                            priceSensitivityElasticity, rivalLoyaltyBonus, awarenessFloor,
                          }
                          results.push(score(cal))
                        }
}

results.sort((a, b) => a.penalty - b.penalty)

console.log(`共尝试 ${tried} 组参数。当前 CALIBRATION 的评分：`)
const current = score(CALIBRATION)
console.log(`  失败项 ${current.failures.length ? current.failures.join('、') : '无'}，penalty ${current.penalty.toFixed(3)}`)
console.log(`  ${current.detail}`)
console.log('')
console.log('最优 5 组（格式：买我/竞品/退出 %）：')
for (const r of results.slice(0, 5)) {
  console.log(`\n  penalty ${r.penalty.toFixed(3)}  失败项：${r.failures.length ? r.failures.join('、') : '无'}`)
  console.log(`  ${r.detail}`)
  console.log(`  ${JSON.stringify(r.cal)}`)
}

const perfect = results.filter((r) => r.failures.length === 0)
console.log(`\n完全达标 ${perfect.length} 组`)
