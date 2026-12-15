// ---------------------------------------------------------------------------
// 课程总结（Curriculum Summary）
//
// 一堂虚拟教学实验结束时要有一次收口——这不是复盘页的又一次点评，
// 它回答的是另一个问题：
//
//   复盘： 「你这一局做得怎么样」  → 分数、亮点、待改进
//   总结： 「这一课你带走了什么」  → 目标、理论、方法、边界
//
// 前者对着这一次表现，后者对着这个人。学生合上电脑之后还剩下的，是后者。
//
// 三条设计原则：
//
// 1. 目标是判定的尺子，不是摆设。
//    每条目标都在模式里声明过（见 content/learning-objectives.ts），
//    总结必须逐条给结论，且结论必须指向事实（第几轮的哪个数字、学生写下的那句话）。
//    模型漏判的目标由服务层补「未判定」，不许静默消失——目标清单在总结页永远是完整的。
//
// 2. 越界的东西一律过滤，并记在 notes 里。
//    objectiveKey 必须是模式里声明过的，理论名必须是这一课挂过的理论体。
//    模型多说一句不相干的理论，学生就会以为那是这节课的内容。
//
// 3. 模型不可用时退到结构化版本，而不是报错。
//    退化的版本不编达成情况：它把每条目标的判定依据原样摆出来，让学生自己核对。
//    这比一个假的「已达成」诚实得多。
// ---------------------------------------------------------------------------

import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { runAgent } from '../runtime/agent-runner'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { logAgentCalls } from '../audit/service'
import { createSessionAgentLoader, type AgentVersionMap } from '../runtime/session-agents'
import { loadSessionBundle } from '../experiment/session-service'
import { listCoachTurns } from '../experiment/coach'
import { newId } from '../util/id'
import { SUMMARY_AGENT_KEY } from '../../content/learning-objectives'
import { OBJECTIVES_BY_MODE } from '../../content/learning-objectives'
import type { ChatMessage, InvokeResult, LearningObjective, ObjectiveLevel, ResolvedAgent, RoundRecord } from '../types'

export type ObjectiveVerdict = '达成' | '部分达成' | '未达成' | '未判定'

export interface ObjectiveReview {
  objectiveKey: string
  statement: string
  level: ObjectiveLevel
  verdict: ObjectiveVerdict
  evidence: string
  /** 这条目标在哪几幕练到（阶段标题，便于学生回看） */
  stages: string[]
}

export interface TheoryNote {
  name: string
  gist: string
  moment: string
}

export interface MethodNote {
  name: string
  how: string
  whenToUse: string
}

export interface CourseSummaryContent {
  summary: string
  objectives: ObjectiveReview[]
  theories: TheoryNote[]
  methods: MethodNote[]
  unfinished: string[]
  nextMove: { task: string; why: string }
  closing: string
}

export interface CourseSummary {
  generatedAt: string
  content: CourseSummaryContent
  /** agent = 课程总结智能体产出；fallback = 结构化的判定依据（不编结论） */
  source: 'agent' | 'fallback'
  agentKey: string | null
  agentVersion: number | null
  /** 收口时被拦下的东西（清单外的目标、清单外的理论…），教师看得见 */
  notes: string[]
  /** 交给智能体的事实包，留存备查：教师可以核对总结有没有编 */
  facts: string
}

export interface CourseSummaryFacts {
  modeName: string
  modeBrief: string
  objectives: LearningObjective[]
  theories: { name: string; coreQuestion: string; concepts: string[] }[]
  trajectory: string
  emergent: string
  studentWords: string
  totals: string
  rounds: number
}

// ===========================================================================
// 目标解析
// ===========================================================================

/**
 * 取这个模式声明的学习目标。
 *
 * 两处来源，顺序不能反：库里的 modes.objectives 是教师可改的资产；
 * 库里为空（老库升级、别的学校自建的课）时退回内容侧声明，
 * 让「这节课有目标」这件事不至于因为一次迁移而消失。
 */
export function resolveObjectives(mode: {
  key?: string | null
  objectives?: unknown
}): LearningObjective[] {
  const raw = Array.isArray(mode.objectives) ? (mode.objectives as unknown[]) : []
  const parsed: LearningObjective[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const key = typeof row.key === 'string' ? row.key.trim() : ''
    const statement = typeof row.statement === 'string' ? row.statement.trim() : ''
    if (!key || !statement) continue
    const level = row.level === 'method' || row.level === 'transfer' ? row.level : 'theory'
    parsed.push({
      key,
      statement,
      level,
      evidence: typeof row.evidence === 'string' ? row.evidence.trim() : '',
      stages: Array.isArray(row.stages) ? row.stages.filter((s): s is string => typeof s === 'string') : [],
    })
  }
  if (parsed.length) return parsed
  return OBJECTIVES_BY_MODE[mode.key ?? ''] ?? []
}

// ===========================================================================
// 输出收口（纯函数，可单测）
// ===========================================================================

export interface NormalizeContext {
  objectives: LearningObjective[]
  /** 这一课挂过的理论体名称；模型给出的理论必须落在这张表里 */
  theoryNames: string[]
  /** 阶段 key → 标题，用于把目标的 stages 翻成学生看得懂的话 */
  stageTitles?: Record<string, string>
}

const LEVEL_ORDER: ObjectiveLevel[] = ['theory', 'method', 'transfer']

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * 把模型的输出收成一份可以渲染的课程总结。
 *
 * 三条收口规则：
 *   · 目标以模式声明的清单为准，顺序也按清单走；模型漏掉的补「未判定」并记账。
 *   · 清单外的目标、清单外的理论，一律丢（并记账）——课堂上多一句课外概念，
 *     学生就分不清哪句是这节课的内容。
 *   · 方法为空视为降级：方法是这一课最高阶的产出，没有它这份总结不成立。
 */
export function normalizeSummaryOutput(
  raw: unknown,
  ctx: NormalizeContext,
): { content: CourseSummaryContent; notes: string[]; degraded: boolean } {
  const notes: string[] = []
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>

  // ── 目标判定：按清单顺序重建，漏的补「未判定」 ──
  const rawObjectives = Array.isArray(data.objectives) ? data.objectives : []
  const judged = new Map<string, { verdict: ObjectiveVerdict; evidence: string }>()
  const allowedKeys = new Set(ctx.objectives.map((item) => item.key))
  for (const item of rawObjectives) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const key = text(row.objectiveKey)
    if (!key) continue
    if (!allowedKeys.has(key)) {
      notes.push(`模型判定了一条课程没有声明的目标「${key}」，已忽略。`)
      continue
    }
    if (judged.has(key)) continue
    const verdict = text(row.verdict)
    const normalizedVerdict: ObjectiveVerdict =
      verdict === '达成' || verdict === '部分达成' || verdict === '未达成' ? verdict : '未判定'
    judged.set(key, { verdict: normalizedVerdict, evidence: text(row.evidence) })
  }

  const titles = ctx.stageTitles ?? {}
  const objectives: ObjectiveReview[] = ctx.objectives.map((objective) => {
    const found = judged.get(objective.key)
    if (!found || found.verdict === '未判定') {
      notes.push(`目标「${objective.statement.slice(0, 18)}…」没有拿到有效判定，按未判定呈现。`)
    }
    return {
      objectiveKey: objective.key,
      statement: objective.statement,
      level: objective.level,
      verdict: found?.verdict ?? '未判定',
      evidence: found?.evidence || objective.evidence,
      stages: objective.stages.map((key) => titles[key] ?? key),
    }
  })

  // ── 理论：只认这一课挂过的理论体 ──
  const allowedTheories = new Set(ctx.theoryNames)
  const theories: TheoryNote[] = []
  for (const item of Array.isArray(data.theories) ? data.theories : []) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const name = text(row.name)
    if (!name) continue
    if (!allowedTheories.has(name)) {
      notes.push(`模型引入了这一课没有挂的理论「${name}」，已去掉。`)
      continue
    }
    if (theories.some((existing) => existing.name === name)) continue
    const gist = text(row.gist)
    if (!gist) continue
    theories.push({ name, gist, moment: text(row.moment) })
    if (theories.length >= 4) break
  }

  // ── 方法：写成动作才算 ──
  const methods: MethodNote[] = []
  for (const item of Array.isArray(data.methods) ? data.methods : []) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const name = text(row.name)
    const how = text(row.how)
    if (!name || !how) continue
    if (methods.some((existing) => existing.name === name)) continue
    methods.push({ name, how, whenToUse: text(row.whenToUse) })
    if (methods.length >= 3) break
  }

  const unfinished = (Array.isArray(data.unfinished) ? data.unfinished : [])
    .map((item) => text(item))
    .filter(Boolean)
    .slice(0, 3)

  const nextMoveRaw = (data.nextMove && typeof data.nextMove === 'object' ? data.nextMove : {}) as Record<string, unknown>
  const nextMove = { task: text(nextMoveRaw.task), why: text(nextMoveRaw.why) }

  const summary = text(data.summary)
  const closing = text(data.closing)

  // 没有方法 = 这一课最高阶的产出没拿到，宁可退到结构化版本让教师看见
  const degraded = !summary || !methods.length
  if (degraded) notes.push('智能体没给出可用的总结或方法，这份总结按结构化版本呈现。')

  return {
    content: { summary, objectives, theories, methods, unfinished, nextMove, closing },
    notes,
    degraded,
  }
}

/** 结构化兜底：不编结论，只把「该核对什么」摆出来 */
export function fallbackSummary(facts: CourseSummaryFacts): CourseSummaryContent {
  const levelOrder = (level: ObjectiveLevel) => LEVEL_ORDER.indexOf(level)
  const sorted = [...facts.objectives].sort((a, b) => levelOrder(a.level) - levelOrder(b.level))
  const headline = sorted[0]
  return {
    summary:
      `这一课要带走的是：${facts.objectives.map((item) => item.statement).slice(0, 2).join('；')}。` +
      (facts.rounds ? `你走完了 ${facts.rounds} 轮决策，轨迹已经留在记录里。` : '') +
      '课程总结智能体这次没能生成，下面把每条目标的判定依据摆出来，请对照自己的记录逐条核对。',
    objectives: facts.objectives.map((objective) => ({
      objectiveKey: objective.key,
      statement: objective.statement,
      level: objective.level,
      verdict: '未判定' as ObjectiveVerdict,
      evidence: objective.evidence,
      stages: objective.stages,
    })),
    theories: facts.theories.slice(0, 4).map((theory) => ({
      name: theory.name,
      gist: theory.coreQuestion || '这一课挂的理论体',
      moment: '',
    })),
    methods: sorted
      .filter((objective) => objective.level === 'method')
      .slice(0, 3)
      .map((objective, index) => ({
        name: `方法 ${index + 1}`,
        how: objective.statement,
        whenToUse: objective.evidence,
      })),
    unfinished: [],
    nextMove: {
      task: '把上面每条目标的判定依据对照自己的记录说一遍：哪条做到了，哪条没有。',
      why: '判定依据是这一课公开过的标准，自己核对比一份生成的结论更可靠。',
    },
    closing: headline ? '先记住这一句：' + headline.statement.slice(0, 24) : '',
  }
}

// ===========================================================================
// 事实包
// ===========================================================================

const DECISION_LABEL: Record<string, string> = {
  price: '价格',
  campaignSpend: '投放',
  serviceQuality: '服务质量',
  channel: '渠道',
  claim: '主打主张',
}

const AFTER_LABEL: Record<string, string> = {
  conversionRate: '转化率',
  units: '销量',
  revenue: '收入',
  profit: '利润',
  campaignSpend: '投放',
  meShare: '买我占比',
  rivalShare: '买竞品占比',
  exitShare: '都不买占比',
  awareness: '认知度',
}

const RATE_KEYS = new Set(['conversionRate', 'meShare', 'rivalShare', 'exitShare', 'awareness'])

function fmtAfter(key: string, value: number): string {
  if (RATE_KEYS.has(key)) return `${(value * 100).toFixed(1)}%`
  if (key === 'units') return `${Math.round(value)} 件`
  if (key === 'revenue' || key === 'profit' || key === 'campaignSpend') {
    return `¥${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(Math.round(value))}`
  }
  return String(Math.round(value * 100) / 100)
}

/** 把四轮决策与结算写成一行人能读的话——智能体只能引用，不能改 */
export function describeTrajectory(history: RoundRecord[]): string {
  if (!history.length) return '（这个学生还没有提交过决策。）'
  return history
    .map((record) => {
      const decision = Object.entries(record.decision ?? {})
        .filter(([, value]) => value !== '' && value !== null && value !== undefined)
        .map(([key, value]) => {
          if (key === 'channel') return `${DECISION_LABEL[key]} ${String(value)}`
          if (key === 'claim') return `${DECISION_LABEL[key]} ${String(value)}`
          if (key === 'serviceQuality') return `${DECISION_LABEL[key]} ${Number(value).toFixed(2)}`
          if (key === 'campaignSpend') return `${DECISION_LABEL[key]} ¥${Number(value)}`
          if (key === 'price') return `${DECISION_LABEL[key]} ${Number(value)} 元`
          return `${key} ${String(value)}`
        })
        .join('、')
      const after = Object.entries(record.after ?? {})
        .filter(([key]) => key in AFTER_LABEL)
        .map(([key, value]) => `${AFTER_LABEL[key]} ${fmtAfter(key, Number(value))}`)
        .join('、')
      return `第 ${record.round} 轮｜决策：${decision || '—'}｜结算：${after || '—'}`
    })
    .join('\n')
}

/** 合计行：只报数，不解释 */
export function describeTotals(history: RoundRecord[]): string {
  if (!history.length) return '（没有结算记录。）'
  const profitOf = (record: RoundRecord) => Number(record.after.profit ?? 0)
  const profits = history.map(profitOf)
  const total = profits.reduce((acc, value) => acc + value, 0)
  const bestIndex = profits.indexOf(Math.max(...profits))
  const worstIndex = profits.indexOf(Math.min(...profits))
  const units = history.reduce((acc, record) => acc + Number(record.after.units ?? 0), 0)
  const spend = history.reduce((acc, record) => acc + Number(record.after.campaignSpend ?? 0), 0)
  return (
    `共 ${history.length} 轮｜累计利润 ¥${Math.round(total)}（最好的一轮是第 ${history[bestIndex].round} 轮 ¥${Math.round(profits[bestIndex])}，` +
    `最差的一轮是第 ${history[worstIndex].round} 轮 ¥${Math.round(profits[worstIndex])}）｜累计销量 ${Math.round(units)} 件｜累计投放 ¥${Math.round(spend)}`
  )
}

export function describeObjectives(objectives: LearningObjective[], stageTitles: Record<string, string>): string {
  if (!objectives.length) return '（这一课没有声明学习目标。）'
  return objectives
    .map((objective, index) => {
      const where = objective.stages.map((key) => stageTitles[key] ?? key).join('、')
      return (
        `${index + 1}. [${objective.key}] 层级 ${objective.level}｜目标：${objective.statement}` +
        `｜判定依据：${objective.evidence}｜在哪几幕练到：${where}`
      )
    })
    .join('\n')
}

export function describeTheories(theories: { name: string; coreQuestion: string; concepts: string[] }[]): string {
  if (!theories.length) return '（这一课没有挂理论体。）'
  return theories
    .map(
      (theory) =>
        `- ${theory.name}｜核心问题：${theory.coreQuestion || '—'}｜关键概念：${theory.concepts.slice(0, 4).join('；') || '—'}`,
    )
    .join('\n')
}

/** 把变量包成一整段文本，落库留存，教师可核对 */
export function factsToText(facts: CourseSummaryFacts): string {
  const stageTitles: Record<string, string> = {}
  for (const objective of facts.objectives) for (const key of objective.stages) stageTitles[key] = key
  return [
    `这一课：${facts.modeName}`,
    `课程说明：${facts.modeBrief}`,
    '',
    '学习目标：',
    describeObjectives(facts.objectives, stageTitles),
    '',
    '这一课挂的理论体：',
    describeTheories(facts.theories),
    '',
    '决策轨迹：',
    facts.trajectory,
    '',
    '过程里的理论解释：',
    facts.emergent,
    '',
    '学生写下的判断：',
    facts.studentWords,
    '',
    `合计：${facts.totals}`,
  ].join('\n')
}

/** 收集这次总结要用的事实（全部来自库里的真实记录） */
export async function collectSummaryFacts(sessionId: string): Promise<CourseSummaryFacts> {
  const bundle = await loadSessionBundle(sessionId)
  const db = await getDb()

  const stages = bundle.stages
  const objectives = resolveObjectives(bundle.mode as { key?: string; objectives?: unknown })

  // 这一课挂的理论体：阶段里 kind = theory 的角色 → 它们指向的理论名 → 理论正文
  const roleKeys = [...new Set(stages.flatMap((stage) => stage.roles ?? []))]
  let theories: { name: string; coreQuestion: string; concepts: string[] }[] = []
  if (roleKeys.length) {
    const roleRows = await db
      .select()
      .from(schema.roles)
      .where(and(inArray(schema.roles.key, roleKeys), eq(schema.roles.kind, 'theory')))
    const names = [...new Set(roleRows.map((row) => row.theory_name).filter((name): name is string => Boolean(name)))]
    if (names.length) {
      const theoryRows = await db.select().from(schema.theories).where(inArray(schema.theories.name, names))
      theories = theoryRows.map((row) => {
        const concepts = ((row.key_concepts ?? []) as { name?: string; definition?: string }[])
          .map((item) => `${item.name ?? ''}：${item.definition ?? ''}`.replace(/：$/, ''))
          .filter(Boolean)
        return { name: row.name, coreQuestion: row.core_question ?? '', concepts }
      })
    }
  }

  const state = (bundle.session.world_state ?? { round: 0, variables: {}, history: [] }) as {
    history: RoundRecord[]
  }
  const history = (state.history ?? []) as RoundRecord[]

  // 过程里被点亮过的理论解释：理论解释者此前写过的话，只能引用不能改
  const messageRows = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.session_id, sessionId), eq(schema.messages.kind, 'theory')))
    .orderBy(asc(schema.messages.created_at))
  const emergent = messageRows.length
    ? messageRows
        .slice(-4)
        .map((row) => `- ${row.content.replace(/\s+/g, ' ').slice(0, 220)}`)
        .join('\n')
    : '（这堂课还没有理论解释被点亮过。）'

  // 学生自己写下的判断：教练问答的原文，课程总结要能回收它们
  const coachTurns = await listCoachTurns(sessionId).catch(() => [])
  const studentWords = coachTurns.length
    ? coachTurns
        .slice(-5)
        .map((turn) => `- 学生写：「${turn.studentText.replace(/\s+/g, ' ').slice(0, 160)}」→ 教练判定：${turn.verdict}`)
        .join('\n')
    : '（这个学生没有写下自己的判断。）'

  return {
    modeName: bundle.mode.name,
    modeBrief: bundle.mode.description ?? '',
    objectives,
    theories,
    trajectory: describeTrajectory(history),
    emergent,
    studentWords,
    totals: describeTotals(history),
    rounds: history.length,
  }
}

// ===========================================================================
// 生成与读取
// ===========================================================================

export async function loadCourseSummary(sessionId: string): Promise<CourseSummary | null> {
  const bundle = await loadSessionBundle(sessionId)
  return (bundle.session.summary ?? null) as CourseSummary | null
}

export async function generateCourseSummary(input: {
  sessionId: string
  regenerate?: boolean
}): Promise<CourseSummary> {
  const bundle = await loadSessionBundle(input.sessionId)
  const existing = (bundle.session.summary ?? null) as CourseSummary | null
  if (existing && !input.regenerate) return existing

  const facts = await collectSummaryFacts(input.sessionId)
  const stageTitles = Object.fromEntries(bundle.stages.map((stage) => [stage.key, stage.title]))

  let content: CourseSummaryContent
  let source: 'agent' | 'fallback' = 'fallback'
  let notes: string[] = []
  let agentKey: string | null = null
  let agentVersion: number | null = null

  try {
    const config = await loadCapabilityConfig('llm')
    const usable = (config.endpoints ?? []).some((endpoint) => endpoint.enabled !== false)
    if (!usable) throw new Error('没有可用的模型端点')

    const agent: ResolvedAgent = await createSessionAgentLoader(
      input.sessionId,
      (bundle.session.agent_versions ?? null) as AgentVersionMap | null,
    )(SUMMARY_AGENT_KEY)
    agentKey = agent.key
    agentVersion = agent.version

    const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }): Promise<InvokeResult> =>
      invokeLlm(messages, { config, temperature: params.temperature ?? 0.4, maxTokens: params.maxTokens ?? 1600 })

    const variables = {
      modeName: facts.modeName,
      modeBrief: facts.modeBrief || '—',
      objectives: describeObjectives(facts.objectives, stageTitles),
      theories: describeTheories(facts.theories),
      trajectory: facts.trajectory,
      emergent: facts.emergent,
      studentWords: facts.studentWords,
      totals: facts.totals,
    }

    const result = await runAgent<Record<string, unknown>>(agent, variables, invoke)
    const normalized = normalizeSummaryOutput(result.data ?? {}, {
      objectives: facts.objectives,
      theoryNames: facts.theories.map((theory) => theory.name),
      stageTitles,
    })
    await logAgentCalls(agent, result.calls, normalized.degraded ? 'degraded' : 'ok', { sessionId: input.sessionId })

    if (normalized.degraded) {
      content = fallbackSummary({ ...facts, objectives: facts.objectives })
      notes = [...normalized.notes, '课程总结智能体没有给出可用的总结，已退回结构化版本。']
    } else {
      content = normalized.content
      notes = normalized.notes
      source = 'agent'
    }
  } catch (error) {
    content = fallbackSummary(facts)
    notes = [
      '课程总结智能体这次没能调用成功',
      error instanceof Error ? error.message : '未知原因',
      '已退回结构化版本：只摆判定依据，不给达成结论。',
    ]
  }

  const payload: CourseSummary = {
    generatedAt: new Date().toISOString(),
    content,
    source,
    agentKey,
    agentVersion,
    notes,
    facts: factsToText(facts),
  }

  const db = await getDb()
  await db
    .update(schema.sessions)
    .set({ summary: payload, updated_at: new Date() })
    .where(eq(schema.sessions.id, input.sessionId))
  return payload
}

// ===========================================================================
// 学生自己写下的「一句话带走」（课程总结这一环要求学生动笔）
// ===========================================================================

export interface SummaryTakeaway {
  id: string
  takeaway: string
  transfer: string
  createdAt: string
}

export async function listSummaryTakeaways(sessionId: string): Promise<SummaryTakeaway[]> {
  const db = await getDb()
  const rows = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.session_id, sessionId), eq(schema.messages.kind, 'summary')))
    .orderBy(asc(schema.messages.created_at))
  return rows.map((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>
    return {
      id: row.id,
      takeaway: typeof payload.takeaway === 'string' ? payload.takeaway : '',
      transfer: typeof payload.transfer === 'string' ? payload.transfer : '',
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : '',
    }
  })
}

export async function saveSummaryTakeaway(input: {
  sessionId: string
  takeaway: string
  transfer: string
}): Promise<{ ok: boolean; error?: string }> {
  const takeaway = input.takeaway.trim()
  const transfer = input.transfer.trim()
  if (!takeaway) return { ok: false, error: '先写下你这一课要带走的那句话。' }
  if (takeaway.length > 200) return { ok: false, error: '一句话控制在 200 字以内。' }
  if (transfer.length > 400) return { ok: false, error: '迁移判断请控制在 400 字以内。' }

  const db = await getDb()
  await db.insert(schema.messages).values({
    id: newId(),
    session_id: input.sessionId,
    stage_key: 'summary',
    role: 'student',
    speaker: 'student',
    content: takeaway,
    kind: 'summary',
    payload: { takeaway, transfer },
  })
  return { ok: true }
}
