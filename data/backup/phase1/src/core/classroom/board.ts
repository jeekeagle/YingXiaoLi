// ---------------------------------------------------------------------------
// 课堂投影屏：这一屏该写什么
//
// 投影屏上有两类信息，它们的来源必须分开：
//
//   · 事实（进度、轮次、入场人数）——系统按真实会话统计，绝不让模型写。
//     模型不知道今天谁进了教室、谁跑到第几轮；它写的进度只会是一句好看的话。
//
//   · 教学内容（大标题、关键讨论问题、互动问题、要形成的理论内容）——
//     由课堂主持智能体按当前阶段、阶段导读、本课理论体与已备资料现写。
//     同一门课在开场、第三轮、复盘时该问的问题完全不同，所以不套固定模板。
//
// 模型不可用（没种 / 没配模型 / 返回不合契约）时降级为「阶段导读原文」的
// 规则版，并在投影屏底部明确标注「规则兜底」，不假装是智能体写的。
// ---------------------------------------------------------------------------

import { and, eq, gte, inArray, or } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { visibleScope } from '../tenant/scope'
import { loadAgent } from '../runtime/agent-repository'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { logAgentCalls } from '../audit/service'
import { listLessons, resolveLessonForClass } from '../course/service'
import type { ChatMessage, Stage } from '../types'

export type BoardStageState = 'done' | 'current' | 'todo'

export interface BoardStage {
  key: string
  title: string
  state: BoardStageState
  /** 本幕有多少学生在（仅当前幕之外的幕后提示用得到，这里留空） */
  note?: string
}

export interface BoardQuestion {
  question: string
  hint?: string
}

export interface BoardTheory {
  name: string
  point: string
}

export interface BoardContent {
  headline: string
  stageNote: string
  questions: BoardQuestion[]
  interaction: { prompt: string; how?: string }
  theory: BoardTheory[]
}

export interface ClassroomStats {
  /** 已入场并开过局的学生数（去重） */
  joined: number
  /** 进行中的局 */
  active: number
  /** 已完成的局 */
  completed: number
  /** 多数进行中学生在第几轮；没有轮次世界或还没开局时为 0 */
  round: number
  totalRounds: number
  /** 每个阶段里有几个进行中的学生 */
  byStage: number[]
}

export interface ClassroomProgress {
  stageIndex: number
  stageKey: string
  stageTitle: string
  stageCount: number
  progress: BoardStage[]
  stats: ClassroomStats
}

export interface ClassroomBoard extends ClassroomProgress {
  classId: string
  className: string
  courseName: string | null
  modeKey: string
  modeName: string
  source: 'agent' | 'rule'
  agentKey: string | null
  agentVersion: number | null
  notes: string[]
  generatedAt: string
  content: BoardContent
}

const cap = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value)

// ---------------------------------------------------------------------------
// 纯函数：阶段进度与内容收口
// ---------------------------------------------------------------------------

/** 按当前阶段下标给每一幕标状态：之前的算完成，当前算进行中，之后算未开始 */
export function buildProgress(stages: Stage[], currentIndex: number): BoardStage[] {
  return stages.map((stage, index) => ({
    key: stage.key,
    title: stage.title,
    state: index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'todo',
  }))
}

/**
 * 把模型输出收口成能直接投屏的内容。
 *
 * 模型偶尔会多给几条、空给一条、带前后缀——投屏上多出来一个字都会显得很乱，
 * 所以条数、长度、空值都在这里收口；被收掉的写进 notes。
 */
export function normalizeBoardOutput(input: {
  raw: unknown
  stageTitle: string
  stageGuidance?: string
  theoryNames: { name: string; theoryName: string | null }[]
  degradedReason?: string
}): { content: BoardContent; notes: string[] } {
  const notes: string[] = []
  const raw = (input.raw ?? {}) as Record<string, unknown>

  const headline =
    typeof raw.headline === 'string' && raw.headline.trim()
      ? cap(raw.headline.trim(), 40)
      : cap(input.stageTitle, 40)

  const stageNoteFallback = input.stageGuidance?.trim()
    ? cap(input.stageGuidance.trim(), 110)
    : '先看屏幕上的问题，写下自己的判断，再和旁边的人对一对。'
  const stageNote =
    typeof raw.stageNote === 'string' && raw.stageNote.trim() ? cap(raw.stageNote.trim(), 140) : stageNoteFallback

  const questions: BoardQuestion[] = []
  const rawQuestions = Array.isArray(raw.questions) ? raw.questions : []
  for (const item of rawQuestions) {
    if (!item || typeof item !== 'object') continue
    const entry = item as { question?: unknown; hint?: unknown }
    const question = typeof entry.question === 'string' ? entry.question.trim() : ''
    if (!question) continue
    if (questions.some((existing) => existing.question === question)) continue
    const hint = typeof entry.hint === 'string' && entry.hint.trim() ? cap(entry.hint.trim(), 80) : undefined
    questions.push({ question: cap(question, 120), ...(hint ? { hint } : {}) })
    if (questions.length >= 3) break
  }
  const questionsFallback: BoardQuestion[] = [
    {
      question: `这一幕要回答：${input.stageTitle}`,
      ...(input.stageGuidance?.trim() ? { hint: cap(input.stageGuidance.trim(), 80) } : {}),
    },
  ]
  if (!questions.length) {
    questions.push(...questionsFallback)
    if (raw && Object.keys(raw).length) notes.push('智能体没有给出可用的讨论问题，已用阶段标题兜底。')
  }

  const rawInteraction = (raw.interaction ?? {}) as { prompt?: unknown; how?: unknown }
  const interactionPrompt =
    typeof rawInteraction.prompt === 'string' && rawInteraction.prompt.trim()
      ? cap(rawInteraction.prompt.trim(), 80)
      : '用一句话写下你此刻的判断。'
  const interactionHow =
    typeof rawInteraction.how === 'string' && rawInteraction.how.trim()
      ? cap(rawInteraction.how.trim(), 40)
      : '写下来，等老师点名分享。'

  const theory: BoardTheory[] = []
  const rawTheory = Array.isArray(raw.theory) ? raw.theory : []
  for (const item of rawTheory) {
    if (!item || typeof item !== 'object') continue
    const entry = item as { name?: unknown; point?: unknown }
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    const point = typeof entry.point === 'string' ? entry.point.trim() : ''
    if (!name || !point) continue
    if (theory.some((existing) => existing.name === name)) continue
    theory.push({ name: cap(name, 40), point: cap(point, 100) })
    if (theory.length >= 4) break
  }
  if (!theory.length && input.theoryNames.length) {
    for (const item of input.theoryNames.slice(0, 3)) {
      theory.push({
        name: cap(item.theoryName ?? item.name, 40),
        point: '这节课要能用它解释自己刚才做出的判断。',
      })
    }
  }

  if (input.degradedReason) {
    notes.push(`课堂主持智能体暂不可用（${cap(input.degradedReason, 60)}），这一屏按阶段导读兜底。`)
  }

  return {
    content: {
      headline,
      stageNote,
      questions,
      interaction: { prompt: interactionPrompt, how: interactionHow },
      theory,
    },
    notes,
  }
}

// ---------------------------------------------------------------------------
// 读：课堂实时进度（只读库，不调模型）
// ---------------------------------------------------------------------------

async function loadMode(tenantId: string, modeKey: string) {
  const db = await getDb()
  const rows = await db
    .select()
    .from(schema.modes)
    .where(
      and(
        eq(schema.modes.key, modeKey),
        eq(schema.modes.status, 'active'),
        visibleScope(schema.modes.tenant_id, tenantId),
      ),
    )
    .limit(2)
  return rows.find((row) => row.tenant_id === tenantId) ?? rows[0] ?? null
}

interface LoadedContext {
  klass: { id: string; name: string; courseName: string | null }
  mode: NonNullable<Awaited<ReturnType<typeof loadMode>>>
  stages: Stage[]
  stageIndex: number
  /** 这一班这一门课此刻上的是哪一次课（topics.id）；推不出来时为 null */
  topicId: string | null
  lessonLabel: string | null
  progress: ClassroomProgress
}

async function loadProgressContext(input: {
  tenantId: string
  classId: string
  modeKey: string
}): Promise<LoadedContext> {
  const db = await getDb()
  const [klassRow] = await db
    .select({
      id: schema.classes.id,
      name: schema.classes.name,
      courseId: schema.classes.course_id,
      courseName: schema.courses.name,
    })
    .from(schema.classes)
    .leftJoin(schema.courses, eq(schema.courses.id, schema.classes.course_id))
    .where(and(eq(schema.classes.id, input.classId), eq(schema.classes.tenant_id, input.tenantId)))
    .limit(1)
  if (!klassRow) throw new Error('班级不存在或不属于本校')
  const klass = { id: klassRow.id, name: klassRow.name, courseName: klassRow.courseName ?? null }

  const mode = await loadMode(input.tenantId, input.modeKey)
  if (!mode) throw new Error('找不到这个教学模式')

  // 投影屏看的是「这一班这一门课此刻那一课次」。课次推不出来（这个班还没排课）
  // 时仍能投影进度，只是没有课前材料可读——所以这里不抛错。
  const lessonList = klassRow.courseId
    ? await listLessons({ tenantId: input.tenantId, courseId: klassRow.courseId, onlyReady: true })
    : []
  const lesson = lessonList.find((item) => item.modeKey === input.modeKey) ?? null
  const topicId =
    lesson?.id ??
    (await resolveLessonForClass({
      tenantId: input.tenantId,
      classId: klassRow.id,
      modeKey: input.modeKey,
    }).catch(() => null))
  const lessonLabel = lesson
    ? `${lesson.seq ? `第 ${lesson.seq} 次课 · ` : ''}${lesson.title}`
    : null

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  if (!stages.length) throw new Error('这个模式还没有配置阶段')

  // 只看这一堂课：12 小时内的会话，或任何仍在进行中的局
  const since = new Date(Date.now() - 12 * 60 * 60 * 1000)
  const sessionRows = await db
    .select({
      current_stage: schema.sessions.current_stage,
      world_state: schema.sessions.world_state,
      status: schema.sessions.status,
      student_id: schema.sessions.student_id,
    })
    .from(schema.sessions)
    .where(
      and(
        eq(schema.sessions.tenant_id, input.tenantId),
        eq(schema.sessions.class_id, klass.id),
        eq(schema.sessions.mode_id, mode.id),
        or(gte(schema.sessions.created_at, since), eq(schema.sessions.status, 'active')),
      ),
    )

  const byStage = new Array<number>(stages.length).fill(0)
  const activeSessions = sessionRows.filter((row) => row.status === 'active')
  for (const row of activeSessions) {
    const index = Math.min(Math.max(0, row.current_stage ?? 0), stages.length - 1)
    byStage[index] += 1
  }

  let currentIndex = 0
  if (activeSessions.length) {
    // 多数学生所在的阶段就是「当前阶段」；并列时取靠后的（已经讲到那么远了）
    let best = 0
    for (let i = 0; i < byStage.length; i += 1) {
      if (byStage[i] >= byStage[best] && byStage[i] > 0) best = i
    }
    currentIndex = best
  } else if (sessionRows.length) {
    currentIndex = Math.max(0, ...sessionRows.map((row) => row.current_stage ?? 0))
    currentIndex = Math.min(currentIndex, stages.length - 1)
  }

  // 轮次：优先看进行中的局，取多数人所在的轮次
  const roundCounts = new Map<number, number>()
  for (const row of activeSessions.length ? activeSessions : sessionRows) {
    const world = (row.world_state ?? {}) as { round?: number }
    const round = typeof world.round === 'number' ? world.round : 0
    roundCounts.set(round, (roundCounts.get(round) ?? 0) + 1)
  }
  let round = 0
  let bestCount = -1
  for (const [value, count] of roundCounts) {
    if (count > bestCount || (count === bestCount && value > round)) {
      round = value
      bestCount = count
    }
  }

  const totalRounds = ((mode.world ?? null) as { rounds?: number } | null)?.rounds ?? 0
  const stats: ClassroomStats = {
    joined: new Set(sessionRows.map((row) => row.student_id)).size,
    active: activeSessions.length,
    completed: sessionRows.filter((row) => row.status === 'completed').length,
    round,
    totalRounds,
    byStage,
  }

  const progress: ClassroomProgress = {
    stageIndex: currentIndex,
    stageKey: stages[currentIndex].key,
    stageTitle: stages[currentIndex].title,
    stageCount: stages.length,
    progress: buildProgress(stages, currentIndex),
    stats,
  }

  return { klass, mode, stages, stageIndex: currentIndex, topicId, lessonLabel, progress }
}

/** 只读进度（投影屏每几秒轻量刷新用；不调模型，不花 token） */
export async function loadClassroomProgress(input: {
  tenantId: string
  classId: string
  modeKey: string
}): Promise<ClassroomProgress> {
  const { progress } = await loadProgressContext(input)
  return progress
}

// ---------------------------------------------------------------------------
// 读 + 调智能体：完整的一屏内容
// ---------------------------------------------------------------------------

export async function loadClassroomBoard(input: {
  tenantId: string
  classId: string
  modeKey: string
}): Promise<ClassroomBoard> {
  const ctx = await loadProgressContext(input)
  const { klass, mode, stages, stageIndex, progress } = ctx
  const stage = stages[stageIndex]
  const db = await getDb()

  // ── 本幕理论体：先看当前阶段引用的角色，没有就看全课 ──
  const stageRoleKeys = (stage.roles ?? []).filter(Boolean)
  const allRoleKeys = stages.flatMap((item) => item.roles ?? [])
  let roleRows: { key: string; name: string; theory_name: string | null }[] = []
  for (const keys of [stageRoleKeys, allRoleKeys]) {
    if (!keys.length) continue
    const rows = await db
      .select({ key: schema.roles.key, name: schema.roles.name, theory_name: schema.roles.theory_name })
      .from(schema.roles)
      .where(
        and(
          inArray(schema.roles.key, [...new Set(keys)]),
          eq(schema.roles.kind, 'theory'),
          eq(schema.roles.status, 'active'),
          visibleScope(schema.roles.tenant_id, input.tenantId),
        ),
      )
    if (rows.length) {
      roleRows = rows
      break
    }
  }
  const theoryNames = roleRows.map((row) => ({ name: row.name, theoryName: row.theory_name }))
  const theoryLookup = [...new Set(roleRows.map((row) => row.theory_name).filter((name): name is string => Boolean(name)))]

  const theoryDocs = theoryLookup.length
    ? await db
        .select({
          name: schema.theories.name,
          domain: schema.theories.domain,
          core_question: schema.theories.core_question,
          key_concepts: schema.theories.key_concepts,
        })
        .from(schema.theories)
        .where(
          and(
            inArray(schema.theories.name, theoryLookup.slice(0, 6)),
            eq(schema.theories.status, 'active'),
            visibleScope(schema.theories.tenant_id, input.tenantId),
          ),
        )
    : []
  const docOf = new Map(theoryDocs.map((doc) => [doc.name, doc]))

  const theoryBrief = theoryNames.length
    ? theoryNames
        .map((item) => {
          const doc = item.theoryName ? docOf.get(item.theoryName) : undefined
          if (!doc) return `- ${item.theoryName ?? item.name}（${item.name}）`
          const concepts = Array.isArray(doc.key_concepts)
            ? (doc.key_concepts as { name?: string }[])
                .map((concept) => (typeof concept?.name === 'string' ? concept.name : ''))
                .filter(Boolean)
                .slice(0, 4)
                .join('、')
            : ''
          return [
            `- ${doc.name}（${doc.domain}）：${cap(doc.core_question ?? '', 60)}`,
            concepts ? `  关键概念：${concepts}` : '',
          ]
            .filter(Boolean)
            .join('\n')
        })
        .join('\n')
    : '（本幕没有绑定理论体角色）'

  // ── 已备好的课前资料摘要（这一幕有备好的材料就把它读给智能体） ──
  let prepBrief = '（本幕没有课前备好的材料）'
  // 备课挂在课次上：同一门课的平行班读的是同一份，不再按班各备一份
  const [prep] = ctx.topicId
    ? await db
        .select({ content: schema.mediumInstances.content, title: schema.mediumInstances.title })
        .from(schema.lessonPreps)
        .innerJoin(schema.mediumInstances, eq(schema.mediumInstances.id, schema.lessonPreps.medium_instance_id))
        .where(
          and(
            eq(schema.lessonPreps.tenant_id, input.tenantId),
            eq(schema.lessonPreps.topic_id, ctx.topicId),
            eq(schema.lessonPreps.stage_key, stage.key),
            eq(schema.lessonPreps.status, 'generated'),
          ),
        )
        .limit(1)
    : []
  if (prep) {
    const content = (prep.content ?? {}) as { html?: string; title?: string; summary?: string; task?: string }
    if (typeof content.html === 'string') {
      prepBrief = `《${prep.title}》（HTML 教学页，已投影给学生）`
    } else {
      prepBrief = [
        content.title ? `标题：${content.title}` : '',
        content.summary ? `摘要：${cap(content.summary, 180)}` : '',
        content.task ? `学生任务：${cap(content.task, 120)}` : '',
      ]
        .filter(Boolean)
        .join('\n') || `《${prep.title}》`
    }
  }

  const stats = progress.stats
  const statsText = [
    `已入场 ${stats.joined} 人`,
    `进行中 ${stats.active} 局`,
    `已完成 ${stats.completed} 局`,
    stats.totalRounds ? `多数学生进行到第 ${stats.round} / ${stats.totalRounds} 轮` : '',
  ]
    .filter(Boolean)
    .join('｜')

  const variables = {
    className: klass.name,
    modeName: mode.name,
    stageNumber: String(stageIndex + 1),
    stageCount: String(stages.length),
    stageTitle: stage.title,
    stageGuidance: stage.guidance?.trim() || '（本幕没有写导读）',
    stats: statsText,
    theoryBrief,
    prepBrief,
  }

  // ── 调智能体：任何失败都降级为规则兜底，不阻塞投影 ──
  let raw: unknown = null
  let degradedReason: string | undefined
  let agentKey: string | null = null
  let agentVersion: number | null = null

  try {
    const agent = await loadAgent('classroom_host', undefined, input.tenantId)
    agentKey = agent.key
    agentVersion = agent.version
    const llmConfig = await loadCapabilityConfig('llm')
    const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
      invokeLlm(messages, {
        config: llmConfig,
        temperature: params.temperature,
        maxTokens: params.maxTokens ?? 1200,
        timeoutMs: 90_000,
      })
    const result = await runAgent<Record<string, unknown>>(agent, variables, invoke)
    await logAgentCalls(agent, result.calls, result.result)
    if (result.data && typeof result.data === 'object') {
      raw = result.data
    } else {
      degradedReason = '模型没有返回可用的屏幕结构'
    }
  } catch (error) {
    degradedReason = error instanceof Error ? error.message : '调用失败'
  }

  const { content, notes } = normalizeBoardOutput({
    raw,
    stageTitle: stage.title,
    stageGuidance: stage.guidance,
    theoryNames,
    degradedReason,
  })

  return {
    classId: klass.id,
    className: klass.name,
    courseName: klass.courseName,
    modeKey: mode.key,
    modeName: mode.name,
    ...progress,
    source: raw ? 'agent' : 'rule',
    agentKey,
    agentVersion,
    notes,
    generatedAt: new Date().toISOString(),
    content,
  }
}
