// ---------------------------------------------------------------------------
// 方案评审的评分规则 —— 全部是确定性代码，不经过模型
//
// 这里要把「评审」拆成两件事，混在一起就会变成凭感觉打分：
//
//   1. 硬检查（objective）：预算加总对不对、单位经济能不能成立、
//      获客成本收不收得回来。这些有唯一正确答案，算出来就是算出来。
//   2. 判断项（rubric）：洞察、定位、执行、风险。这些没有唯一答案，
//      只能由评审智能体从各自立场给出，因此给的是「分 + 理由 + 证据」，
//      汇总方式在此处用固定权重写死，任何人可以按同一张表复算。
//
// 规则写死在代码里，权重对教师可见、可复算；模型只填判断项的分与理由。
// ---------------------------------------------------------------------------

export type DimensionKey = 'insight' | 'positioning' | 'economics' | 'execution' | 'risk'
export type ReviewerKey = 'cfo' | 'consumer_rep' | 'rival' | 'channel'

export interface DimensionDef {
  key: DimensionKey
  label: string
  weight: number
  /** 评分锚点：告诉评审在 40 / 60 / 80 分分别是什么样子 */
  anchors: { score: number; text: string }[]
}

export const DIMENSIONS: DimensionDef[] = [
  {
    key: 'insight', label: '用户洞察', weight: 0.22,
    anchors: [
      { score: 40, text: '说的是人群标签，没有具体场景、时刻或未被满足的动机' },
      { score: 60, text: '给出一个具体场景，但没说明现有方案哪里让人不满意' },
      { score: 80, text: '能指出目标人群在什么时刻为哪件事付钱，且解释了为什么现有替代方案不够好' },
    ],
  },
  {
    key: 'positioning', label: '定位与差异化', weight: 0.24,
    anchors: [
      { score: 40, text: '主张是形容词堆砌（高品质、高性价比），竞品也能用' },
      { score: 60, text: '有明确的对标与差异点，但没说清凭什么守住' },
      { score: 80, text: '一句话能被目标人群复述，且差异点来自可持续的能力而非话术' },
    ],
  },
  {
    key: 'economics', label: '经济性', weight: 0.24,
    anchors: [
      { score: 40, text: '价格、成本、预算互相对不上，或没有算过获客能不能回本' },
      { score: 60, text: '数字基本自洽，但毛利与获客成本的关系没交代' },
      { score: 80, text: '单位贡献毛利、获客成本、回本周期三者能互相验证，且留了安全边际' },
    ],
  },
  {
    key: 'execution', label: '可执行性', weight: 0.18,
    anchors: [
      { score: 40, text: '只有目标没有动作，说不清第一周具体做什么' },
      { score: 60, text: '有渠道与节奏安排，但资源分配与目标不匹配' },
      { score: 80, text: '每个动作都对应到预算与责任人，能在给定周期内验证' },
    ],
  },
  {
    key: 'risk', label: '风险与验证', weight: 0.12,
    anchors: [
      { score: 40, text: '没有假设，或把假设当成结论' },
      { score: 60, text: '列出了风险，但没有判断标准和止损线' },
      { score: 80, text: '指出最可能失效的那一个假设，并给出可观测指标与止损条件' },
    ],
  },
]

/**
 * 每位评审的职权：谁在哪个维度上有发言权。
 * 每个维度上的职权权重合计必须为 1 —— 这样某位评审缺席时，
 * 该维度由剩下的评审按各自权重归一，不会被"缺席"稀释成低分。
 */
export const REVIEWER_AUTHORITY: Record<ReviewerKey, { name: string; remit: Partial<Record<DimensionKey, number>> }> = {
  cfo: { name: '财务总监', remit: { economics: 1, risk: 0.4 } },
  consumer_rep: { name: '目标消费者代表', remit: { insight: 0.6, positioning: 0.4 } },
  rival: { name: '竞品市场总监', remit: { positioning: 0.6, insight: 0.4 } },
  channel: { name: '渠道与运营负责人', remit: { execution: 1, risk: 0.6 } },
}

export const REVIEWERS: ReviewerKey[] = ['cfo', 'consumer_rep', 'rival', 'channel']

// ===========================================================================
// 学生的方案
// ===========================================================================

export interface PlanSpec {
  brand: string
  audience: string
  positioning: string
  /** 零售价（元） */
  price: number
  /** 单位变动成本（元） */
  unitCost: number
  /** 渠道扣点，0-1 */
  channelCut: number
  /** 传播与渠道总预算（元） */
  budget: number
  allocation: { content: number; ads: number; channel: number }
  /** 计划期内预计新增客户数 */
  targetCustomers: number
  /** 预计人均复购次数 */
  expectedRepeat: number
  risks: string
  caseName?: string
  context?: string
}

const yuan = (value: number) => `${Math.round(value).toLocaleString('zh-CN')}`

/** 把方案写成评审能读的一段文本（同时保证四个评审看到的是同一份东西） */
export function describePlan(plan: PlanSpec): string {
  const total = plan.allocation.content + plan.allocation.ads + plan.allocation.channel
  return [
    plan.caseName ? `案例情境：${plan.caseName}` : '',
    plan.context ? `背景：${plan.context}` : '',
    `产品 / 品牌：${plan.brand}`,
    `目标人群：${plan.audience}`,
    `定位主张：${plan.positioning}`,
    `零售价：${plan.price} 元｜单位变动成本：${plan.unitCost} 元｜渠道扣点：${(plan.channelCut * 100).toFixed(0)}%`,
    `传播与渠道预算：${yuan(plan.budget)} 元（内容 ${yuan(plan.allocation.content)} / 投流 ${yuan(plan.allocation.ads)} / 渠道 ${yuan(plan.allocation.channel)}，合计 ${yuan(total)}）`,
    `计划期内预计新增客户：${yuan(plan.targetCustomers)} 人｜预计人均复购：${plan.expectedRepeat} 次`,
    `关键风险与验证方式：${plan.risks}`,
  ]
    .filter(Boolean)
    .join('\n')
}

// ===========================================================================
// 硬检查：有唯一答案的那部分
// ===========================================================================

export type FindingLevel = 'blocker' | 'warn' | 'pass'

export interface ObjectiveFinding {
  key: string
  label: string
  level: FindingLevel
  /** 一句话说明查到了什么（数字都在里面，不留给模型编） */
  detail: string
  /** 这条检查用到的数，便于教师复核 */
  numbers?: Record<string, number>
}

export interface UnitEconomics {
  /** 单件贡献毛利 = 价格 × (1 - 扣点) - 单位成本 */
  contribution: number
  /** 获客成本 = 预算 / 预计新增客户 */
  cac: number
  /** 首单回本后还差多少（正数=赚，负数=缺口） */
  firstOrderMargin: number
  /** 靠复购把这笔获客成本收回来还需要几次 */
  paybackOrders: number | null
  /** 用预算买来的新增客户带来的总贡献 */
  totalContribution: number
}

export function unitEconomics(plan: PlanSpec): UnitEconomics {
  const contribution = plan.price * (1 - plan.channelCut) - plan.unitCost
  const cac = plan.targetCustomers > 0 ? plan.budget / plan.targetCustomers : 0
  const ordersPerCustomer = 1 + Math.max(0, plan.expectedRepeat)
  const totalContribution = contribution * ordersPerCustomer * plan.targetCustomers - plan.budget
  const paybackOrders =
    contribution > 0 && cac > 0 ? Math.max(0, Math.ceil(cac / contribution)) : null
  return {
    contribution: round2(contribution),
    cac: round2(cac),
    firstOrderMargin: round2(contribution - cac),
    paybackOrders,
    totalContribution: round2(totalContribution),
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function objectiveChecks(plan: PlanSpec): { findings: ObjectiveFinding[]; economics: UnitEconomics } {
  const economics = unitEconomics(plan)
  const findings: ObjectiveFinding[] = []
  const allocated = plan.allocation.content + plan.allocation.ads + plan.allocation.channel

  // 1. 价格与成本
  if (plan.price <= plan.unitCost) {
    findings.push({
      key: 'price_vs_cost', label: '价格与成本', level: 'blocker',
      detail: `零售价 ${plan.price} 元不高于单位成本 ${plan.unitCost} 元，每卖一件都在倒贴。`,
      numbers: { price: plan.price, unitCost: plan.unitCost },
    })
  } else {
    findings.push({
      key: 'price_vs_cost', label: '价格与成本', level: 'pass',
      detail: `零售价 ${plan.price} 元，扣掉成本与渠道扣点后单件贡献毛利 ${economics.contribution} 元。`,
      numbers: { price: plan.price, unitCost: plan.unitCost, contribution: economics.contribution },
    })
  }

  // 2. 渠道扣点是否把毛利吃穿
  if (economics.contribution <= 0) {
    findings.push({
      key: 'contribution', label: '单位贡献毛利', level: 'blocker',
      detail: `按 ${(plan.channelCut * 100).toFixed(0)}% 渠道扣点计算，单件贡献毛利为 ${economics.contribution} 元，卖得越多亏得越多。`,
      numbers: { contribution: economics.contribution, channelCut: plan.channelCut },
    })
  }

  // 3. 预算拆分是否自洽
  if (plan.budget <= 0) {
    findings.push({
      key: 'budget', label: '预算拆分', level: 'blocker',
      detail: '传播与渠道预算为 0，方案没有资源落地。',
      numbers: { budget: plan.budget },
    })
  } else {
    const gap = Math.abs(allocated - plan.budget) / plan.budget
    findings.push({
      key: 'budget', label: '预算拆分', level: gap <= 0.02 ? 'pass' : 'warn',
      detail: gap <= 0.02
        ? `三项分配合计 ${yuan(allocated)} 元，与总预算 ${yuan(plan.budget)} 元一致。`
        : `三项分配合计 ${yuan(allocated)} 元，与申报总预算 ${yuan(plan.budget)} 元差 ${yuan(Math.abs(allocated - plan.budget))} 元（${(gap * 100).toFixed(1)}%）。`,
      numbers: { allocated, budget: plan.budget, gap: round2(gap) },
    })
  }

  // 4. 有没有把钱全压在一处
  const parts = [plan.allocation.content, plan.allocation.ads, plan.allocation.channel]
  const empty = parts.filter((value) => value <= 0).length
  if (empty > 0 && allocated > 0) {
    findings.push({
      key: 'allocation_spread', label: '资源结构', level: 'warn',
      detail: `内容 / 投流 / 渠道三项中有 ${empty} 项为 0，方案只在一条腿上跑。`,
      numbers: { empty, allocated },
    })
  } else if (allocated > 0) {
    const share = parts.map((value) => value / allocated)
    const max = Math.max(...share)
    findings.push({
      key: 'allocation_spread', label: '资源结构', level: max > 0.8 ? 'warn' : 'pass',
      detail: max > 0.8
        ? `单一项占到 ${(max * 100).toFixed(0)}%，其余两项几乎为零。`
        : `三项投入比例为 ${share.map((value) => `${(value * 100).toFixed(0)}%`).join(' / ')}，结构均衡。`,
      numbers: { maxShare: round2(max) },
    })
  }

  // 5. 获客成本能不能收回来
  if (plan.targetCustomers > 0 && plan.budget > 0) {
    if (economics.contribution <= 0) {
      findings.push({
        key: 'cac_payback', label: '获客回本', level: 'blocker',
        detail: '单件贡献毛利不为正，获客成本无法通过销售收回。',
        numbers: { cac: economics.cac, contribution: economics.contribution },
      })
    } else if (economics.cac <= economics.contribution) {
      findings.push({
        key: 'cac_payback', label: '获客回本', level: 'pass',
        detail: `获客成本 ${economics.cac} 元 / 人，首单就能赚回（单件贡献毛利 ${economics.contribution} 元）。`,
        numbers: { cac: economics.cac, contribution: economics.contribution },
      })
    } else {
      const orders = economics.paybackOrders ?? 0
      findings.push({
        key: 'cac_payback', label: '获客回本', level: orders > 1 + plan.expectedRepeat ? 'blocker' : 'warn',
        detail: `获客成本 ${economics.cac} 元 / 人，需要人均 ${orders} 次购买才回本，而方案里预计复购 ${plan.expectedRepeat} 次。`,
        numbers: { cac: economics.cac, orders, expectedRepeat: plan.expectedRepeat },
      })
    }
  }

  // 6. 整体账能不能算平
  findings.push({
    key: 'portfolio', label: '整体账', level: economics.totalContribution >= 0 ? 'pass' : 'warn',
    detail: economics.totalContribution >= 0
      ? `按方案自报的客户数与复购次数，扣除预算后总贡献为 ${yuan(economics.totalContribution)} 元。`
      : `按方案自报的客户数与复购次数，扣除预算后总贡献为 ${yuan(economics.totalContribution)} 元，这一局是亏的。`,
    numbers: { totalContribution: economics.totalContribution },
  })

  return { findings, economics }
}

// ===========================================================================
// 汇总与等级
// ===========================================================================

export interface ReviewerScore {
  reviewer: ReviewerKey
  dimension: DimensionKey
  score: number
}

export interface Verdict {
  /** 五个维度的加权得分 */
  dimensions: { key: DimensionKey; label: string; weight: number; score: number; weightApplied: number }[]
  total: number
  grade: 'A' | 'B' | 'C' | 'D'
  gradeLabel: string
  /** 等级被压下来的原因（没有就是空） */
  cappedBy?: string
  blockers: number
  warnings: number
}

const GRADE_LABEL: Record<Verdict['grade'], string> = {
  A: '可以直接拿去执行',
  B: '骨架成立，补两处再上',
  C: '方向不算错，但关键环节要重做',
  D: '现在还不能执行',
}

export function gradeOf(total: number): Verdict['grade'] {
  if (total >= 85) return 'A'
  if (total >= 75) return 'B'
  if (total >= 60) return 'C'
  return 'D'
}

/**
 * 汇总打分。
 *
 * 维度得分 = Σ(评审在该维度的分 × 该评审在该维度的职权权重)。
 * 因为每位评审的职权权重在每个维度上合计为 1，所以维度得分始终落在 0-100，
 * 不会因为某个评审缺席而被稀释——缺席的评审直接不参与该维度。
 */
export function computeVerdict(scores: ReviewerScore[], findings: ObjectiveFinding[]): Verdict {
  const dimensions = DIMENSIONS.map((dimension) => {
    let weighted = 0
    let weight = 0
    for (const item of scores) {
      if (item.dimension !== dimension.key) continue
      const authority = REVIEWER_AUTHORITY[item.reviewer].remit[dimension.key] ?? 0
      if (authority <= 0) continue
      weighted += clamp(item.score, 0, 100) * authority
      weight += authority
    }
    const score = weight > 0 ? round2(weighted / weight) : 0
    return { key: dimension.key, label: dimension.label, weight: dimension.weight, score, weightApplied: round2(score * dimension.weight) }
  })

  const scored = dimensions.filter((item) => item.score > 0)
  const scoredWeight = scored.reduce((acc, item) => acc + item.weight, 0)
  const total = scoredWeight > 0
    ? round2(scored.reduce((acc, item) => acc + item.weightApplied, 0) / scoredWeight)
    : 0

  const blockers = findings.filter((item) => item.level === 'blocker').length
  const warnings = findings.filter((item) => item.level === 'warn').length

  let grade = gradeOf(total)
  let cappedBy: string | undefined
  if (blockers > 0 && (grade === 'A' || grade === 'B')) {
    grade = 'C'
    cappedBy = `有 ${blockers} 条硬伤，等级最高只能到 C`
  } else if (warnings >= 2 && grade === 'A') {
    grade = 'B'
    cappedBy = `有 ${warnings} 条需要修正的地方，等级压到 B`
  }

  return { dimensions, total, grade, gradeLabel: GRADE_LABEL[grade], cappedBy, blockers, warnings }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

/** 教师核对用的权重表 */
export function rubricTable(): { dimension: DimensionDef; authority: { reviewer: string; weight: number }[] }[] {
  return DIMENSIONS.map((dimension) => ({
    dimension,
    authority: REVIEWERS.map((reviewer) => ({
      reviewer: REVIEWER_AUTHORITY[reviewer].name,
      weight: REVIEWER_AUTHORITY[reviewer].remit[dimension.key] ?? 0,
    })).filter((item) => item.weight > 0),
  }))
}
