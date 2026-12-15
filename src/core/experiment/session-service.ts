// ---------------------------------------------------------------------------
// 实验会话服务：把「模式 → 人群 → 角色 → 智能体」装配起来，跑一轮，落库
//
// 一次提交的完整链路：
//   session（seed 固定）→ 取模式与阶段 → 取人群与角色 → 结算 → 发声 → 理论 → 写库
// 所有写入在同一事务内完成，避免"数值推进了但消息没落库"的半截状态。
// ---------------------------------------------------------------------------

import { and, desc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { scopeColumns, type SessionScope } from '../sessions/scope'
import { preferTenant, visibleScope } from '../tenant/scope'
import { logAgentCalls } from '../audit/service'
import { checkDailyLimit } from '../settings/service'
import { createSessionAgentLoader, pinVersionsForMode, type AgentVersionMap } from '../runtime/session-agents'
import { resolveLessonForClass } from '../course/service'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runExperimentRound, labelsOf } from './round'
import { runCampaignRound } from './campaign-round'
import { CLAIMS, CHANNELS } from '../settle/campaign'
import type { CampaignPlan, ReasonStat, SegmentFlow, PlanDiagnosis } from '../settle/campaign'
import { buildSessionBrief, loadSessionMedia, startStageSupply, type StageMediumView } from '../medium/stage-supply'
import { loadLessonContext } from '../medium/lesson-context'
import { resolveCoachAgentKey } from './coach'
import { requireBetBeforeRound, settlePendingBet } from './betting'
import type { CrowdMember, CrowdSampling, MarketEvent, ResolvedAgent, Role, Stage, WorldConfig, WorldState } from '../types'
import type { StratumSpec } from '../crowd/crowd'
import type { CrowdProfile } from '../crowd/dimension'
import type { CrowdValidityReport } from '../crowd/validity'
import type { TheoryCandidate } from '../theory/taas'
import { DEFAULT_SCENARIO, type SessionScenario } from './scenario'

export const PRICING_ENGINE = 'pricing'
/** 营销方案引擎：数字人对一份完整营销方案各自做三向选择 */
export const CAMPAIGN_ENGINE = 'campaign'

export { DEFAULT_SCENARIO }
export type { SessionScenario }

function initWorld(world: WorldConfig | null): WorldState {
  const variables: Record<string, number> = {}
  for (const variable of world?.variables ?? []) variables[variable.key] = variable.init
  return { round: 0, variables, history: [] }
}

/** 启用的阶段，按编排顺序 */
function enabledStages(stages: Stage[] | null | undefined): Stage[] {
  return (stages ?? []).filter((stage) => stage.enabled !== false)
}

/**
 * 轮次用尽之后，会话算不算「结束」。
 *
 * 过去只看轮次：第四轮一结算就把 status 写成 completed。于是案例一的诊断幕、
 * 复盘幕再也进不去——advanceStage 与 askCoach 开头都写着「会话已结束」。
 * 教师排了四幕，学生只能看到前两幕。
 *
 * 正确的判据是「轮次用尽 **且** 已经走到最后一个阶段」：轮次只属于带人群的那一幕，
 * 后面还有几幕要学生读诊断、写判断、做迁移。会话在轮次用尽时只是「结算做完了」，
 * 不是「这堂课上完了」。
 */
function sessionCompleted(input: {
  round: number
  totalRounds: number
  stageIndex: number
  stageCount: number
}): boolean {
  return input.round >= input.totalRounds && input.stageIndex >= input.stageCount - 1
}

export async function createSession(input: {
  modeKey: string
  studentId: string
  studentName?: string
  problem?: string
  scenario?: Partial<SessionScenario>
  /** 归属：学校 / 班级 / 名册。由调用方从学生身份传入 */
  scope?: SessionScope
  /**
   * 这一局上的是哪一次课（topics.id）。扫码入场时会带上来——
   * 签到码在发的时候就已经绑定了「第几次课」，学生扫的是一次具体的课。
   *
   * 不传时按「班 + 模式」推一次（resolveLessonForClass）：
   * 学生从班级列表直接点进来、没经过签到码，也要能读到教师为这次课备好的材料。
   * 推不出来就留空——宁可现场生成，也不能猜一次错的课把别人的备课发给他。
   */
  topicId?: string | null
}): Promise<string> {
  const db = await getDb()
  // 模式按 key 查，但 key 不是全局唯一的——两所学校可以各有一门 key 相同的课。
  // 归属学校已知时必须先收窄到「平台内置 + 本校」再取本校优先的那一条；
  // 否则 A 校学生开的可能是 B 校自建的那门同名课，而两边界面上都显示正常。
  const modeRows = await db
    .select()
    .from(schema.modes)
    .where(
      input.scope?.tenantId
        ? and(
          eq(schema.modes.key, input.modeKey),
          eq(schema.modes.status, 'active'),
          visibleScope(schema.modes.tenant_id, input.scope.tenantId),
        )
        : and(eq(schema.modes.key, input.modeKey), eq(schema.modes.status, 'active')),
    )
  const mode = input.scope?.tenantId
    ? preferTenant(modeRows, input.scope.tenantId, (row) => row.key)
    : modeRows[0]
  if (!mode) throw new Error('找不到可用的教学模式')
  await checkDailyLimit(input.studentId, input.scope?.tenantId ?? undefined)

  // 归属到具体课次：显式传入优先，其次由「班 + 模式」推。
  // 这一列决定了「备课优先」能不能查到那一份课前备好的材料。
  const topicId =
    input.topicId ??
    (input.scope?.classId && input.scope.tenantId
      ? await resolveLessonForClass({
          tenantId: input.scope.tenantId,
          classId: input.scope.classId,
          modeKey: input.modeKey,
        }).catch(() => null)
      : null)

  const id = newId()
  const world = mode.world as WorldConfig | null
  const stages = enabledStages(mode.stages as Stage[])
  if (!stages.length) throw new Error('这个模式没有启用任何阶段，无法开课。')
  // 市场刻度三层合并：默认 → 模式自带 → 学生开局表单。
  //
  // 顺序不能换。刻度决定这堂课有没有张力：单位成本 45 时「该不该涨价」是个假问题
  // （不涨价最赚钱），单位成本 78 时才是真问题。刻度跟着模式走，
  // 教师排课就能保证「这堂课有东西可学」；放在最外层让表单盖掉模式，
  // 课好不好就取决于学生随手填了什么。
  const modeScenario = ((mode as { scenario?: Partial<SessionScenario> }).scenario ?? {}) as Partial<SessionScenario>
  const scenario = { ...DEFAULT_SCENARIO, ...modeScenario, ...(input.scenario ?? {}) }
  const seed = Math.floor(Math.random() * 1_000_000) + 1

  // 开一局就把人格钉住：此后教师改提示词派生的新版本不会串进这一局
  const roleKeys = [...new Set(stages.flatMap((stage) => stage.roles ?? []))]
  const agentVersions = await pinVersionsForMode(stages, roleKeys)

  // 从第一个阶段开始，而不是直接跳到带人群的那个。
  //
  // 过去这里写的是「第一个带人群的阶段」，于是 brief 阶段（情境与约束）从未被学生看到过——
  // 阶段编排里排在最前面的那一段，在运行时被跳过了。阶段因此只是装饰：
  // 教师在装配器里排的顺序，对学生没有任何影响。
  // 现在从第 0 阶段开始，由 transition 决定什么时候交接（见 advanceStage）。
  const firstStage = stages[0]

  await db.insert(schema.sessions).values({
    id,
    ...scopeColumns(input.scope),
    mode_id: mode.id,
    topic_id: topicId,
    student_id: input.studentId,
    student_name: input.studentName ?? null,
    problem: input.problem ?? null,
    scenario,
    world_state: initWorld(world),
    seed,
    agent_versions: agentVersions,
    current_stage: 0,
    status: 'active',
  })

  await db.insert(schema.messages).values({
    id: newId(),
    session_id: id,
    stage_key: firstStage.key,
    role: 'system',
    speaker: 'platform',
    content: `实验已开始：${mode.name}。市场基线定价 ${scenario.basePrice}，需求上限 ${scenario.baseDemand}，单位成本 ${scenario.unitCost}，本轮可用预算 ${scenario.budget}。共 ${world?.rounds ?? 4} 轮决策。`,
    kind: 'event',
    payload: { scenario, seed },
  })

  // 第一个阶段的介质：失败只记警告，不阻塞开课。
  // 带上 classId 才走备课优先——学生开课时直接读教师课前备好的那一份。
  await supplyForStage(
    id,
    mode,
    firstStage,
    scenario,
    initWorld(world),
    world?.rounds ?? 4,
    0,
    {},
    input.scope?.tenantId ?? null,
    topicId,
  )

  return id
}

/**
 * 给一个阶段登记它声明的介质。失败不抛——介质供不上不该让学生卡在阶段入口。
 *
 * 登记是同步的，生成是后台的（见 stage-supply 的第 4 条约束）：
 * 这里返回的是「登记时就能发现的毛病」，生成失败由那一行 status = failed 记着，
 * 界面上能看到，不在这里报错。
 *
 * `topicId` 决定要不要走「备课优先」：会话归属到具体那次课，就先看这次课
 * 有没有教师课前备好的成品（见 medium/lesson-prep）。备了直接读、零等待；
 * 没备则按下面的 brief 现场生成——两处的资料包出自同一个 buildSessionBrief，
 * 所以兜底不会让材料质量下降，只让没备课的课照常能上。
 */
async function supplyForStage(
  sessionId: string,
  mode: typeof schema.modes.$inferSelect,
  stage: Stage,
  scenario: SessionScenario,
  state: WorldState,
  totalRounds: number,
  crowdSize: number,
  strataLabels: Record<string, string>,
  tenantId: string | null,
  topicId: string | null = null,
): Promise<string[]> {
  if (!stage.media?.length) return []
  try {
    const bundle = crowdSize ? null : await loadSessionBundle(sessionId).catch(() => null)
    // 课次内容与备课走同一个加载器：现场生成的材料必须和课前备好的那一份口径一致，
    // 否则同一堂课会出现两份讲不同理论、材料不同的简报。
    const lesson = topicId
      ? await loadLessonContext({ topicId, tenantId }).catch(() => null)
      : null
    const result = await startStageSupply({
      sessionId,
      stage,
      tenantId,
      prepScope: topicId ? { topicId } : null,
      brief: buildSessionBrief({
        modeName: mode.name,
        modeDescription: mode.description,
        pedagogy: mode.pedagogy,
        scenario,
        state,
        totalRounds,
        stage,
        crowdSize: crowdSize || bundle?.crowd.length || 0,
        strataLabels: strataLabels || bundle?.strataLabels || {},
        lesson,
      }),
    })
    return result.warnings
  } catch (error) {
    return [`阶段介质登记失败：${error instanceof Error ? error.message : '未知错误'}`]
  }
}

export interface SessionBundle {
  session: typeof schema.sessions.$inferSelect
  mode: typeof schema.modes.$inferSelect
  world: WorldConfig | null
  stage: Stage | null
  /** 全部启用的阶段，按编排顺序；界面要靠它画出「这堂课有几步」 */
  stages: Stage[]
  roles: Role[]
  crowd: CrowdMember[]
  sampling: CrowdSampling
  strataLabels: Record<string, string>
  /** 人群画像；有它才能算偏离。没配画像的旧人群返回 null */
  crowdProfile: CrowdProfile | null
  scenario: SessionScenario
  /** 本阶段已供给的介质（读缓存，不调模型） */
  media: StageMediumView[]
  /** 本阶段人群的发声者智能体 key；本阶段没挂人群时为 null */
  crowdAgentKey: string | null
  /** 本阶段的教练智能体 key；没有配置教练时为 null（界面上不显示问答区） */
  coachAgentKey: string | null
}

export async function loadSessionBundle(sessionId: string): Promise<SessionBundle> {
  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
  if (!session) throw new Error('会话不存在')
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.id, session.mode_id)).limit(1)
  if (!mode) throw new Error('会话关联的教学模式已被删除')

  const stages = enabledStages(mode.stages as Stage[])
  const stage = stages[session.current_stage] ?? stages[0] ?? null
  const world = mode.world as WorldConfig | null

  let crowd: CrowdMember[] = []
  let sampling: CrowdSampling = { speakPerRound: 6, strategy: 'stratified' }
  let strataLabels: Record<string, string> = {}
  let crowdProfile: CrowdProfile | null = null
  let crowdAgentKey: string | null = null

  const crowdKeys = stage?.crowds ?? []
  if (crowdKeys.length) {
    const rows = await db
      .select()
      .from(schema.crowds)
      .where(and(inArray(schema.crowds.key, crowdKeys), eq(schema.crowds.status, 'active')))
    for (const row of rows) {
      crowd = [...crowd, ...((row.members ?? []) as CrowdMember[])]
      sampling = (row.sampling ?? sampling) as CrowdSampling
      const aggregation = (row.aggregation ?? {}) as { labels?: Record<string, string> }
      strataLabels = { ...strataLabels, ...(aggregation.labels ?? {}) }
      // 多个人群叠加时以第一个带画像的为准，避免维度体系互相打架
      if (!crowdProfile && row.profile) crowdProfile = row.profile as CrowdProfile
      // 发声者跟着人群走：人群定义里写了谁替他们说话，就是谁。
      // 这样同一个引擎换人群就换一套说话方式，不需要改任何代码。
      if (!crowdAgentKey && row.agent_key) crowdAgentKey = row.agent_key
    }
  }

  let roles: Role[] = []
  const roleKeys = stage?.roles ?? []
  if (roleKeys.length) {
    const rows = await db
      .select()
      .from(schema.roles)
      .where(and(inArray(schema.roles.key, roleKeys), eq(schema.roles.status, 'active')))
    roles = rows.map((row) => ({
      key: row.key,
      name: row.name,
      kind: row.kind as Role['kind'],
      agentKey: row.agent_key,
      persona: (row.persona ?? undefined) as Role['persona'],
      visibleState: (row.visible_state ?? undefined) as string[] | undefined,
      strategyVector: (row.strategy_vector ?? undefined) as Record<string, number> | undefined,
      trigger: (row.trigger ?? undefined) as Role['trigger'],
      theoryName: row.theory_name ?? undefined,
    }))
  }

  // 本阶段的教练：只读 key，不在这里调用它。
  // 解析失败只当作「这一阶段没有教练」——界面上少一个问答区，
  // 不该让整个会话打不开。
  const sessionAgent = createSessionAgentLoader(sessionId, (session.agent_versions ?? null) as AgentVersionMap | null)
  const coachAgentKey = await resolveCoachAgentKey(stage, sessionAgent).catch(() => null)

  return {
    session,
    mode,
    world,
    stage,
    stages,
    roles,
    crowd,
    sampling,
    strataLabels,
    crowdProfile,
    scenario: { ...DEFAULT_SCENARIO, ...((session.scenario ?? {}) as Partial<SessionScenario>) },
    media: await loadSessionMedia(sessionId, stage?.key).catch(() => []),
    crowdAgentKey,
    coachAgentKey,
  }
}

/**
 * 解析本阶段该由谁替人群说话。
 *
 * 顺序：阶段 agents 里 kind = crowd 的那个优先，其次人群定义自带的 agent_key。
 * 第一条让阶段可以显式指定发声者（同一批人，不同阶段由不同的人替他们说话）；
 * 第二条让「换人群就换说话方式」不需要改代码。
 */
async function resolveCrowdAgentKey(
  bundle: SessionBundle,
  loadAgent: (key: string) => Promise<ResolvedAgent>,
): Promise<string | null> {
  for (const key of bundle.stage?.agents ?? []) {
    if (!key) continue
    try {
      const agent = await loadAgent(key)
      if (agent.kind === 'crowd') return key
    } catch {
      // 这个 key 加载不了就试下一个；阶段里可能同时列了别的智能体
    }
  }
  return bundle.crowdAgentKey
}

export interface SubmitRoundResult {
  ok: boolean
  error?: string
  round?: number
  metrics?: { revenue: number; profit: number; conversionRate: number; units: number; campaignSpend: number }
  events?: MarketEvent[]
  strata?: { key: string; label: string; rate: number; population: number }[]
  crowdValidity?: CrowdValidityReport | null
  completed?: boolean
  /** 仅 campaign 引擎给出：三向流向、流失归因、方案诊断 */
  campaign?: {
    plan: CampaignPlan
    diagnosis: PlanDiagnosis
    segments: (SegmentFlow & { label: string })[]
    reasons: ReasonStat[]
  }
}

/**
 * 提交一轮决策。
 *
 * 决策的形状由模式的引擎决定：定价实验只管定价/投放/服务，
 * 营销方案模式还要选渠道与价值主张。campaignPlan 缺失时由默认值补齐——
 * 这样老页面只传三个数也能跑，但 UI 应当显式收集这两项。
 */
export async function submitRound(
  sessionId: string,
  decision: { price: number; campaignSpend: number; serviceQuality: number; channel?: string; claim?: string },
): Promise<SubmitRoundResult> {
  const bundle = await loadSessionBundle(sessionId)
  if (bundle.session.status !== 'active') return { ok: false, error: '会话已结束，不能再提交决策。' }
  const engine = bundle.world?.engine
  if (engine !== PRICING_ENGINE && engine !== CAMPAIGN_ENGINE) {
    return { ok: false, error: '当前模式的结算引擎不受支持。' }
  }
  // 没挂人群的阶段不结算：情境页是让学生读题的，提交决策没有数字人回应。
  if (!stageAcceptsDecision(bundle.stage)) {
    return { ok: false, error: '当前阶段不接收决策，请先进入下一阶段。' }
  }

  const state = (bundle.session.world_state ?? initWorld(bundle.world)) as WorldState
  const totalRounds = bundle.world?.rounds ?? 4
  if (state.round >= totalRounds) return { ok: false, error: '轮次已用尽，请查看复盘。' }

  // 判断下注课：这一轮没下注就不许结算。
  //
  // 这条闸门必须在结算之前——下注一旦可选，学生就会先看结果再回头补一注，
  // 偏差恒为零，这一课整堂失效。所以它不能做成页面上的提示，要做成服务层的拒绝。
  const betProblem = await requireBetBeforeRound(sessionId, state.round + 1)
  if (betProblem) return { ok: false, error: betProblem }

  const llmConfig = await loadCapabilityConfig('llm')
  const invoke = (messages: Parameters<typeof invokeLlm>[0], params: { temperature?: number; maxTokens?: number }) =>
    invokeLlm(messages, { config: llmConfig, temperature: params.temperature, maxTokens: params.maxTokens })

  // 理论候选：本阶段声明的理论体角色所关联的理论
  const theoryNames = bundle.roles.map((role) => role.theoryName).filter((name): name is string => Boolean(name))
  let theoryCandidates: TheoryCandidate[] = []
  if (theoryNames.length) {
    const db = await getDb()
    const rows = await db.select().from(schema.theories).where(inArray(schema.theories.name, theoryNames))
    theoryCandidates = rows.map((row) => ({
      name: row.name,
      coreQuestion: row.core_question,
      concepts: (row.key_concepts ?? []) as TheoryCandidate['concepts'],
      pitfalls: (row.pitfalls ?? []) as string[],
    }))
  }

  // 人群发声者不写死 key。
  //
  // 过去这里是 `stage.agents.find((key) => key === 'crowd_voice')`——硬编码一个 key。
  // 营销方案模式用的发声者是 campaign_voice（它必须引用流失归因，见 campaign-seeds.ts），
  // 于是 campaign 模式下 crowdAgent 恒为 undefined，人群发声静默缺失：
  // 结算照跑、角色照说、理论照浮现，唯独那 600 个人一句话都没说。
  // 这是教学能力缺失，不是显示问题——「数字人群回复」是这门课的核心。
  //
  // 现在的解析顺序：
  //   1. 本阶段 agents 里 kind = crowd 的那个（阶段可以显式指定谁替人群说话）
  //   2. 人群定义自带的 agent_key（人群的默认发声者）
  // 两者都为空才真的没有人发声。
  const agentVersions = (bundle.session.agent_versions ?? null) as AgentVersionMap | null
  const sessionAgent = createSessionAgentLoader(sessionId, agentVersions)
  const crowdAgentKey = await resolveCrowdAgentKey(bundle, sessionAgent)
  const crowdAgent = crowdAgentKey ? await sessionAgent(crowdAgentKey).catch(() => undefined) : undefined
  const theoryAgent = theoryCandidates.length ? await sessionAgent('theory_tutor').catch(() => undefined) : undefined

  const worldNarrative = `${bundle.scenario.industry ?? ''}${bundle.scenario.product ?? ''}市场，共 ${totalRounds} 轮决策。${bundle.mode.description ?? ''}`

  if (engine === CAMPAIGN_ENGINE) {
    return submitCampaignRound({ sessionId, bundle, state, totalRounds, decision, worldNarrative, sessionAgent, invoke, crowdAgent, theoryAgent, theoryCandidates })
  }

  const result = await runExperimentRound(
    {
      seed: bundle.session.seed,
      state,
      totalRounds,
      decision,
      market: {
        basePrice: bundle.scenario.basePrice,
        baseDemand: bundle.scenario.baseDemand,
        unitCost: bundle.scenario.unitCost,
        budget: bundle.scenario.budget,
        competitorStrength: bundle.scenario.competitorStrength,
      },
      crowd: bundle.crowd,
      sampling: bundle.sampling,
      strataLabels: bundle.strataLabels,
      roles: bundle.roles.filter((role) => role.kind === 'stakeholder'),
      crowdAgent,
      theoryAgent,
      theoryCandidates,
      crowdProfile: bundle.crowdProfile,
      worldNarrative: `${bundle.scenario.industry ?? ''}${bundle.scenario.product ?? ''}市场，共 ${totalRounds} 轮决策。${bundle.mode.description ?? ''}`,
    },
    { loadAgent: sessionAgent, invoke },
  )

  if (!result.accepted) return { ok: false, error: result.reason }

  const db = await getDb()
  // 返回值里的 completed 说的是「轮次用尽了」，界面据此收起表单；
  // 落库的 status 才用 sessionCompleted 判——还有后续阶段时不能写 completed。
  const completed = result.nextState.round >= totalRounds
  const status = sessionCompleted({
    round: result.nextState.round,
    totalRounds,
    stageIndex: bundle.session.current_stage,
    stageCount: bundle.stages.length,
  })
    ? 'completed'
    : 'active'
  await db.transaction(async (tx) => {
    await tx
      .update(schema.sessions)
      .set({ world_state: result.nextState, status, updated_at: new Date() })
      .where(eq(schema.sessions.id, sessionId))
    const rows: (typeof schema.messages.$inferInsert)[] = [
      {
        id: newId(),
        session_id: sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'student',
        speaker: bundle.session.student_name ?? '学生',
        content: `第 ${result.nextState.round} 轮决策：定价 ${decision.price}，投放 ${decision.campaignSpend}，服务质量 ${decision.serviceQuality}`,
        kind: 'decide',
        payload: decision,
      },
      {
        id: newId(),
        session_id: sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'system',
        speaker: 'settlement',
        content: `转化率 ${(result.metrics.conversionRate * 100).toFixed(1)}%，销量 ${result.metrics.units}，收入 ${Math.round(result.metrics.revenue)}，利润 ${Math.round(result.metrics.profit)}。`,
        kind: 'settle',
        payload: {
          metrics: result.metrics,
          strata: result.strata,
          // 定价实验只有「成交 / 未成交」两档，所以这里编的是二值流；
          // 营销方案那边编的是三向流（m/r/x）。两种流给前端的是同一个字段名，
          // 但字符集不同——组件按字符集判断该画哪一种，不靠 session 的 mode 猜。
          flow: sortByIncome(
            bundle.crowd,
            result.choices.map((row) => ({
              memberId: row.memberId,
              choice: row.converted ? 'converted' : 'lost',
            })),
          ).join(''),
        },
      },
    ]

    for (const event of result.events) {
      rows.push({
        id: newId(),
        session_id: sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'system',
        speaker: 'market',
        content: `${event.title}：${event.detail}`,
        kind: 'event',
        payload: event,
      })
    }
    for (const turn of result.roleTurns) {
      rows.push({
        id: newId(),
        session_id: sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'agent',
        speaker: turn.roleKey,
        content: turn.text,
        kind: 'chat',
        payload: { name: turn.name, stance: turn.stance },
      })
    }
    for (const voice of result.voices) {
      rows.push({
        id: newId(),
        session_id: sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'agent',
        speaker: `crowd:${voice.id}`,
        content: voice.text,
        kind: 'chat',
        payload: { name: voice.label, stance: voice.stance },
      })
    }
    for (const item of result.theory) {
      rows.push({
        id: newId(),
        session_id: sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'agent',
        speaker: 'theory',
        content: `${item.theory}：${item.point}\n反事实追问：${item.counterfactual}`,
        kind: 'theory',
        payload: item,
      })
    }
    if (result.crowdValidity) {
      // 代表性只在第一轮落一条：它是人群属性，不随决策变化。
      // 每轮都写一遍会让过程流被同一句话反复刷屏。
      if (result.nextState.round === 1) {
        rows.push({
          id: newId(),
          session_id: sessionId,
          stage_key: bundle.stage?.key ?? null,
          role: 'system',
          speaker: 'crowd',
          content: result.crowdValidity.summary,
          kind: 'validity',
          payload: result.crowdValidity,
        })
      }
    }

    if (result.takeaway) {
      rows.push({
        id: newId(),
        session_id: sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'agent',
        speaker: 'theory',
        content: `本轮要点：${result.takeaway}`,
        kind: 'theory',
        payload: { takeaway: result.takeaway },
      })
    }

    // 同一个事务里 now() 取的是事务开始时间，一轮里所有消息的 created_at 完全相同；
    // 而 listMessages 只按 created_at 排序，同刻的行谁先谁后并不稳定——
    // 现场表现是第二轮的「结算」可能排到「你的方案」前面，按轮次分组的界面
    // 就会把这一轮的结算算进上一轮。显式给每行递增 1ms，落库顺序就是阅读顺序。
    const stamp = Date.now()
    await tx.insert(schema.messages).values(rows.map((row, index) => ({ ...row, created_at: new Date(stamp + index) })))
  })

  // 审计是旁路：放在事务外，写不进去也不影响这一轮已经落库的结果
  await logAgentCalls(
    { key: 'experiment_round', version: 1 },
    result.calls,
    'ok',
    { sessionId },
  )

  // 判断下注课：结算完了才核对下注（必须晚于结算，早了就没有实际值可比）。
  // 非下注课时这一句是空操作——requireBetBeforeRound 已经保证了只有下注课才有 pending。
  await settlePendingBet({
    sessionId,
    round: result.nextState.round,
    overall: result.metrics.conversionRate,
    strata: result.strata.map((item) => ({ key: item.key, label: item.label, rate: item.rate })),
  })

  return {
    ok: true,
    round: result.nextState.round,
    metrics: result.metrics,
    events: result.events,
    strata: result.strata.map((item) => ({ key: item.key, label: item.label, rate: item.rate, population: item.population })),
    crowdValidity: result.crowdValidity,
    completed,
  }
}

export async function listMessages(sessionId: string) {
  const db = await getDb()
  return db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.session_id, sessionId))
    .orderBy(schema.messages.created_at)
}


export { labelsOf }

// ---------------------------------------------------------------------------
// 营销方案模式的一轮
//
// 与定价实验并列。落库的内容多两样：方案本身（渠道与主张）、
// 以及「谁因为什么没买」的归因——后者是这个模式存在的理由，
// 少了它，学生只能看到一个转化率，无法据此调整策略。
// ---------------------------------------------------------------------------

async function submitCampaignRound(ctx: {
  sessionId: string
  bundle: SessionBundle
  state: WorldState
  totalRounds: number
  decision: { price: number; campaignSpend: number; serviceQuality: number; channel?: string; claim?: string }
  worldNarrative: string
  sessionAgent: (key: string) => Promise<ResolvedAgent>
  invoke: (messages: Parameters<typeof invokeLlm>[0], params: { temperature?: number; maxTokens?: number }) => Promise<Awaited<ReturnType<typeof invokeLlm>>>
  crowdAgent?: ResolvedAgent
  theoryAgent?: ResolvedAgent
  theoryCandidates: TheoryCandidate[]
}): Promise<SubmitRoundResult> {
  const { bundle, state, totalRounds, decision } = ctx

  const plan: CampaignPlan = {
    price: decision.price,
    campaignSpend: decision.campaignSpend,
    serviceQuality: decision.serviceQuality,
    // 渠道与主张没传时给默认值而不是报错：老页面只传三个数也能跑。
    // 默认取便利店 + 性价比——它们对价格敏感客群最有效，不是随便挑的。
    channel: decision.channel ?? 'convenience',
    claim: decision.claim ?? 'value',
  }

  const result = await runCampaignRound(
    {
      seed: bundle.session.seed,
      state,
      totalRounds,
      plan,
      market: {
        basePrice: bundle.scenario.basePrice,
        baseDemand: bundle.scenario.baseDemand,
        unitCost: bundle.scenario.unitCost,
        budget: bundle.scenario.budget,
        rivalPrice: bundle.scenario.rivalPrice ?? Math.round(bundle.scenario.basePrice * 0.95),
        rivalStrength: bundle.scenario.competitorStrength ?? 0.5,
      },
      crowd: bundle.crowd,
      sampling: bundle.sampling,
      strataLabels: bundle.strataLabels,
      roles: bundle.roles.filter((role) => role.kind === 'stakeholder'),
      crowdAgent: ctx.crowdAgent,
      theoryAgent: ctx.theoryAgent,
      theoryCandidates: ctx.theoryCandidates,
      crowdProfile: bundle.crowdProfile,
      worldNarrative: ctx.worldNarrative,
    },
    { loadAgent: ctx.sessionAgent, invoke: ctx.invoke },
  )

  if (!result.accepted) return { ok: false, error: result.reason }

  const db = await getDb()
  // 同 pricing 分支：返回值说「轮次用尽」，落库状态才用 sessionCompleted 判
  const completed = result.nextState.round >= totalRounds
  const status = sessionCompleted({
    round: result.nextState.round,
    totalRounds,
    stageIndex: bundle.session.current_stage,
    stageCount: bundle.stages.length,
  })
    ? 'completed'
    : 'active'
  const { metrics } = result
  const channelLabel = CHANNELS.find((item) => item.key === plan.channel)?.label ?? plan.channel
  const claimLabel = CLAIMS.find((item) => item.key === plan.claim)?.label ?? plan.claim

  await db.transaction(async (tx) => {
    await tx
      .update(schema.sessions)
      .set({ world_state: result.nextState, status, updated_at: new Date() })
      .where(eq(schema.sessions.id, ctx.sessionId))

    const rows: (typeof schema.messages.$inferInsert)[] = [
      {
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'student',
        speaker: bundle.session.student_name ?? '学生',
        content: `第 ${result.nextState.round} 轮方案：定价 ${plan.price} 元，主力渠道「${channelLabel}」，主张「${claimLabel}」，投放 ${plan.campaignSpend} 元，服务质量 ${plan.serviceQuality}`,
        kind: 'decide',
        payload: plan,
      },
      {
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'system',
        speaker: 'settlement',
        content:
          `买我 ${(metrics.meShare * 100).toFixed(1)}%，买竞品 ${(metrics.rivalShare * 100).toFixed(1)}%，都不买 ${(metrics.exitShare * 100).toFixed(1)}%。` +
          `销量 ${metrics.units}，收入 ${Math.round(metrics.revenue)}，利润 ${Math.round(metrics.profit)}。`,
        kind: 'settle',
        payload: {
          metrics,
          diagnosis: result.diagnosis,
          segments: result.segments,
          reasons: result.reasons,
          // 逐人流向（点阵用）。
          //
          // 存成一条紧凑字符串而不是 600 个对象：消息表里每轮一条，
          // 八轮 × 每校每个班 × 几个班，对象数组会让这张表迅速膨胀，
          // 而这件事只需要「第 i 个人选了谁」——一个字符就够。
          //
          // 排序在这里做（按收入由低到高），不留给前端：
          // 前端拿不到这轮人群的收入分布，重算一次要重新抽样 600 人，
          // 既慢又可能与服务端结果不一致。排好再编码，位置就天然稳定，
          // 「同一批人、只换颜色」这件事才成立。
          flow: sortByIncome(bundle.crowd, result.choices).join(''),
        },
      },
    ]

    // 流失归因单独成条：它是学生下一步改方案的依据，混在结算消息里会被忽略。
    if (result.reasons.length) {
      rows.push({
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'system',
        speaker: 'attribution',
        content: `没买的人去了哪里：${result.reasons.map((r) => `${r.label} ${r.count} 人（${(r.share * 100).toFixed(0)}%）`).join('；')}`,
        kind: 'attribution',
        payload: { reasons: result.reasons, segments: result.segments },
      })
    }

    for (const event of result.events) {
      rows.push({
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'system',
        speaker: 'market',
        content: `${event.title}：${event.detail}`,
        kind: 'event',
        payload: event,
      })
    }
    for (const turn of result.roleTurns) {
      rows.push({
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'agent',
        speaker: turn.roleKey,
        content: turn.text,
        kind: 'chat',
        payload: { name: turn.name, stance: turn.stance },
      })
    }
    for (const voice of result.voices) {
      rows.push({
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'agent',
        speaker: `crowd:${voice.id}`,
        content: voice.text,
        kind: 'chat',
        payload: { name: voice.label, stance: voice.stance },
      })
    }
    for (const item of result.theory) {
      rows.push({
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'agent',
        speaker: 'theory',
        content: `${item.theory}：${item.point}\n反事实追问：${item.counterfactual}`,
        kind: 'theory',
        payload: item,
      })
    }
    if (result.crowdValidity && result.nextState.round === 1) {
      rows.push({
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'system',
        speaker: 'crowd',
        content: result.crowdValidity.summary,
        kind: 'validity',
        payload: result.crowdValidity,
      })
    }
    if (result.takeaway) {
      rows.push({
        id: newId(),
        session_id: ctx.sessionId,
        stage_key: bundle.stage?.key ?? null,
        role: 'agent',
        speaker: 'theory',
        content: `本轮要点：${result.takeaway}`,
        kind: 'theory',
        payload: { takeaway: result.takeaway },
      })
    }

    // 同一个事务里 now() 取的是事务开始时间，一轮里所有消息的 created_at 完全相同；
    // 而 listMessages 只按 created_at 排序，同刻的行谁先谁后并不稳定——
    // 现场表现是第二轮的「结算」可能排到「你的方案」前面，按轮次分组的界面
    // 就会把这一轮的结算算进上一轮。显式给每行递增 1ms，落库顺序就是阅读顺序。
    const stamp = Date.now()
    await tx.insert(schema.messages).values(rows.map((row, index) => ({ ...row, created_at: new Date(stamp + index) })))
  })

  await logAgentCalls({ key: 'campaign_round', version: 1 }, result.calls, 'ok', { sessionId: ctx.sessionId })

  // 判断下注课：核对这一轮的下注（与定价分支同一处时机：结算落库之后）
  await settlePendingBet({
    sessionId: ctx.sessionId,
    round: result.nextState.round,
    overall: metrics.conversionRate,
    strata: result.segments.map((item) => ({ key: item.segment, label: item.label, rate: item.size ? item.me / item.size : 0 })),
  })

  return {
    ok: true,
    round: result.nextState.round,
    metrics: {
      revenue: metrics.revenue,
      profit: metrics.profit,
      conversionRate: metrics.conversionRate,
      units: metrics.units,
      campaignSpend: metrics.campaignSpend,
    },
    events: result.events,
    strata: result.segments.map((s) => ({
      key: s.segment,
      label: s.label,
      rate: s.size ? s.me / s.size : 0,
      population: s.size,
    })),
    crowdValidity: result.crowdValidity,
    completed,
    campaign: {
      plan,
      diagnosis: result.diagnosis,
      segments: result.segments,
      reasons: result.reasons,
    },
  }
}

// ---------------------------------------------------------------------------
// 阶段推进：让 transition 真的决定什么时候交接
//
// 缺口：会话创建时直接跳到「第一个带人群的阶段」，之后 current_stage 再也没被写过。
// 阶段编排因此只是装饰——教师在装配器里排的顺序对学生没有任何影响，
// 排在最前面的情境阶段从未被学生看到过。
//
// 现在按 transition 交接：
//   student  学生自己点「进入下一阶段」
//   teacher  教师放行（课堂上由教师控制节奏）
//   auto     条件满足自动交接：上一阶段有结算引擎时，轮次用尽即进入下一阶段
//
// 带人群的阶段才允许提交决策：没有人群就没有结算，提交了也没有数字人回应。
// 这条限制让「阶段」有了实际约束力，而不只是页面上的一个标题。
// ---------------------------------------------------------------------------

export interface StageAdvanceResult {
  ok: boolean
  error?: string
  stageIndex?: number
  stageKey?: string
  /** 目标阶段新供给的介质 */
  media?: StageMediumView[]
  warnings?: string[]
}

/** 当前阶段能不能提交决策：带人群的阶段才有结算 */
export function stageAcceptsDecision(stage: Stage | null): boolean {
  return Boolean(stage?.crowds?.length)
}

/**
 * 把这一轮的选择按收入由低到高排成一张字符表（m=买我 / r=买竞品 / x=都不买）。
 *
 * 为什么排序在这里做而不是交给界面：
 *   界面拿不到这轮人群的收入分布，要重排就得再抽样一次 600 人——
 *   既慢，又可能与服务端结果不一致（同一 seed 虽然确定，但多一次抽样
 *   意味着多一处可能出错的地方）。
 *
 * 为什么按收入排：
 *   收入是这类人群身上最稳定的差异轴。排完之后图上会出现可见的横向分层，
 *   学生能直接读出「我的方案对哪一档收入的人有效」。按原序排列只是噪点。
 */
function sortByIncome(crowd: CrowdMember[], choices: { memberId: string; choice: string }[]): string[] {
  const incomeOf = new Map(crowd.map((member) => [member.id, member.income]))
  return choices
    .map((row) => ({ row, income: incomeOf.get(row.memberId) ?? 0 }))
    .sort((a, b) => a.income - b.income)
    .map(({ row }) =>
      row.choice === 'me'
        ? 'm'
        : row.choice === 'rival'
          ? 'r'
          : row.choice === 'converted'
            ? '1'
            : // 剩下的都归「没成交」：营销方案里的 exit、定价实验里的 lost。
              // 不写成 else-if 链的兜底，是因为将来再加一档流向时，
              // 静默归到这一档比抛错更容易在演示时穿帮——所以这里显式列了两种情况。
              row.choice === 'exit' || row.choice === 'lost'
              ? '0'
              : '0',
    )
}

export async function advanceStage(sessionId: string): Promise<StageAdvanceResult> {
  const db = await getDb()
  const bundle = await loadSessionBundle(sessionId)
  if (bundle.session.status !== 'active') return { ok: false, error: '会话已结束。' }

  const stages = bundle.stages
  const index = bundle.session.current_stage
  const current = stages[index]
  if (!current) return { ok: false, error: '当前阶段不存在。' }

  const next = stages[index + 1]
  if (!next) return { ok: false, error: '已经是最后一个阶段。' }

  // 带人群的阶段必须把轮次走完才能交接——不管 transition 写的是什么。
  //
  // 最初只对 transition = auto 做了这道检查，理由是「auto 才需要自动判定」。
  // 但三个案例的 decide 阶段写的是 student（学生自己点），于是学生可以在第 1 轮之后
  // 直接跳进诊断幕——而诊断幕要他「说清那一轮的流失原因」，他只跑了一轮。
  // transition 决定的是「谁来点」，不该决定「能不能点」：能不能交接是教学约束，
  // 由阶段带不带人群决定。
  if (stageAcceptsDecision(current)) {
    const state = (bundle.session.world_state ?? initWorld(bundle.world)) as WorldState
    const totalRounds = bundle.world?.rounds ?? 4
    if (state.round < totalRounds) {
      return { ok: false, error: `还有 ${totalRounds - state.round} 轮没有提交，提交完才能进入下一阶段。` }
    }
  }

  // 走到最后一个阶段时，会话才真的结束。
  // 判据与 submitRound 一致：轮次用尽 + 已在最后一幕。少一条都会让「已完成」
  // 与「还有下一步」互相矛盾——那正是阶段推进修掉的第一个 bug 的反面。
  const state = (bundle.session.world_state ?? initWorld(bundle.world)) as WorldState
  const totalRounds = bundle.world?.rounds ?? 4
  const finished = sessionCompleted({
    round: state.round,
    totalRounds,
    stageIndex: index + 1,
    stageCount: stages.length,
  })

  await db
    .update(schema.sessions)
    .set({
      current_stage: index + 1,
      status: finished ? 'completed' : 'active',
      updated_at: new Date(),
    })
    .where(eq(schema.sessions.id, sessionId))

  const warnings = await supplyForStage(
    sessionId,
    bundle.mode,
    next,
    bundle.scenario,
    state,
    totalRounds,
    bundle.crowd.length,
    bundle.strataLabels,
    bundle.session.tenant_id ?? null,
    bundle.session.class_id ?? null,
  )

  const media = await loadSessionMedia(sessionId, next.key).catch(() => [])
  return { ok: true, stageIndex: index + 1, stageKey: next.key, media, warnings }
}
