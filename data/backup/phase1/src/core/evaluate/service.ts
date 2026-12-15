// ---------------------------------------------------------------------------
// 复盘装配：一次算清，落库复用
//
// 打开复盘页时要做的推导不少（网格最优、逐轮重放、分层统计），
// 但真正贵的是点评那一次模型调用。因此这里把整份产物存进 sessions.review，
// 默认读缓存，只有明确点「重新生成」才重算。
// ---------------------------------------------------------------------------

import { eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { logAgentCalls } from '../audit/service'
import { createSessionAgentLoader, type AgentVersionMap } from '../runtime/session-agents'
import type { WorldState } from '../types'
import { computeOptimum } from './optimum'
import { buildCapabilityProfile, type CapabilityProfile } from './profile'
import { buildFacts, fallbackReview, generateReview, type ReviewResult } from './review'
import { loadSessionBundle } from '../experiment/session-service'

export interface SessionReview {
  generatedAt: string
  profile: CapabilityProfile
  review: ReviewResult
  /** llm = 模型点评；fallback = 纯计算兜底 */
  source: 'llm' | 'fallback'
  /** 交给模型的事实包，一并留存，便于教师核对点评有没有编造 */
  facts: string
}

export interface ReviewContext {
  sessionId: string
  modeName: string
  studentName: string
  problem: string | null
  rounds: number
  totalRounds: number
  review: SessionReview | null
}

/** 只做纯计算部分（不调模型），用于「实验还没结束时预览」与单测 */
export function computeProfileOnly(bundle: Awaited<ReturnType<typeof loadSessionBundle>>): CapabilityProfile | null {
  const state = (bundle.session.world_state ?? { round: 0, variables: {}, history: [] }) as WorldState
  if (!state.history.length) return null
  const market = {
    basePrice: bundle.scenario.basePrice,
    baseDemand: bundle.scenario.baseDemand,
    unitCost: bundle.scenario.unitCost,
    budget: bundle.scenario.budget,
  }
  const optimum = computeOptimum(market, bundle.crowd)
  return buildCapabilityProfile({
    history: state.history,
    market,
    crowd: bundle.crowd,
    seed: bundle.session.seed,
    strataLabels: bundle.strataLabels,
    optimum,
  })
}

export async function loadReviewContext(sessionId: string): Promise<ReviewContext | null> {
  let bundle
  try {
    bundle = await loadSessionBundle(sessionId)
  } catch {
    return null
  }
  const state = (bundle.session.world_state ?? { round: 0, variables: {}, history: [] }) as WorldState
  return {
    sessionId,
    modeName: bundle.mode.name,
    studentName: bundle.session.student_name ?? bundle.session.student_id,
    problem: bundle.session.problem ?? null,
    rounds: state.history.length,
    totalRounds: bundle.world?.rounds ?? 4,
    review: (bundle.session.review ?? null) as SessionReview | null,
  }
}

export async function buildReview(sessionId: string, options: { regenerate?: boolean } = {}): Promise<SessionReview> {
  const bundle = await loadSessionBundle(sessionId)
  const existing = (bundle.session.review ?? null) as SessionReview | null
  if (existing && !options.regenerate) return existing

  const profile = computeProfileOnly(bundle)
  if (!profile) throw new Error('还没有完成任何一轮决策，无法生成复盘。')

  const state = (bundle.session.world_state ?? { round: 0, variables: {}, history: [] }) as WorldState
  const facts = buildFacts(profile, {
    studentName: bundle.session.student_name ?? bundle.session.student_id,
    rounds: state.history.length,
  })

  let review: ReviewResult
  let source: 'llm' | 'fallback' = 'fallback'
  try {
    const config = await loadCapabilityConfig('llm')
    const usable = (config.endpoints ?? []).some((endpoint) => endpoint.enabled !== false)
    if (!usable) {
      review = fallbackReview(profile)
    } else {
      const agent = await createSessionAgentLoader(
        sessionId,
        ((bundle.session.agent_versions ?? null) as AgentVersionMap | null),
      )('review_coach')
      const invoke = (messages: Parameters<typeof invokeLlm>[0], params: { temperature?: number; maxTokens?: number }) =>
        invokeLlm(messages, { config, temperature: params.temperature ?? 0.4, maxTokens: params.maxTokens ?? 1200 })
      const result = await generateReview(agent, profile, facts, invoke)
      await logAgentCalls(agent, result.calls, result.degraded ? 'degraded' : 'ok', { sessionId })
      if (result.degraded) {
        review = fallbackReview(profile)
      } else {
        review = {
          headline: result.headline,
          wins: result.wins,
          gaps: result.gaps,
          nextStep: result.nextStep,
          theory: result.theory,
        }
        source = 'llm'
      }
    }
  } catch {
    // 模型不可用不该让学生看不到复盘：纯计算部分已经能给出完整结论
    review = fallbackReview(profile)
  }

  const payload: SessionReview = {
    generatedAt: new Date().toISOString(),
    profile,
    review,
    source,
    facts,
  }

  const db = await getDb()
  await db.update(schema.sessions).set({ review: payload, updated_at: new Date() }).where(eq(schema.sessions.id, sessionId))
  return payload
}
