// ---------------------------------------------------------------------------
// 教练问答：让学生把自己的判断写下来，由教练指出他读对了没有
//
// 为什么需要这一层：
//   结算给出归因、理论给出解释、角色给出立场——这三样都是平台在说。
//   但「学生到底读懂了没有」这件事，平台一直没有验证过。
//   案例一的第三幕（归因诊断）和案例二的第三幕（样本效度）就是为这件事存在的：
//   学生必须先写下自己的判断，教练才能指出他把哪个归因读成了哪个。
//
// 这一层的三个硬约束：
//
// 1. 教练不能新增数字。
//    它的输入是结算事实（归因人数、偏离值），它只能引用。提示词里钉死，
//    契约里也只允许输出 verdict / limit / question 这类判断，不允许输出数值。
//
// 2. 教练不给答案，只追问。
//    不说「你应该降价」，说「价格类流失占 38%，你打算怎么处理这一部分」。
//    给了答案，这一幕就退化成填空题。
//
// 3. 学生的原文要落库。
//    复盘时要能对照「他当时怎么想的」和「教练当时怎么说的」——
//    不落库的话，学生只记得结论，不记得自己错过在哪。
// ---------------------------------------------------------------------------

import { and, asc, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { runAgent } from '../runtime/agent-runner'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { logAgentCalls } from '../audit/service'
import { createSessionAgentLoader, type AgentVersionMap } from '../runtime/session-agents'
import type { ChatMessage, InvokeResult, ResolvedAgent, Stage, WorldState } from '../types'
import type { SessionScenario } from './scenario'
import { buildFactsForCoach, type CoachFacts } from './coach-facts'

export interface CoachTurn {
  id: string
  agentKey: string
  /** 学生写的判断原文 */
  studentText: string
  /** 读对了 / 读偏了 / 读反了；或效度课的 可以外推 / 需要限定条件 / 不能外推 */
  verdict: string
  /** 教练指出的混淆点或适用边界 */
  correction: string
  /** 教练的追问 */
  question: string
  createdAt: string
  /** 降级产物：模型没按契约返回时的兜底，界面上要标出来 */
  degraded: boolean
}

export interface CoachResult {
  ok: boolean
  error?: string
  turn?: CoachTurn
}

/**
 * 找出本阶段该由哪个教练说话。
 *
 * 只认 kind = teaching 的智能体，且排除 theory_tutor——
 * 理论解释者是「事后送理论」的，它不该来评判学生的诊断，
 * 两种角色混在一起，学生会分不清哪句是理论、哪句是对他的评价。
 */
export async function resolveCoachAgentKey(
  stage: Stage | null,
  loadAgent: (key: string) => Promise<ResolvedAgent>,
): Promise<string | null> {
  for (const key of stage?.agents ?? []) {
    if (!key || key === 'theory_tutor') continue
    try {
      const agent = await loadAgent(key)
      if (agent.kind === 'teaching') return key
    } catch {
      // 加载不了就试下一个
    }
  }
  return null
}

/**
 * 学生提交一段自己的判断，教练给出回应。
 *
 * 事实包由 coach-facts 构造：它只挑本阶段该看的事实，不把整个 world_state 倒进去。
 * 倒进去的话，教练会在无关的数字上发挥，学生看完不知道重点在哪。
 */
export async function askCoach(input: {
  sessionId: string
  studentText: string
}): Promise<CoachResult> {
  const text = input.studentText.trim()
  if (!text) return { ok: false, error: '请先写下你的判断。' }
  if (text.length > 2000) return { ok: false, error: '判断写得太长了，请控制在 2000 字以内。' }

  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, input.sessionId)).limit(1)
  if (!session) return { ok: false, error: '会话不存在。' }
  if (session.status !== 'active') return { ok: false, error: '会话已结束。' }

  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.id, session.mode_id)).limit(1)
  if (!mode) return { ok: false, error: '会话关联的教学模式已被删除。' }

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  const stage = stages[session.current_stage] ?? null
  if (!stage) return { ok: false, error: '当前阶段不存在。' }

  const agentVersions = (session.agent_versions ?? null) as AgentVersionMap | null
  const sessionAgent = createSessionAgentLoader(input.sessionId, agentVersions)
  const coachKey = await resolveCoachAgentKey(stage, sessionAgent)
  if (!coachKey) return { ok: false, error: '这个阶段没有配置教练智能体。' }

  const agent = await sessionAgent(coachKey).catch(() => null)
  if (!agent) return { ok: false, error: '教练智能体不可用。' }

  const state = (session.world_state ?? { round: 0, variables: {}, history: [] }) as WorldState
  const scenario = (session.scenario ?? {}) as Partial<SessionScenario>
  const facts = await buildFactsForCoach({
    sessionId: input.sessionId,
    stage,
    stages,
    state,
    scenario,
    modeName: mode.name,
  })

  const llmConfig = await loadCapabilityConfig('llm')
  const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
    invokeLlm(messages, { config: llmConfig, temperature: params.temperature, maxTokens: params.maxTokens ?? 800 })

  let verdict = ''
  let correction = ''
  let question = ''
  let degraded = false
  let calls: Awaited<ReturnType<typeof runAgent>>['calls'] = []

  try {
    const result = await runAgent<Record<string, unknown>>(agent, facts.toVariables(text), invoke)
    calls = result.calls
    const data = result.data ?? {}
    verdict = typeof data.verdict === 'string' ? data.verdict.trim() : ''
    correction = typeof (data.correction ?? data.limit) === 'string' ? String(data.correction ?? data.limit).trim() : ''
    question = typeof data.question === 'string' ? data.question.trim() : ''
    if (!verdict || !question) degraded = true
  } catch (error) {
    // 教练调不通不该让学生白写一遍：给一个诚实的兜底，而不是报错
    degraded = true
    correction = error instanceof Error ? error.message : '教练暂时不可用'
  }

  if (degraded && !question) {
    // 兜底追问也要有教学价值：把球踢回给学生，让他自己找证据
    verdict = verdict || '无法判定'
    correction = correction || '教练没能读懂你的判断。'
    question = '回到结算结果：把你认为最关键的那个数字找出来，再对照你的判断说一次。'
  }

  const id = newId()
  await db.insert(schema.messages).values({
    id,
    session_id: input.sessionId,
    stage_key: stage.key,
    role: 'agent',
    speaker: coachKey,
    content: `${verdict}。${correction}\n追问：${question}`,
    kind: 'coach',
    payload: { studentText: text, verdict, correction, question, degraded },
  })

  await logAgentCalls(agent, calls, degraded ? 'degraded' : 'ok', { sessionId: input.sessionId })

  return {
    ok: true,
    turn: {
      id,
      agentKey: coachKey,
      studentText: text,
      verdict,
      correction,
      question,
      createdAt: new Date().toISOString(),
      degraded,
    },
  }
}

/** 读一个会话的全部教练问答，按时间顺序 */
export async function listCoachTurns(sessionId: string): Promise<CoachTurn[]> {  const db = await getDb()
  const rows = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.session_id, sessionId), eq(schema.messages.kind, 'coach')))
    .orderBy(asc(schema.messages.created_at))

  return rows.map((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>
    return {
      id: row.id,
      agentKey: row.speaker ?? '',
      studentText: typeof payload.studentText === 'string' ? payload.studentText : '',
      verdict: typeof payload.verdict === 'string' ? payload.verdict : '',
      correction: typeof payload.correction === 'string' ? payload.correction : '',
      question: typeof payload.question === 'string' ? payload.question : '',
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : '',
      degraded: payload.degraded === true,
    }
  })
}

export type { CoachFacts }
