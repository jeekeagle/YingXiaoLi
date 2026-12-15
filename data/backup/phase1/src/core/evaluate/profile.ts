// ---------------------------------------------------------------------------
// 能力画像：把四轮决策翻译成「你的判断力长什么样」
//
// 一条硬规则：**有客观基准的才给分，没有的只给画像。**
//
// 利润效率、定价命中率、投放纪律有明确的数学模型参照（见 optimum.ts），
// 给分数是诚实的；而「风险偏好」「策略稳定性」没有好坏——
// 稳健可能是纪律，也可能是不敢试；摆动可能是试错，也可能是没想法。
// 给它们打分会变成伪精确的评判，所以只给标签与解释。
//
// 全部为纯计算，无模型也能出结果。模型的点评是可选增强，不参与算分。
// ---------------------------------------------------------------------------

import type { CrowdMember, RoundRecord, WorldState } from '../types'
import { settlePricing } from '../settle/pricing'
import { expectedConversion, optimalPriceBand, type MarketShape, type PricingOptimum } from './optimum'

export interface DecisionTriple {
  price: number
  campaignSpend: number
  serviceQuality: number
}

export interface SegmentResult {
  key: string
  label: string
  size: number
  /** 该层本轮转化率 */
  conversion: number
  /** 该层占总体比例 */
  share: number
}

export interface RoundDiagnosis {
  round: number
  decision: DecisionTriple
  /** 同一决策在期望意义下的转化率（不含随机波动） */
  expectedConversion: number
  actualConversion: number
  units: number
  revenue: number
  profit: number
  optimalProfit: number
  /** 本轮利润 / 本轮最优利润，负利润记 0；>1 说明运气好于期望 */
  efficiency: number
  /** 定价距「最优区间」多远，0 表示在区间内 */
  priceDistance: number
  /** 投放与最优投放的偏差（占预算比例） */
  spendDeviation: number
  segments: SegmentResult[]
}

export interface CapabilityScore {
  key: string
  label: string
  /** 0-100 */
  value: number
  /** 算什么算出来的 */
  basis: string
  /** 怎么改进 */
  hint: string
}

export interface TendencyTag {
  key: string
  label: string
  /** 例如「进取型」 */
  verdict: string
  description: string
}

export interface CapabilityProfile {
  rounds: RoundDiagnosis[]
  totals: {
    profit: number
    revenue: number
    units: number
    spend: number
    optimalProfit: number
    /** 累计利润 / 累计最优利润，可为负 */
    efficiency: number
  }
  optimum: PricingOptimum
  band: { low: number; high: number }
  scores: CapabilityScore[]
  tendencies: TendencyTag[]
  /** 无需模型即可呈现的结论句 */
  narrative: string[]
  /** 高价值层与价格敏感层的对照（讲解人群分化的证据） */
  segmentContrast: { key: string; label: string; conversion: number; share: number }[]
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0)

export interface ProfileInput {
  history: RoundRecord[]
  market: MarketShape
  crowd: CrowdMember[]
  seed: number
  strataLabels?: Record<string, string>
  optimum: PricingOptimum
}

export function buildCapabilityProfile(input: ProfileInput): CapabilityProfile {
  const unitOptimal = input.optimum.unitProfit
  const band = optimalPriceBand(input.optimum)
  const memberById = new Map(input.crowd.map((member) => [member.id, member]))
  const totalSize = input.crowd.length || 1

  const layerTally = new Map<string, { loyal: boolean | null; sensitive: boolean | null }>()
  const layerRounds: { round: number; loyal: { size: number; converted: number }; sensitive: { size: number; converted: number }; overall: { size: number; converted: number } }[] = []

  const rounds: RoundDiagnosis[] = []
  for (const record of input.history) {
    const decision: DecisionTriple = {
      price: Number(record.decision.price ?? 0),
      campaignSpend: Number(record.decision.campaignSpend ?? 0),
      serviceQuality: Number(record.decision.serviceQuality ?? 0),
    }
    // 重放：用同一套结算引擎，只把随机项换成期望值。
    // state 的构造必须与当时一致（round = 本轮序号 - 1），否则噪声轨迹对不上。
    const roundLayers = {
      loyal: { size: 0, converted: 0 },
      sensitive: { size: 0, converted: 0 },
      overall: { size: 0, converted: 0 },
    }
    layerTally.clear()

    const replayState: WorldState = { round: record.round - 1, variables: record.before, history: [] }
    const replay = settlePricing(
      replayState,
      {
        basePrice: input.market.basePrice,
        baseDemand: input.market.baseDemand,
        unitCost: input.market.unitCost,
        budget: input.market.budget,
        crowd: input.crowd,
        seed: input.seed,
      },
      decision,
    )

    const buckets = new Map<string, { size: number; converted: number }>()
    for (const outcome of replay.outcomes) {
      const member = memberById.get(outcome.memberId)
      const key = member?.stratum ?? 'default'
      const bucket = buckets.get(key) ?? { size: 0, converted: 0 }
      bucket.size += 1
      if (outcome.converted) bucket.converted += 1
      buckets.set(key, bucket)
      // 逐成员记「高忠诚 / 价格敏感」两层的真实结果。
      // 不能用 stratum 近似——同属"价格敏感型"的人，忠诚度也可能很高，
      // 那样算出来的分层对照是假的。
      if (member) {
        const tally = layerTally.get(member.id) ?? { loyal: null, sensitive: null }
        tally.loyal = member.brandLoyalty >= 0.7
        tally.sensitive = member.priceSensitivity >= 0.7
        layerTally.set(member.id, tally)
        if (tally.loyal) roundLayers.loyal.size += 1
        if (tally.sensitive) roundLayers.sensitive.size += 1
        if (outcome.converted) {
          if (tally.loyal) roundLayers.loyal.converted += 1
          if (tally.sensitive) roundLayers.sensitive.converted += 1
        }
      }
    }
    const segments: SegmentResult[] = [...buckets.entries()].map(([key, bucket]) => ({
      key,
      label: input.strataLabels?.[key] ?? key,
      size: bucket.size,
      conversion: bucket.size ? bucket.converted / bucket.size : 0,
      share: bucket.size / totalSize,
    }))
    // 按价格敏感度排序，让「谁走了」在界面上有稳定次序
    segments.sort((a, b) => {
      const sa = mean(input.crowd.filter((m) => (m.stratum ?? 'default') === a.key).map((m) => m.priceSensitivity))
      const sb = mean(input.crowd.filter((m) => (m.stratum ?? 'default') === b.key).map((m) => m.priceSensitivity))
      return sb - sa
    })

    const profit = Number(record.after.profit ?? 0)
    const priceDistance =
      decision.price < band.low ? Number((band.low - decision.price).toFixed(2)) : decision.price > band.high ? Number((decision.price - band.high).toFixed(2)) : 0

    rounds.push({
      round: record.round,
      decision,
      expectedConversion: Number(
        expectedConversion(input.market, input.crowd, decision.price, decision.campaignSpend, decision.serviceQuality).toFixed(4),
      ),
      actualConversion: Number(record.after.conversionRate ?? 0),
      units: Number(record.after.units ?? 0),
      revenue: Number(record.after.revenue ?? 0),
      profit,
      optimalProfit: unitOptimal,
      efficiency: unitOptimal > 0 ? Number(clamp(profit / unitOptimal, 0, 1.5).toFixed(4)) : 0,
      priceDistance,
      spendDeviation: Number(((decision.campaignSpend - input.optimum.campaignSpend) / Math.max(1, input.market.budget)).toFixed(4)),
      segments,
    })
    roundLayers.overall = { size: input.crowd.length, converted: replay.outcomes.filter((item) => item.converted).length }
    layerRounds.push({ round: record.round, ...roundLayers })
  }

  const totalProfit = rounds.reduce((acc, item) => acc + item.profit, 0)
  const totalOptimal = unitOptimal * Math.max(1, rounds.length)
  const efficiency = totalOptimal > 0 ? totalProfit / totalOptimal : 0

  const scores: CapabilityScore[] = []
  scores.push({
    key: 'profitEfficiency',
    label: '利润效率',
    value: Math.round(clamp(efficiency, 0, 1) * 100),
    basis: `累计利润 ${Math.round(totalProfit)} 元，同样市场下四轮最优可赚 ${Math.round(totalOptimal)} 元`,
    hint:
      efficiency >= 0.85
        ? '已经很接近这个市场的上限了，下一步可以试着解释「为什么是这个价」，而不只是选对它。'
        : efficiency >= 0.5
          ? '方向对但幅度没吃满，检查一下是不是价格落在最优区间边缘，或者投放烧过了边际收益递减点。'
          : '先别急着优化细节，回到最优区间看一遍：你的价格和最优价差多少、投放占了多少预算。',
  })

  const hits = rounds.filter((item) => item.priceDistance === 0).length
  scores.push({
    key: 'priceAccuracy',
    label: '定价命中率',
    value: rounds.length ? Math.round((hits / rounds.length) * 100) : 0,
    basis: `${rounds.length} 轮里有 ${hits} 轮落在 ${band.low}–${band.high} 元的利润安全区间`,
    hint:
      hits === rounds.length
        ? '每一轮都落在安全区间内，说明你对价格—需求的弹性有稳定的直觉。'
        : '安全区间是「利润不低于最优 92%」的价格带，比命中单点更宽松；落到带外通常意味着你在用价格换别的东西（份额、声量）。',
  })

  const spendScore = mean(
    rounds.map((item) => clamp(1 - Math.abs(item.spendDeviation) / 0.6, 0, 1)),
  )
  scores.push({
    key: 'spendDiscipline',
    label: '投放纪律',
    value: rounds.length ? Math.round(spendScore * 100) : 0,
    basis: `最优投放约 ${input.optimum.campaignSpend} 元/轮（预算的 ${Math.round((input.optimum.campaignSpend / Math.max(1, input.market.budget)) * 100)}%），你的平均偏差 ${Math.round(mean(rounds.map((item) => Math.abs(item.spendDeviation))) * 100)}% 预算`,
    hint:
      '投放对曝光是凹函数：从 0 加到 30% 预算收益最大，从 60% 加到 90% 几乎白烧。先看边际，再决定加不加。',
  })

  if (rounds.length >= 2) {
    const half = Math.ceil(rounds.length / 2)
    const early = mean(rounds.slice(0, half).map((item) => item.efficiency))
    const later = mean(rounds.slice(half).map((item) => item.efficiency))
    scores.push({
      key: 'learningGain',
      label: '学习增益',
      value: Math.round(clamp(0.5 + (later - early) * 1.5, 0, 1) * 100),
      basis: `前半程平均效率 ${(early * 100).toFixed(0)}%，后半程 ${(later * 100).toFixed(0)}%`,
      hint:
        later - early > 0.03
          ? '后半程明显好于前半程，说明你在用前几轮的信息修正假设——这正是实验该发生的事。'
          : '后半程没有比前半程更好。复盘时对照每轮的事件与分群转化，找出「哪一次判断被证伪了」。',
    })
  }

  // 高价值层是否被牺牲：只看最后两轮，避免早期试错干扰
  const tailLayers = layerRounds.slice(-2)
  const conversionOf = (key: 'loyal' | 'sensitive' | 'overall'): number | null => {
    if (!tailLayers.length) return null
    let size = 0
    let converted = 0
    for (const item of tailLayers) {
      size += item[key].size
      converted += item[key].converted
    }
    return size ? converted / size : null
  }
  const loyalMembers = input.crowd.filter((member) => member.brandLoyalty >= 0.7)
  const priceSensitiveMembers = input.crowd.filter((member) => member.priceSensitivity >= 0.7)
  const loyalConversion = conversionOf('loyal')
  const sensitiveConversion = conversionOf('sensitive')
  const overallConversion = conversionOf('overall') ?? 0

  if (loyalConversion !== null) {
    const ratio = overallConversion > 0 ? loyalConversion / overallConversion : 1
    scores.push({
      key: 'segmentCare',
      label: '分层照顾',
      value: Math.round(clamp(ratio / 1.15, 0, 1) * 100),
      basis: `高忠诚层转化 ${(loyalConversion * 100).toFixed(0)}%，全体 ${(overallConversion * 100).toFixed(0)}%`,
      hint:
        ratio >= 1.05
          ? '高忠诚层的转化高于平均，说明你的价格没有把最值钱的那批人赶走。'
          : '高忠诚层没有跑赢平均。这一层对涨价不敏感、对服务质量敏感——问题可能不在价格，而在体验。',
    })
  }

  // ---- 倾向类：只描述，不评判 ----
  const avgSpendRatio = mean(rounds.map((item) => item.decision.campaignSpend / Math.max(1, input.market.budget)))
  const avgPriceVsOptimal = mean(rounds.map((item) => item.decision.price / Math.max(0.01, input.optimum.price)))
  const priceSpreads = rounds.map((item) => item.decision.price)

  const riskVerdict = avgSpendRatio >= 0.55 ? '进取型' : avgSpendRatio >= 0.3 ? '均衡型' : '克制型'
  const tendencies: TendencyTag[] = [
    {
      key: 'riskAppetite',
      label: '投放风格',
      verdict: riskVerdict,
      description: `平均把预算的 ${Math.round(avgSpendRatio * 100)}% 投出去。${
        riskVerdict === '进取型'
          ? '先换份额再谈利润，前提是有足够毛利承接。'
          : riskVerdict === '均衡型'
            ? '在曝光与利润之间取了一个中间点。'
            : '更依赖自然需求，省下的钱直接进了利润，但份额扩张慢。'
      }`,
    },
    {
      key: 'pricePosture',
      label: '定价姿态',
      verdict: avgPriceVsOptimal >= 1.06 ? '溢价试探' : avgPriceVsOptimal <= 0.94 ? '低价换量' : '贴近最优',
      description: `平均定价是最优价的 ${Math.round(avgPriceVsOptimal * 100)}%。${
        avgPriceVsOptimal >= 1.06
          ? '你在赌需求对价格不敏感，这个赌注在价格敏感层占比高的市场里通常输。'
          : avgPriceVsOptimal <= 0.94
            ? '你在用价格换规模，需要确认边际成本撑得住。'
            : '基本守在利润最优点附近。'
      }`,
    },
  ]

  if (priceSpreads.length >= 2) {
    const avg = mean(priceSpreads)
    const cv = avg > 0 ? Math.sqrt(mean(priceSpreads.map((value) => (value - avg) ** 2))) / avg : 0
    tendencies.push({
      key: 'stability',
      label: '策略稳定性',
      verdict: cv >= 0.18 ? '大幅试错' : cv >= 0.06 ? '逐步微调' : '始终坚持',
      description: `各轮定价的变异系数 ${(cv * 100).toFixed(0)}%。${
        cv >= 0.18
          ? '每轮都在换方向，可能还没形成明确假设。'
          : cv >= 0.06
            ? '小幅调整，像是在读取反馈后修正。'
            : '定价几乎不动，说明假设稳定——也可能意味着没有认真读反馈。'
      }`,
    })
  }

  const eventRounds = input.history.filter((record) => record.event)
  if (eventRounds.length) {
    const reacted = eventRounds.filter((record) => {
      const next = input.history.find((item) => item.round === record.round + 1)
      if (!next) return false
      return (
        Number(next.decision.price ?? 0) !== Number(record.decision.price ?? 0) ||
        Number(next.decision.campaignSpend ?? 0) !== Number(record.decision.campaignSpend ?? 0)
      )
    }).length
    tendencies.push({
      key: 'eventResponse',
      label: '对市场变化的反应',
      verdict: reacted === eventRounds.length ? '每有变化就调整' : reacted === 0 ? '不为所动' : '选择性回应',
      description: `${eventRounds.length} 轮出现市场事件，其中 ${reacted} 轮你在下一轮改了决策。`,
    })
  }

  const segmentContrast = [
    { key: 'loyal', label: '高忠诚层', conversion: loyalConversion ?? 0, share: loyalMembers.length / totalSize },
    { key: 'sensitive', label: '价格敏感层', conversion: sensitiveConversion ?? 0, share: priceSensitiveMembers.length / totalSize },
  ]

  // ---- 结论句 ----
  const narrative: string[] = []
  if (!rounds.length) {
    narrative.push('还没有完成任何一轮决策，暂时无法给出画像。')
  } else {
    narrative.push(
      `你在 ${rounds.length} 轮里累计赚了 ${Math.round(totalProfit)} 元，同样的市场最优可以赚 ${Math.round(totalOptimal)} 元，效率 ${Math.round(efficiency * 100)}%。`,
    )
    const worst = [...rounds].sort((a, b) => a.efficiency - b.efficiency)[0]
    if (worst && worst.efficiency < 0.6) {
      narrative.push(
        `最差的一轮是第 ${worst.round} 轮：定价 ${worst.decision.price} 元、投放 ${worst.decision.campaignSpend} 元，只拿到该轮最优利润的 ${Math.round(worst.efficiency * 100)}%。`,
      )
    }
    if (loyalConversion !== null && sensitiveConversion !== null) {
      narrative.push(
        `高忠诚层转化 ${(loyalConversion * 100).toFixed(0)}%，价格敏感层 ${(sensitiveConversion * 100).toFixed(0)}%——这个差值就是你的定价被谁接受、被谁拒绝的直接证据。`,
      )
    }
    if (rounds.length >= 2) {
      const early = mean(rounds.slice(0, Math.ceil(rounds.length / 2)).map((item) => item.efficiency))
      const later = mean(rounds.slice(Math.ceil(rounds.length / 2)).map((item) => item.efficiency))
      narrative.push(
        later > early
          ? `后半程效率比前半程高 ${Math.round((later - early) * 100)} 个百分点，修正假设这件事确实发生了。`
          : `后半程效率没有超过前半程（${Math.round((later - early) * 100)} 个百分点），值得回头检查是不是有一轮的反例被忽略了。`,
      )
    }
  }

  return {
    rounds,
    totals: {
      profit: Number(totalProfit.toFixed(2)),
      revenue: Number(rounds.reduce((acc, item) => acc + item.revenue, 0).toFixed(2)),
      units: rounds.reduce((acc, item) => acc + item.units, 0),
      spend: rounds.reduce((acc, item) => acc + item.decision.campaignSpend, 0),
      optimalProfit: Number(totalOptimal.toFixed(2)),
      efficiency: Number(efficiency.toFixed(4)),
    },
    optimum: input.optimum,
    band,
    scores,
    tendencies,
    narrative,
    segmentContrast,
  }
}
