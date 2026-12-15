// ---------------------------------------------------------------------------
// 证据质证课 · 判分与会话
//
// 判分是这一课最不能出错的部分，所以它整个写在确定性代码里：
//
//   命中      指认了有缺陷的句子，且类型也对      +2
//   半命中    指认了有缺陷的句子，但类型说错      +1
//   误判      指认了站得住的句子                  -1
//   撤回      交叉质证时学生主动撤回              不计分
//   漏报      有缺陷却始终没被指认                0（结算时逐条列出）
//
// 模型在这个流程里只做两件事：为每一句辩护（它看不到缺陷标注）、
// 结算之后把判分表翻译成下一步动作。它不参与任何一分。
//
// 「辩护智能体看不到缺陷标注」是这一课的地基：
// 一旦模型知道答案，它的态度就会泄露——学生只要看它心虚与否就能作弊，
// 「坚持还是撤回」这个真判断就变成了读模型的表情。
// ---------------------------------------------------------------------------

import { asc, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { scopeColumns, type SessionScope } from '../sessions/scope'
import { logAgentCalls } from '../audit/service'
import { checkDailyLimit } from '../settings/service'
import { createSessionAgentLoader, pinVersionsForMode, type AgentVersionMap } from '../runtime/session-agents'
import { resolveLessonForClass } from '../course/service'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import type { ChatMessage, Stage } from '../types'
import {
  CHALLENGE_KINDS, EVIDENCE_TRIAL_MODE, FLAW_LABEL, FLAWED_IDS, MAX_CHALLENGES_PER_ROUND,
  SCORE_HALF, SCORE_HIT, SCORE_MISS, TRIAL_DEFENDER_AGENT, TRIAL_REFEREE_AGENT, TRIAL_REPORT, TRIAL_ROUNDS,
  trialMaxScore, dataTableText,
  type FlawKind, type TrialSentence,
} from '../../content/evidence-trial-seed'

export const TRIAL_MODE_KEY = EVIDENCE_TRIAL_MODE.key

// ===========================================================================
// 学生看到的报告（缺陷标注被剥掉）
// ===========================================================================

export interface PublicSentence {
  id: string
  section: string
  text: string
  cites: string[]
  /** 证据口径标签：学生要据此判断这句话撑不撑得起结论 */
  sampleScopeLabel: string
}

/** 下发给学生的报告：不带 flaw / whyFlawed / needToFix / whatItSupports */
export function publicReport(): PublicSentence[] {
  const scopeLabel: Record<string, string> = { case: '个案', stratum: '分层', market: '全市场' }
  return TRIAL_REPORT.map((sentence) => ({
    id: sentence.id,
    section: sentence.section,
    text: sentence.text,
    cites: sentence.cites,
    sampleScopeLabel: scopeLabel[sentence.sampleScope] ?? sentence.sampleScope,
  }))
}

function sentenceOf(id: string): TrialSentence | null {
  return TRIAL_REPORT.find((sentence) => sentence.id === id) ?? null
}

// ===========================================================================
// 判分（纯函数，不碰库、不调模型）
// ===========================================================================

export type VerdictKind = 'hit' | 'half' | 'miss' | 'withdrawn'

export const VERDICT_LABEL: Record<VerdictKind, string> = {
  hit: '命中',
  half: '半命中',
  miss: '误判',
  withdrawn: '已撤回',
}

export interface Challenge {
  id: string
  round: number
  sentenceId: string
  kind: FlawKind
  reason: string
  /** 辩护智能体的反驳（模型写） */
  rebuttal?: string
  /** 辩护智能体留下的问题 */
  question?: string
  /** 辩护调用失败时的说明 */
  degraded?: boolean
  /** 交叉质证阶段学生的决定 */
  withdrawn?: boolean
  /** 判定结果（结算时才算） */
  verdict?: VerdictKind
  /** 判定说明（结算时才算） */
  verdictNote?: string
}

export interface TrialScore {
  /** 逐条判定 */
  items: {
    challengeId: string
    round: number
    sentenceId: string
    sentence: string
    claimed: FlawKind
    actual: FlawKind
    verdict: VerdictKind
    score: number
    note: string
  }[]
  total: number
  max: number
  hits: number
  halves: number
  misses: number
  withdrawn: number
  /** 漏报：有缺陷却没被有效指认（撤回的不算指认） */
  missed: { sentenceId: string; sentence: string; flaw: FlawKind; whyFlawed: string; needToFix: string }[]
  /** 被误判的句子（站得住却被指认） */
  wrong: { sentenceId: string; sentence: string; whatItSupports: string }[]
}

/**
 * 判分。
 *
 * 撤回的指认按「不计分」处理，而不是按原类型计分：
 * 误判的撤回不该扣分（那是修正），命中的撤回不该得分（那是放弃）。
 * 这一条让「坚持还是撤回」真的成为一次判断——学生要权衡的是
 * 「我的理由扛不扛得住反驳」，而不是「撤回总没错」。
 */
export function scoreChallenges(challenges: Challenge[]): TrialScore {
  const items: TrialScore['items'] = []
  const effective = new Set<string>()

  for (const challenge of challenges) {
    const sentence = sentenceOf(challenge.sentenceId)
    if (!sentence) continue
    const actual = sentence.flaw

    let verdict: VerdictKind
    let score: number
    let note: string
    if (challenge.withdrawn) {
      verdict = 'withdrawn'
      score = 0
      note = actual === 'none'
        ? '这条指认已在交叉质证时撤回，未计分。'
        : '这条指认已在交叉质证时撤回——这句话确实有问题，但你放弃了。'
    } else if (actual === 'none') {
      verdict = 'miss'
      score = SCORE_MISS
      note = `这句话站得住：${sentence.whatItSupports ?? '结论没有超出数据本身。'}`
    } else if (actual === challenge.kind) {
      verdict = 'hit'
      score = SCORE_HIT
      effective.add(sentence.id)
      note = `命中：${sentence.whyFlawed ?? ''}`
    } else {
      verdict = 'half'
      score = SCORE_HALF
      effective.add(sentence.id)
      note = `这句话确实有问题，但类型是「${FLAW_LABEL[actual]}」而不是「${FLAW_LABEL[challenge.kind]}」。${sentence.whyFlawed ?? ''}`
    }

    items.push({
      challengeId: challenge.id,
      round: challenge.round,
      sentenceId: sentence.id,
      sentence: sentence.text,
      claimed: challenge.kind,
      actual,
      verdict,
      score,
      note,
    })
  }

  const missed = FLAWED_IDS
    .filter((id) => !effective.has(id))
    .map((id) => sentenceOf(id)!)
    .filter(Boolean)
    .map((sentence) => ({
      sentenceId: sentence.id,
      sentence: sentence.text,
      flaw: sentence.flaw,
      whyFlawed: sentence.whyFlawed ?? '',
      needToFix: sentence.needToFix ?? '',
    }))

  const wrongIds = new Set(items.filter((item) => item.verdict === 'miss').map((item) => item.sentenceId))
  const wrong = [...wrongIds].map((id) => sentenceOf(id)!).filter(Boolean).map((sentence) => ({
    sentenceId: sentence.id,
    sentence: sentence.text,
    whatItSupports: sentence.whatItSupports ?? '',
  }))

  const total = items.reduce((acc, item) => acc + item.score, 0)
  return {
    items,
    total,
    max: trialMaxScore(),
    hits: items.filter((item) => item.verdict === 'hit').length,
    halves: items.filter((item) => item.verdict === 'half').length,
    misses: items.filter((item) => item.verdict === 'miss').length,
    withdrawn: items.filter((item) => item.verdict === 'withdrawn').length,
    missed,
    wrong,
  }
}

// ===========================================================================
// 会话
// ===========================================================================

export interface TrialBundle {
  session: typeof schema.sessions.$inferSelect
  mode: typeof schema.modes.$inferSelect
  stages: Stage[]
  stage: Stage | null
  stageIndex: number
  report: PublicSentence[]
  dataTable: string
  challenges: Challenge[]
  round: number
  totalRounds: number
  score: TrialScore | null
  referee: RefereeSummary | null
}

export interface RefereeSummary {
  headline: string
  pattern: string
  nextStep: string
}

export async function createTrial(input: {
  studentId: string
  studentName?: string
  scope?: SessionScope
  topicId?: string | null
}): Promise<string> {
  const db = await getDb()
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.key, TRIAL_MODE_KEY)).limit(1)
  if (!mode) throw new Error('找不到「证据质证课」模式，请先执行一次种子导入或到管理端装配。')
  await checkDailyLimit(input.studentId, input.scope?.tenantId ?? undefined)

  const topicId =
    input.topicId ??
    (input.scope?.classId && input.scope?.tenantId
      ? await resolveLessonForClass({
          tenantId: input.scope.tenantId,
          classId: input.scope.classId,
          modeKey: mode.key,
        }).catch(() => null)
      : null)

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  const id = newId()
  const agentVersions = await pinVersionsForMode(stages, [])
  await db.insert(schema.sessions).values({
    id,
    ...scopeColumns(input.scope),
    mode_id: mode.id,
    topic_id: topicId,
    student_id: input.studentId,
    student_name: input.studentName ?? null,
    problem: '证据质证：把一份看起来很顺的报告拆开',
    scenario: { kind: 'evidence_trial', challenges: [], round: 1 },
    agent_versions: agentVersions,
    current_stage: 0,
    status: 'active',
  })

  await db.insert(schema.messages).values({
    id: newId(),
    session_id: id,
    stage_key: stages[0]?.key ?? 'read',
    role: 'system',
    speaker: 'platform',
    content: `质证开始：报告共 ${TRIAL_REPORT.length} 句，其中只有一部分有问题。你有 ${TRIAL_ROUNDS} 回合、每回合最多 ${MAX_CHALLENGES_PER_ROUND} 条指认机会。乱指会被扣分。`,
    kind: 'event',
    payload: { rounds: TRIAL_ROUNDS, perRound: MAX_CHALLENGES_PER_ROUND, flawed: FLAWED_IDS.length },
  })

  return id
}

export async function loadTrial(sessionId: string): Promise<TrialBundle> {
  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
  if (!session) throw new Error('会话不存在')
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.id, session.mode_id)).limit(1)
  if (!mode) throw new Error('会话关联的教学模式已被删除')

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  const stageIndex = Math.min(session.current_stage, Math.max(0, stages.length - 1))
  const scenario = (session.scenario ?? {}) as { challenges?: Challenge[]; round?: number }
  const challenges = Array.isArray(scenario.challenges) ? scenario.challenges : []
  const stored = (session.review ?? null) as { score?: TrialScore; referee?: RefereeSummary | null } | null

  return {
    session,
    mode,
    stages,
    stage: stages[stageIndex] ?? null,
    stageIndex,
    report: publicReport(),
    dataTable: dataTableText(),
    challenges,
    round: scenario.round ?? 1,
    totalRounds: TRIAL_ROUNDS,
    score: stored?.score ?? null,
    referee: stored?.referee ?? null,
  }
}

async function saveScenario(sessionId: string, challenges: Challenge[], round: number, stageIndex?: number) {
  const db = await getDb()
  await db.transaction(async (tx) => {
    await tx
      .update(schema.sessions)
      .set({
        scenario: { kind: 'evidence_trial', challenges, round },
        ...(stageIndex === undefined ? {} : { current_stage: stageIndex }),
        updated_at: new Date(),
      })
      .where(eq(schema.sessions.id, sessionId))
  })
}

export interface SubmitChallengeResult {
  ok: boolean
  error?: string
  challenges?: Challenge[]
  round?: number
  roundClosed?: boolean
  warnings?: string[]
}

/**
 * 提交一轮指认。
 *
 * 每一轮里学生最多指认 MAX_CHALLENGES_PER_ROUND 条；每提交一条，
 * 辩护智能体立刻反驳一次——学生必须看到反驳才决定坚持还是撤回。
 *
 * 同一句只能被指认一次（重复指认不额外计分，模型也不必再辩护一遍）。
 */
export async function submitChallenges(
  sessionId: string,
  items: { sentenceId: string; kind: FlawKind; reason: string }[],
): Promise<SubmitChallengeResult> {
  const bundle = await loadTrial(sessionId)
  if (bundle.session.status !== 'active') return { ok: false, error: '这次质证已经结束。' }
  if (bundle.round > bundle.totalRounds) return { ok: false, error: '回合已用尽，请进入交叉质证。' }
  if (!items.length) return { ok: false, error: '这一轮没有指认任何句子。' }
  if (items.length > MAX_CHALLENGES_PER_ROUND) {
    return { ok: false, error: `每回合最多指认 ${MAX_CHALLENGES_PER_ROUND} 条。` }
  }

  const warnings: string[] = []
  const seen = new Set(bundle.challenges.map((item) => item.sentenceId))
  const fresh: { sentenceId: string; kind: FlawKind; reason: string }[] = []
  for (const item of items) {
    const sentence = sentenceOf(item.sentenceId)
    if (!sentence) return { ok: false, error: `找不到句子 ${item.sentenceId}` }
    if (!CHALLENGE_KINDS.includes(item.kind)) return { ok: false, error: '请选择缺陷类型。' }
    if (!item.reason.trim()) return { ok: false, error: `指认 ${item.sentenceId} 时必须写理由。` }
    if (seen.has(item.sentenceId)) return { ok: false, error: `${item.sentenceId} 已经指认过了。` }
    seen.add(item.sentenceId)
    fresh.push({ sentenceId: item.sentenceId, kind: item.kind, reason: item.reason.trim() })
  }

  const llmConfig = await loadCapabilityConfig('llm')
  const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
    invokeLlm(messages, { config: llmConfig, temperature: params.temperature, maxTokens: params.maxTokens })
  const loadAgent = createSessionAgentLoader(sessionId, (bundle.session.agent_versions ?? null) as AgentVersionMap | null)

  const defended = await Promise.all(
    fresh.map(async (item) => {
      const sentence = sentenceOf(item.sentenceId)!
      const challenge: Challenge = {
        id: newId(),
        round: bundle.round,
        sentenceId: item.sentenceId,
        kind: item.kind,
        reason: item.reason,
      }
      try {
        // 辩护智能体只拿到：数据表、这句话、学生的理由。
        // 缺陷标注（sentence.flaw）**不传**——它必须像一个真的作者那样辩护。
        const agent = await loadAgent(TRIAL_DEFENDER_AGENT.key)
        const { data, calls } = await runAgent<{ rebuttal?: string; question?: string }>(
          agent,
          {
            dataTable: dataTableText(),
            sentenceId: sentence.id,
            sentence: sentence.text,
            flawLabel: FLAW_LABEL[item.kind],
            challenge: item.reason,
          },
          invoke,
        )
        await logAgentCalls(agent, calls, 'ok', { sessionId })
        challenge.rebuttal = typeof data?.rebuttal === 'string' ? data.rebuttal.trim() : ''
        challenge.question = typeof data?.question === 'string' ? data.question.trim() : ''
        if (!challenge.rebuttal) challenge.degraded = true
      } catch (error) {
        challenge.degraded = true
        warnings.push(error instanceof Error ? error.message : '辩护调用失败')
      }
      return challenge
    }),
  )

  const next = [...bundle.challenges, ...defended]
  const roundClosed = true
  await saveScenario(sessionId, next, bundle.round + 1)

  const db = await getDb()
  for (const challenge of defended) {
    await db.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: 'challenge',
      role: 'student',
      speaker: bundle.session.student_name ?? '学生',
      content: `指认 ${challenge.sentenceId}（${FLAW_LABEL[challenge.kind]}）：${challenge.reason}`,
      kind: 'chat',
      payload: { challengeId: challenge.id, sentenceId: challenge.sentenceId, kind: challenge.kind },
    })
    await db.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: 'challenge',
      role: 'agent',
      speaker: TRIAL_DEFENDER_AGENT.key,
      content: challenge.rebuttal || '（作者这一次没有给出辩护。）',
      kind: challenge.degraded ? 'event' : 'chat',
      payload: { challengeId: challenge.id, question: challenge.question ?? '' },
    })
  }

  return { ok: true, challenges: next, round: bundle.round + 1, roundClosed, warnings: [...new Set(warnings)] }
}

/** 交叉质证：逐条决定坚持还是撤回。撤回不可逆。 */
export async function decideChallenges(
  sessionId: string,
  decisions: { challengeId: string; withdraw: boolean }[],
): Promise<{ ok: boolean; error?: string; challenges?: Challenge[] }> {
  const bundle = await loadTrial(sessionId)
  if (bundle.session.status !== 'active') return { ok: false, error: '这次质证已经结束。' }
  if (!bundle.challenges.length) return { ok: false, error: '还没有任何指认可以决定。' }

  const byId = new Map(decisions.map((item) => [item.challengeId, item.withdraw]))
  const next = bundle.challenges.map((challenge) => {
    const withdraw = byId.get(challenge.id)
    if (withdraw === undefined) return challenge
    return { ...challenge, withdrawn: withdraw }
  })
  // 结算前的阶段推进：进入判分幕
  await saveScenario(sessionId, next, bundle.round, Math.min(bundle.stages.length - 1, Math.max(bundle.stageIndex, 3)))
  return { ok: true, challenges: next }
}

/**
 * 结算：判分 + 裁判点评。
 *
 * 判分是纯函数（scoreChallenges），裁判只负责把判分表翻译成下一步动作。
 * 模型不可用时退回结构化结论——判分表照常成立，点评退化为一句固定的提示。
 */
export async function settleTrial(sessionId: string): Promise<{ ok: boolean; error?: string; score?: TrialScore; referee?: RefereeSummary | null }> {
  const bundle = await loadTrial(sessionId)
  if (!bundle.challenges.length) return { ok: false, error: '还没有任何指认，无法判分。' }

  const score = scoreChallenges(bundle.challenges)

  const scoreTable = score.items
    .map((item) => `${item.round} 回合｜${item.sentenceId}｜判为「${FLAW_LABEL[item.claimed]}」｜${VERDICT_LABEL[item.verdict]}｜${item.score} 分`)
    .join('\n')
  const missed = score.missed.length
    ? score.missed.map((item) => `${item.sentenceId}「${FLAW_LABEL[item.flaw]}」：${item.whyFlawed}`).join('\n')
    : '（没有漏报。）'
  const wrong = score.wrong.length
    ? score.wrong.map((item) => `${item.sentenceId}：${item.whatItSupports}`).join('\n')
    : '（没有误判。）'

  let referee: RefereeSummary | null = null
  try {
    const llmConfig = await loadCapabilityConfig('llm')
    const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
      invokeLlm(messages, { config: llmConfig, temperature: params.temperature, maxTokens: params.maxTokens })
    const loadAgent = createSessionAgentLoader(sessionId, (bundle.session.agent_versions ?? null) as AgentVersionMap | null)
    const agent = await loadAgent(TRIAL_REFEREE_AGENT.key)
    const { data, calls } = await runAgent<Record<string, unknown>>(agent, { scoreTable, missed, wrong }, invoke)
    await logAgentCalls(agent, calls, 'ok', { sessionId })
    const headline = typeof data?.headline === 'string' ? data.headline.trim() : ''
    const pattern = typeof data?.pattern === 'string' ? data.pattern.trim() : ''
    const nextStep = typeof data?.nextStep === 'string' ? data.nextStep.trim() : ''
    if (headline && pattern && nextStep) referee = { headline, pattern, nextStep }
  } catch {
    // 裁判不可用不是失败：判分表本身已经是完整的结论。
    referee = null
  }

  if (!referee) {
    referee = {
      headline: `命中 ${score.hits} 条、半命中 ${score.halves} 条、误判 ${score.misses} 条、漏报 ${score.missed.length} 条。`,
      pattern: score.misses > 0
        ? '你有指认站得住的句子——那说明你是在按「看起来可疑」指认，而不是按数据表核对。'
        : score.missed.length > 0
          ? '你没有误判，但漏报了几条——先确认哪一句话依据的数据口径撑不起它的结论。'
          : '全部命中且无误判：你是按数据表核对的，不是按语气判断的。',
      nextStep: score.missed[0]
        ? `回头看 ${score.missed[0].sentenceId}：${score.missed[0].needToFix}`
        : '把这份报告换成没有数字的版本，看你这套顺序的哪一步会失效。',
    }
  }

  const db = await getDb()
  const finalStage = Math.max(0, bundle.stages.length - 1)
  await db.transaction(async (tx) => {
    await tx
      .update(schema.sessions)
      .set({
        review: { score, referee, generatedAt: new Date().toISOString() },
        current_stage: finalStage,
        status: 'completed',
        updated_at: new Date(),
      })
      .where(eq(schema.sessions.id, sessionId))

    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: 'verdict',
      role: 'agent',
      speaker: TRIAL_REFEREE_AGENT.key,
      content: referee!.headline,
      kind: 'profile',
      payload: { score, referee },
    })
  })

  return { ok: true, score, referee }
}

/** 读消息（页面刷新后重建对话流） */
export async function listTrialMessages(sessionId: string) {
  const db = await getDb()
  return db.select().from(schema.messages).where(eq(schema.messages.session_id, sessionId)).orderBy(asc(schema.messages.created_at))
}
