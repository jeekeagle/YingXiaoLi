// ---------------------------------------------------------------------------
// 方案评审课：会话服务
//
// 一次评审 = 四段确定性的东西 + 五段模型调用：
//   确定性：方案解析、硬检查、职权加权汇总、等级判定（含硬伤降级）
//   模型调用：四位评审各一次 + 主持人一次
//
// 分工不能反：如果让模型自己算综合分，同一份方案两次评审会得到不同总分，
// 学生就会觉得分数是随机的。所以模型只被允许在 0-100 之间给单维度分并说明理由，
// 加总、降级、等级全部由代码完成，随时可以按公开权重复算。
// ---------------------------------------------------------------------------

import { and, asc, desc, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { scopeColumns, type SessionScope } from '../sessions/scope'
import { PLATFORM_TENANT_ID, visibleScope } from '../tenant/scope'
import { logAgentCalls } from '../audit/service'
import { checkDailyLimit } from '../settings/service'
import { createSessionAgentLoader, resolveActiveVersions, type AgentVersionMap } from '../runtime/session-agents'
import { resolveLessonForClass } from '../course/service'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import type { ChatMessage, ResolvedAgent, Stage } from '../types'
import { CASE_MODE_KEY, CASE_CHAIR_AGENT, REVIEWER_AGENT } from '../../content/case-review-seeds'
import {
  computeVerdict, describePlan, objectiveChecks,
  REVIEWERS, REVIEWER_AUTHORITY,
  type DimensionKey, type ObjectiveFinding, type PlanSpec,
  type ReviewerKey, type ReviewerScore, type UnitEconomics, type Verdict,
} from './rubric'

export interface PanelOpinion {
  reviewer: ReviewerKey
  reviewerName: string
  /** 该评审的职权维度 */
  remit: DimensionKey[]
  verdict: string
  scores: { dimension: DimensionKey; score: number; reason: string }[]
  points: { point: string; evidence: string }[]
  question: string
  /** true = 这位评审没有成功给出意见（模型不可用或未按契约返回） */
  degraded: boolean
}

export interface ChairSummary {
  headline: string
  topFixes: { fix: string; why: string }[]
  clash: string
  theory: { name: string; why: string }
  nextStep: string
}

export interface CaseReviewResult {
  kind: 'case_review'
  generatedAt: string
  plan: PlanSpec
  objective: ObjectiveFinding[]
  economics: UnitEconomics
  panel: PanelOpinion[]
  verdict: Verdict
  chair: ChairSummary
  source: 'llm' | 'fallback'
  /** 有没有任何一位评审真的给过分。false 时综合分不代表任何判断，不能被展示成"0 分" */
  scored: boolean
}

export interface CaseBundle {
  session: typeof schema.sessions.$inferSelect
  mode: typeof schema.modes.$inferSelect
  stages: Stage[]
  plan: PlanSpec
  review: CaseReviewResult | null
  messages: (typeof schema.messages.$inferSelect)[]
}

// ===========================================================================
// 创建 / 读取
// ===========================================================================

export async function createCaseReview(input: {
  studentId: string
  studentName?: string
  plan: PlanSpec
  caseId?: string
  /** 归属：学校 / 班级 / 名册 */
  scope?: SessionScope
  /** 这份方案属于哪一次课（topics.id）；不传则按「班 + 模式」推 */
  topicId?: string | null
}): Promise<string> {
  const db = await getDb()
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.key, CASE_MODE_KEY)).limit(1)
  if (!mode) throw new Error('找不到「方案评审课」模式，请先执行一次种子导入或到管理端装配。')
  await checkDailyLimit(input.studentId)

  let caseName: string | null = null
  let context: string | null = null
  let theoryRefs: string[] = []
  if (input.caseId) {
    const [row] = await db.select().from(schema.cases).where(eq(schema.cases.id, input.caseId)).limit(1)
    if (row) {
      caseName = row.name
      context = row.situation
      theoryRefs = (row.theory_refs ?? []) as string[]
    }
  }

  const plan: PlanSpec = {
    ...input.plan,
    caseName: caseName ?? input.plan.caseName,
    context: context ?? input.plan.context,
  }

  const topicId =
    input.topicId ??
    (input.scope?.classId && input.scope.tenantId
      ? await resolveLessonForClass({
          tenantId: input.scope.tenantId,
          classId: input.scope.classId,
          modeKey: mode.key,
        }).catch(() => null)
      : null)

  const id = newId()
  // 评审团的版本在提交方案时就钉住：四位评审必须始终是同一批人格
  const agentVersions = await resolveActiveVersions([...Object.values(REVIEWER_AGENT), CASE_CHAIR_AGENT.key])
  await db.insert(schema.sessions).values({
    id,
    ...scopeColumns(input.scope),
    mode_id: mode.id,
    topic_id: topicId,
    student_id: input.studentId,
    student_name: input.studentName ?? null,
    problem: plan.positioning.slice(0, 300),
    scenario: { plan, caseName, theoryRefs, kind: 'case_review' },
    agent_versions: agentVersions,
    current_stage: 0,
    status: 'active',
  })

  await db.insert(schema.messages).values({
    id: newId(),
    session_id: id,
    stage_key: 'draft',
    role: 'system',
    speaker: 'platform',
    content: caseName
      ? `方案已收到，对应案例《${caseName}》。接下来四位评审会同时看它，他们看的东西不一样，结论也可能不一样。`
      : '方案已收到。接下来四位评审会同时看它，他们看的东西不一样，结论也可能不一样。',
    kind: 'event',
    payload: { caseName },
  })

  return id
}

export async function loadCaseBundle(sessionId: string): Promise<CaseBundle> {
  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
  if (!session) throw new Error('会话不存在')
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.id, session.mode_id)).limit(1)
  if (!mode) throw new Error('会话关联的教学模式已被删除')
  if (mode.key !== CASE_MODE_KEY) throw new Error('这次会话不是方案评审课')

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  const scenario = (session.scenario ?? {}) as { plan?: PlanSpec }
  if (!scenario.plan) throw new Error('这次会话里没有方案内容')

  const messages = await db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.session_id, sessionId))
    .orderBy(asc(schema.messages.created_at))

  const stored = session.review as CaseReviewResult | null
  return {
    session,
    mode,
    stages,
    plan: scenario.plan,
    review: stored && stored.kind === 'case_review' ? stored : null,
    messages,
  }
}

/** 可选的案例情境（提交方案时可以从案例库里挑一个） */
export async function loadCaseOptions(tenantId?: string): Promise<{ id: string; name: string; industry: string | null; level: string }[]> {
  const db = await getDb()
  return db
    .select({ id: schema.cases.id, name: schema.cases.name, industry: schema.cases.industry, level: schema.cases.level })
    .from(schema.cases)
    .where(and(
      eq(schema.cases.status, 'active'),
      visibleScope(schema.cases.tenant_id, tenantId ?? PLATFORM_TENANT_ID),
    ))
    .orderBy(asc(schema.cases.name))
}

// ===========================================================================
// 评审团
// ===========================================================================

function checksToText(findings: ObjectiveFinding[], economics: UnitEconomics): string {
  const lines = findings.map((item) => {
    const tag = item.level === 'blocker' ? '硬伤' : item.level === 'warn' ? '待修正' : '通过'
    return `- [${tag}] ${item.label}：${item.detail}`
  })
  lines.push(
    `- 单位贡献毛利 ${economics.contribution} 元；获客成本 ${economics.cac} 元 / 人；按方案自报规模扣除预算后总贡献 ${economics.totalContribution} 元。`,
  )
  return lines.join('\n')
}

function verdictToText(verdict: Verdict): string {
  const dims = verdict.dimensions
    .map((item) => `${item.label} ${item.score} 分（权重 ${(item.weight * 100).toFixed(0)}%，贡献 ${item.weightApplied}）`)
    .join('；')
  return [
    `综合分 ${verdict.total}，等级 ${verdict.grade}（${verdict.gradeLabel}）`,
    `维度：${dims}`,
    verdict.cappedBy ? `等级说明：${verdict.cappedBy}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

function normalizeScores(
  reviewer: ReviewerKey,
  raw: unknown,
): { dimension: DimensionKey; score: number; reason: string }[] {
  const remit = REVIEWER_AUTHORITY[reviewer].remit
  const list = Array.isArray(raw) ? raw : []
  const out: { dimension: DimensionKey; score: number; reason: string }[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const dimension = typeof row.dimension === 'string' ? (row.dimension as DimensionKey) : null
    if (!dimension || !(dimension in remit)) continue
    const score = typeof row.score === 'number' && Number.isFinite(row.score) ? row.score : null
    if (score === null) continue
    if (out.some((entry) => entry.dimension === dimension)) continue
    out.push({
      dimension,
      score: Math.min(100, Math.max(0, score)),
      reason: typeof row.reason === 'string' ? row.reason.trim() : '',
    })
  }
  return out
}

function normalizePoints(raw: unknown): { point: string; evidence: string }[] {
  const list = Array.isArray(raw) ? raw : []
  const out: { point: string; evidence: string }[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const point = typeof row.point === 'string' ? row.point.trim() : ''
    if (!point) continue
    out.push({ point, evidence: typeof row.evidence === 'string' ? row.evidence.trim() : '' })
  }
  return out
}

async function askReviewer(
  reviewer: ReviewerKey,
  planText: string,
  checksText: string,
  invoke: (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) => Promise<{ content: string; endpointName: string; endpointAttempts: number; durationMs: number }>,
  loadSessionAgent: (key: string) => Promise<ResolvedAgent>,
): Promise<{
  opinion: PanelOpinion
  calls: { endpointName: string; endpointAttempts: number; durationMs: number }[]
  version?: number
  error?: string
}> {
  const agentKey = REVIEWER_AGENT[reviewer]
  const empty: PanelOpinion = {
    reviewer,
    reviewerName: REVIEWER_AUTHORITY[reviewer].name,
    remit: Object.keys(REVIEWER_AUTHORITY[reviewer].remit) as DimensionKey[],
    verdict: '',
    scores: [],
    points: [],
    question: '',
    degraded: true,
  }
  try {
    const agent = await loadSessionAgent(agentKey)
    const { data, calls } = await runAgent<Record<string, unknown>>(agent, { plan: planText, checks: checksText }, invoke)
    const opinion: PanelOpinion = {
      ...empty,
      verdict: typeof data?.verdict === 'string' ? data.verdict.trim() : '',
      scores: normalizeScores(reviewer, data?.scores),
      points: normalizePoints(data?.points),
      question: typeof data?.question === 'string' ? data.question.trim() : '',
      degraded: false,
    }
    if (!opinion.scores.length) {
      return { opinion: { ...opinion, degraded: true }, calls, version: agent.version, error: `${empty.reviewerName}没有给出可用分数` }
    }
    return { opinion, calls, version: agent.version }
  } catch (error) {
    return { opinion: empty, calls: [], error: error instanceof Error ? error.message : '评审调用失败' }
  }
}

function fallbackChair(findings: ObjectiveFinding[], verdict: Verdict, scored: boolean): ChairSummary {
  const fixes = findings
    .filter((item) => item.level !== 'pass')
    .slice(0, 3)
    .map((item) => ({ fix: `处理「${item.label}」：${item.detail}`, why: '这条来自平台的硬检查，不是评审的主观判断。' }))
  // 硬检查全过的时候也要给出三条可执行动作，但三条不能是同一句话
  const FILLER = [
    { fix: '把最关键的那个假设写成一个两周内可观测的指标，并定下止损线。', why: '「风险与验证」在五个维度里权重最低，却决定其余四项能不能被证伪。' },
    { fix: '找一个竞品明天就能抄走的差异点，再补一个它抄不走的（供应链、独占渠道、独家内容）。', why: '可被一句话抹平的差异点，撑不住定价。' },
    { fix: '把总预算拆到周，并给每一周配一个负责的动作与一个可核对的数字。', why: '排不出周计划的方案，执行时会变成平均用力。' },
  ]
  while (fixes.length < 3) {
    const index = fixes.length
    fixes.push(FILLER[Math.min(index, FILLER.length - 1)])
  }
  // 没有评审开口时不能说"综合分 0 分"——那会让学生以为自己得了个 D。
  const headline = !scored
    ? '这次只有平台的硬检查在工作：评审团没有开口，分数不成立。'
    : verdict.blockers > 0
      ? `有 ${verdict.blockers} 条硬伤，先别急着投放：账算不平，后面都是空谈。`
      : `综合分 ${verdict.total}，等级 ${verdict.grade}。骨架在场，缺的是被追问时站得住的证据。`
  return {
    headline,
    topFixes: fixes,
    clash: '（本次评审团没有成功给出意见，这里只有平台的硬检查结论。）',
    theory: {
      name: '单位经济与获客回本',
      why: '硬检查用的是同一套账：单件贡献毛利能否覆盖获客成本，决定方案在什么规模下才开始赚钱。',
    },
    nextStep: findings.find((item) => item.level === 'blocker')?.detail ?? '把预算拆分与获客成本对齐，再提交一次。',
  }
}

export interface RunPanelResult {
  ok: boolean
  error?: string
  result?: CaseReviewResult
  warnings?: string[]
}

export async function runCasePanel(sessionId: string, options: { regenerate?: boolean } = {}): Promise<RunPanelResult> {
  const bundle = await loadCaseBundle(sessionId)
  if (bundle.review && !options.regenerate) return { ok: true, result: bundle.review }

  const planText = describePlan(bundle.plan)
  const { findings, economics } = objectiveChecks(bundle.plan)
  const checksText = checksToText(findings, economics)

  const llmConfig = await loadCapabilityConfig('llm')
  const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
    invokeLlm(messages, { config: llmConfig, temperature: params.temperature, maxTokens: params.maxTokens })

  const warnings: string[] = []

  // 这一局的评审团按会话钉住的版本加载，中途改提示词不会换人
  const loadSessionAgent = createSessionAgentLoader(sessionId, (bundle.session.agent_versions ?? null) as AgentVersionMap | null)

  // 四位评审互不依赖，同时发问——立场独立，不该串行相互影响
  const settled = await Promise.all(
    REVIEWERS.map((reviewer) => askReviewer(reviewer, planText, checksText, invoke, loadSessionAgent)),
  )

  const panel: PanelOpinion[] = []
  const scoreRows: ReviewerScore[] = []
  const auditCalls: { key: string; version: number; calls: { endpointName: string; endpointAttempts: number; durationMs: number }[] }[] = []
  for (const item of settled) {
    panel.push(item.opinion)
    if (item.error) warnings.push(item.error)
    if (item.calls.length) {
      auditCalls.push({ key: REVIEWER_AGENT[item.opinion.reviewer], version: item.version ?? 1, calls: item.calls })
    }
    for (const score of item.opinion.scores) {
      scoreRows.push({ reviewer: item.opinion.reviewer, dimension: score.dimension, score: score.score })
    }
  }

  const verdict = computeVerdict(scoreRows, findings)

  // 主持人
  let chair: ChairSummary | null = null
  let chairCalls: { endpointName: string; endpointAttempts: number; durationMs: number }[] = []
  let chairVersion = 1
  if (panel.some((item) => !item.degraded)) {
    try {
      const agent = await loadSessionAgent(CASE_CHAIR_AGENT.key)
      const theories = await loadTheoryCandidates(bundle)
      const panelText = panel
        .filter((item) => !item.degraded)
        .map((item) => {
          const scores = item.scores.map((score) => `${score.dimension} ${score.score}`).join('、')
          const points = item.points.map((point) => `· ${point.point}（依据：${point.evidence}）`).join('\n')
          return `【${item.reviewerName}】${item.verdict}｜打分：${scores}\n${points}\n追问：${item.question}`
        })
        .join('\n\n')
      const { data, calls: chairCallMeta } = await runAgent<Record<string, unknown>>(agent, {
        plan: planText,
        checks: checksText,
        panel: panelText,
        verdict: verdictToText(verdict),
        theories,
      }, invoke)
      chairCalls = chairCallMeta
      chairVersion = agent.version
      chair = normalizeChair(data)
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : '主持人调用失败')
    }
  }

  const source: 'llm' | 'fallback' = chair ? 'llm' : 'fallback'
  const scored = scoreRows.length > 0
  const result: CaseReviewResult = {
    kind: 'case_review',
    generatedAt: new Date().toISOString(),
    plan: bundle.plan,
    objective: findings,
    economics,
    panel,
    verdict,
    chair: chair ?? fallbackChair(findings, verdict, scored),
    source,
    scored,
  }

  const db = await getDb()
  await db.transaction(async (tx) => {
    await tx
      .update(schema.sessions)
      .set({ review: result, status: 'completed', current_stage: Math.max(0, bundle.stages.length - 1), updated_at: new Date() })
      .where(eq(schema.sessions.id, sessionId))

    for (const opinion of result.panel) {
      await tx.insert(schema.messages).values({
        id: newId(),
        session_id: sessionId,
        stage_key: 'panel',
        role: 'agent',
        speaker: opinion.reviewer,
        content: opinion.verdict || `${opinion.reviewerName}没有给出结论`,
        kind: opinion.degraded ? 'event' : 'settle',
        payload: opinion,
      })
    }

    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: 'verdict',
      role: 'agent',
      speaker: CASE_CHAIR_AGENT.key,
      content: result.chair.headline,
      kind: 'profile',
      payload: { verdict: result.verdict, chair: result.chair, source },
    })

  })

  // 审计是旁路：事务外写，失败不抛
  for (const entry of auditCalls) {
    await logAgentCalls({ key: entry.key, version: entry.version }, entry.calls, 'ok', { sessionId })
  }
  if (chairCalls.length) {
    await logAgentCalls({ key: CASE_CHAIR_AGENT.key, version: chairVersion }, chairCalls, 'ok', { sessionId })
  }

  return { ok: true, result, warnings: [...new Set(warnings)] }
}

function normalizeChair(data: Record<string, unknown> | null | undefined): ChairSummary | null {
  if (!data) return null
  const headline = typeof data.headline === 'string' ? data.headline.trim() : ''
  const nextStep = typeof data.nextStep === 'string' ? data.nextStep.trim() : ''
  const clash = typeof data.clash === 'string' ? data.clash.trim() : ''
  const fixesRaw = Array.isArray(data.topFixes) ? data.topFixes : []
  const topFixes = fixesRaw
    .map((item) => {
      if (!item || typeof item !== 'object') return null
      const row = item as Record<string, unknown>
      const fix = typeof row.fix === 'string' ? row.fix.trim() : ''
      if (!fix) return null
      return { fix, why: typeof row.why === 'string' ? row.why.trim() : '' }
    })
    .filter((item): item is { fix: string; why: string } => Boolean(item))
  const theoryRow = (data.theory ?? {}) as Record<string, unknown>
  const theory = {
    name: typeof theoryRow.name === 'string' ? theoryRow.name.trim() : '',
    why: typeof theoryRow.why === 'string' ? theoryRow.why.trim() : '',
  }
  if (!headline || !topFixes.length || !theory.name) return null
  return { headline, topFixes, clash, theory, nextStep }
}

/** 给主持人挑理论：优先用案例自带的理论引用，其次取题库里最常用的几条 */
async function loadTheoryCandidates(bundle: CaseBundle): Promise<string> {
  const scenario = (bundle.session.scenario ?? {}) as { theoryRefs?: string[] }
  const refs = scenario.theoryRefs ?? []
  if (refs.length) return refs.join('；')
  const db = await getDb()
  const rows = await db
    .select({ name: schema.theories.name, question: schema.theories.core_question })
    .from(schema.theories)
    .where(eq(schema.theories.status, 'active'))
    .orderBy(desc(schema.theories.usage_count))
    .limit(8)
  return rows.map((row) => `${row.name}${row.question ? `（回答：${row.question}）` : ''}`).join('；')
}
