// ---------------------------------------------------------------------------
// 一轮实验的完整编排
//
// 固定次序（顺序本身是教学设计）：
//   1 决策校验与结算（确定性代码，不可协商）
//   2 分群聚合（谁买了、谁走了）
//   3 事件涌现（状态异常 → 有因果的事件）
//   4 角色发声（利益相关方反应，模型生成话语）
//   5 人群发声（抽样成员说话，模型生成话语）
//   6 理论浮现（解释刚发生的事 + 反事实追问）
//
// 前三步只有数字，后三步才有语言。数字永远先于语言产生，
// 这样模型不可能"编造结果"，只能解释结果。
// ---------------------------------------------------------------------------

import type {
  CallMeta,
  ChatMessage,
  CrowdMember,
  InvokeResult,
  MarketEvent,
  ResolvedAgent,
  Role,
  WorldState,
} from '../types'
import { settlePricing, type PricingDecision, type PricingMarket } from '../settle/pricing'
import { aggregateByStratum, sampleMembers, type StratumStat, type StratumSpec } from '../crowd/crowd'
import { generateCrowdVoices, type CrowdVoice } from '../crowd/voice'
import { reportValidityForMembers, type CrowdValidityReport } from '../crowd/validity'
import type { CrowdProfile } from '../crowd/dimension'
import { deriveEvents, applyEventImpacts } from './events'
import { runRoleTurns, type RoleTurn } from '../roles/role-turn'
import { explainOutcome, type TheoryCandidate, type TheoryEmergence } from '../theory/taas'
import type { CrowdSampling } from '../types'

type Invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) => Promise<InvokeResult>

export interface RoundRunInput {
  seed: number
  state: WorldState
  totalRounds: number
  decision: PricingDecision
  market: Omit<PricingMarket, 'crowd' | 'seed'> & { competitorStrength?: number }
  crowd: CrowdMember[]
  sampling: CrowdSampling
  strataLabels?: Record<string, string>
  roles?: Role[]
  crowdAgent?: ResolvedAgent
  theoryAgent?: ResolvedAgent
  theoryCandidates?: TheoryCandidate[]
  /** 已结算事实的文字版，供角色与人群引用 */
  worldNarrative: string
  /** 人群画像；给了就算偏离，没给就跳过（旧人群兼容） */
  crowdProfile?: CrowdProfile | null
}

export interface RoundRunResult {
  accepted: boolean
  reason: string
  nextState: WorldState
  metrics: { revenue: number; profit: number; conversionRate: number; units: number; campaignSpend: number }
  strata: StratumStat[]
  events: MarketEvent[]
  roleTurns: RoleTurn[]
  voices: CrowdVoice[]
  theory: TheoryEmergence[]
  takeaway: string
  /**
   * 逐人结果。
   *
   * 为什么要把 600 条逐人结果一路带出来：分数可以造假观感，逐人不能。
   * 「转化 47%」和「这 600 人里具体哪 282 个人买了」在课堂上完全是两件事——
   * 后者才能让学生在第二轮看到「同一批人里先是这一片变了」。
   */
  choices: { memberId: string; converted: boolean }[]
  /** 这一轮人群的代表性（受决策影响的是转化，不是构成；因此它校验的是人群本身是否可信） */
  crowdValidity: CrowdValidityReport | null
  calls: CallMeta[]
  warnings: string[]
}

export async function runExperimentRound(
  input: RoundRunInput,
  deps: {
    loadAgent: (key: string) => Promise<ResolvedAgent>
    invoke: Invoke
  },
): Promise<RoundRunResult> {
  const warnings: string[] = []
  const calls: CallMeta[] = []

  const settled = settlePricing(input.state, { ...input.market, crowd: input.crowd, seed: input.seed }, input.decision)
  if (!settled.accepted) {
    return {
      accepted: false,
      reason: settled.reason,
      nextState: input.state,
      metrics: settled.metrics,
      strata: [],
      choices: [],
      events: [],
      roleTurns: [],
      voices: [],
      theory: [],
      takeaway: '',
      crowdValidity: null,
      calls,
      warnings,
    }
  }

  const strata = aggregateByStratum(input.crowd, settled.outcomes, input.strataLabels)

  // 人群代表性：校验「这 600 人像不像目标市场」，与学生本次决策无关。
  // 刻意每轮都重算而不缓存：画像被管理端改过之后，旧报告就不该继续显示。
  const crowdValidity = input.crowdProfile ? reportValidityForMembers(input.crowd, input.crowdProfile) : null
  const events = deriveEvents({
    round: input.state.round,
    totalRounds: input.totalRounds,
    before: input.state,
    after: settled.nextState,
    metrics: settled.metrics,
    strata,
    basePrice: input.market.basePrice,
    budget: input.market.budget,
    competitorStrength: input.market.competitorStrength,
  })

  // 事件影响写入下一轮起点（不篡改本轮已结算数字）
  const nextState: WorldState = events.length
    ? { ...settled.nextState, variables: applyEventImpacts(settled.nextState.variables, events) }
    : settled.nextState

  const facts = [
    `本轮定价 ${input.decision.price}，投放 ${input.decision.campaignSpend}，服务质量 ${input.decision.serviceQuality}。`,
    `转化率 ${(settled.metrics.conversionRate * 100).toFixed(1)}%，销量 ${settled.metrics.units}，收入 ${Math.round(settled.metrics.revenue)}，利润 ${Math.round(settled.metrics.profit)}。`,
    `分群转化：${strata.map((item) => `${item.label} ${(item.rate * 100).toFixed(0)}%`).join('；')}`,
    events.length ? `本轮事件：${events.map((event) => event.title).join('；')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  // 4 角色发声
  let roleTurns: RoleTurn[] = []
  if (input.roles?.length) {
    const result = await runRoleTurns(
      {
        roles: input.roles,
        moment: 'on_decision',
        variables: nextState.variables,
        eventKind: events[0]?.kind,
        context: input.worldNarrative,
        facts,
      },
      deps.loadAgent,
      deps.invoke,
    )
    roleTurns = result.turns
    calls.push(...result.calls)
    if (result.skipped.length) warnings.push(...result.skipped.map((item) => `${item.roleKey}：${item.reason}`))
  }

  // 5 人群发声（只让抽样成员说话）
  let voices: CrowdVoice[] = []
  if (input.crowdAgent && input.crowd.length) {
    const sample = sampleMembers(input.crowd, input.sampling, String(input.seed), nextState.round)
    if (sample.length) {
      try {
        const result = await generateCrowdVoices(
          input.crowdAgent,
          {
            members: sample,
            world: input.worldNarrative,
            decision: `定价 ${input.decision.price}，投放 ${input.decision.campaignSpend}，服务质量 ${input.decision.serviceQuality}`,
            outcome: facts,
            profile: input.crowdProfile ?? undefined,
          },
          deps.invoke,
        )
        voices = result.voices
        calls.push(...result.calls)
        if (result.degraded) warnings.push('人群发声未按契约返回，本轮只显示结算数据。')
      } catch (error) {
        warnings.push(error instanceof Error ? error.message : '人群发声失败')
      }
    }
  }

  // 6 理论浮现
  let theory: TheoryEmergence[] = []
  let takeaway = ''
  if (input.theoryAgent && input.theoryCandidates?.length) {
    try {
      const result = await explainOutcome(
        input.theoryAgent,
        {
          candidates: input.theoryCandidates,
          decision: `定价 ${input.decision.price}、投放 ${input.decision.campaignSpend}、服务质量 ${input.decision.serviceQuality}`,
          outcome: facts,
          strata: strata.map((item) => `${item.label}：转化 ${(item.rate * 100).toFixed(0)}%，平均价格敏感度 ${item.avgPriceSensitivity}`).join('；'),
        },
        deps.invoke,
      )
      theory = result.explanations
      takeaway = result.takeaway
      calls.push(...result.calls)
      if (result.degraded) warnings.push('理论解释未按契约返回，本轮只保留结算事实。')
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : '理论解释失败')
    }
  }

  return {
    accepted: true,
    reason: settled.reason,
    nextState,
    metrics: settled.metrics,
    strata,
    events,
    roleTurns,
    voices,
    theory,
    takeaway,
    crowdValidity,
    choices: settled.outcomes,
    calls,
    warnings,
  }
}

/** 人群规格 → 分群标签表，供聚合展示用 */
export function labelsOf(strata: StratumSpec[]): Record<string, string> {
  return Object.fromEntries(strata.map((item) => [item.key, item.label]))
}
