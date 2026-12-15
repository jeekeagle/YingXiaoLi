// ---------------------------------------------------------------------------
// 学习介质：基于这次课的理论与教学目标生成、学生课前课后自己读的材料
//
// ── 它与课堂介质不是同一件事，这是整个模块存在的前提 ──
//
//   课堂介质 classroom                      学习介质 study
//   ───────────────────                      ──────────────
//   声明来源  模式的 stages[].media          课次的 topics.study_media
//   资料包    buildSessionBrief，含本局事实   只有教学目标 + 理论 + 案例，
//             （上一轮方案、结算、进度）      不含任何会话事实
//   供给时机  运行时按阶段调度；第一个带       全部可以课前备好
//             人群的阶段之后只能现场生成
//   唯一键    (topic, classroom, stage, medium)  (topic, study, 'study', medium)
//   排序/分母 按阶段顺序，isPreparable 判据    按教学目标顺序，全部计入分母
//
// 为什么不能合成一类：资料包不同（一份讲「你上一轮投了多少」，
// 一份根本不知道有这一局）、判据不同（一份看阶段排在哪，一份不看阶段）、
// 分母不同（一份有「只能现场生成」这一档，一份没有）。合成一类，
// 迟早出现「给一份课后阅读挂了某个阶段的 key」这种无法解释的行。
//
// ── 为什么资料包里绝不能有会话事实 ──
//
// 学习介质在课前就备好，那时这一局还没开始。如果把 round = 0 的空状态
// 传进 buildSessionBrief，生成器会照着那句「学生还没有提交任何方案」
// 写出「这是你进入实验的第一眼」——而这份材料学生是课后才读的，
// 那句话对他已经是错的了。所以这里不调用 buildSessionBrief，
// 而是另拼一份：课次内容复用 session-brief 的 lessonBlock（一字不差，
// 两类介质的课次内容必须相同），会话事实那一整段不要。
//
// ── 清单从哪来 ──
//
// 推荐（recommendStudyMedia）是智能体做的，但清单本身不是：
//   · mediumKey 必须落在平台介质定义里（没有生成器的介质生成了也渲染不出来）
//   · objectiveKeys 必须落在这次课的模式声明的目标里
//     （模型多说一条不相干的理论，学生就会以为那是这节课的内容）
// 收口与 kit.ts 的 normalizeKitOutput 同一个原则：模型只能在给定的集合里选。
//
// ── 一份学习介质要回答的问题 ──
//
// 「它服务于哪条教学目标」。没有这一列，生成器拿到的只是「生成一份概念图」，
// 备出来的材料与这次课无关。所以每一项都带 objectiveKeys，
// 而资料包里会写明这份材料要服务的那几条目标原文。
// ---------------------------------------------------------------------------

import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { loadAgent } from '../runtime/agent-repository'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { generateBrief } from './brief'
import { generateHtmlMedium } from './html'
import { logAgentCalls } from '../audit/service'
import { lessonBlock, type LessonContext } from './session-brief'
import { loadLessonContext } from './lesson-context'
import { loadLesson, type LessonBrief } from '../course/service'
import { loadPreps, stageMediaSlots, type PrepScope, type PrepStatus } from './lesson-prep'
import type { ChatMessage, LearningObjective } from '../types'

/** 学习介质不挂阶段：lesson_preps.stage_key 恒存这个值。唯一键里有 scope，所以不会与课堂阶段撞键。 */
export const STUDY_STAGE_KEY = 'study'

const STUDY_SCOPE: PrepScope = 'study'

// ---------------------------------------------------------------------------
// 清单的数据形状（topics.study_media）
// ---------------------------------------------------------------------------

export interface StudyMediaItem {
  /** 平台介质定义的 key；只能是已定义且启用的那几种 */
  mediumKey: string
  /** 服务于哪几条教学目标（modes.objectives 的 key）；至少一条 */
  objectiveKeys: string[]
  /** 这份材料要让学生能自己做出哪个判断 */
  focus?: string | null
  /** 写给生成器的具体要求 */
  intent?: string | null
}

/** 清单里混进脏数据的容忍度：只留结构正确的行，其余丢弃并记账 */
export function normalizeStudyMedia(
  raw: unknown,
  allowed: { mediumKeys: Set<string>; objectiveKeys: Set<string> },
): { items: StudyMediaItem[]; notes: string[] } {
  const notes: string[] = []
  const list = Array.isArray(raw) ? raw : []
  const seen = new Set<string>()
  const items: StudyMediaItem[] = []
  const droppedMedium: string[] = []
  const droppedObjective: string[] = []

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as { mediumKey?: unknown; objectiveKeys?: unknown; focus?: unknown; intent?: unknown }
    const mediumKey = typeof item.mediumKey === 'string' ? item.mediumKey.trim() : ''
    if (!mediumKey) continue
    if (!allowed.mediumKeys.has(mediumKey)) {
      droppedMedium.push(mediumKey)
      continue
    }
    // 同一份介质只留第一条：清单是「这次课配哪几份」，不是「同一个介质配几遍」。
    if (seen.has(mediumKey)) continue

    const objectiveKeys = (Array.isArray(item.objectiveKeys) ? item.objectiveKeys : [])
      .filter((key): key is string => typeof key === 'string' && allowed.objectiveKeys.has(key.trim()))
      .map((key) => key.trim())
    for (const key of Array.isArray(item.objectiveKeys) ? item.objectiveKeys : []) {
      if (typeof key === 'string' && !allowed.objectiveKeys.has(key.trim())) droppedObjective.push(key.trim())
    }
    // 说不清服务哪条目标的材料不要：它与这次课无关，备出来只是多一份要读的东西。
    if (!objectiveKeys.length) continue

    seen.add(mediumKey)
    items.push({
      mediumKey,
      objectiveKeys,
      focus: typeof item.focus === 'string' && item.focus.trim() ? item.focus.trim().slice(0, 300) : null,
      intent: typeof item.intent === 'string' && item.intent.trim() ? item.intent.trim().slice(0, 600) : null,
    })
  }

  if (droppedMedium.length) {
    notes.push(`清单里有 ${droppedMedium.length} 份平台没有定义或已停用的介质（${droppedMedium.slice(0, 3).join('、')}），已忽略。`)
  }
  if (droppedObjective.length) {
    notes.push(
      `清单里有 ${droppedObjective.length} 条教学目标 key 不属于这次课（${droppedObjective.slice(0, 3).join('、')}），已忽略。`,
    )
  }
  return { items, notes }
}

// ---------------------------------------------------------------------------
// 资料包
// ---------------------------------------------------------------------------

/**
 * 学习介质资料包。
 *
 * 与课堂介质资料包（buildPrepBrief）的差别只有一处，但是决定性的一处：
 * 这里没有「本局事实」。不传 round = 0 的空状态去调 buildSessionBrief——
 * 那会让生成器照着「学生还没有提交任何方案」写出一份开场材料，
 * 而这份材料学生是课后才读的，那句话对他已经是错的了。
 *
 * 课次内容那一段复用 session-brief 的 lessonBlock：两类介质讲的是同一节课，
 * 理论叫法、案例措辞必须一字不差。
 */
export function buildStudyBrief(input: {
  modeName: string
  modeDescription?: string | null
  objectives: LearningObjective[]
  /** 这一份服务于哪几条目标（只给这几条的原文，生成器才知道该往哪写） */
  objectiveKeys: string[]
  item: StudyMediaItem
  lesson: LessonContext | null
  intent?: string | null
}): Record<string, unknown> {
  const block: Record<string, unknown> = {
    kind: '这次课的学习材料',
    课程: input.modeName,
    课程说明: input.modeDescription ?? '',
    ...lessonBlock(input.lesson),
  }

  const served = input.objectives.filter((objective) => input.objectiveKeys.includes(objective.key))
  if (served.length) {
    block['这份材料要服务的教学目标'] = served.map((objective) => ({
      目标: objective.statement,
      层次: objective.level === 'method' ? '方法' : objective.level === 'theory' ? '理论' : '迁移',
      达成判据: objective.evidence,
    }))
    block['目标使用要求'] =
      '这份材料是为了让学生能自己做出上面这几条目标里的判断。' +
      '不要替学生下结论，不要把材料写成标准答案；他要读完之后自己说得出来。'
  }

  if (input.item.focus?.trim()) {
    block['这份材料要让学生做出的判断'] = input.item.focus.trim()
  }

  // 资料里没有任何一局的事实，这一点必须写明：
  // 生成器看到「市场：基准价 100、单位成本 45」就会写出「你上一轮定价多少」这类话，
  // 而这份材料的学生可能根本还没上这堂课。
  block['材料性质'] =
    '这是一份课前或课后的自学材料，不是课堂上的那一幕。' +
    '你不知道学生的任何一次决策、结算结果或课堂进度，因此不许出现' +
    '「你上一轮」「你的方案」「你刚才」这类指向某一次具体决策的说法。'

  const extra: Record<string, unknown> = {}
  const intent = input.intent?.trim() || input.item.intent?.trim()
  if (intent) {
    extra['本份材料的要求'] = intent
  }
  return Object.keys(extra).length ? { ...block, ...extra } : block
}

// ---------------------------------------------------------------------------
// 候选：平台全部介质定义
// ---------------------------------------------------------------------------

export interface StudyCandidate {
  mediumKey: string
  name: string
  description: string
  teachingFocus: string
  container: 'html' | 'json' | 'audio'
  defaultStyleKey: string | null
  /** 课堂用法里的 minutes = 0 表示这份介质本来就不是给课堂上用的 */
  classroomMinutes: number | null
}

/**
 * 候选清单：平台全部启用中的介质定义。
 *
 * 为什么课堂介质也是候选：学习介质要「辅助学生学习」，而不是「换一批没见过的形态」。
 * 平台有 19 种介质定义，其中只有 7 种被阶段引用过——剩下 12 种（概念图、判分练习、
 * 白话解读、案例拆解、播客稿、时间线、溯源理解…）正好是学习介质该用的那一批。
 * 让推荐智能体在全集里选，它才可能把一次课配得饱满。
 */
export async function loadStudyCandidates(): Promise<StudyCandidate[]> {
  const db = await getDb()
  const rows = await db
    .select({
      key: schema.mediumDefs.key,
      name: schema.mediumDefs.name,
      description: schema.mediumDefs.description,
      teachingFocus: schema.mediumDefs.teaching_focus,
      container: schema.mediumDefs.container,
      defaultStyleKey: schema.mediumDefs.default_style_key,
      classroom: schema.mediumDefs.classroom,
    })
    .from(schema.mediumDefs)
    .where(eq(schema.mediumDefs.status, 'active'))
    .orderBy(asc(schema.mediumDefs.name))

  return rows
    .filter((row) => Boolean(row.key))
    .map((row) => ({
      mediumKey: row.key,
      name: row.name,
      description: row.description ?? '',
      teachingFocus: row.teachingFocus ?? row.name,
      container: (row.container ?? 'html') as 'html' | 'json' | 'audio',
      defaultStyleKey: row.defaultStyleKey ?? null,
      classroomMinutes: (row.classroom as { minutes?: number } | null)?.minutes ?? null,
    }))
}

function describeCandidates(candidates: StudyCandidate[]): string {
  return candidates
    .map((candidate) =>
      [
        `- mediumKey: ${candidate.mediumKey}`,
        `  名称：${candidate.name}（${candidate.container === 'html' ? '页面' : candidate.container === 'json' ? '结构化' : '口播稿'}）`,
        `  是什么：${candidate.description || '—'}`,
        `  教学定位：${candidate.teachingFocus}`,
        candidate.classroomMinutes === 0 ? '  课堂内不占时间：本来就适合课前或课后自学' : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n')
}

// ---------------------------------------------------------------------------
// 推荐
// ---------------------------------------------------------------------------

export interface StudyRecommendation {
  items: StudyMediaItem[]
  summary: string
  notes: string[]
  /** agent = 智能体给的；rule = 模型不可用，按「每条目标配一份」的规则给 */
  source: 'agent' | 'rule'
  agentKey: string | null
  agentVersion: number | null
}

const cap = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value)

/**
 * 按教学目标推荐这次课的学习介质。
 *
 * 只读不写：可以在页面上反复调用，教师看方案、改清单、自己决定存不存。
 *
 * 降级必须存在（source = 'rule'）：模型不可用时如果直接报错，教师就永远
 * 配不上学习介质——而这件事本来有一个保守的正确答案（每条目标配一份最贴合的）。
 * 降级要在界面上说明，不能静默。
 */
export async function recommendStudyMedia(input: {
  tenantId: string
  topicId: string
  intent?: string
}): Promise<StudyRecommendation> {
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (!lesson.modeKey) throw new Error('这次课还没绑定教学模式，先去课程里排好')

  const objectives = lesson.objectives
  if (!objectives.length) {
    throw new Error('这个模式没有声明教学目标：学习介质是按目标配的，没有目标就配不出来。')
  }

  const candidates = await loadStudyCandidates()
  if (!candidates.length) throw new Error('平台上还没有可用的介质定义。')

  const lessonContext = await loadLessonContext({ topicId: input.topicId, tenantId: input.tenantId }).catch(() => null)
  const classroomKeys = [
    ...new Set(
      stageMediaSlots(lesson.stages).flatMap((slot) => slot.mediumKeys),
    ),
  ]

  const allowed = {
    mediumKeys: new Set(candidates.map((candidate) => candidate.mediumKey)),
    objectiveKeys: new Set(objectives.map((objective) => objective.key)),
  }

  let raw: unknown = null
  let degradedReason: string | undefined
  let agentKey: string | null = null
  let agentVersion: number | null = null

  try {
    const agent = await loadAgent('study_media_planner', undefined, input.tenantId)
    agentKey = agent.key
    agentVersion = agent.version
    const llmConfig = await loadCapabilityConfig('llm')
    const maxTokens = Math.max(1200, agent.params?.maxTokens ?? 1600)
    const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
      invokeLlm(messages, {
        config: llmConfig,
        temperature: params.temperature,
        maxTokens: params.maxTokens ?? maxTokens,
        timeoutMs: 180_000,
      })

    const result = await runAgent<Record<string, unknown>>(
      agent,
      {
        lessonLabel: lesson.seq ? `第 ${lesson.seq} 次课 · ${lesson.title}` : lesson.title,
        courseName: lesson.courseName ?? '',
        lessonSummary: cap(lesson.summary ?? '（未填写）', 300),
        coreContent: cap(lessonContext?.coreContent ?? '（未填写）', 1200),
        assets: describeLessonAssets(lessonContext),
        objectives: objectives
          .map((objective) => `- ${objective.key}：${objective.statement}（${objective.level}）`)
          .join('\n'),
        candidates: describeCandidates(candidates),
        classroomMedia: classroomKeys.length ? classroomKeys.join('、') : '（这个模式没有声明课堂介质）',
        intent: cap(input.intent?.trim() ?? '', 400),
      },
      invoke,
    )
    await logAgentCalls(agent, result.calls, result.result)
    if (result.data && typeof result.data === 'object') raw = result.data
    else degradedReason = '模型没有返回可用的清单结构'
  } catch (error) {
    degradedReason = cap(error instanceof Error ? error.message : '调用失败', 80)
  }

  const { items, notes } = normalizeStudyMedia(raw, allowed)

  // 降级：模型不可用或一条都没给出来时，按「每条目标配一份」给一份保守清单。
  // 宁可形态重复，也不要让教师面对一个空清单——空清单意味着这次课一份学习介质都没有。
  if (!items.length) {
    const rule = ruleBasedRecommendation(objectives, candidates, classroomKeys)
    return {
      items: rule,
      summary: '按每条教学目标配一份学习介质：模型暂不可用，先给一份保守清单，教师可自行增删。',
      notes: [
        ...notes,
        degradedReason ? `推荐智能体暂不可用（${degradedReason}），已改用规则推荐。` : '推荐智能体没有给出可用清单，已改用规则推荐。',
      ],
      source: 'rule',
      agentKey,
      agentVersion,
    }
  }

  const summary =
    typeof (raw as { summary?: unknown }).summary === 'string' && (raw as { summary: string }).summary.trim()
      ? cap((raw as { summary: string }).summary.trim(), 200)
      : `按这次课的教学目标配了 ${items.length} 份学习介质。`

  return { items, summary, notes, source: 'agent', agentKey, agentVersion }
}

function describeLessonAssets(lesson: LessonContext | null): string {
  if (!lesson) return '（这次课没有填写核心内容，也没有绑定理论与案例）'
  const lines: string[] = []
  const theories = lesson.theories ?? []
  const cases = lesson.cases ?? []
  if (theories.length) {
    lines.push('理论：')
    for (const theory of theories) lines.push(`  · ${theory.name}——${theory.gist}`)
  }
  if (cases.length) {
    lines.push('案例：')
    for (const item of cases) lines.push(`  · ${item.name}——${item.gist}`)
  }
  if (!lines.length) return '（这次课没有绑定理论与案例）'
  return lines.join('\n')
}

/**
 * 规则推荐：每条目标配一份，优先选「课堂上没用过」且「课堂内不占时间」的形态。
 *
 * 排序理由：同一门课里学习介质与课堂介质形态重复，学生只会当成重复；
 * 而 minutes = 0 的那几种（讲稿、播客、概念图）本来就在定义里写明「适合课前课后」。
 */
function ruleBasedRecommendation(
  objectives: LearningObjective[],
  candidates: StudyCandidate[],
  classroomKeys: string[],
): StudyMediaItem[] {
  const used = new Set(classroomKeys)
  const pool = [...candidates].sort((a, b) => {
    const score = (candidate: StudyCandidate) =>
      (used.has(candidate.mediumKey) ? 0 : 2) + (candidate.classroomMinutes === 0 ? 1 : 0)
    return score(b) - score(a)
  })
  const items: StudyMediaItem[] = []
  const taken = new Set<string>()
  for (const objective of objectives) {
    const candidate = pool.find((item) => !taken.has(item.mediumKey))
    if (!candidate) break
    taken.add(candidate.mediumKey)
    items.push({
      mediumKey: candidate.mediumKey,
      objectiveKeys: [objective.key],
      focus: `让学生能自己做出这条判断：${objective.statement}`,
      intent: null,
    })
  }
  return items
}

// ---------------------------------------------------------------------------
// 清单读写
// ---------------------------------------------------------------------------

/** 这次课的学习介质清单（已收口），按教学目标的声明顺序排 */
export async function loadStudyMedia(input: {
  tenantId: string
  topicId: string
}): Promise<{ items: StudyMediaItem[]; notes: string[] }> {
  const db = await getDb()
  const [row] = await db
    .select({ studyMedia: schema.topics.study_media })
    .from(schema.topics)
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))
    .limit(1)
  if (!row) return { items: [], notes: [] }

  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  const objectives = lesson?.objectives ?? []
  const candidates = await loadStudyCandidates()
  return normalizeStudyMedia(row.studyMedia, {
    mediumKeys: new Set(candidates.map((candidate) => candidate.mediumKey)),
    objectiveKeys: new Set(objectives.map((objective) => objective.key)),
  })
}

/**
 * 存这次课的学习介质清单。整列覆盖：清单是「这次课配哪几份」，不是流水账。
 *
 * 收口在写之前做，不在读的时候做：脏数据进了库，别的读路径（脚本、导出、
 * 以后接的学习台）就会读到它，而它们未必都记得收口。
 */
export async function saveStudyMedia(input: {
  tenantId: string
  topicId: string
  items: StudyMediaItem[]
}): Promise<{ items: StudyMediaItem[]; notes: string[] }> {
  const db = await getDb()
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (!lesson.modeKey) throw new Error('这次课还没绑定教学模式，先去课程里排好')

  const candidates = await loadStudyCandidates()
  const { items, notes } = normalizeStudyMedia(input.items, {
    mediumKeys: new Set(candidates.map((candidate) => candidate.mediumKey)),
    objectiveKeys: new Set(lesson.objectives.map((objective) => objective.key)),
  })

  await db
    .update(schema.topics)
    .set({ study_media: items, updated_at: new Date() })
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))

  return { items, notes }
}

// ---------------------------------------------------------------------------
// 材料册（学习介质那一栏）
// ---------------------------------------------------------------------------

export interface StudySlot {
  mediumKey: string
  mediumName: string
  container: 'html' | 'json' | 'audio'
  /** 服务于哪几条教学目标的原文 */
  objectives: { key: string; statement: string; level: string }[]
  focus: string | null
  intent: string | null
  instanceId: string | null
  status: PrepStatus | 'empty'
  error?: string
  note?: string
  /** 学习介质全部可以课前备——这一列恒为 true，保留是为了与课堂介质同一套渲染 */
  preparable: true
}

export interface StudyBoard {
  lesson: LessonBrief
  items: StudySlot[]
  /** 全部计入分母：学习介质没有「只能现场生成」这一档 */
  progress: { total: number; generated: number; generating: number; failed: number }
  notes: string[]
}

export async function loadStudyBoard(input: { tenantId: string; topicId: string }): Promise<StudyBoard | null> {
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) return null

  const { items: declared, notes } = await loadStudyMedia(input)
  const candidates = await loadStudyCandidates()
  const candidateOf = new Map(candidates.map((candidate) => [candidate.mediumKey, candidate]))

  const preps = await loadPreps(input.tenantId, input.topicId, STUDY_SCOPE)
  const prepOf = new Map(preps.map((row) => [row.mediumKey, row]))

  const objectiveOf = new Map(lesson.objectives.map((objective) => [objective.key, objective]))

  const items: StudySlot[] = declared.map((item) => {
    const definition = candidateOf.get(item.mediumKey)
    const prep = prepOf.get(item.mediumKey)
    return {
      mediumKey: item.mediumKey,
      mediumName: definition?.name ?? item.mediumKey,
      container: definition?.container ?? 'html',
      objectives: item.objectiveKeys
        .map((key) => objectiveOf.get(key))
        .filter((objective): objective is LearningObjective => Boolean(objective))
        .map((objective) => ({ key: objective.key, statement: objective.statement, level: objective.level })),
      focus: item.focus ?? null,
      intent: item.intent ?? null,
      instanceId: prep?.mediumInstanceId ?? null,
      status: prep ? prep.status : 'empty',
      error: prep?.error ?? undefined,
      note: definition ? undefined : '介质定义不存在或已停用，先到介质管理里补上。',
      preparable: true,
    }
  })

  // 排序按教学目标的声明顺序，而不是按清单写入顺序：
  // 教师看这一栏时，顺序应该和他在课程页上读目标的顺序一致。
  const orderOf = new Map(lesson.objectives.map((objective, index) => [objective.key, index]))
  items.sort((a, b) => {
    const left = Math.min(...a.objectives.map((objective) => orderOf.get(objective.key) ?? 999))
    const right = Math.min(...b.objectives.map((objective) => orderOf.get(objective.key) ?? 999))
    return left - right
  })

  return {
    lesson,
    items,
    progress: {
      total: items.length,
      generated: items.filter((item) => item.status === 'generated').length,
      generating: items.filter((item) => item.status === 'generating' || item.status === 'pending').length,
      failed: items.filter((item) => item.status === 'failed').length,
    },
    notes,
  }
}

// ---------------------------------------------------------------------------
// 备：登记 + 后台生成
// ---------------------------------------------------------------------------

export interface StartStudyPrepInput {
  tenantId: string
  topicId: string
  /** 只备清单里的这几种；不传就是清单里的全部 */
  mediumKeys?: string[]
  intent?: string
  createdBy?: string | null
  force?: boolean
}

export interface StartStudyPrepResult {
  started: StudySlot[]
  skipped: string[]
}

/**
 * 登记学习介质的备课任务并立刻返回；生成在后台跑。
 *
 * 与课堂介质（startPrep）同样的理由：一份 14000 token 的教学页要跑 200 秒以上，
 * 同步 await 会让教师点完按钮盯着转圈等半小时。
 *
 * 但候选来源完全不同：这里只从这次课的学习介质清单里取，而且没有
 * 「不可提前备」这一档——学习介质不依赖任何一局的事实，全部可以课前备好。
 */
export async function startStudyPrep(input: StartStudyPrepInput): Promise<StartStudyPrepResult> {
  const db = await getDb()
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (!lesson.modeKey) throw new Error('这次课还没绑定教学模式，先去课程里排好')

  const { items: declared } = await loadStudyMedia({ tenantId: input.tenantId, topicId: input.topicId })
  if (!declared.length) {
    throw new Error('这次课还没有配学习介质：先让推荐智能体配一份清单，或自己勾选。')
  }

  const candidates = await loadStudyCandidates()
  const candidateOf = new Map(candidates.map((candidate) => [candidate.mediumKey, candidate]))

  const wanted = input.mediumKeys?.length
    ? declared.filter((item) => input.mediumKeys!.includes(item.mediumKey))
    : declared
  const wantedOf = new Map(wanted.map((item) => [item.mediumKey, item]))

  const skipped: string[] = []
  for (const key of input.mediumKeys ?? []) {
    if (!wantedOf.has(key)) skipped.push(`学习介质清单里没有 ${key}，已跳过。`)
  }

  const mediumKeys = [...new Set(wanted.map((item) => item.mediumKey))]
  const defs = mediumKeys.length
    ? await db
        .select()
        .from(schema.mediumDefs)
        .where(and(inArray(schema.mediumDefs.key, mediumKeys), eq(schema.mediumDefs.status, 'active')))
    : []
  const defOf = new Map(defs.map((def) => [def.key, def]))

  const existing = await loadPreps(input.tenantId, input.topicId, STUDY_SCOPE)
  const existingOf = new Map(existing.map((row) => [row.mediumKey, row]))

  const started: StudySlot[] = []
  const jobs: {
    prepId: string
    item: StudyMediaItem
    styleKey: string
    agentKey: string
    mediumName: string
    container: 'html' | 'json' | 'audio'
  }[] = []

  for (const item of wanted) {
    const definition = defOf.get(item.mediumKey)
    if (!definition) {
      skipped.push(`介质 ${item.mediumKey} 不存在或已停用。`)
      continue
    }
    if (!definition.generator_agent_key) {
      skipped.push(`介质「${definition.name}」没有配置生成器智能体。`)
      continue
    }

    const prior = existingOf.get(item.mediumKey)
    if (prior && prior.status === 'generated' && !input.force) {
      skipped.push(`「${definition.name}」已经备好，没有重新生成。`)
      continue
    }
    if (prior && prior.status === 'generating' && !input.force) {
      skipped.push(`「${definition.name}」正在生成中。`)
      continue
    }

    const prepId = prior?.id ?? newId()
    const styleKey = definition.default_style_key || 'seminar'
    const values = {
      tenant_id: input.tenantId,
      topic_id: input.topicId,
      scope: STUDY_SCOPE,
      stage_key: STUDY_STAGE_KEY,
      medium_key: item.mediumKey,
      status: 'generating',
      error: null,
      intent: input.intent?.trim() || item.intent || null,
      params: { styleKey, agentKey: definition.generator_agent_key, objectiveKeys: item.objectiveKeys },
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
      mediumKey: item.mediumKey,
      mediumName: definition.name,
      container: definition.container as 'html' | 'json' | 'audio',
      objectives: [],
      focus: item.focus ?? null,
      intent: item.intent ?? null,
      instanceId: null,
      status: 'generating',
      preparable: true,
    })
    jobs.push({
      prepId,
      item,
      styleKey,
      agentKey: definition.generator_agent_key,
      mediumName: definition.name,
      container: definition.container as 'html' | 'json' | 'audio',
    })
  }

  // 资料在循环外查一次：同一次课的每份学习介质，课次内容是同一份
  const lessonContext = await loadLessonContext({ topicId: input.topicId, tenantId: input.tenantId }).catch(
    () => null,
  )

  for (const job of jobs) {
    void generateStudyMedium({
      prepId: job.prepId,
      tenantId: input.tenantId,
      topicId: input.topicId,
      modeName: lesson.modeName ?? '这次课',
      lesson,
      item: job.item,
      lessonContext,
      styleKey: job.styleKey,
      intent: input.intent,
    }).catch(() => undefined)
  }

  return { started, skipped }
}

/**
 * 真正调模型生成一份学习介质。
 *
 * 失败一律落 status = failed + error，不静默：与课堂介质同一个理由——
 * 备课时静默失败，课堂上才会暴露，那时已经来不及了。
 */
async function generateStudyMedium(input: {
  prepId: string
  tenantId: string
  topicId: string
  modeName: string
  lesson: LessonBrief
  item: StudyMediaItem
  lessonContext: LessonContext | null
  styleKey: string
  intent?: string
}): Promise<void> {
  const db = await getDb()
  try {
    const [definition] = await db
      .select()
      .from(schema.mediumDefs)
      .where(and(eq(schema.mediumDefs.key, input.item.mediumKey), eq(schema.mediumDefs.status, 'active')))
      .limit(1)
    if (!definition) throw new Error(`介质 ${input.item.mediumKey} 不存在`)
    if (!definition.generator_agent_key) throw new Error('这份介质没有配置生成器智能体')

    const styleKey = input.styleKey?.trim() || definition.default_style_key || 'seminar'
    const agent = await loadAgent(definition.generator_agent_key, undefined, input.tenantId)
    const [style] = await db
      .select({ designSpec: schema.styles.design_spec, name: schema.styles.name })
      .from(schema.styles)
      .where(and(eq(schema.styles.key, styleKey), eq(schema.styles.status, 'active')))
      .limit(1)

    const llmConfig = await loadCapabilityConfig('llm')
    // 与课堂介质同一个系数：12000–16000 token 的教学页实测 200–310 秒，
    // 240 秒上限会把它们全部砍在最后一章。
    const timeoutFor = (maxTokens: number) => Math.min(600_000, Math.max(90_000, Math.round(maxTokens * 30)))
    const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
      invokeLlm(messages, {
        config: llmConfig,
        temperature: params.temperature,
        maxTokens: params.maxTokens ?? 2048,
        timeoutMs: timeoutFor(params.maxTokens ?? 2048),
      })

    const payload = buildStudyBrief({
      modeName: input.modeName,
      modeDescription: null,
      objectives: input.lesson.objectives,
      objectiveKeys: input.item.objectiveKeys,
      item: input.item,
      lesson: input.lessonContext,
      intent: input.intent,
    })
    const styleSpec = style?.designSpec ?? style?.name ?? '清晰、克制、适合阅读'
    const container = definition.container as 'html' | 'json' | 'audio'
    const contract = (definition.html_contract ?? null) as { intent: string; requirements: string[] } | null
    const lessonLabel = input.lesson.seq ? `第 ${input.lesson.seq} 次课 · ${input.lesson.title}` : input.lesson.title

    let content: unknown
    let title: string
    let calls: Parameters<typeof logAgentCalls>[1]
    let contractResult: string

    if (container === 'html') {
      const result = await generateHtmlMedium(agent, { source: payload, style: styleSpec, contract }, invoke)
      content = { html: result.html }
      title = `${lessonLabel} · ${definition.name}`
      calls = result.calls
      contractResult = result.retries === 0 ? 'ok' : 'retried'
    } else if (input.item.mediumKey === 'lesson_brief') {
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
          : `${lessonLabel} · ${definition.name}`
      calls = result.calls
      contractResult = result.result
    }

    const instanceId = newId()
    await db.insert(schema.mediumInstances).values({
      id: instanceId,
      tenant_id: input.tenantId,
      topic_id: input.topicId,
      medium_key: definition.key,
      title,
      content,
      generator_agent_key: agent.key,
      generator_agent_version: agent.version,
      style_key: styleKey,
      // 溯源记 scope：这份材料是学习介质，不挂阶段，事后要能一眼分清
      params: {
        prepId: input.prepId,
        topicId: input.topicId,
        scope: STUDY_SCOPE,
        objectiveKeys: input.item.objectiveKeys,
        intent: input.intent ?? null,
      },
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
