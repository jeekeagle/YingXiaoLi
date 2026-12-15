// ---------------------------------------------------------------------------
// 反事实拆解课 · 双世界结算与差值
//
// 零新引擎。同一套营销方案结算引擎被调用两次：
//
//   真实世界  scenario 按模式自带
//   改动世界  scenario 只被 patch 改掉一个数
//
// 两次调用用**同一个 seed、同一批人群、同一套决策**——
// 这三样由代码保证，学生不必怀疑差值来自别处。
//
// ── 为什么必须同 seed ──
//
// 差值是这个模式唯一的教学内容。如果两个世界用了不同种子，
// 差值里就混进了随机噪声，学生会把噪声归到自己的判断上。
// 同 seed 意味着：两次结算逐人比对时，除了那一个被改的条件，
// 每一个人的选择都受同一串伪随机数驱动。
//
// ── 差值的两种口径 ──
//
//   同决策差值  同一个决策在两个世界里的结果差 —— 这是「结构性的」
//   换决策差值  改动世界里换一个决策的结果差   —— 这是「决策性的」
//
// 学生要做的拆分就是：这条差值里，有多少是条件本身决定的（他改不了），
// 有多少是他自己本可以换个决策避免的（他改得了）。
// 分不清这两者，结构的惩罚就会被当成自己的运气。
// ---------------------------------------------------------------------------

import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { scopeColumns, type SessionScope } from '../sessions/scope'
import { checkDailyLimit } from '../settings/service'
import { pinVersionsForMode, createSessionAgentLoader, type AgentVersionMap } from '../runtime/session-agents'
import { resolveLessonForClass } from '../course/service'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { logAgentCalls } from '../audit/service'
import { settleCampaign, CLAIMS, CHANNELS } from '../settle/campaign'
import type { CampaignPlan } from '../settle/campaign'
import { DEFAULT_SCENARIO, type SessionScenario } from '../experiment/scenario'
import type { CrowdMember, Stage, WorldState } from '../types'
import { COUNTERFACTUAL_AGENTS, COUNTERFACTUAL_MODE, SHIFTS, shiftOf, type ShiftDef } from '../../content/counterfactual-seed'

export const CF_MODE_KEY = COUNTERFACTUAL_MODE.key

// ===========================================================================
// 数据结构
// ===========================================================================

export interface WorldRun {
  /** 这个世界实际用的刻度（改动的那一项会与真实世界不同） */
  scenario: SessionScenario
  accepted: boolean
  reason: string
  metrics: {
    conversionRate: number
    units: number
    revenue: number
    profit: number
    meShare: number
    rivalShare: number
    exitShare: number
  }
  segments: { key: string; label: string; size: number; rate: number }[]
}

export interface CounterfactualRun {
  round: number
  plan: CampaignPlan
  shift: ShiftDef
  /** 真实世界 */
  base: WorldRun
  /** 改动世界（同一决策） */
  shifted: WorldRun
  /** 同一决策在两个世界里的差（shifted - base） */
  structural: {
    conversionRate: number
    profit: number
    units: number
  }
  /** 改动世界里换一个决策时的结果（学生第二幕交的那一套） */
  alt: WorldRun | null
  /** 改动世界里换决策带来的差（alt - shifted） */
  decision: {
    conversionRate: number
    profit: number
    units: number
  } | null
}

export interface Attribution {
  round: number
  /** 学生写下：这条差值对应我原来判断里的哪一条 */
  judgment: string
  /** 结构性部分有多大（他写下的判断） */
  structuralNote: string
  /** 决策性部分有多大 */
  decisionNote: string
  /** 提交时间 */
  at: string
}

export interface CounterfactualBundle {
  session: typeof schema.sessions.$inferSelect
  mode: typeof schema.modes.$inferSelect
  stages: Stage[]
  stage: Stage | null
  stageIndex: number
  shift: ShiftDef | null
  runs: CounterfactualRun[]
  attributions: Attribution[]
  crowdSize: number
}

// ===========================================================================
// 双世界结算（纯函数部分：只依赖入参，不碰库）
// ===========================================================================

function runWorld(
  scenario: SessionScenario,
  plan: CampaignPlan,
  crowd: CrowdMember[],
  seed: number,
  round: number,
  strataLabels: Record<string, string>,
): WorldRun {
  // 每一轮的世界状态从零开始：这一课比的是「同一个决策在两种条件下的差别」，
  // 不是「两个世界的历史」。带着历史跑，差值里就会混进上一轮的路径依赖，
  // 学生无法确认差值来自那一个条件。
  const state: WorldState = { round: round - 1, variables: {}, history: [] }
  const outcome = settleCampaign(
    state,
    {
      basePrice: scenario.basePrice,
      baseDemand: scenario.baseDemand,
      unitCost: scenario.unitCost,
      budget: scenario.budget,
      crowd,
      seed,
      rivalPrice: scenario.rivalPrice ?? Math.round(scenario.basePrice * 0.95),
      rivalStrength: scenario.competitorStrength ?? 0.5,
    },
    plan,
  )
  return {
    scenario,
    accepted: outcome.accepted,
    reason: outcome.reason,
    metrics: {
      conversionRate: outcome.metrics.conversionRate,
      units: outcome.metrics.units,
      revenue: outcome.metrics.revenue,
      profit: outcome.metrics.profit,
      meShare: outcome.metrics.meShare,
      rivalShare: outcome.metrics.rivalShare,
      exitShare: outcome.metrics.exitShare,
    },
    segments: outcome.segments.map((item) => ({
      key: item.segment,
      label: strataLabels[item.segment] ?? item.segment,
      size: item.size,
      rate: item.size ? item.me / item.size : 0,
    })),
  }
}

export function applyShift(scenario: SessionScenario, shift: ShiftDef): SessionScenario {
  return { ...scenario, ...shift.patch }
}

// ===========================================================================
// 会话
// ===========================================================================

export async function createCounterfactual(input: {
  studentId: string
  studentName?: string
  shiftKey?: string
  scope?: SessionScope
  topicId?: string | null
}): Promise<string> {
  const db = await getDb()
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.key, CF_MODE_KEY)).limit(1)
  if (!mode) throw new Error('找不到「反事实拆解课」模式，请先执行一次种子导入或到管理端装配。')
  await checkDailyLimit(input.studentId, input.scope?.tenantId ?? undefined)

  const shift = shiftOf(input.shiftKey ?? '') ?? SHIFTS[0]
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
  const seed = Math.floor(Math.random() * 1_000_000) + 1
  const agentVersions = await pinVersionsForMode(stages, [...new Set(stages.flatMap((stage) => stage.roles ?? []))])

  await db.insert(schema.sessions).values({
    id,
    ...scopeColumns(input.scope),
    mode_id: mode.id,
    topic_id: topicId,
    student_id: input.studentId,
    student_name: input.studentName ?? null,
    problem: `反事实拆解：${shift.label}`,
    scenario: { ...DEFAULT_SCENARIO, kind: 'counterfactual', shiftKey: shift.key, runs: [], attributions: [] },
    seed,
    agent_versions: agentVersions,
    current_stage: 0,
    status: 'active',
  })

  await db.insert(schema.messages).values({
    id: newId(),
    session_id: id,
    stage_key: stages[0]?.key ?? 'brief',
    role: 'system',
    speaker: 'platform',
    content: `反事实实验开始。真实世界：基准价 ${DEFAULT_SCENARIO.basePrice} 元、单位成本 ${DEFAULT_SCENARIO.unitCost} 元、竞品价 ${DEFAULT_SCENARIO.rivalPrice} 元、预算 ${DEFAULT_SCENARIO.budget} 元。改动世界只改一件事：${shift.label}。其余一切不变。`,
    kind: 'event',
    payload: { shift },
  })

  return id
}

export async function loadCounterfactual(sessionId: string): Promise<CounterfactualBundle> {
  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
  if (!session) throw new Error('会话不存在')
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.id, session.mode_id)).limit(1)
  if (!mode) throw new Error('会话关联的教学模式已被删除')

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  const stageIndex = Math.min(session.current_stage, Math.max(0, stages.length - 1))
  const scenario = (session.scenario ?? {}) as {
    shiftKey?: string
    runs?: CounterfactualRun[]
    attributions?: Attribution[]
    basePrice?: number
    baseDemand?: number
    unitCost?: number
    budget?: number
    competitorStrength?: number
    rivalPrice?: number
    industry?: string
    product?: string
  }

  let crowdSize = 0
  const crowdKeys = stages.flatMap((stage) => stage.crowds ?? [])
  if (crowdKeys.length) {
    const rows = await db
      .select({ size: schema.crowds.size })
      .from(schema.crowds)
      .where(and(inArray(schema.crowds.key, [...new Set(crowdKeys)]), eq(schema.crowds.status, 'active')))
    crowdSize = rows.reduce((acc, row) => acc + (row.size ?? 0), 0)
  }

  return {
    session,
    mode,
    stages,
    stage: stages[stageIndex] ?? null,
    stageIndex,
    shift: shiftOf(scenario.shiftKey ?? '') ?? null,
    runs: Array.isArray(scenario.runs) ? scenario.runs : [],
    attributions: Array.isArray(scenario.attributions) ? scenario.attributions : [],
    crowdSize,
  }
}

async function loadCrowd(bundle: CounterfactualBundle): Promise<{ members: CrowdMember[]; labels: Record<string, string> }> {
  const db = await getDb()
  const crowdKeys = [...new Set(bundle.stages.flatMap((stage) => stage.crowds ?? []))]
  const rows = crowdKeys.length
    ? await db.select().from(schema.crowds).where(and(inArray(schema.crowds.key, crowdKeys), eq(schema.crowds.status, 'active')))
    : []
  const members: CrowdMember[] = []
  let labels: Record<string, string> = {}
  for (const row of rows) {
    members.push(...((row.members ?? []) as CrowdMember[]))
    labels = { ...labels, ...(((row.aggregation ?? {}) as { labels?: Record<string, string> }).labels ?? {}) }
  }
  return { members, labels }
}

function baseScenarioOf(bundle: CounterfactualBundle): SessionScenario {
  const scenario = (bundle.session.scenario ?? {}) as Partial<SessionScenario>
  return { ...DEFAULT_SCENARIO, ...scenario }
}

// ===========================================================================
// 提交：同一决策结算两次
// ===========================================================================

export interface RunResult {
  ok: boolean
  error?: string
  run?: CounterfactualRun
  /** 系统明说：两个世界之间只差哪一个条件 */
  controlledNote?: string
}

/**
 * 提交一套方案，在两个世界各结算一次。
 *
 * `altPlan` 可选：学生第二幕交的另一套方案（只在改动世界里跑），
 * 用来把差值拆成「结构性的」与「决策性的」两部分。
 */
export async function runCounterfactual(
  sessionId: string,
  plan: { price: number; campaignSpend: number; serviceQuality: number; channel: string; claim: string },
  altPlan?: { price: number; campaignSpend: number; serviceQuality: number; channel: string; claim: string },
): Promise<RunResult> {
  const bundle = await loadCounterfactual(sessionId)
  if (bundle.session.status !== 'active') return { ok: false, error: '这次实验已经结束。' }
  const shift = bundle.shift
  if (!shift) return { ok: false, error: '这次实验没有指定被改动的条件。' }
  if (!CLAIMS.some((item) => item.key === plan.claim)) return { ok: false, error: '请选择一项价值主张。' }
  if (!CHANNELS.some((item) => item.key === plan.channel)) return { ok: false, error: '请选择一条主力渠道。' }

  const { members, labels } = await loadCrowd(bundle)
  if (!members.length) return { ok: false, error: '这个模式没有挂人群，无法结算。' }

  const baseScenario = baseScenarioOf(bundle)
  const shiftedScenario = applyShift(baseScenario, shift)
  const round = bundle.runs.length + 1
  const seed = bundle.session.seed

  const base = runWorld(baseScenario, plan as CampaignPlan, members, seed, round, labels)
  if (!base.accepted) return { ok: false, error: base.reason }
  const shifted = runWorld(shiftedScenario, plan as CampaignPlan, members, seed, round, labels)
  if (!shifted.accepted) return { ok: false, error: shifted.reason }

  let alt: WorldRun | null = null
  if (altPlan) {
    if (!CLAIMS.some((item) => item.key === altPlan.claim)) return { ok: false, error: '备选方案请选择一项价值主张。' }
    if (!CHANNELS.some((item) => item.key === altPlan.channel)) return { ok: false, error: '备选方案请选择一条主力渠道。' }
    alt = runWorld(shiftedScenario, altPlan as CampaignPlan, members, seed, round, labels)
    if (!alt.accepted) return { ok: false, error: `备选方案无法结算：${alt.reason}` }
  }

  const run: CounterfactualRun = {
    round,
    plan: plan as CampaignPlan,
    shift,
    base,
    shifted,
    structural: {
      conversionRate: round4(shifted.metrics.conversionRate - base.metrics.conversionRate),
      profit: Math.round(shifted.metrics.profit - base.metrics.profit),
      units: shifted.metrics.units - base.metrics.units,
    },
    alt,
    decision: alt
      ? {
          conversionRate: round4(alt.metrics.conversionRate - shifted.metrics.conversionRate),
          profit: Math.round(alt.metrics.profit - shifted.metrics.profit),
          units: alt.metrics.units - shifted.metrics.units,
        }
      : null,
  }

  const db = await getDb()
  const scenario = (bundle.session.scenario ?? {}) as Record<string, unknown>
  const next = {
    ...scenario,
    runs: [...bundle.runs, run],
  }
  await db.transaction(async (tx) => {
    await tx.update(schema.sessions).set({ scenario: next, updated_at: new Date() }).where(eq(schema.sessions.id, sessionId))

    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: 'run',
      role: 'student',
      speaker: bundle.session.student_name ?? '学生',
      content: `第 ${round} 次方案：定价 ${plan.price} 元，渠道「${CHANNELS.find((item) => item.key === plan.channel)?.label ?? plan.channel}」，主张「${CLAIMS.find((item) => item.key === plan.claim)?.label ?? plan.claim}」，投放 ${plan.campaignSpend} 元，服务质量 ${plan.serviceQuality}`,
      kind: 'decide',
      payload: plan,
    })

    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: 'run',
      role: 'system',
      speaker: 'settlement',
      content:
        `真实世界：买我 ${(base.metrics.meShare * 100).toFixed(1)}%，利润 ${Math.round(base.metrics.profit)} 元。` +
        `改动世界（${shift.label}）：买我 ${(shifted.metrics.meShare * 100).toFixed(1)}%，利润 ${Math.round(shifted.metrics.profit)} 元。` +
        `同决策差值：转化率 ${formatPoints(run.structural.conversionRate)}，利润 ${formatYuan(run.structural.profit)}。`,
      kind: 'settle',
      payload: { run },
    })

    if (alt && run.decision) {
      await tx.insert(schema.messages).values({
        id: newId(),
        session_id: sessionId,
        stage_key: 'run',
        role: 'system',
        speaker: 'settlement',
        content:
          `改动世界里换一套方案：买我 ${(alt.metrics.meShare * 100).toFixed(1)}%，利润 ${Math.round(alt.metrics.profit)} 元。` +
          `换决策差值：转化率 ${formatPoints(run.decision.conversionRate)}，利润 ${formatYuan(run.decision.profit)}。`,
        kind: 'settle',
        payload: { alt, decision: run.decision },
      })
    }
  })

  const controlledNote =
    `两个世界只差一个条件：${shift.label}。人群、随机种子（本局 seed=${seed}）、你的决策完全相同——` +
    '差值里不会混进别的东西。'

  return { ok: true, run, controlledNote }
}

// ===========================================================================
// 归因：学生把差值归到一条判断上
// ===========================================================================

export async function submitAttribution(
  sessionId: string,
  input: { round: number; judgment: string; structuralNote: string; decisionNote: string },
): Promise<{ ok: boolean; error?: string; attributions?: Attribution[] }> {
  const bundle = await loadCounterfactual(sessionId)
  if (bundle.session.status !== 'active') return { ok: false, error: '这次实验已经结束。' }
  const run = bundle.runs.find((item) => item.round === input.round)
  if (!run) return { ok: false, error: `第 ${input.round} 次还没有结算结果。` }
  const judgment = input.judgment.trim()
  if (!judgment) return { ok: false, error: '请写下这条差值对应你原来判断里的哪一条。' }

  const attribution: Attribution = {
    round: input.round,
    judgment,
    structuralNote: input.structuralNote.trim(),
    decisionNote: input.decisionNote.trim(),
    at: new Date().toISOString(),
  }
  const next = [...bundle.attributions.filter((item) => item.round !== input.round), attribution].sort((a, b) => a.round - b.round)

  const db = await getDb()
  const scenario = (bundle.session.scenario ?? {}) as Record<string, unknown>
  await db.transaction(async (tx) => {
    await tx
      .update(schema.sessions)
      .set({
        scenario: { ...scenario, attributions: next },
        current_stage: Math.min(bundle.stages.length - 1, Math.max(bundle.stageIndex, 3)),
        updated_at: new Date(),
      })
      .where(eq(schema.sessions.id, sessionId))

    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: 'attribute',
      role: 'student',
      speaker: bundle.session.student_name ?? '学生',
      content: `第 ${input.round} 次归因：${judgment}${attribution.structuralNote ? `｜结构性：${attribution.structuralNote}` : ''}${attribution.decisionNote ? `｜决策性：${attribution.decisionNote}` : ''}`,
      kind: 'summary',
      payload: attribution,
    })
  })

  return { ok: true, attributions: next }
}

// ===========================================================================
// 追问（模型只负责追问，不许替学生归因）
// ===========================================================================

export interface ProbeResult {
  ok: boolean
  error?: string
  reply?: string
  followUp?: string
}

export async function askCounterfactualProbe(sessionId: string, message: string): Promise<ProbeResult> {
  const text = message.trim()
  if (!text) return { ok: false, error: '请先写下你的判断。' }
  const bundle = await loadCounterfactual(sessionId)
  if (bundle.session.status !== 'active') return { ok: false, error: '这次实验已经结束。' }

  const last = bundle.runs[bundle.runs.length - 1]
  const diffText = last ? diffToText(last) : '（还没有结算结果）'
  const judgment = bundle.attributions.map((item) => `第 ${item.round} 次：${item.judgment}`).join('\n') || '（还没有写下归因）'

  const llmConfig = await loadCapabilityConfig('llm')
  const invoke = (messages: Parameters<typeof invokeLlm>[0], params: { temperature?: number; maxTokens?: number }) =>
    invokeLlm(messages, { config: llmConfig, temperature: params.temperature, maxTokens: params.maxTokens })
  const loadAgent = createSessionAgentLoader(sessionId, (bundle.session.agent_versions ?? null) as AgentVersionMap | null)

  const agent = await loadAgent(COUNTERFACTUAL_AGENTS[0].key)
  const { data, calls } = await runAgent<{ reply?: string; followUp?: string }>(
    agent,
    {
      stage: bundle.stage?.title ?? '反事实拆解',
      guidance: bundle.stage?.guidance ?? '',
      shift: bundle.shift ? `${bundle.shift.label}——${bundle.shift.describe}` : '（未指定）',
      diff: diffText,
      judgment,
      message: text,
    },
    invoke,
  )
  await logAgentCalls(agent, calls, 'ok', { sessionId })

  const reply = typeof data?.reply === 'string' ? data.reply.trim() : ''
  const followUp = typeof data?.followUp === 'string' ? data.followUp.trim() : ''
  if (!reply) return { ok: false, error: '追问者没有给出有效回应，请稍后重试。' }

  const db = await getDb()
  await db.transaction(async (tx) => {
    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: bundle.stage?.key ?? null,
      role: 'student',
      speaker: bundle.session.student_name ?? '学生',
      content: text,
      kind: 'chat',
      payload: null,
    })
    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: bundle.stage?.key ?? null,
      role: 'agent',
      speaker: agent.name || COUNTERFACTUAL_AGENTS[0].key,
      content: reply,
      kind: 'chat',
      payload: { followUp },
    })
  })

  return { ok: true, reply, followUp }
}

/** 把一次双世界结算写成追问者能读的文本（数字全部来自结算，不让模型编） */
export function diffToText(run: CounterfactualRun): string {
  const lines = [
    `被改动的条件：${run.shift.label}`,
    `真实世界：买我 ${(run.base.metrics.meShare * 100).toFixed(1)}%｜利润 ${Math.round(run.base.metrics.profit)} 元｜销量 ${run.base.metrics.units}`,
    `改动世界（同一决策）：买我 ${(run.shifted.metrics.meShare * 100).toFixed(1)}%｜利润 ${Math.round(run.shifted.metrics.profit)} 元｜销量 ${run.shifted.metrics.units}`,
    `同决策差值（结构性）：转化率 ${formatPoints(run.structural.conversionRate)}｜利润 ${formatYuan(run.structural.profit)}`,
  ]
  if (run.alt && run.decision) {
    lines.push(
      `改动世界（换一套决策）：买我 ${(run.alt.metrics.meShare * 100).toFixed(1)}%｜利润 ${Math.round(run.alt.metrics.profit)} 元`,
      `换决策差值（决策性）：转化率 ${formatPoints(run.decision.conversionRate)}｜利润 ${formatYuan(run.decision.profit)}`,
    )
  } else {
    lines.push('（还没有提交备选方案，因此无法拆出决策性部分。）')
  }
  return lines.join('\n')
}

export async function listCounterfactualMessages(sessionId: string) {
  const db = await getDb()
  return db.select().from(schema.messages).where(eq(schema.messages.session_id, sessionId)).orderBy(asc(schema.messages.created_at))
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

function formatPoints(value: number): string {
  const points = value * 100
  if (Math.abs(points) < 0.05) return '持平'
  return `${points > 0 ? '+' : ''}${points.toFixed(1)} 个百分点`
}

function formatYuan(value: number): string {
  if (value === 0) return '持平'
  return `${value > 0 ? '+' : ''}${Math.round(value).toLocaleString('zh-CN')} 元`
}
