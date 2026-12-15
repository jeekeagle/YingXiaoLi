// ---------------------------------------------------------------------------
// 复盘点评：模型只解释已经算出来的事实
//
// 输入是一份「事实包」——四轮决策、每轮的实际与最优、分层转化、能力分数。
// 模型不能新增数字，也不能改写数字；契约里每个论断都必须带 evidence 指向事实包里的某一项。
// 这样做是因为复盘是学生最当真的地方：一句编造的"你主要输在渠道"会让他带着错误归因离开。
// ---------------------------------------------------------------------------

import type { CallMeta, JsonSchema, ResolvedAgent } from '../types'
import { runAgent } from '../runtime/agent-runner'
import type { InvokeResult } from '../types'
import type { CapabilityProfile } from './profile'

export interface ReviewFinding {
  point: string
  evidence: string
}

export interface ReviewResult {
  headline: string
  wins: ReviewFinding[]
  gaps: ReviewFinding[]
  nextStep: string
  theory: { name: string; why: string }
}

export interface ReviewOutput extends ReviewResult {
  calls: CallMeta[]
  degraded: boolean
}

export const reviewContract: JsonSchema = {
  type: 'object',
  required: ['headline', 'wins', 'gaps', 'nextStep', 'theory'],
  properties: {
    headline: { type: 'string', minLength: 4, maxLength: 60 },
    wins: {
      type: 'array',
      minItems: 1,
      maxItems: 3,
      items: {
        type: 'object',
        required: ['point', 'evidence'],
        properties: {
          point: { type: 'string', minLength: 4 },
          evidence: { type: 'string', minLength: 2 },
        },
      },
    },
    gaps: {
      type: 'array',
      minItems: 1,
      maxItems: 3,
      items: {
        type: 'object',
        required: ['point', 'evidence'],
        properties: {
          point: { type: 'string', minLength: 4 },
          evidence: { type: 'string', minLength: 2 },
        },
      },
    },
    nextStep: { type: 'string', minLength: 6 },
    theory: {
      type: 'object',
      required: ['name', 'why'],
      properties: {
        name: { type: 'string', minLength: 2 },
        why: { type: 'string', minLength: 4 },
      },
    },
  },
}

/** 把画像压成一段可读的事实文本；模型看到的全部信息都在这里 */
export function buildFacts(profile: CapabilityProfile, extra: { studentName?: string; rounds: number }): string {
  const lines: string[] = []
  lines.push(`学生：${extra.studentName ?? '同学'}｜共 ${extra.rounds} 轮决策`)
  lines.push(
    `累计利润 ${Math.round(profile.totals.profit)} 元，收入 ${Math.round(profile.totals.revenue)} 元，销量 ${profile.totals.units} 件，投放合计 ${Math.round(profile.totals.spend)} 元。`,
  )
  lines.push(
    `理论最优：每轮最优利润 ${Math.round(profile.optimum.unitProfit)} 元（价格 ${profile.optimum.price} 元、投放 ${profile.optimum.campaignSpend} 元、服务 ${profile.optimum.serviceQuality}），${extra.rounds} 轮累计上界 ${Math.round(profile.totals.optimalProfit)} 元。`,
  )
  lines.push(`利润安全区间：${profile.band.low}–${profile.band.high} 元（利润不低于最优 92%）。`)
  lines.push('逐轮明细：')
  for (const round of profile.rounds) {
    lines.push(
      `- 第 ${round.round} 轮：定价 ${round.decision.price}、投放 ${round.decision.campaignSpend}、服务 ${round.decision.serviceQuality}；实际转化 ${(round.actualConversion * 100).toFixed(1)}%（期望 ${(round.expectedConversion * 100).toFixed(1)}%），利润 ${Math.round(round.profit)} 元，为本轮最优的 ${Math.round(round.efficiency * 100)}%` +
        (round.priceDistance > 0 ? `，距安全区间 ${round.priceDistance} 元` : '，在安全区间内') +
        `；分层转化 ${round.segments.map((segment) => `${segment.label} ${(segment.conversion * 100).toFixed(0)}%`).join('、')}。`,
    )
  }
  lines.push('能力分数（0-100，有客观基准）：')
  for (const score of profile.scores) lines.push(`- ${score.label} ${score.value}｜依据：${score.basis}`)
  lines.push('倾向画像（无好坏之分）：')
  for (const tendency of profile.tendencies) lines.push(`- ${tendency.label}：${tendency.verdict}｜${tendency.description}`)
  lines.push(`分层对照：高忠诚层转化 ${(profile.segmentContrast[0]?.conversion * 100).toFixed(0)}%，价格敏感层 ${(profile.segmentContrast[1]?.conversion * 100).toFixed(0)}%。`)
  return lines.join('\n')
}

export async function generateReview(
  agent: ResolvedAgent,
  profile: CapabilityProfile,
  facts: string,
  invoke: (messages: { role: 'system' | 'user' | 'assistant'; content: string }[], params: { temperature?: number; maxTokens?: number }) => Promise<InvokeResult>,
): Promise<ReviewOutput> {
  const { data, calls } = await runAgent(
    { ...agent, contractSchema: agent.contractSchema ?? reviewContract },
    {
      facts,
      profit: String(Math.round(profile.totals.profit)),
      optimal: String(Math.round(profile.totals.optimalProfit)),
      efficiency: String(Math.round(profile.totals.efficiency * 100)),
      scores: profile.scores.map((score) => `${score.label}=${score.value}`).join('，'),
    },
    invoke,
  )

  const raw = (data ?? {}) as Record<string, unknown>
  const findings = (value: unknown): ReviewFinding[] => {
    if (!Array.isArray(value)) return []
    return value
      .map((item) => {
        const row = item as Record<string, unknown>
        const point = typeof row.point === 'string' ? row.point.trim() : ''
        const evidence = typeof row.evidence === 'string' ? row.evidence.trim() : ''
        return point ? { point, evidence } : null
      })
      .filter((item): item is ReviewFinding => item !== null)
  }

  const theoryRow = (raw.theory ?? {}) as Record<string, unknown>
  const result: ReviewResult = {
    headline: typeof raw.headline === 'string' ? raw.headline.trim() : '',
    wins: findings(raw.wins),
    gaps: findings(raw.gaps),
    nextStep: typeof raw.nextStep === 'string' ? raw.nextStep.trim() : '',
    theory: {
      name: typeof theoryRow.name === 'string' ? theoryRow.name.trim() : '',
      why: typeof theoryRow.why === 'string' ? theoryRow.why.trim() : '',
    },
  }
  const degraded = !result.headline || !result.wins.length || !result.gaps.length
  return { ...result, calls, degraded }
}

/**
 * 无模型时的兜底点评：直接用算出来的画像拼。
 * 目的不是"假装有 AI"，而是保证系统在没有配置模型时仍然是完整的教学工具。
 */
export function fallbackReview(profile: CapabilityProfile): ReviewResult {
  const wins = profile.scores
    .filter((score) => score.value >= 70)
    .slice(0, 2)
    .map((score) => ({ point: `${score.label}表现不错（${score.value} 分）`, evidence: score.basis }))
  const gaps = profile.scores
    .filter((score) => score.value < 70)
    .sort((a, b) => a.value - b.value)
    .slice(0, 2)
    .map((score) => ({ point: `${score.label}还有空间（${score.value} 分）`, evidence: score.basis }))

  return {
    headline: profile.totals.efficiency >= 0.85 ? '已经摸到这个市场的上限' : profile.totals.efficiency >= 0.5 ? '方向对，幅度没吃满' : '还在找这个市场的价格锚点',
    wins: wins.length ? wins : [{ point: '完成了完整的多轮决策', evidence: `共 ${profile.rounds.length} 轮，累计利润 ${Math.round(profile.totals.profit)} 元` }],
    gaps: gaps.length ? gaps : [{ point: '细节还能再压一压', evidence: `利润效率 ${Math.round(profile.totals.efficiency * 100)}%，最优上界 ${Math.round(profile.totals.optimalProfit)} 元` }],
    nextStep:
      profile.totals.efficiency >= 0.85
        ? '下一轮试着先写下你的价格假设，再用结果验证它，而不是直接调数字。'
        : `先把定价拉回 ${profile.band.low}–${profile.band.high} 元的安全区间，再单独调投放看边际收益。`,
    theory: {
      name: '价格弹性与边际收益',
      why: '你的利润差距主要来自价格与最优价的偏离；价格每偏离一个百分点，需求按弹性反方向变化，两者相乘决定收入。',
    },
  }
}
