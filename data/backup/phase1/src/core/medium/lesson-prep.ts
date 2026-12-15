// ---------------------------------------------------------------------------
// 备课包：教师在课前把一次主题课要用的介质备好，学生进阶段时零等待
//
// 解决的是一个能算出数字的问题：一份 14000 token 的教学页实测要 200 秒以上。
// 60 个学生同时进入第一个阶段，就是 60 次并发的 200 秒——端点排队，
// 课堂卡在第一幕，而这 200 秒本来该用来读题和做第一个决策。
// 备课把这段等待挪到课前。
//
// ── 备课挂在哪：主题课，不是班 ──
//
// 旧模型里这张表是「班 + 模式」：同一门课教三个班，就备三遍。
// 那是因为系统里没有「第几次课」这条记录，教师能指的只有班和模式。
//
// 有了「课程 → N 次主题课」之后，备课的对象就是那一次课本身：
// 平行班上的是同一节课的同一份材料，备一次三个班都能用。
// 于是唯一键从 (class_id, mode_key, stage_key, medium_key) 变成
// (topic_id, stage_key, medium_key)。
//
// ── 什么能备、什么不能备 ──
//
// 判据只有一条，但它必须是静态算出来的，不能靠运行时碰运气：
//
//   阶段排在「第一个带人群的阶段」之前 → 进入它时本局不可能有结算
//                                       → 资料与课前完全一样 → 可以备
//   阶段排在它之后                     → 资料取决于学生自己做了什么
//                                       → 只能现场生成
//
// 三个案例里 brief 幕在第一档，decide / diagnose / validity / review 在第二档。
// 所以备课省掉的是「开场那 200 秒」，而诊断书、复盘仍然贴着学生自己的结果——
// 这不是折中，而是必须：让诊断书也备好，它就会变成一份与学生无关的通用稿，
// 而那正是「数字人群回复」这门课要消灭的东西。
//
// 所以材料册里两档都列出来，但第二档只标「课堂上现场生成」、不给生成按钮。
// 列它是因为教师需要知道「这次课一共有几份材料、哪几份要等学生」；
// 不给按钮是因为提前生成一份通用稿比没有更糟。
//
// ── 与运行时供给的关系 ──
//
// 备课优先，运行时兜底（stage-supply 的 startStageSupply）：
//   有备好的成品 → 直接读，零等待
//   没备 / 备失败了 → 按本堂课事实现场生成，课堂不断档
//
// 两者的资料来源在第一档阶段上完全相同（都还没有结算），
// 所以这条兜底不会让材料质量下降，只会让没备课的课照常能上。
// ---------------------------------------------------------------------------

import { and, desc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { loadAgent } from '../runtime/agent-repository'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { generateBrief } from './brief'
import { generateHtmlMedium } from './html'
import { logAgentCalls } from '../audit/service'
import { buildSessionBrief } from './session-brief'
import { loadLessonContext } from './lesson-context'
import type { LessonContext } from './session-brief'
import { DEFAULT_SCENARIO, type SessionScenario } from '../experiment/scenario'
import type { LessonBrief } from '../course/service'
import type { ChatMessage, InvokeResult, ResolvedAgent, Stage, WorldState } from '../types'

export type PrepStatus = 'pending' | 'generating' | 'generated' | 'failed'

/**
 * 这一份材料属于哪一类。默认值是 classroom，所以本文件里所有既有调用
 * 不用改就自动只读课堂介质——而这是必须的：学习介质的 stage_key 恒为
 * 'study'，不按 scope 收窄的话，一个真的叫 study 的课堂阶段会去读到
 * 学习介质的行，学生在那一幕拿到一份课后阅读。
 */
export type PrepScope = 'classroom' | 'study'

export interface PrepRow {
  id: string
  topicId: string
  stageKey: string
  mediumKey: string
  mediumInstanceId: string | null
  status: PrepStatus
  error: string | null
  intent: string | null
  createdAt: Date
}

export interface PrepSlot {
  stageKey: string
  stageTitle: string
  mediumKey: string
  mediumName: string
  container: 'html' | 'json' | 'audio'
  /** 备好的成品 id；generating / failed 时为空 */
  instanceId: string | null
  status: PrepStatus | 'empty'
  error?: string
  /** 现状说明，给界面上那一行灰字用 */
  note?: string
  /** 能不能提前备。false = 必须等学生跑出结果，材料册里只列不生成 */
  preparable: boolean
}

// ---------------------------------------------------------------------------
// 哪些阶段可以备课
// ---------------------------------------------------------------------------

/**
 * 第一个带人群的阶段下标；没有带人群的阶段时返回 stages.length（全部可备）。
 *
 * 「带人群」是判据而不是「有 world」：带人群的阶段才会结算，
 * 结算才会产生「本局事实」。纯对话模式没有结算，所有阶段都能备。
 */
export function firstSettledIndex(stages: Stage[]): number {
  const index = stages.findIndex((stage) => (stage.crowds ?? []).length > 0)
  return index === -1 ? stages.length : index
}

/** 这个阶段能不能备课：排在第一次结算之前 */
export function isPreparable(stages: Stage[], stageKey: string): boolean {
  const enabled = stages.filter((stage) => stage.enabled !== false)
  const index = enabled.findIndex((stage) => stage.key === stageKey)
  if (index === -1) return false
  return index < firstSettledIndex(enabled)
}

/** 可备阶段里声明了哪些介质（教师能勾的清单就来自这里） */
export function preparableSlots(stages: Stage[]): { stageKey: string; stageTitle: string; mediumKeys: string[] }[] {
  const enabled = stages.filter((stage) => stage.enabled !== false)
  const limit = firstSettledIndex(enabled)
  return enabled
    .slice(0, limit)
    .filter((stage) => (stage.media ?? []).length > 0)
    .map((stage) => ({
      stageKey: stage.key,
      stageTitle: stage.title,
      mediumKeys: (stage.media ?? []).filter(Boolean),
    }))
}

/**
 * 全部阶段声明的介质，按阶段顺序，带「能不能提前备」。
 *
 * 材料册要的是完整一册（含只列不生成的那几份），所以它需要比
 * preparableSlots 更全的清单。两个函数共用同一套阶段遍历，
 * 判定仍然只有 isPreparable 一处实现。
 */
export function stageMediaSlots(stages: Stage[]): {
  stageKey: string
  stageTitle: string
  preparable: boolean
  mediumKeys: string[]
}[] {
  const enabled = stages.filter((stage) => stage.enabled !== false)
  return enabled
    .filter((stage) => (stage.media ?? []).length > 0)
    .map((stage) => ({
      stageKey: stage.key,
      stageTitle: stage.title,
      preparable: isPreparable(enabled, stage.key),
      mediumKeys: (stage.media ?? []).filter(Boolean),
    }))
}

// ---------------------------------------------------------------------------
// 课前资料包
// ---------------------------------------------------------------------------

/**
 * 课前资料包：与运行时第一档阶段用的是同一个函数、同一份资料。
 *
 * 复用 buildSessionBrief 而不是另写一份，是这里最要紧的一条：
 * 两处各写一遍，迟早出现「备的材料和现场生成的对不上」——
 * 学生看到一份讲 600 人市场的材料，另一份讲 240 人，而他上的是同一堂课。
 * 传一个 round = 0 的空状态，buildSessionBrief 自己会走「还没有提交任何方案」那一支。
 */
export function buildPrepBrief(input: {
  modeName: string
  modeDescription?: string | null
  pedagogy?: string | null
  scenario: SessionScenario
  stage: Stage
  crowdSize: number
  strataLabels: Record<string, string>
  totalRounds: number
  /** 教师写给生成器的教学意图 */
  intent?: string | null
  /** 这次课是第几次、叫什么——生成器需要知道语境，否则会写成通用教学页 */
  lessonLabel?: string
  courseName?: string | null
  /** 编排智能体给这份介质单独写的要点（成套生成时才有） */
  brief?: string | null
  /** 这次课的内容：摘要、核心内容、绑定的理论与案例。备课必须带上它 */
  lesson?: LessonContext | null
}): Record<string, unknown> {
  const emptyState: WorldState = { round: 0, variables: {}, history: [] }
  const brief = buildSessionBrief({
    modeName: input.modeName,
    modeDescription: input.modeDescription,
    pedagogy: input.pedagogy,
    scenario: input.scenario,
    state: emptyState,
    totalRounds: input.totalRounds,
    stage: input.stage,
    crowdSize: input.crowdSize,
    strataLabels: input.strataLabels,
    lesson: input.lesson,
  })

  // 教师的意图放在最外层、字段名直白：生成器读到的是整包 JSON，
  // 字段名写清楚比藏在某个嵌套结构里更可能被真的采纳。
  const extra: Record<string, unknown> = {}
  if (input.courseName || input.lessonLabel) {
    extra['课程与课次'] = [input.courseName, input.lessonLabel].filter(Boolean).join(' · ')
  }
  if (input.brief?.trim()) {
    extra['本份材料的要求'] = input.brief.trim()
  }
  if (input.intent?.trim()) {
    extra['教师意图'] = input.intent.trim()
    extra['意图说明'] = '这是任课教师为本堂课写下的要求，优先级高于上面的一般性描述。'
  }
  return Object.keys(extra).length ? { ...brief, ...extra } : brief
}

// ---------------------------------------------------------------------------
// 读
// ---------------------------------------------------------------------------

export async function loadPreps(tenantId: string, topicId: string, scope: PrepScope = 'classroom'): Promise<PrepRow[]> {
  const db = await getDb()
  const rows = await db
    .select()
    .from(schema.lessonPreps)
    .where(
      and(
        eq(schema.lessonPreps.tenant_id, tenantId),
        eq(schema.lessonPreps.topic_id, topicId),
        eq(schema.lessonPreps.scope, scope),
      ),
    )
  return rows.map(toRow)
}

const toRow = (row: typeof schema.lessonPreps.$inferSelect): PrepRow => ({
  id: row.id,
  topicId: row.topic_id,
  stageKey: row.stage_key,
  mediumKey: row.medium_key,
  mediumInstanceId: row.medium_instance_id ?? null,
  status: row.status as PrepStatus,
  error: row.error ?? null,
  intent: row.intent ?? null,
  createdAt: row.created_at,
})

/**
 * 材料册：这次课的全部介质，按阶段顺序，带各自的现状。
 *
 * 界面只渲染它，不再自己算可备判据——判据只能有一处实现，
 * 两处各算一次，界面上就会出现「列了一个不能备的槽位」这种事。
 *
 * 没有备课记录、或记录已失联（成品行被清理）的槽位统一标成 empty / failed，
 * 让教师一眼看出「哪些还没备」而不是「一片空白」。
 */
export async function loadPrepBoard(input: {
  tenantId: string
  topicId: string
  stages: Stage[]
}): Promise<PrepSlot[]> {
  const db = await getDb()
  const slots = stageMediaSlots(input.stages)
  if (!slots.length) return []

  const mediumKeys = [...new Set(slots.flatMap((slot) => slot.mediumKeys))]
  const defs = mediumKeys.length
    ? await db
        .select({
          key: schema.mediumDefs.key,
          name: schema.mediumDefs.name,
          container: schema.mediumDefs.container,
          status: schema.mediumDefs.status,
        })
        .from(schema.mediumDefs)
        .where(inArray(schema.mediumDefs.key, mediumKeys))
    : []
  const defOf = new Map(defs.map((def) => [def.key, def]))

  const preps = await loadPreps(input.tenantId, input.topicId)
  const prepOf = new Map(preps.map((row) => [`${row.stageKey}:${row.mediumKey}`, row]))

  const board: PrepSlot[] = []
  for (const slot of slots) {
    for (const mediumKey of slot.mediumKeys) {
      const definition = defOf.get(mediumKey)
      const prep = prepOf.get(`${slot.stageKey}:${mediumKey}`)
      board.push({
        stageKey: slot.stageKey,
        stageTitle: slot.stageTitle,
        mediumKey,
        mediumName: definition?.name ?? mediumKey,
        container: (definition?.container ?? 'html') as 'html' | 'json' | 'audio',
        instanceId: prep?.mediumInstanceId ?? null,
        status: prep ? prep.status : 'empty',
        error: prep?.error ?? undefined,
        preparable: slot.preparable,
        note: !definition
          ? '介质定义不存在，先到介质管理里补上。'
          : definition.status !== 'active'
            ? '这份介质已停用，不能生成。'
            : slot.preparable
              ? undefined
              : '这一阶段要等学生跑出结果之后才有内容，只能课堂上现场生成。',
      })
    }
  }
  return board
}

/**
 * 给运行时供给用：这次课的这个阶段，有没有备好的成品。
 *
 * 只返回 generated 且成品还在的那一行。generating / failed 都返回 null，
 * 让调用方走现场生成——这正是「备课优先、运行时兜底」里兜底那一半。
 */
export async function findPreppedMedium(input: {
  topicId: string
  stageKey: string
  mediumKey: string
}): Promise<{ instanceId: string } | null> {
  const db = await getDb()
  const [row] = await db
    .select()
    .from(schema.lessonPreps)
    .where(
      and(
        eq(schema.lessonPreps.topic_id, input.topicId),
        // 运行时只认课堂介质：学习介质不挂阶段，学生进入某一幕时供给的
        // 永远是 classroom 那一类。不收窄的话，一个叫 study 的阶段会拿到课后阅读。
        eq(schema.lessonPreps.scope, 'classroom'),
        eq(schema.lessonPreps.stage_key, input.stageKey),
        eq(schema.lessonPreps.medium_key, input.mediumKey),
      ),
    )
    .limit(1)
  if (!row || row.status !== 'generated' || !row.medium_instance_id) return null

  // 成品行可能被清理过：指着不存在的 id 会让学生看到一片空白，
  // 而空白的成因（备课包陈旧）在页面上没有任何线索。查一下再返回。
  const [instance] = await db
    .select({ id: schema.mediumInstances.id, status: schema.mediumInstances.status })
    .from(schema.mediumInstances)
    .where(eq(schema.mediumInstances.id, row.medium_instance_id))
    .limit(1)
  if (!instance || instance.status !== 'generated') return null

  return { instanceId: instance.id }
}

// ---------------------------------------------------------------------------
// 备：登记 + 后台生成
// ---------------------------------------------------------------------------

export interface StartPrepInput {
  tenantId: string
  /** 为哪一次主题课备 */
  topicId: string
  /**
   * 要备哪些「阶段:介质」；空数组表示把可备阶段声明的介质全部备一遍。
   * brief / styleKey 是成套生成时编排智能体逐份给出的，单份补备时可以不传。
   */
  slots?: { stageKey: string; mediumKey: string; brief?: string | null; styleKey?: string | null }[]
  intent?: string
  /**
   * 这一批材料用的表达风格；不传就用每种介质的默认风格。
   * 备课智能体会按内容形态推荐风格（速查卡要紧凑、简报要留白），
   * 推荐落不到生成链路的话，方案里的「风格」就只是一句好看的话。
   */
  styleKey?: string
  createdBy?: string | null
  /** 已有成品时是否重新生成（教师改完意图想再看一版） */
  force?: boolean
}

export interface StartPrepResult {
  /** 这一轮真的登记了的（跳过的不进这里） */
  started: PrepSlot[]
  /** 为什么某些没备：阶段不可备、介质没定义、已有成品等 */
  skipped: string[]
}

/**
 * 登记备课任务并立刻返回；生成在后台跑。
 *
 * 与运行时供给同一条约束（见 stage-supply 第 4 条）：备课要生成十几份材料，
 * 同步 await 会让教师点一下按钮之后盯着转圈等半小时。
 * 所以登记一行 generating 就返回，界面上轮询状态。
 */
export async function startPrep(input: StartPrepInput): Promise<StartPrepResult> {
  const db = await getDb()

  const [lesson] = await db
    .select({
      id: schema.topics.id,
      courseId: schema.topics.course_id,
      seq: schema.topics.seq,
      title: schema.topics.title,
      modeKey: schema.topics.mode_key,
    })
    .from(schema.topics)
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))
    .limit(1)
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (!lesson.modeKey) throw new Error('这次课还没绑定教学模式，先去课程里排好')

  const mode = await resolveMode(input.tenantId, lesson.modeKey)
  if (!mode) throw new Error('找不到这个教学模式')

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  const preparable = preparableSlots(stages)
  if (!preparable.length) {
    throw new Error('这个模式没有可以提前备的阶段：它的每一个阶段都要等学生跑出结果之后才有内容。')
  }

  // 教师指定了哪些就备哪些；没指定就把可备阶段声明的介质全备一遍
  const wanted: { stageKey: string; mediumKey: string; brief?: string | null; styleKey?: string | null }[] =
    input.slots?.length
      ? input.slots
      : preparable.flatMap((slot) => slot.mediumKeys.map((mediumKey) => ({ stageKey: slot.stageKey, mediumKey })))

  const allowed = new Set(
    preparable.flatMap((slot) => slot.mediumKeys.map((mediumKey) => `${slot.stageKey}:${mediumKey}`)),
  )
  const skipped: string[] = []
  const targets: { stage: Stage; mediumKey: string; brief?: string | null; styleKey?: string | null }[] = []
  for (const item of wanted) {
    if (!allowed.has(`${item.stageKey}:${item.mediumKey}`)) {
      skipped.push(
        `「${item.stageKey} · ${item.mediumKey}」不能提前备：这一阶段的内容取决于学生自己跑出来的结果。`,
      )
      continue
    }
    const stage = stages.find((candidate) => candidate.key === item.stageKey)
    if (stage) targets.push({ stage, mediumKey: item.mediumKey, brief: item.brief, styleKey: item.styleKey })
  }

  const mediumKeys = [...new Set(targets.map((item) => item.mediumKey))]
  const defs = mediumKeys.length
    ? await db
        .select()
        .from(schema.mediumDefs)
        .where(and(inArray(schema.mediumDefs.key, mediumKeys), eq(schema.mediumDefs.status, 'active')))
    : []
  const defOf = new Map(defs.map((def) => [def.key, def]))

  const existing = await loadPreps(input.tenantId, input.topicId)
  const existingOf = new Map(existing.map((row) => [`${row.stageKey}:${row.mediumKey}`, row]))

  const started: PrepSlot[] = []
  const jobs: { prepId: string; stage: Stage; mediumKey: string; styleKey: string; brief?: string | null }[] = []

  for (const { stage, mediumKey, brief, styleKey: slotStyle } of targets) {
    const definition = defOf.get(mediumKey)
    if (!definition) {
      skipped.push(`介质 ${mediumKey} 不存在或已停用。`)
      continue
    }
    if (!definition.generator_agent_key) {
      skipped.push(`介质「${definition.name}」没有配置生成器智能体。`)
      continue
    }

    const key = `${stage.key}:${mediumKey}`
    const prior = existingOf.get(key)

    if (prior && prior.status === 'generated' && !input.force) {
      skipped.push(`「${stage.title} · ${definition.name}」已经备好，没有重新生成。`)
      continue
    }
    if (prior && prior.status === 'generating' && !input.force) {
      skipped.push(`「${stage.title} · ${definition.name}」正在生成中。`)
      continue
    }

    const prepId = prior?.id ?? newId()
    const styleKey = slotStyle?.trim() || input.styleKey?.trim() || definition.default_style_key || 'seminar'
    const values = {
      tenant_id: input.tenantId,
      topic_id: input.topicId,
      stage_key: stage.key,
      medium_key: mediumKey,
      status: 'generating',
      error: null,
      intent: input.intent?.trim() || null,
      params: {
        styleKey,
        agentKey: definition.generator_agent_key,
        brief: brief?.trim() || null,
      },
      created_by: input.createdBy ?? null,
      updated_at: new Date(),
    }

    if (prior) {
      // 同一行重置：换内容不换 id。堆版本会让「学生到底看哪一份」变成一个需要解释的问题。
      await db.update(schema.lessonPreps).set(values).where(eq(schema.lessonPreps.id, prepId))
    } else {
      await db.insert(schema.lessonPreps).values({ id: prepId, ...values }).onConflictDoNothing()
    }

    started.push({
      stageKey: stage.key,
      stageTitle: stage.title,
      mediumKey,
      mediumName: definition.name,
      container: definition.container as 'html' | 'json' | 'audio',
      instanceId: null,
      status: 'generating',
      preparable: true,
    })
    jobs.push({ prepId, stage, mediumKey, styleKey, brief })
  }

  // 资料包要在循环外算一次：同一节课的每份介质，资料是同一份
  const scenario: SessionScenario = { ...DEFAULT_SCENARIO, ...((mode.scenario ?? {}) as Partial<SessionScenario>) }
  const crowdSize = await loadCrowdSize(stages)
  const strataLabels = await loadStrataLabels(stages)
  const courseName = lesson.courseId ? await loadCourseName(lesson.courseId) : null
  const lessonLabel = lesson.seq ? `第 ${lesson.seq} 次课 · ${lesson.title}` : lesson.title
  // 课次内容（摘要 / 核心内容 / 绑定的理论与案例）在这里查一次，全批材料共用。
  // 查不到就留空：材料退化成「只有模式与市场」的那一支，不会因此备不成。
  const lessonContext = await loadLessonContext({
    topicId: input.topicId,
    tenantId: input.tenantId,
  }).catch(() => null)

  for (const job of jobs) {
    void generatePrep({
      prepId: job.prepId,
      tenantId: input.tenantId,
      topicId: input.topicId,
      modeName: mode.name,
      modeDescription: mode.description,
      pedagogy: mode.pedagogy,
      scenario,
      stage: job.stage,
      mediumKey: job.mediumKey,
      crowdSize,
      strataLabels,
      totalRounds: ((mode.world ?? null) as { rounds?: number } | null)?.rounds ?? 4,
      intent: input.intent,
      brief: job.brief,
      courseName,
      lessonLabel,
      lesson: lessonContext,
      styleKey: job.styleKey,
    }).catch(() => undefined)
  }

  return { started, skipped }
}

/** 同一 key 可能有平台内置与本校自有两条：本校那条优先 */
async function resolveMode(tenantId: string, modeKey: string): Promise<typeof schema.modes.$inferSelect | null> {
  const db = await getDb()
  const rows = await db
    .select()
    .from(schema.modes)
    .where(and(eq(schema.modes.key, modeKey), eq(schema.modes.status, 'active')))
    .limit(2)
  return rows.find((row) => row.tenant_id === tenantId) ?? rows[0] ?? null
}

async function loadCourseName(courseId: string): Promise<string | null> {
  const db = await getDb()
  const [row] = await db
    .select({ name: schema.courses.name })
    .from(schema.courses)
    .where(eq(schema.courses.id, courseId))
    .limit(1)
  return row?.name ?? null
}

async function loadCrowdSize(stages: Stage[]): Promise<number> {
  const keys = [...new Set(stages.flatMap((stage) => stage.crowds ?? []))]
  if (!keys.length) return 0
  const db = await getDb()
  const rows = await db.select({ members: schema.crowds.members }).from(schema.crowds).where(inArray(schema.crowds.key, keys))
  return rows.reduce((total, row) => total + ((row.members ?? []) as unknown[]).length, 0)
}

async function loadStrataLabels(stages: Stage[]): Promise<Record<string, string>> {
  const keys = [...new Set(stages.flatMap((stage) => stage.crowds ?? []))]
  if (!keys.length) return {}
  const db = await getDb()
  const rows = await db
    .select({ aggregation: schema.crowds.aggregation })
    .from(schema.crowds)
    .where(inArray(schema.crowds.key, keys))
  const labels: Record<string, string> = {}
  for (const row of rows) {
    const aggregation = (row.aggregation ?? {}) as { labels?: Record<string, string> }
    Object.assign(labels, aggregation.labels ?? {})
  }
  return labels
}

/**
 * 真正调模型生成一份备课介质，写进 medium_instances 并把 id 记回备课包。
 *
 * 失败一律落 status = failed + error，不静默：教师备课时看到「这份没备上、因为什么」，
 * 才决定是重试还是就这样上课。备课时静默失败，课堂上才会暴露，
 * 而那时已经来不及了——这是备课与运行时供给最不一样的地方。
 */
async function generatePrep(input: {
  prepId: string
  tenantId: string
  topicId: string
  modeName: string
  modeDescription?: string | null
  pedagogy?: string | null
  scenario: SessionScenario
  stage: Stage
  mediumKey: string
  crowdSize: number
  strataLabels: Record<string, string>
  totalRounds: number
  intent?: string
  brief?: string | null
  courseName?: string | null
  lessonLabel?: string
  /** 这次课的内容：摘要、核心内容、绑定的理论与案例 */
  lesson?: LessonContext | null
  styleKey?: string
}): Promise<void> {
  const db = await getDb()
  try {
    const [definition] = await db
      .select()
      .from(schema.mediumDefs)
      .where(and(eq(schema.mediumDefs.key, input.mediumKey), eq(schema.mediumDefs.status, 'active')))
      .limit(1)
    if (!definition) throw new Error(`介质 ${input.mediumKey} 不存在`)
    if (!definition.generator_agent_key) throw new Error('这份介质没有配置生成器智能体')

    const styleKey = input.styleKey?.trim() || definition.default_style_key || 'seminar'
    const agent = await loadAgent(definition.generator_agent_key, undefined, input.tenantId)
    const [style] = await db
      .select({ designSpec: schema.styles.design_spec, name: schema.styles.name })
      .from(schema.styles)
      .where(and(eq(schema.styles.key, styleKey), eq(schema.styles.status, 'active')))
      .limit(1)

    const llmConfig = await loadCapabilityConfig('llm')
    const timeoutFor = (maxTokens: number) => Math.min(600_000, Math.max(90_000, Math.round(maxTokens * 30)))
    const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
      invokeLlm(messages, {
        config: llmConfig,
        temperature: params.temperature,
        maxTokens: params.maxTokens ?? 2048,
        timeoutMs: timeoutFor(params.maxTokens ?? 2048),
      })

    const payload = buildPrepBrief({
      modeName: input.modeName,
      modeDescription: input.modeDescription,
      pedagogy: input.pedagogy,
      scenario: input.scenario,
      stage: input.stage,
      crowdSize: input.crowdSize,
      strataLabels: input.strataLabels,
      totalRounds: input.totalRounds,
      intent: input.intent,
      brief: input.brief,
      courseName: input.courseName,
      lessonLabel: input.lessonLabel,
      lesson: input.lesson,
    })
    const styleSpec = style?.designSpec ?? style?.name ?? '清晰、克制、适合投影'
    const container = definition.container as 'html' | 'json' | 'audio'
    const contract = (definition.html_contract ?? null) as { intent: string; requirements: string[] } | null

    let content: unknown
    let title: string
    let calls: Parameters<typeof logAgentCalls>[1]
    let contractResult: string

    if (container === 'html') {
      const result = await generateHtmlMedium(agent, { source: payload, style: styleSpec, contract }, invoke)
      content = { html: result.html }
      title = `${input.lessonLabel ?? input.modeName} · ${input.stage.title} · ${definition.name}`
      calls = result.calls
      contractResult = result.retries === 0 ? 'ok' : 'retried'
    } else if (input.mediumKey === 'lesson_brief') {
      const result = await generateBrief(agent, payload, styleSpec, invoke)
      content = result.brief
      title = result.brief.title
      calls = result.calls
      contractResult = result.contractResult
    } else {
      const result = await runAgent<Record<string, unknown>>(
        agent,
        { source: JSON.stringify(payload, null, 2), style: styleSpec, params: '{}' },
        invoke,
      )
      content = result.data
      title =
        typeof result.data?.title === 'string' && result.data.title.trim()
          ? result.data.title.trim()
          : `${input.lessonLabel ?? input.modeName} · ${input.stage.title} · ${definition.name}`
      calls = result.calls
      contractResult = result.result
    }

    const instanceId = newId()
    await db.insert(schema.mediumInstances).values({
      id: instanceId,
      tenant_id: input.tenantId,
      // 产物挂在这次主题课上：材料册、课堂供给、以后的成绩页都靠这一列找回来
      topic_id: input.topicId,
      medium_key: definition.key,
      title,
      content,
      generator_agent_key: agent.key,
      generator_agent_version: agent.version,
      style_key: styleKey,
      // 溯源记到备课包上：这份材料是为哪次课、哪一阶段、哪一版意图备的
      params: { prepId: input.prepId, topicId: input.topicId, stageKey: input.stage.key, intent: input.intent ?? null },
      status: 'generated',
      created_by: null,
    })

    await db
      .update(schema.lessonPreps)
      .set({ status: 'generated', medium_instance_id: instanceId, error: null, updated_at: new Date() })
      .where(eq(schema.lessonPreps.id, input.prepId))

    await logAgentCalls(agent, calls, contractResult)
  } catch (error) {
    const message = error instanceof Error ? error.message : '生成失败'
    await db
      .update(schema.lessonPreps)
      .set({ status: 'failed', error: message, updated_at: new Date() })
      .where(eq(schema.lessonPreps.id, input.prepId))
      .catch(() => undefined)
  }
}

// ---------------------------------------------------------------------------
// 删
// ---------------------------------------------------------------------------

/** 撤掉一份备课成品（教师觉得这一版不行）。删掉后学生进阶段会走现场生成。 */
export async function removePrep(input: { tenantId: string; prepId: string }): Promise<void> {
  const db = await getDb()
  const [row] = await db
    .select()
    .from(schema.lessonPreps)
    .where(and(eq(schema.lessonPreps.id, input.prepId), eq(schema.lessonPreps.tenant_id, input.tenantId)))
    .limit(1)
  if (!row) throw new Error('找不到这份备课材料')
  await db.delete(schema.lessonPreps).where(eq(schema.lessonPreps.id, row.id))
}

/**
 * 按「槽位」撤掉一份备课成品。
 *
 * 界面上教师看到的是「brief 幕 · 课堂简报」，不是某个 id——
 * 让表单回传一个内部 id，等于把存储细节漏到页面上，还会在
 * 「教师开两个标签页、其中一个已经撤过」时给出一个看不懂的错误。
 * 按槽位撤，撤一个不存在的槽位就是「已经没了」，可以直接当成功。
 */
export async function removePrepBySlot(input: {
  tenantId: string
  topicId: string
  stageKey: string
  mediumKey: string
  scope?: PrepScope
}): Promise<boolean> {
  const db = await getDb()
  const rows = await db
    .delete(schema.lessonPreps)
    .where(
      and(
        eq(schema.lessonPreps.tenant_id, input.tenantId),
        eq(schema.lessonPreps.topic_id, input.topicId),
        eq(schema.lessonPreps.scope, input.scope ?? 'classroom'),
        eq(schema.lessonPreps.stage_key, input.stageKey),
        eq(schema.lessonPreps.medium_key, input.mediumKey),
      ),
    )
    .returning({ id: schema.lessonPreps.id })
  return rows.length > 0
}

// ---------------------------------------------------------------------------
// 备课进度（备课台用）
// ---------------------------------------------------------------------------

export interface LessonPrepProgress {
  lessonId: string
  courseId: string | null
  courseName: string | null
  seq: number | null
  title: string
  modeKey: string | null
  modeName: string | null
  status: 'draft' | 'ready'
  /** 可提前备的份数（分母） */
  total: number
  generated: number
  generating: number
  failed: number
  /** 课堂上现场生成的份数：只列出来，永远不进分母 */
  runtimeOnly: number
  /**
   * 学习介质那一栏。分母是这次课配的清单份数（全部可课前备），
   * 清单为空时四个数都是 0——那不是「没备」，是「还没配」。
   */
  studyTotal: number
  studyGenerated: number
  studyGenerating: number
  studyFailed: number
  /** 有没有正在跑的，决定界面上要不要轮询 */
  running: boolean
  /** 这一次课最近一次备课留下的意图 */
  intent: string | null
}

/**
 * 备课进度：一批主题课各备到了什么程度。
 *
 * 分母用可备判据现算（preparableSlots），不读任何缓存：
 * 模式改了阶段顺序之后，缓存里的分母就是错的，而错的方向恰好是
 * 「显示已备 3/3，其实可备 5 份」——教师会以为备全了，上课才发现缺两份。
 */
export async function loadPrepProgress(input: {
  tenantId: string
  lessons: LessonBrief[]
}): Promise<LessonPrepProgress[]> {
  const lessonIds = input.lessons.map((lesson) => lesson.id)
  if (!lessonIds.length) return []
  const db = await getDb()

  const prepRows = await db
    .select({
      topicId: schema.lessonPreps.topic_id,
      scope: schema.lessonPreps.scope,
      stageKey: schema.lessonPreps.stage_key,
      mediumKey: schema.lessonPreps.medium_key,
      mediumInstanceId: schema.lessonPreps.medium_instance_id,
      status: schema.lessonPreps.status,
      intent: schema.lessonPreps.intent,
    })
    .from(schema.lessonPreps)
    .where(and(eq(schema.lessonPreps.tenant_id, input.tenantId), inArray(schema.lessonPreps.topic_id, lessonIds)))
    .orderBy(desc(schema.lessonPreps.updated_at))

  // 学习介质清单（topics.study_media）：分母来自这一列，而不是来自任何可备判据。
  // 学习介质不挂阶段、全部可课前备，所以它的分母就是清单里有效项的条数。
  const studyRows = await db
    .select({ topicId: schema.topics.id, studyMedia: schema.topics.study_media })
    .from(schema.topics)
    .where(inArray(schema.topics.id, lessonIds))
  const studyKeysOf = new Map(
    studyRows.map((row) => [
      row.topicId,
      (Array.isArray(row.studyMedia) ? row.studyMedia : [])
        .map((entry) => (entry as { mediumKey?: unknown } | null)?.mediumKey)
        .filter((key): key is string => typeof key === 'string' && key.trim().length > 0)
        .map((key) => key.trim()),
    ]),
  )

  // 成品可能已被清理：指着不存在的 id 等于没备。判据与 findPreppedMedium 一致。
  const instanceIds = [...new Set(prepRows.map((row) => row.mediumInstanceId).filter((id): id is string => Boolean(id)))]
  const alive = new Set(
    instanceIds.length
      ? (
          await db
            .select({ id: schema.mediumInstances.id })
            .from(schema.mediumInstances)
            .where(and(inArray(schema.mediumInstances.id, instanceIds), eq(schema.mediumInstances.status, 'generated')))
        ).map((row) => row.id)
      : [],
  )

  const prepOf = new Map<string, (typeof prepRows)[number]>()
  for (const row of prepRows) {
    const key = `${row.topicId}|${row.scope}|${row.stageKey}|${row.mediumKey}`
    if (!prepOf.has(key)) prepOf.set(key, row)
  }

  const countOf = (prep: (typeof prepRows)[number] | undefined): 'generated' | 'generating' | 'failed' | 'empty' => {
    if (!prep) return 'empty'
    if (prep.status === 'generated') {
      // 成品行可能已被清理：指着不存在的 id 等于没备。判据与 findPreppedMedium 一致。
      return prep.mediumInstanceId && alive.has(prep.mediumInstanceId) ? 'generated' : 'failed'
    }
    if (prep.status === 'generating' || prep.status === 'pending') return 'generating'
    return 'failed'
  }

  return input.lessons.map((lesson) => {
    const slots = preparableSlots(lesson.stages)
    const all = stageMediaSlots(lesson.stages)
    const runtimeOnly = all
      .filter((slot) => !slot.preparable)
      .reduce((total, slot) => total + slot.mediumKeys.length, 0)

    let total = 0
    let generated = 0
    let generating = 0
    let failed = 0
    let intent: string | null = null

    for (const slot of slots) {
      for (const mediumKey of slot.mediumKeys) {
        total += 1
        const prep = prepOf.get(`${lesson.id}|classroom|${slot.stageKey}|${mediumKey}`)
        if (!prep) continue
        if (!intent && prep.intent) intent = prep.intent
        const state = countOf(prep)
        if (state === 'generated') generated += 1
        else if (state === 'generating') generating += 1
        else if (state === 'failed') failed += 1
      }
    }

    // 学习介质：清单里的每一份都进分母。它没有「只能现场生成」这一档，
    // 所以这里不需要判据，只需要按清单数。
    const studyKeys = studyKeysOf.get(lesson.id) ?? []
    let studyGenerated = 0
    let studyGenerating = 0
    let studyFailed = 0
    for (const mediumKey of studyKeys) {
      const prep = prepOf.get(`${lesson.id}|study|study|${mediumKey}`)
      if (!intent && prep?.intent) intent = prep.intent
      const state = countOf(prep)
      if (state === 'generated') studyGenerated += 1
      else if (state === 'generating') studyGenerating += 1
      else if (state === 'failed') studyFailed += 1
    }

    return {
      lessonId: lesson.id,
      courseId: lesson.courseId,
      courseName: lesson.courseName,
      seq: lesson.seq,
      title: lesson.title,
      modeKey: lesson.modeKey,
      modeName: lesson.modeName,
      status: lesson.status,
      total,
      generated,
      generating,
      failed,
      runtimeOnly,
      studyTotal: studyKeys.length,
      studyGenerated,
      studyGenerating,
      studyFailed,
      running: generating > 0 || studyGenerating > 0,
      intent,
    }
  })
}

/** 等备课包全部生成完（脚本与测试用；页面靠轮询） */
export async function waitPreps(
  tenantId: string,
  topicId: string,
  options: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<PrepRow[]> {
  const deadline = Date.now() + (options.timeoutMs ?? 900_000)
  const interval = options.intervalMs ?? 2000
  while (Date.now() < deadline) {
    const rows = await loadPreps(tenantId, topicId)
    if (rows.length && rows.every((row) => row.status !== 'generating' && row.status !== 'pending')) return rows
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  return loadPreps(tenantId, topicId)
}

export type { ResolvedAgent, InvokeResult }
