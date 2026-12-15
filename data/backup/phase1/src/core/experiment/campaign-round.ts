// ---------------------------------------------------------------------------
// 营销方案模式：一轮实验的完整编排
//
// 与 round.ts（定价实验）是并列的两条路径，不是它的改写。
// 为什么要分开写而不是给 round.ts 加分支：定价实验的整个下游
// （分群聚合、事件推导、提示词事实）都建立在「买 / 不买」这个二元结果上，
// 而这里的结果是三向的、还带流失归因。硬塞进同一套代码只会让两边都变得难读，
// 而且定价实验那 91 项全绿的测试会被牵连。
//
// 固定次序与 round.ts 一致（顺序本身是教学设计）：
//   1 方案校验与结算（确定性代码，不可协商）
//   2 流失归因与分群流向（谁走了、为什么走）
//   3 事件涌现
//   4 角色发声
//   5 人群发声（抽样成员说话，必须引用他自己的流失原因）
//   6 理论浮现
//
// 前三步只有数字，后三步才有语言。数字永远先于语言产生，
// 这样模型不可能「编造结果」，只能解释结果。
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
import {
  settleCampaign,
  CLAIMS,
  CHANNELS,
  LOSS_LABELS,
  type CampaignMarket,
  type CampaignPlan,
  type CampaignOutcome,
  type ReasonStat,
  type SegmentFlow,
} from '../settle/campaign'
import { sampleMembers } from '../crowd/crowd'
import { generateCrowdVoices, type CrowdVoice } from '../crowd/voice'
import { reportValidityForMembers, type CrowdValidityReport } from '../crowd/validity'
import type { CrowdProfile } from '../crowd/dimension'
import { deriveEvents, applyEventImpacts } from './events'
import { runRoleTurns, type RoleTurn } from '../roles/role-turn'
import { explainOutcome, type TheoryCandidate, type TheoryEmergence } from '../theory/taas'
import type { CrowdSampling } from '../types'

type Invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) => Promise<InvokeResult>

export interface CampaignRoundInput {
  seed: number
  state: WorldState
  totalRounds: number
  plan: CampaignPlan
  market: Omit<CampaignMarket, 'crowd' | 'seed'>
  crowd: CrowdMember[]
  sampling: CrowdSampling
  strataLabels?: Record<string, string>
  roles?: Role[]
  crowdAgent?: ResolvedAgent
  theoryAgent?: ResolvedAgent
  theoryCandidates?: TheoryCandidate[]
  worldNarrative: string
  crowdProfile?: CrowdProfile | null
}

export interface CampaignRoundResult {
  accepted: boolean
  reason: string
  nextState: WorldState
  plan: CampaignPlan
  metrics: CampaignOutcome['metrics']
  diagnosis: CampaignOutcome['diagnosis']
  /** 分群三向流向：每个阶层有多少人买我、买竞品、都不买 */
  segments: (SegmentFlow & { label: string })[]
  /** 流失归因：没选我的人各自因为什么 */
  reasons: ReasonStat[]
  /**
   * 逐人选择（已按收入升序）。投影点阵与工作台点阵都靠它：
   * 少了这一项，界面上只能报「买我 47%」，说不出是哪 47%。
   */
  choices: { memberId: string; choice: string }[]
  events: MarketEvent[]
  roleTurns: RoleTurn[]
  voices: CrowdVoice[]
  theory: TheoryEmergence[]
  takeaway: string
  crowdValidity: CrowdValidityReport | null
  calls: CallMeta[]
  warnings: string[]
}

/** 渠道与主张的中文名，供事实叙述使用（模型看到的是 key，学生看到的是名字） */
function planNarrative(plan: CampaignPlan): string {
  const channel = CHANNELS.find((item) => item.key === plan.channel)?.label ?? plan.channel
  const claim = CLAIMS.find((item) => item.key === plan.claim)?.label ?? plan.claim
  return `定价 ${plan.price} 元，主力渠道「${channel}」，价值主张「${claim}」，投放 ${plan.campaignSpend} 元，服务质量 ${plan.serviceQuality}`
}

export async function runCampaignRound(
  input: CampaignRoundInput,
  deps: {
    loadAgent: (key: string) => Promise<ResolvedAgent>
    invoke: Invoke
  },
): Promise<CampaignRoundResult> {
  const warnings: string[] = []
  const calls: CallMeta[] = []

  const settled = settleCampaign(
    input.state,
    { ...input.market, crowd: input.crowd, seed: input.seed },
    input.plan,
  )

  if (!settled.accepted) {
    return {
      accepted: false,
      reason: settled.reason,
      nextState: input.state,
      plan: input.plan,
      metrics: settled.metrics,
      diagnosis: settled.diagnosis,
      segments: [],
      reasons: [],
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

  const labels = input.strataLabels ?? {}
  const segments = settled.segments.map((flow) => ({ ...flow, label: labels[flow.segment] ?? flow.segment }))

  const crowdValidity = input.crowdProfile ? reportValidityForMembers(input.crowd, input.crowdProfile) : null

  const events = deriveEvents({
    round: input.state.round,
    totalRounds: input.totalRounds,
    before: input.state,
    after: settled.nextState,
    metrics: settled.metrics,
    // 事件推导只需要分群转化率；三向流向的细账在 facts 里单独讲
    strata: segments.map((flow) => ({
      key: flow.segment,
      label: flow.label,
      rate: flow.size ? flow.me / flow.size : 0,
      population: flow.size,
    })) as never,
    basePrice: input.market.basePrice,
    budget: input.market.budget,
  })

  const nextState: WorldState = events.length
    ? { ...settled.nextState, variables: applyEventImpacts(settled.nextState.variables, events) }
    : settled.nextState

  // 已结算事实：角色、人群、理论都只能引用这里面的数字，不许自己算。
  const facts = [
    `本轮方案：${planNarrative(input.plan)}。`,
    `结果：买我 ${(settled.metrics.meShare * 100).toFixed(1)}%，买竞品 ${(settled.metrics.rivalShare * 100).toFixed(1)}%，都不买 ${(settled.metrics.exitShare * 100).toFixed(1)}%。`,
    `销量 ${settled.metrics.units}，收入 ${Math.round(settled.metrics.revenue)}，利润 ${Math.round(settled.metrics.profit)}。`,
    `认知度 ${settled.diagnosis.awareness.toFixed(2)}，渠道覆盖 ${(settled.diagnosis.channelCoverage * 100).toFixed(0)}%，主张契合 ${settled.diagnosis.claimFit.toFixed(2)}。`,
    segments.length ? `分群流向：${segments.map((s) => `${s.label} ${s.size} 人中买我 ${s.me}、竞品 ${s.rival}、都不买 ${s.exit}`).join('；')}` : '',
    settled.reasons.length
      ? `流失归因：${settled.reasons.map((r) => `${r.label} ${r.count} 人（${(r.share * 100).toFixed(0)}%）`).join('；')}`
      : '本轮无人流失。',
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

  // 5 人群发声：抽样成员说话。
  // 关键区别：这里要把他「为什么没买」的归因一起交给模型。
  // 否则模型只会泛泛地说「太贵了」，而结算说的是「渠道买不到」——
  // 学生照着诊断去改渠道，结果模型的话还在讲价格，教学就乱了。
  let voices: CrowdVoice[] = []
  if (input.crowdAgent && input.crowd.length) {
    const sample = sampleMembers(input.crowd, input.sampling, String(input.seed), nextState.round)
    if (sample.length) {
      const byId = new Map(settled.choices.map((choice) => [choice.memberId, choice]))
      // 把选择与归因拼进成员描述，让发声者有据可依
      const annotated = sample.map((member) => {
        const choice = byId.get(member.id)
        if (!choice) return member
        const outcome =
          choice.choice === 'me'
            ? '他买了你的产品'
            : `他没有买你的产品，原因是「${choice.reason ? LOSS_LABELS[choice.reason] : '未知'}」`
        return { ...member, label: `${member.label}（${outcome}）` }
      })

      try {
        const result = await generateCrowdVoices(
          input.crowdAgent,
          {
            members: annotated,
            world: input.worldNarrative,
            decision: planNarrative(input.plan),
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
          decision: planNarrative(input.plan),
          outcome: facts,
          strata: segments
            .map((s) => `${s.label}：买我 ${s.me}、竞品 ${s.rival}、都不买 ${s.exit}（共 ${s.size} 人）`)
            .join('；'),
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
    plan: input.plan,
    metrics: settled.metrics,
    diagnosis: settled.diagnosis,
    segments,
    reasons: settled.reasons,
    choices: settled.choices.map((row) => ({ memberId: row.memberId, choice: row.choice })),
    events,
    roleTurns,
    voices,
    theory,
    takeaway,
    crowdValidity,
    calls,
    warnings,
  }
}
