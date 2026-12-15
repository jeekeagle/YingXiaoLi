// ---------------------------------------------------------------------------
// 营销方案结算引擎：数字人对一个方案各自做选择
//
// 与 pricing 引擎的区别不是「多几个变量」，而是问题变了：
//   pricing  问「有多少人买」            —— 二元结果，只有转化率
//   campaign 问「每个人为什么选了这个」  —— 三向选择 + 流失归因
//
// 为什么必须是三选一（买我 / 买竞品 / 都不买）：
//   只看「买 / 不买」时，学生无法区分「本来就不需要这个品类的人」和
//   「本来要买、被竞品抢走的人」。这两类人需要的下一步动作完全相反：
//   前者不该再追加预算，后者该守住价格带或差异化。
//   混在一个「未转化」里，策略就无从谈起。
//
// 为什么必须有流失归因：
//   「转化率 23%」不能指导任何动作。「120 人卡在价格、40 人没认知到、
//   20 人渠道买不到」才能——前者降价或分层，后者加投放，后者换渠道。
//   归因靠拆解效用函数的乘子，不是靠模型事后编一个理由。
//
// 全部确定性：同一个市场、同一个 seed、同一份方案，必然得到同一批选择。
// ---------------------------------------------------------------------------

import type { CrowdMember, WorldState } from '../types'

// ---------------------------------------------------------------------------
// 方案与市场
// ---------------------------------------------------------------------------

/** 营销方案：学生这一轮要决定的东西 */
export interface CampaignPlan {
  /** 定价（元） */
  price: number
  /** 投放花费（元） */
  campaignSpend: number
  /** 服务质量 0-1，0.5 为行业平均 */
  serviceQuality: number
  /** 主力铺货渠道，对应人群的 channel 维度 */
  channel: string
  /** 价值主张，对应 CLAIMS 里的 key */
  claim: string
}

export interface CampaignMarket {
  basePrice: number
  baseDemand: number
  unitCost: number
  budget: number
  crowd: CrowdMember[]
  seed: number
  /** 竞品定价（元） */
  rivalPrice: number
  /** 竞品强度 0-1：越高越会主动抢客 */
  rivalStrength: number
}

// ---------------------------------------------------------------------------
// 价值主张与渠道
//
// 主张不是一句文案，是「你打算说服谁」。每个主张对不同的人有不同的说服力，
// 这个差异由 fit 函数给出——它读的是成员身上的分类维度，
// 所以主张选错人群时，投放再多的钱也只是让不匹配的人更确信自己不需要。
// ---------------------------------------------------------------------------

export interface ClaimDef {
  key: string
  label: string
  hint: string
  /** 这个主张对某个人的说服力 0-1 */
  fit: (member: CrowdMember) => number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export const CLAIMS: ClaimDef[] = [
  {
    key: 'health',
    label: '控糖与健康',
    hint: '打配料表与控糖。主动控糖的人会被说服，不在意健康的人几乎无感。',
    fit: (member) => {
      const health = member.dimensions?.health
      if (health === 'high') return 1
      if (health === 'mid') return 0.62
      if (health === 'low') return 0.25
      // 旧人群没有分类维度时的兜底：收入高的人更可能在意健康
      return clamp(0.3 + member.income * 0.5, 0, 1)
    },
  },
  {
    key: 'value',
    label: '高性价比',
    hint: '强调便宜量足。对价格敏感、低收入的人最有效，对高收入的人几乎没有说服力。',
    fit: (member) => clamp((1 - member.income) * 0.5 + member.priceSensitivity * 0.5, 0, 1),
  },
  {
    key: 'quality',
    label: '原料与品质',
    hint: '讲原料、工艺与口感。高收入与控糖人群买单，价格敏感人群会觉得「不值这个价」。',
    fit: (member) => {
      const health = member.dimensions?.health
      const healthBonus = health === 'high' ? 0.4 : health === 'mid' ? 0.25 : 0.12
      return clamp(member.income * 0.6 + healthBonus, 0, 1)
    },
  },
  {
    key: 'trend',
    label: '潮流与社交',
    hint: '做联名、话题与分享。年轻人和从众的人吃这一套，成熟客群反应平淡。',
    fit: (member) => {
      const age = member.dimensions?.age
      const ageBonus = age === 'gen_z' ? 0.5 : age === 'millennial' ? 0.32 : 0.12
      return clamp(member.conformity * 0.5 + ageBonus, 0, 1)
    },
  },
]

export const CHANNELS = [
  { key: 'convenience', label: '便利店', hint: '即饮即走，覆盖价格敏感与学生客群' },
  { key: 'delivery', label: '外卖/线上', hint: '触达白领与尝鲜客群，但履约成本高' },
  { key: 'supermarket', label: '商超', hint: '覆盖家庭与忠诚客群，周转慢但稳定' },
] as const

/** 渠道匹配：主力渠道就是这个人常买的地方才买得到；否则只是「看得见买不到」 */
export function channelFit(member: CrowdMember, channel: string): number {
  const own = member.dimensions?.channel
  if (!own) return 0.7 // 旧人群没有渠道维度：给中性值，不凭空制造差异
  return own === channel ? 1 : 0.35
}

// ---------------------------------------------------------------------------
// 噪声：确定性哈希，保证可复现
// ---------------------------------------------------------------------------

function hashNoise(seed: number, round: number, memberId: string, salt: number): number {
  let h = (seed ^ Math.imul(round + 1, 0x9e3779b1)) >>> 0
  for (const ch of memberId) h = Math.imul(h ^ ch.charCodeAt(0), 0x45d9f3b) >>> 0
  h = Math.imul(h ^ (salt + 1), 0x27d4eb2f) >>> 0
  h ^= h >>> 16
  h = Math.imul(h, 0x45d9f3b) >>> 0
  h ^= h >>> 16
  // ^ 返回有符号 32 位，必须先归一到无符号域，否则噪声会出现负值
  return (h >>> 0) / 0xffffffff
}

// ---------------------------------------------------------------------------
// 结果类型
// ---------------------------------------------------------------------------

/** 数字人的选择 */
export type Choice = 'me' | 'rival' | 'exit'

/** 没选我时的首要原因 */
export type LossReason =
  | 'price'      // 价格超出他能接受的范围
  | 'awareness'  // 根本没认知到这个产品
  | 'claim'      // 价值主张没说到他关心的点上
  | 'channel'    // 渠道买不到
  | 'service'    // 服务质量低于预期
  | 'rival'      // 各项都不差，被竞品截流
  | 'no_need'    // 各项都还行，但他本来就不需要

export const LOSS_LABELS: Record<LossReason, string> = {
  price: '价格太高',
  awareness: '没认知到',
  claim: '主张不对路',
  channel: '渠道买不到',
  service: '服务不够',
  rival: '被竞品截流',
  no_need: '本来就不需要',
}

export interface MemberChoice {
  memberId: string
  stratum: string
  choice: Choice
  uMe: number
  uRival: number
  uExit: number
  /** 仅当 choice !== 'me' 时给出 */
  reason?: LossReason
}

export interface SegmentFlow {
  segment: string
  size: number
  me: number
  rival: number
  exit: number
}

export interface ReasonStat {
  reason: LossReason
  label: string
  count: number
  /** 占全部流失（rival + exit）的比例 */
  share: number
}

export interface CampaignMetrics {
  /** 买我的人数占比 */
  conversionRate: number
  units: number
  revenue: number
  profit: number
  campaignSpend: number
  /** 三向流向占比 */
  meShare: number
  rivalShare: number
  exitShare: number
}

/** 方案诊断：直接回答「这一轮哪里做对了、哪里没做够」 */
export interface PlanDiagnosis {
  /** 认知度：投放买到多少 */
  awareness: number
  /** 渠道覆盖率：有多少人的常买渠道就是这个方案的主渠道 */
  channelCoverage: number
  /** 主张契合度：平均说服力 */
  claimFit: number
  /** 相对基准价的价格偏离 */
  priceGap: number
}

export interface CampaignOutcome {
  accepted: boolean
  reason: string
  metrics: CampaignMetrics
  diagnosis: PlanDiagnosis
  nextState: WorldState
  segments: SegmentFlow[]
  reasons: ReasonStat[]
  choices: MemberChoice[]
}

// ---------------------------------------------------------------------------
// 效用函数
//
// 买我效用是一个乘积加一个服务项：
//   U_me = awareness × priceResponse × claimFactor × channelFactor × influence + serviceLift
//
// 乘积意味着「任何一项接近 0，整体就接近 0」——这正是真实消费的形状：
// 价格再低，没听过也不会买；广告再多，渠道买不到也白搭。
//
// 标定原则（这几条是调出来的，不是拍脑袋，改动前先跑 scripts/campaign.test.ts）：
//   1. 零投放时 awareness 只有 0.18，不是 0.45。0.45 是「已有品牌不做广告也有人知道」，
//      而这里学生是从零开始推一个方案；用 0.45 会让「不投广告也卖得动」成为可能。
//   2. priceResponse 必须封顶。不封顶的话指数在低价区会爆炸，
//      结果是「降价到成本价，全员必买」——这不是市场，是饱和。
//   3. 三向效用必须在同一把尺子上，并且都要落在真实区间内。
//      竞品效用过高 → 学生怎么改方案都赢不了，实验失去意义；
//      退出效用过高 → 谁都不买，方案再好也没用；过低 → 「都不买」形同虚设。
//
// 标定目标（scripts/calibrate-campaign.ts 扫参得出，改参数后必须重跑）：
//   基准方案转化 25-40%，做对能到 60-75%，做砸低于 5%，
//   且「都不买」在任何方案下都占 10% 以上——没有它，三向就退化成二元。
// ---------------------------------------------------------------------------

export interface Calibration {
  awarenessFloor: number
  awarenessCeiling: number
  /** 竞品的固定认知度：它是市场上已经存在的品牌，不需要你投广告它也有人知道 */
  rivalAwareness: number
  /** 价格响应上限：封住低价区的指数爆炸 */
  priceCeiling: number
  /** 价格弹性的基础强度：越大，同样的价差劝退的人越多 */
  priceBaseElasticity: number
  priceSensitivityElasticity: number
  /** 退出效用基线 */
  exitBase: number
  exitIncomeWeight: number
  exitPriceWeight: number
  /**
   * 品类整体价格水平对「都不买」的影响。
   *
   * 没有它，退出效用与价格无关，于是低价必然饱和、基准必然无人问津——
   * 这是结构缺陷，不是系数问题（扫参 23328 组零组达标就是证据）。
   */
  exitCategoryWeight: number
  /** 渠道错配时买我效用的下限：越低，选错渠道的代价越大 */
  channelFloor: number
  /**
   * 选择锐度 λ：效用差除以它再取指数。
   *
   * 越大越接近「永远选效用最高的那个」，越小越接近「三个人随便抛硬币」。
   * 这是整个引擎唯一控制「转化率能落在哪」的东西——见 settleCampaign 里的说明。
   */
  logitScale: number
  /** 竞品吃到的在位者忠诚红利 */
  rivalLoyaltyBonus: number
  /**
   * 买我效用的整体缩放。
   *
   * 为什么必须有它：买我效用是连乘积（认知 × 价格 × 主张 × 渠道 × 从众），
   * 每一项都在 0-1 之间，乘起来天然只有 0.2-0.4；而退出与竞品效用是绝对水平。
   * 不缩放的话，三者不在同一把尺子上，「都不买」会永远赢——
   * 这正是第一版标定失败的原因。
   */
  meScale: number
}

// ---------------------------------------------------------------------------
// 标定参数
//
// 这组值由 scripts/sweep-campaign.ts 在 7560 组网格里搜出来的，
// 是满足全部教学目标的 6 组之一（第 4 组：三向最均衡，竞品与退出都有真实存在感）。
// 选它而不选第 1 组，是因为第 1 组「不投放」时竞品只占 43%，
// 学生容易误以为竞品很弱——但真实市场里不投放就是被竞品吃掉。
//
// 改动任何一项后必须重跑 scripts/calibrate-campaign.ts（它会报出哪一项不达标），
// 并跑 scripts/campaign.test.ts 确认三条教学性质没被破坏。
// ---------------------------------------------------------------------------
export const CALIBRATION: Calibration = {
  awarenessFloor: 0.18,
  awarenessCeiling: 0.92,
  rivalAwareness: 0.25,
  priceCeiling: 1.3,
  priceBaseElasticity: 0.8,
  priceSensitivityElasticity: 2.8,
  exitBase: 0.18,
  exitIncomeWeight: 0.28,
  exitPriceWeight: 0.12,
  exitCategoryWeight: 0.5,
  channelFloor: 0.12,
  logitScale: 0.06,
  rivalLoyaltyBonus: 0.35,
  meScale: 1,
}

interface UtilityBreakdown {
  uMe: number
  uRival: number
  uExit: number
  /** 各项距离理想值的缺口（0-1），用于归因 */
  gaps: { reason: LossReason; value: number }[]
}

function evaluateMember(
  member: CrowdMember,
  plan: CampaignPlan,
  market: CampaignMarket,
  awareness: number,
  cal: Calibration,
): UtilityBreakdown {
  const priceGap = plan.price / market.basePrice - 1
  const rivalGap = market.rivalPrice / market.basePrice - 1

  // 价格响应：价格敏感度越高，同样的价差让他掉得越多。封顶防止低价区饱和。
  const priceResponse = Math.min(
    cal.priceCeiling,
    Math.exp(-Math.max(-0.6, priceGap) * (cal.priceBaseElasticity + member.priceSensitivity * cal.priceSensitivityElasticity)),
  )
  const rivalPriceResponse = Math.min(
    cal.priceCeiling,
    Math.exp(-Math.max(-0.6, rivalGap) * (cal.priceBaseElasticity + member.priceSensitivity * cal.priceSensitivityElasticity)),
  )

  const claim = CLAIMS.find((item) => item.key === plan.claim)
  const fit = claim ? claim.fit(member) : 0.5
  const claimFactor = 0.55 + 0.45 * fit

  const channel = channelFit(member, plan.channel)
  // 渠道错配的代价必须够大：主力渠道不是他常买的地方时，
  // 他不是「稍微不方便」，而是根本不会去那里找这个产品。
  // 第一版最低只降到 0.8，扫参显示渠道归因不敏感——选错渠道几乎无代价。
  const channelFactor = cal.channelFloor + (1 - cal.channelFloor) * channel

  const influence = 0.92 + member.conformity * (awareness - 0.45) * 0.45
  const serviceLift = (plan.serviceQuality - 0.5) * 0.18

  // 品牌忠诚度在这里是「对在位品牌的忠诚」，不是对学生的。
  // 学生是市场的新进入者，没有忠诚度红利可言——把它加进买我效用是错的
  // （那是单品牌市场才成立的事）。它该加在竞品那一侧：越忠诚的人越难撬动。
  const uMe = clamp(
    cal.meScale * (awareness * priceResponse * claimFactor * channelFactor * influence + serviceLift),
    0.01,
    0.97,
  )

  // 竞品效用：它有固定认知度、吃在位者的忠诚红利；你的投放会挤占它的注意力
  const uRival = clamp(
    cal.rivalAwareness *
      rivalPriceResponse *
      (1 + market.rivalStrength * 0.25) *
      (1 + member.brandLoyalty * cal.rivalLoyaltyBonus) *
      (1 - awareness * 0.22),
    0.01,
    0.95,
  )

  // 退出效用：收入越低、价格敏感度越高的人，越容易直接放弃这个品类。
  //
  // 关键：它必须随「品类整体贵不贵」变化。真实市场里，你和竞品都卖得贵时，
  // 消费者会干脆不买这个品类；两家的价格都下来，他又回来了。
  // 第一版把它写成与价格无关的常数，结果是扫参 23328 组零组达标——
  // 因为无论怎么调系数，低价永远全员买、基准永远没人买。
  // 结构错了，系数救不回来。
  const categoryPrice = (plan.price + market.rivalPrice) / 2 / market.basePrice - 1
  const uExit = clamp(
    cal.exitBase +
      (1 - member.income) * cal.exitIncomeWeight +
      member.priceSensitivity * cal.exitPriceWeight +
      categoryPrice * member.priceSensitivity * cal.exitCategoryWeight,
    0.01,
    0.95,
  )

  // 归因用「距离理想值还差多少」，不用对数。
  // 对数在这里不合适：某一项恒定偏低时，它的对数损失会永远最大，
  // 于是不管学生怎么改方案，流失原因都显示同一个——诊断就废了。
  const gaps: { reason: LossReason; value: number }[] = [
    { reason: 'price', value: clamp(1 - priceResponse, 0, 1) },
    { reason: 'awareness', value: clamp(1 - awareness / cal.awarenessCeiling, 0, 1) },
    { reason: 'claim', value: clamp(1 - fit, 0, 1) },
    { reason: 'channel', value: clamp(1 - channel, 0, 1) },
  ]
  if (plan.serviceQuality < 0.5) {
    gaps.push({ reason: 'service', value: clamp((0.5 - plan.serviceQuality) * 2, 0, 1) })
  }

  return { uMe, uRival, uExit, gaps }
}

// ---------------------------------------------------------------------------
// 结算
// ---------------------------------------------------------------------------

function reject(reason: string, state: WorldState): CampaignOutcome {
  return {
    accepted: false,
    reason,
    metrics: {
      conversionRate: 0, units: 0, revenue: 0, profit: 0, campaignSpend: 0,
      meShare: 0, rivalShare: 0, exitShare: 0,
    },
    diagnosis: { awareness: 0, channelCoverage: 0, claimFit: 0, priceGap: 0 },
    nextState: state,
    segments: [],
    reasons: [],
    choices: [],
  }
}

export function settleCampaign(
  state: WorldState,
  market: CampaignMarket,
  plan: CampaignPlan,
  calibration: Calibration = CALIBRATION,
): CampaignOutcome {
  if (!Number.isFinite(plan.price) || plan.price <= 0 || plan.price > 1_000_000) {
    return reject('价格必须在 0 到 1,000,000 之间。', state)
  }
  if (!Number.isFinite(plan.campaignSpend) || plan.campaignSpend < 0 || plan.campaignSpend > market.budget) {
    return reject(`投放预算不得超过可用预算 ${market.budget}。`, state)
  }
  if (!Number.isFinite(plan.serviceQuality) || plan.serviceQuality < 0 || plan.serviceQuality > 1) {
    return reject('服务质量应在 0 到 1 之间。', state)
  }
  if (market.crowd.length === 0 || market.crowd.length > 100_000) {
    return reject('人群规模为空或超过单次实验上限。', state)
  }
  if (!(market.basePrice > 0) || !(market.baseDemand >= 0) || !(market.unitCost >= 0)) {
    return reject('实验的市场基线配置无效。', state)
  }
  if (!CLAIMS.some((item) => item.key === plan.claim)) {
    return reject('请选择一项价值主张。', state)
  }
  if (!CHANNELS.some((item) => item.key === plan.channel)) {
    return reject('请选择一条主力渠道。', state)
  }

  const round = state.round + 1
  // 认知度：投放的边际效应递减——前三分之一预算买到大部分认知，之后再加钱收益很小
  const awareness = clamp(
    calibration.awarenessFloor +
      (calibration.awarenessCeiling - calibration.awarenessFloor) *
        (1 - Math.exp(-plan.campaignSpend / Math.max(1, market.budget * 0.3))),
    0,
    calibration.awarenessCeiling,
  )

  const claim = CLAIMS.find((item) => item.key === plan.claim)!
  const choices: MemberChoice[] = []
  const segments = new Map<string, SegmentFlow>()
  const reasonCounts = new Map<LossReason, number>()
  let meCount = 0
  let rivalCount = 0
  let exitCount = 0
  let channelMatched = 0
  let claimFitSum = 0

  for (const member of market.crowd) {
    const { uMe, uRival, uExit, gaps } = evaluateMember(member, plan, market, awareness, calibration)

    // ---------------------------------------------------------------------
    // 选择：多项 logit（McFadden 随机效用），不是 argmax
    //
    // 为什么不能用 argmax：argmax 的结果只能是 0% 或 100%。整个人群同质时，
    // 只要买我效用比竞品高 0.05，600 人就整批翻面——扫参 23328 组、93312 组
    // 全部零达标，输出清一色 0/100/0、100/0/0，就是这个原因：
    // 「基准方案转化 32%」这个目标根本不在 argmax 的值域里，系数怎么调都调不出来。
    //
    // 真实消费者不是这样：两个选项差不多时，他会犹豫、会看心情、会受促销影响。
    // 随机效用模型把这件事写成了概率：
    //   P(选 i) = exp(u_i / λ) / Σ exp(u_j / λ)
    // λ（logitScale）控制锐度：λ→0 是「谁效用高选谁」，λ 大是「三个差不多随便选」。
    // 这个 λ 是引擎里唯一决定「转化率能落在什么区间」的东西——基准 20-45%、
    // 做对 55%+、做砸 8% 以下，全都由它和效用差共同决定。
    //
    // 随机性仍然确定性：用一个确定性哈希当均匀随机数做逆变换采样，
    // 所以同 seed 同方案必然得到同一批选择，课堂上可以对账。
    // ---------------------------------------------------------------------
    const lambda = Math.max(1e-3, calibration.logitScale)
    const eMe = Math.exp(uMe / lambda)
    const eRival = Math.exp(uRival / lambda)
    const eExit = Math.exp(uExit / lambda)
    const sum = eMe + eRival + eExit
    const pMe = eMe / sum
    const pRival = eRival / sum

    const draw = hashNoise(market.seed, round, member.id, 1)
    const choice: Choice = draw < pMe ? 'me' : draw < pMe + pRival ? 'rival' : 'exit'

    const segmentKey = member.stratum || '总体人群'
    const flow = segments.get(segmentKey) ?? { segment: segmentKey, size: 0, me: 0, rival: 0, exit: 0 }
    flow.size += 1
    flow[choice] += 1
    segments.set(segmentKey, flow)

    if (channelFit(member, plan.channel) >= 1) channelMatched += 1
    claimFitSum += claim.fit(member)

    let reason: LossReason | undefined
    if (choice !== 'me') {
      const worst = [...gaps].sort((a, b) => b.value - a.value)[0]
      // 缺口都很小却仍然没选我：不是方案有问题，是竞品更强或者他本来就不需要。
      // 0.3 这个阈值是标定出来的：低于它说明方案对该成员已基本合格，
      // 此时继续改方案没有意义，问题是竞争格局或品类本身。
      if (worst && worst.value > 0.3) {
        reason = worst.reason
      } else if (choice === 'rival') {
        reason = 'rival'
      } else {
        reason = 'no_need'
      }
      reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1)
      if (choice === 'rival') rivalCount += 1
      else exitCount += 1
    } else {
      meCount += 1
    }

    choices.push({
      memberId: member.id,
      stratum: segmentKey,
      choice,
      uMe: Number(uMe.toFixed(4)),
      uRival: Number(uRival.toFixed(4)),
      uExit: Number(uExit.toFixed(4)),
      reason,
    })
  }

  const size = market.crowd.length
  const conversionRate = meCount / size
  const units = Math.round(market.baseDemand * conversionRate)
  const revenue = units * plan.price
  const profit = revenue - units * market.unitCost - plan.campaignSpend
  const lost = rivalCount + exitCount

  const metrics: CampaignMetrics = {
    conversionRate: Number(conversionRate.toFixed(4)),
    units,
    revenue: Math.round(revenue),
    profit: Math.round(profit),
    campaignSpend: plan.campaignSpend,
    meShare: Number(conversionRate.toFixed(4)),
    rivalShare: Number((rivalCount / size).toFixed(4)),
    exitShare: Number((exitCount / size).toFixed(4)),
  }

  const diagnosis: PlanDiagnosis = {
    awareness: Number(awareness.toFixed(4)),
    channelCoverage: Number((channelMatched / size).toFixed(4)),
    claimFit: Number((claimFitSum / size).toFixed(4)),
    priceGap: Number((plan.price / market.basePrice - 1).toFixed(4)),
  }

  const reasons: ReasonStat[] = [...reasonCounts.entries()]
    .map(([reason, count]) => ({
      reason,
      label: LOSS_LABELS[reason],
      count,
      share: lost ? Number((count / lost).toFixed(4)) : 0,
    }))
    .sort((a, b) => b.count - a.count)

  const variables = {
    ...state.variables,
    price: plan.price,
    conversionRate: metrics.conversionRate,
    units,
    revenue: metrics.revenue,
    profit: metrics.profit,
    campaignSpend: plan.campaignSpend,
    meShare: metrics.meShare,
    rivalShare: metrics.rivalShare,
    exitShare: metrics.exitShare,
    awareness: diagnosis.awareness,
  }
  const record = {
    round,
    decision: { ...plan },
    before: { ...state.variables },
    after: variables,
    delta: Object.fromEntries(
      Object.entries(variables).map(([key, value]) => [key, value - (state.variables[key] ?? 0)]),
    ),
  }

  return {
    accepted: true,
    reason: '本轮方案已结算。',
    metrics,
    diagnosis,
    nextState: { round, variables, history: [...state.history, record] },
    segments: [...segments.values()],
    reasons,
    choices,
  }
}
