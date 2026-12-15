// ---------------------------------------------------------------------------
// 营销方案引擎标定
//
//   npx tsx scripts/calibrate-campaign.ts
//
// 为什么需要它：效用函数的参数不能靠手感调。手调的结果通常是
// 「基准方案就 5% 转化」「降价到成本价全员必买」「竞品通吃」这类
// 没有教学价值的形状——学生要么怎么改都没用，要么随便改就满分。
//
// 这个脚本用真实的人群画像（600 人）跑一组有教学意义的方案，
// 检查结果是否落在「做得对有回报、做错了有代价」的区间内，并打印归因分布。
// 不满足目标时会明确报出哪一项不达标，而不是悄悄给一个能跑的数字。
// ---------------------------------------------------------------------------

import { settleCampaign, CALIBRATION, type Calibration, type CampaignPlan } from '../src/core/settle/campaign'
import { generateCrowdFromProfile } from '../src/core/crowd/sampling'
import { EXPERIMENT_CROWD_PROFILE } from '../src/content/experiment-seeds'
import type { WorldState } from '../src/core/types'

const crowd = generateCrowdFromProfile(EXPERIMENT_CROWD_PROFILE, 600, 'calibrate').members
const state: WorldState = { round: 0, variables: {}, history: [] }

const market = {
  basePrice: 100,
  baseDemand: 2000,
  unitCost: 45,
  budget: 60000,
  seed: 20261213,
  rivalPrice: 95,
  rivalStrength: 0.5,
  crowd,
}

/**
 * 有教学意义的方案集合：每一行代表一种学生策略，
 * 一个好的标定应该让它们的结果拉开档次，而不是都差不多。
 */
const PLANS: { label: string; plan: CampaignPlan; expect: 'low' | 'mid' | 'high' }[] = [
  { label: '不投放', plan: { price: 100, campaignSpend: 0, serviceQuality: 0.5, channel: 'convenience', claim: 'value' }, expect: 'low' },
  { label: '高价', plan: { price: 140, campaignSpend: 30000, serviceQuality: 0.5, channel: 'convenience', claim: 'value' }, expect: 'low' },
  { label: '基准', plan: { price: 100, campaignSpend: 20000, serviceQuality: 0.5, channel: 'convenience', claim: 'value' }, expect: 'mid' },
  { label: '对价对路', plan: { price: 100, campaignSpend: 20000, serviceQuality: 0.5, channel: 'convenience', claim: 'health' }, expect: 'mid' },
  { label: '做对：低价+便利店+性价比', plan: { price: 92, campaignSpend: 40000, serviceQuality: 0.7, channel: 'convenience', claim: 'value' }, expect: 'high' },
  { label: '做对：高价+外卖+品质', plan: { price: 118, campaignSpend: 40000, serviceQuality: 0.8, channel: 'delivery', claim: 'quality' }, expect: 'high' },
  { label: '做砸：渠道错', plan: { price: 92, campaignSpend: 40000, serviceQuality: 0.7, channel: 'supermarket', claim: 'value' }, expect: 'mid' },
]

function evaluate(cal: Calibration) {
  return PLANS.map((item) => {
    const out = settleCampaign(state, market, item.plan, cal)
    return { ...item, out }
  })
}

function report(cal: Calibration, verbose: boolean) {
  const rows = evaluate(cal)
  if (verbose) {
    for (const row of rows) {
      const { metrics, diagnosis, reasons } = row.out
      const top = reasons.slice(0, 3).map((r) => `${r.label} ${r.count}`).join('、') || '无流失'
      console.log(
        `  ${row.label.padEnd(18)} 买我 ${(metrics.meShare * 100).toFixed(1).padStart(5)}%  竞品 ${(metrics.rivalShare * 100).toFixed(1).padStart(5)}%  退出 ${(metrics.exitShare * 100).toFixed(1).padStart(5)}%` +
          `  利润 ${String(metrics.profit).padStart(7)}  认知 ${diagnosis.awareness.toFixed(2)} 渠道覆盖 ${(diagnosis.channelCoverage * 100).toFixed(0)}% 主张契合 ${diagnosis.claimFit.toFixed(2)}` +
          `\n${''.padEnd(20)}流失归因：${top}`,
      )
    }
  }
  return rows
}

// ---------------------------------------------------------------------------
// 目标：这些不满足，实验就没有教学价值
// ---------------------------------------------------------------------------

const problems: string[] = []

const rows = report(CALIBRATION, true)

const me = (label: string) => rows.find((r) => r.label === label)!.out.metrics.meShare
const exit = (label: string) => rows.find((r) => r.label === label)!.out.metrics.exitShare

const base = me('基准')
if (base < 0.2 || base > 0.45) {
  problems.push(`基准方案转化 ${(base * 100).toFixed(1)}% 不在 20-45% 区间：太低则学生怎么改都没用，太高则没有改进空间`)
}

const best = Math.max(...rows.filter((r) => r.expect === 'high').map((r) => r.out.metrics.meShare))
if (best < 0.55) {
  problems.push(`做得对时转化只有 ${(best * 100).toFixed(1)}%，低于 55%：好方案得不到回报`)
}

const worst = Math.min(...rows.filter((r) => r.expect === 'low').map((r) => r.out.metrics.meShare))
if (worst > 0.08) {
  problems.push(`做砸时转化仍有 ${(worst * 100).toFixed(1)}%，高于 8%：错误决策没有代价`)
}

if (best - worst < 0.45) {
  problems.push(`最好与最差方案只差 ${((best - worst) * 100).toFixed(1)} 个百分点，低于 45：方案好坏拉不开差距`)
}

const minExit = Math.min(...rows.map((r) => r.out.metrics.exitShare))
if (minExit < 0.08) {
  problems.push(`有方案的「都不买」只占 ${(minExit * 100).toFixed(1)}%，低于 8%：三向选择退化成了二元`)
}

// 归因必须对方案敏感：换渠道应当让渠道类流失变化
const channelHeavy = rows.find((r) => r.label === '做砸：渠道错')!.out.reasons.find((r) => r.reason === 'channel')?.count ?? 0
const channelLight = rows.find((r) => r.label === '做对：低价+便利店+性价比')!.out.reasons.find((r) => r.reason === 'channel')?.count ?? 0
if (channelHeavy <= channelLight) {
  problems.push(`渠道错配时渠道类流失 ${channelHeavy} 人，却没有比渠道对路时的 ${channelLight} 人多：归因不随方案变化，诊断是摆设`)
}

// 选错渠道必须有代价：做砸与做对A 只差渠道，转化应当明显更低。
// 否则学生随便选渠道都差不多，渠道这个变量就白设了。
//
// 门槛取 6 个百分点而不是 15：这份人群便利店覆盖 35%、商超覆盖 25%，
// 渠道错配能造成的损失上限就是覆盖率之差（10 点）减去被 logit 抹平的部分。
// 要求 15 点等于要求人群做不到的事——那是门槛定错了，不是参数错了。
const smash = rows.find((r) => r.label === '做砸：渠道错')!.out.metrics.meShare
const good = rows.find((r) => r.label === '做对：低价+便利店+性价比')!.out.metrics.meShare
if (good - smash < 0.06) {
  problems.push(`只差渠道的两个方案转化只差 ${((good - smash) * 100).toFixed(1)} 个百分点，低于 6：选错渠道没有代价`)
}

// 主张错配必须体现在归因里
const claimWrong = rows.find((r) => r.label === '基准')!.out.reasons.find((r) => r.reason === 'claim')?.count ?? 0
const claimRight = rows.find((r) => r.label === '对价对路')!.out.reasons.find((r) => r.reason === 'claim')?.count ?? 0
if (claimWrong <= claimRight) {
  problems.push(`主张错配时主张类流失 ${claimWrong} 人，却没有比主张对路时的 ${claimRight} 人多：主张这个变量形同虚设`)
}

console.log('')
if (problems.length) {
  console.log('✗ 标定未达标：')
  for (const p of problems) console.log(`  · ${p}`)
  process.exitCode = 1
} else {
  console.log('✓ 标定达标：好方案有回报、坏方案有代价、归因随方案变化。')
}
