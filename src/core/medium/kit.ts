// ---------------------------------------------------------------------------
// 介质编队（Kit）：一次主题课的全套课堂材料，一键生成
//
// 单份介质生成早就有了（工坊：选一份素材、选一种介质、生成一份）。
// 它解决不了备课的问题：一次课要六份材料，教师得点六次、还得自己想清楚
// 每份该写什么。六次点完，材料之间往往互相重复——三份简报把同一个市场讲了三遍。
//
// 所以这一层把「成套」做成一个动作：
//
//   主题课（第 N 次课，绑一个模式）
//     → 编排智能体 kit_planner：这份清单里每份负责什么、给生成器写什么要点
//     → 收口（只能落在模式声明的介质清单里；不可提前备的一律不给 brief）
//     → 并发调用每份介质自己的生成器智能体
//     → 产物挂回这次课（medium_instances.topic_id + lesson_preps）
//
// 三个不能省的判断：
//
// 1. 清单只能来自模式声明（stages[].media[]），不能来自模型。
//    模型很愿意给你「再加一份课堂练习」——那份介质在平台上没有定义、
//    没有生成器、没有容器契约，生成了也渲染不出来。宁可少一份。
//
// 2. 不可提前备的介质不许有 brief。
//    它们依赖学生自己跑出来的结果（诊断书、复盘）。给它们写 brief 再生成，
//    等于提前做一份通用稿，而课堂上学生拿到的那份与他自己无关——
//    那正是「数字人群回复」这门课要消灭的东西。列出来是为了让教师知道
//    「这次课一共几份、哪几份要等学生」，不是为了提前生成。
//
// 3. 编排失败必须降级成「按清单全备」，而不是报错。
//    教师点「一键成套生成」的意图很明确：把这次课要用的都备上。
//    模型不可用时不该让这个动作失败，只是每份材料的写作要点退回介质的
//    教学定位。降级要在界面上说明（source = 'rule'）。
// ---------------------------------------------------------------------------

import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { visibleScope } from '../tenant/scope'
import { loadAgent } from '../runtime/agent-repository'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { logAgentCalls } from '../audit/service'
import { loadLesson, type LessonBrief } from '../course/service'
import {
  loadPreps,
  stageMediaSlots,
  startPrep,
  type PrepSlot,
  type PrepStatus,
  type StartPrepResult,
} from './lesson-prep'
import type { ChatMessage } from '../types'

export interface KitItem {
  stageKey: string
  stageTitle: string
  mediumKey: string
  mediumName: string
  container: 'html' | 'json' | 'audio'
  /** 这份在课堂上负责什么（编排智能体写的） */
  role: string
  /** 写给生成器的要点；不可提前备的为空 */
  brief: string
  styleKey: string | null
  /** 能不能课前生成。false 的只列进册子，不生成 */
  preparable: boolean
  status: PrepStatus | 'empty'
  instanceId: string | null
  /**
   * 上一次生成失败的原因（门禁没过 / 模型超时 / 端点不可用）。
   * 界面必须能看到它：只显示「没备上」而不给原因，教师唯一能做的就是
   * 反复点重做，而失败原因通常是「可修的一句话」（比如 HTML 缺 doctype）。
   */
  error: string | null
}

export interface KitPlan {
  topicId: string
  courseName: string | null
  seq: number | null
  lessonTitle: string
  modeName: string | null
  /** 这一册的名字 */
  title: string
  summary: string
  items: KitItem[]
  notes: string[]
  /** agent = 编排智能体给的；rule = 模型不可用，按清单全备 */
  source: 'agent' | 'rule'
  agentKey: string | null
  agentVersion: number | null
}

export interface PlanKitInput {
  tenantId: string
  topicId: string
  /** 教师这次的要求（可空） */
  intent?: string
}

// ---------------------------------------------------------------------------
// 收口
// ---------------------------------------------------------------------------

export interface KitDraft {
  title: string
  summary: string
  items: { slotKey: string; role: string; brief: string; styleKey: string | null }[]
}

/**
 * 把编排智能体的输出收口成一份可执行的清单。
 *
 * 越界的 slotKey 一律丢并写 notes；重复的只留第一条；
 * 不可提前备的槽位强制把 brief 清空——模型很愿意给它们也写一段，
 * 而那段话一旦进了生成器，就会产出一份与学生无关的通用诊断书。
 */
export function normalizeKitOutput(input: {
  raw: unknown
  /** 模式声明的全部介质槽位，按阶段顺序 */
  slots: { stageKey: string; mediumKey: string; preparable: boolean }[]
  degradedReason?: string
}): { draft: KitDraft; notes: string[] } {
  const notes: string[] = []
  const allowed = new Map(input.slots.map((slot) => [`${slot.stageKey}|${slot.mediumKey}`, slot]))
  const raw = (input.raw ?? {}) as Record<string, unknown>

  const rawItems = Array.isArray(raw.items) ? raw.items : []
  const seen = new Set<string>()
  const items: KitDraft['items'] = []
  const dropped: string[] = []

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as { slotKey?: unknown; role?: unknown; brief?: unknown; styleKey?: unknown }
    const slotKey = typeof item.slotKey === 'string' ? item.slotKey.trim() : ''
    const slot = allowed.get(slotKey)
    if (!slot) {
      if (slotKey) dropped.push(slotKey)
      continue
    }
    if (seen.has(slotKey)) continue
    seen.add(slotKey)

    // 不可提前备的：brief 一律清空。这不是「模型写得不好」，是这件事本身不该做。
    const brief = slot.preparable && typeof item.brief === 'string' ? item.brief.trim().slice(0, 600) : ''
    items.push({
      slotKey,
      role: typeof item.role === 'string' ? item.role.trim().slice(0, 300) : '',
      brief,
      styleKey: typeof item.styleKey === 'string' && item.styleKey.trim() ? item.styleKey.trim() : null,
    })
  }

  if (dropped.length) {
    notes.push(
      `编排智能体给出了 ${dropped.length} 个平台没有定义的介质（${dropped.slice(0, 3).join('、')}${
        dropped.length > 3 ? '…' : ''
      }），已忽略：它们没有生成器，生成了也渲染不出来。`,
    )
  }

  // 漏掉的槽位要补：模型少给一份，教师点一次「一键生成」就该得到全套，
  // 而不是事后自己发现少了一份再补一张。
  const missing = input.slots.filter((slot) => slot.preparable && !seen.has(`${slot.stageKey}|${slot.mediumKey}`))
  if (missing.length) {
    for (const slot of missing) {
      items.push({ slotKey: `${slot.stageKey}|${slot.mediumKey}`, role: '', brief: '', styleKey: null })
    }
    notes.push(
      `${input.degradedReason ? `编排智能体暂不可用（${input.degradedReason}），` : ''}` +
        `有 ${missing.length} 份材料没有给出写作要点，已按介质自带的课堂定位补齐。`,
    )
  }

  const title =
    typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 60) : '这次课的课堂材料'
  const summary =
    typeof raw.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim().slice(0, 400)
      : '按模式声明的顺序，把这次课要用的材料各备一份。'

  return { draft: { title, summary, items }, notes }
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

const cap = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value)

async function loadKitContext(input: PlanKitInput): Promise<{
  lesson: LessonBrief
  mode: typeof schema.modes.$inferSelect
  slots: {
    stageKey: string
    stageTitle: string
    mediumKey: string
    mediumName: string
    container: 'html' | 'json' | 'audio'
    preparable: boolean
    teachingFocus: string | null
    classroom: unknown
    defaultStyleKey: string | null
  }[]
  styles: { key: string; name: string; description: string; isDefault: boolean }[]
  preps: Map<string, PrepStatus>
}> {
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (!lesson.modeKey) throw new Error('这次课还没绑定教学模式，先去课程页排好')

  const db = await getDb()
  const modeRows = await db
    .select()
    .from(schema.modes)
    .where(and(eq(schema.modes.key, lesson.modeKey), eq(schema.modes.status, 'active')))
    .limit(2)
  const mode = modeRows.find((row) => row.tenant_id === input.tenantId) ?? modeRows[0]
  if (!mode) throw new Error('找不到这个教学模式')

  const declared = stageMediaSlots(lesson.stages)
  if (!declared.length) {
    throw new Error('这个模式没有声明任何介质：先在装配器里给阶段挂上介质，再回来成套生成。')
  }

  const mediumKeys = [...new Set(declared.flatMap((slot) => slot.mediumKeys))]
  const defs = await db
    .select({
      key: schema.mediumDefs.key,
      name: schema.mediumDefs.name,
      container: schema.mediumDefs.container,
      teaching_focus: schema.mediumDefs.teaching_focus,
      classroom: schema.mediumDefs.classroom,
      default_style_key: schema.mediumDefs.default_style_key,
      status: schema.mediumDefs.status,
    })
    .from(schema.mediumDefs)
    .where(inArray(schema.mediumDefs.key, mediumKeys))
  const defOf = new Map(defs.filter((def) => def.status === 'active').map((def) => [def.key, def]))

  const slots = declared.flatMap((slot) =>
    slot.mediumKeys
      .map((mediumKey) => {
        const def = defOf.get(mediumKey)
        if (!def) return null
        return {
          stageKey: slot.stageKey,
          stageTitle: slot.stageTitle,
          mediumKey,
          mediumName: def.name,
          container: def.container as 'html' | 'json' | 'audio',
          preparable: slot.preparable,
          teachingFocus: def.teaching_focus ?? null,
          classroom: (def.classroom ?? null) as unknown,
          defaultStyleKey: def.default_style_key ?? null,
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null),
  )

  const styles = (
    await db
      .select({
        key: schema.styles.key,
        name: schema.styles.name,
        description: schema.styles.description,
        is_default: schema.styles.is_default,
      })
      .from(schema.styles)
      .where(and(eq(schema.styles.status, 'active'), visibleScope(schema.styles.tenant_id, input.tenantId)))
      .orderBy(asc(schema.styles.name))
  ).map((style) => ({
    key: style.key,
    name: style.name,
    description: style.description ?? '',
    isDefault: style.is_default,
  }))

  const preps = new Map(
    (await loadPreps(input.tenantId, input.topicId)).map((row) => [
      `${row.stageKey}|${row.mediumKey}`,
      row.status,
    ]),
  )

  return { lesson, mode, slots, styles, preps }
}

/** 候选清单 → 给编排智能体看的文本 */
function describeKitCandidates(
  slots: Awaited<ReturnType<typeof loadKitContext>>['slots'],
): string {
  return slots
    .map((slot) => {
      const usage = slot.classroom as
        | { minutes?: number; teacherAction?: string; studentAction?: string; evidence?: string; caveat?: string }
        | null
      const usageText = usage
        ? `${usage.minutes ?? '?'} 分钟｜教师：${usage.teacherAction ?? '—'}｜学生：${usage.studentAction ?? '—'}`
        : '未登记'
      return [
        `- slotKey: ${slot.stageKey}|${slot.mediumKey}`,
        `  阶段：${slot.stageTitle}`,
        `  介质：${slot.mediumName}（${slot.container === 'html' ? '页面' : slot.container === 'json' ? '结构化' : '口播稿'}）`,
        `  教学定位：${slot.teachingFocus ?? slot.mediumName}`,
        `  课堂用法：${usageText}`,
        `  ${slot.preparable ? '可以课前备好' : '只能课堂上现场生成（brief 留空）'}`,
      ].join('\n')
    })
    .join('\n')
}

/**
 * 出方案：这一次课该有哪几份材料、各自负责什么。
 *
 * 只读不写——没有任何副作用，可以在页面上反复调用。
 */
export async function planKit(input: PlanKitInput): Promise<KitPlan> {
  const { lesson, mode, slots, styles, preps } = await loadKitContext(input)

  const objectives = lesson.objectives
    .map((objective) => `- ${objective.statement}（${objective.level === 'method' ? '方法' : objective.level === 'theory' ? '理论' : '迁移'}）`)
    .join('\n')

  const stageOutline = lesson.stages
    .filter((stage) => stage.enabled !== false)
    .map((stage, index) => {
      const tags: string[] = []
      if ((stage.crowds ?? []).length) tags.push('带数字人群（会结算）')
      if ((stage.media ?? []).length) tags.push(`声明介质：${(stage.media ?? []).join('、')}`)
      return `${index + 1}. ${stage.title}（${stage.key}）${tags.length ? `｜${tags.join('；')}` : ''}`
    })
    .join('\n')

  const lessonLabel = lesson.seq ? `第 ${lesson.seq} 次课 · ${lesson.title}` : lesson.title
  const modeBrief = [
    `说明：${cap(mode.description ?? '', 240)}`,
    mode.pedagogy ? `教学法：${cap(mode.pedagogy, 200)}` : '',
    `全部阶段：\n${stageOutline}`,
  ]
    .filter(Boolean)
    .join('\n')

  let raw: unknown = null
  let degradedReason: string | undefined
  let agentKey: string | null = null
  let agentVersion: number | null = null

  try {
    const agent = await loadAgent('kit_planner', undefined, input.tenantId)
    agentKey = agent.key
    agentVersion = agent.version
    const llmConfig = await loadCapabilityConfig('llm')
    const maxTokens = Math.max(1200, agent.params?.maxTokens ?? 2000)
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
        lessonLabel,
        courseName: lesson.courseName ?? '',
        lessonSummary: cap(lesson.summary ?? '（未填写）', 200),
        modeName: mode.name,
        modeBrief,
        objectives: objectives || '（这个模式没有声明学习目标）',
        candidates: describeKitCandidates(slots),
        assets: styles.map((style) => `- ${style.key}：${style.name}${style.description ? `｜${cap(style.description, 60)}` : ''}`).join('\n'),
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

  const { draft, notes } = normalizeKitOutput({
    raw,
    slots: slots.map((slot) => ({ stageKey: slot.stageKey, mediumKey: slot.mediumKey, preparable: slot.preparable })),
    degradedReason,
  })

  const slotOf = new Map(slots.map((slot) => [`${slot.stageKey}|${slot.mediumKey}`, slot]))
  const items: KitItem[] = draft.items
    .map((item): KitItem | null => {
      const slot = slotOf.get(item.slotKey)
      if (!slot) return null
      const status = preps.get(item.slotKey) ?? 'empty'
      return {
        stageKey: slot.stageKey,
        stageTitle: slot.stageTitle,
        mediumKey: slot.mediumKey,
        mediumName: slot.mediumName,
        container: slot.container,
        // 模型没写 role 时退回介质自带的课堂定位：一份没有分工说明的材料
        // 在材料册里仍然要说清「它是干什么的」。
        role: item.role || slot.teachingFocus || `${slot.stageTitle}这一幕的${slot.mediumName}。`,
        brief: item.brief,
        styleKey: item.styleKey,
        preparable: slot.preparable,
        status,
        instanceId: null,
        // 方案阶段只回状态，不带失败原因：方案是「打算怎么做」，
        // 失败原因属于材料册的现状，由 loadKit 读出来。
        error: null,
      }
    })
    .filter((item): item is KitItem => item !== null)

  return {
    topicId: lesson.id,
    courseName: lesson.courseName,
    seq: lesson.seq,
    lessonTitle: lesson.title,
    modeName: lesson.modeName,
    title: draft.title,
    summary: draft.summary,
    items,
    notes,
    source: raw ? 'agent' : 'rule',
    agentKey,
    agentVersion,
  }
}

/**
 * 一键成套生成：出方案 → 只取可提前备的 → 并发登记生成。
 *
 * 返回 started / skipped 让界面能说清「哪些真的开始生成了、哪些不用生」。
 * 不等待生成完成：一份材料 200 秒，六份就是二十分钟，同步 await 会让
 * 教师以为按钮没反应。界面靠轮询 lesson_preps 的状态。
 */
export async function runKit(input: {
  tenantId: string
  topicId: string
  intent?: string
  /** 已有的也重做一遍 */
  force?: boolean
  createdBy?: string | null
}): Promise<{ plan: KitPlan; result: StartPrepResult }> {
  const plan = await planKit(input)

  const slots = plan.items
    .filter((item) => item.preparable)
    .map((item) => ({
      stageKey: item.stageKey,
      mediumKey: item.mediumKey,
      brief: item.brief || null,
      styleKey: item.styleKey,
    }))

  const result = await startPrep({
    tenantId: input.tenantId,
    topicId: input.topicId,
    slots,
    intent: input.intent?.trim() || plan.summary,
    createdBy: input.createdBy ?? null,
    force: input.force,
  })

  return { plan, result }
}

// ---------------------------------------------------------------------------
// 读：材料册
// ---------------------------------------------------------------------------

export interface KitView {
  lesson: LessonBrief
  /** 按阶段顺序的全部材料（含不可提前备的），带现状 */
  items: KitItem[]
  /** 可提前备的分母与已备数 */
  progress: { total: number; generated: number; generating: number; failed: number; runtimeOnly: number }
}

/**
 * 材料册的读模型：这次课这次要展示的那一册。
 *
 * 顺序以模式的阶段编排为准，不以备课记录为准——
 * 教师打开册子看到的顺序，应该就是课堂上出现的顺序。
 * 没备的槽位也要出现（empty），否则「缺一份」在界面上不可见。
 */
export async function loadKit(input: { tenantId: string; topicId: string }): Promise<KitView | null> {
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) return null

  const { slots } = await loadKitContext({ tenantId: input.tenantId, topicId: input.topicId })
  const preps = await loadPreps(input.tenantId, input.topicId)
  const prepOf = new Map(preps.map((row) => [`${row.stageKey}|${row.mediumKey}`, row]))

  const items: KitItem[] = []
  for (const slot of slots) {
    const prep = prepOf.get(`${slot.stageKey}|${slot.mediumKey}`)
    items.push({
      stageKey: slot.stageKey,
      stageTitle: slot.stageTitle,
      mediumKey: slot.mediumKey,
      mediumName: slot.mediumName,
      container: slot.container,
      role: slot.teachingFocus ?? `${slot.stageTitle}这一幕的${slot.mediumName}。`,
      brief: '',
      styleKey: slot.defaultStyleKey,
      preparable: slot.preparable,
      status: (prep?.status as PrepStatus | undefined) ?? 'empty',
      instanceId: prep?.mediumInstanceId ?? null,
      error: prep?.error ?? null,
    })
  }

  const preparable = items.filter((item) => item.preparable)
  return {
    lesson,
    items,
    progress: {
      total: preparable.length,
      generated: preparable.filter((item) => item.status === 'generated').length,
      generating: preparable.filter((item) => item.status === 'generating' || item.status === 'pending').length,
      failed: preparable.filter((item) => item.status === 'failed').length,
      runtimeOnly: items.length - preparable.length,
    },
  }
}
