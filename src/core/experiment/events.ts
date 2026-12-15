// ---------------------------------------------------------------------------
// 事件涌现：事件由"世界状态异常"触发，不是由模型凭空编造
//
// 每条规则都必须能回答"为什么这件事现在会发生"：
// 转化率崩了 → 观望情绪扩散；连续亏损 → 现金流压力；
// 定价远高于市场 → 竞品趁虚而入。原因写进 cause 字段，供学生复盘时对账。
// 模型只负责把这些事实讲成一个像样的情境描述，不负责决定事件是否发生。
// ---------------------------------------------------------------------------

import type { MarketEvent, MarketEventKind, WorldState } from '../types'
import type { StratumStat } from '../crowd/crowd'

export interface EventContext {
  round: number
  totalRounds: number
  before: WorldState
  after: WorldState
  metrics: { revenue: number; profit: number; conversionRate: number; units: number; campaignSpend: number }
  strata: StratumStat[]
  basePrice: number
  budget: number
  /** 竞品强度 0-1，来自市场配置 */
  competitorStrength?: number
}

interface Rule {
  id: string
  kind: MarketEventKind
  test: (ctx: EventContext) => boolean
  build: (ctx: EventContext) => Omit<MarketEvent, 'kind'>
}

const pct = (value: number) => `${(value * 100).toFixed(1)}%`

const rules: Rule[] = [
  {
    id: 'demand-collapse',
    kind: 'consumer',
    test: (ctx) => ctx.round > 0 && ctx.metrics.conversionRate < 0.08,
    build: (ctx) => {
      const weakest = [...ctx.strata].sort((a, b) => a.rate - b.rate)[0]
      return {
        title: '观望情绪开始扩散',
        detail: `本轮转化率只有 ${pct(ctx.metrics.conversionRate)}，${weakest?.label ?? '主力客群'} 的转化率最低（${pct(weakest?.rate ?? 0)}）。社交平台上开始出现"再等等看"的讨论。`,
        cause: `定价为市场基准价的 ${(ctx.after.variables.price / ctx.basePrice).toFixed(2)} 倍，价格敏感度较高的客群直接退出比较。`,
        impacts: [{ variable: 'conversionRate', direction: 'down', magnitude: 0.05 }],
      }
    },
  },
  {
    id: 'cash-bleed',
    kind: 'resource',
    test: (ctx) => ctx.metrics.profit < 0,
    build: (ctx) => ({
      title: '现金流出现缺口',
      detail: `本轮利润为 ${Math.round(ctx.metrics.profit)}，投放花费 ${Math.round(ctx.metrics.campaignSpend)}。财务要求下轮给出止损方案。`,
      cause: '收入无法覆盖单位成本与投放支出，预算池正在被消耗。',
      impacts: [{ variable: 'profit', direction: 'down' }],
    }),
  },
  {
    id: 'competitor-undercut',
    kind: 'competitor',
    test: (ctx) => ctx.after.variables.price > ctx.basePrice * 1.22,
    build: (ctx) => ({
      title: '竞品在同一价格带发起截流',
      detail: `竞品把同类产品价格压到 ${Math.round(ctx.basePrice * 0.92)} 左右，并加大了搜索广告投放，正面承接你放弃的低价客群。`,
      cause: `你的定价高出基准价 ${Math.round((ctx.after.variables.price / ctx.basePrice - 1) * 100)}%，留下了明显价格空档。`,
      impacts: [
        { variable: 'conversionRate', direction: 'down', magnitude: 0.06 },
        { variable: 'units', direction: 'down' },
      ],
    }),
  },
  {
    id: 'competitor-follow',
    kind: 'competitor',
    test: (ctx) => ctx.metrics.conversionRate > 0.55 && (ctx.competitorStrength ?? 0.5) > 0.4,
    build: (ctx) => ({
      title: '竞品开始复制你的打法',
      detail: `你本轮转化率达到 ${pct(ctx.metrics.conversionRate)}，竞品已启动同类投放，并针对你的主力客群推出对标产品。`,
      cause: '高转化意味着这个价格与服务的组合被市场验证，对手不会视而不见。',
      impacts: [{ variable: 'conversionRate', direction: 'down', magnitude: 0.04 }],
    }),
  },
  {
    id: 'budget-misallocated',
    kind: 'opportunity',
    test: (ctx) => ctx.metrics.campaignSpend > ctx.budget * 0.75 && ctx.metrics.conversionRate < 0.16,
    build: (ctx) => {
      const channelWeak = [...ctx.strata].sort((a, b) => a.avgPriceSensitivity - b.avgPriceSensitivity)[0]
      return {
        title: '预算花在了不匹配的渠道',
        detail: `投放已用掉预算的 ${pct(ctx.metrics.campaignSpend / Math.max(1, ctx.budget))}，但转化率只有 ${pct(ctx.metrics.conversionRate)}。数据显示 ${channelWeak?.label ?? '低敏感客群'} 几乎没有被触达。`,
        cause: '投放强度提升带来的是认知度，而非购买意愿；渠道与客群偏好不匹配。',
        impacts: [{ variable: 'campaignSpend', direction: 'up' }],
      }
    },
  },
]

export function deriveEvents(ctx: EventContext): MarketEvent[] {
  return rules
    .filter((rule) => {
      try {
        return rule.test(ctx)
      } catch {
        return false
      }
    })
    .slice(0, 2)
    .map((rule) => ({ kind: rule.kind, ...rule.build(ctx) }))
}

/** 事件对下一轮的影响：只作用于世界变量，不直接改结算公式 */
export function applyEventImpacts(
  variables: Record<string, number>,
  events: MarketEvent[],
): Record<string, number> {
  const next = { ...variables }
  for (const event of events) {
    for (const impact of event.impacts ?? []) {
      const magnitude = impact.magnitude ?? 0.03
      const current = next[impact.variable]
      if (typeof current !== 'number') continue
      if (impact.variable === 'conversionRate' || impact.variable === 'units') continue
      next[impact.variable] = impact.direction === 'up' ? current * (1 + magnitude) : current * (1 - magnitude)
    }
  }
  return next
}
