// ---------------------------------------------------------------------------
// 备课方案：让智能体把教师的一句想法变成一份「备什么、为什么、怎么写意图」
//
// 备课台原来只有一种用法：教师自己勾槽位、自己写教学意图。问题是教师不知道
// 系统里有哪些介质、每种介质在课堂上怎么用、哪些阶段能提前备——于是要么全勾，
// 要么只备默认那份，备课退化成「把可备的全点一遍」。
//
// 这一层做三件事：
//   1. 把平台资产（可备槽位 × 介质教学定位 × 风格 × 理论体 × 数字人群 × 现状）
//      整理成一份给模型看的清单；
//   2. 调备课智能体（agents.key = prep_planner）产出方案；
//   3. 把方案按「静态可备判据」收口：模型推荐的槽位必须落在 preparableSlots
//      允许的集合里，风格必须真实存在。
//
// 第 3 条是硬约束：模型可以胡说，但老师点「确认」时不能因为模型胡说了就失败。
// 越界的推荐一律过滤掉并在 notes 里写明，不静默吞掉。
//
// 方案只是方案：这里不写 lesson_preps、不触发生成。真正登记在 startPrep—
// 「一键备课」永远是老师看过方案、点了确认之后的动作。
//
// ── 关于「这次课」 ──
//
// 备课的对象从「班 + 模式」改成「一次主题课」（topics）。所以方案里要交代
// 的不再是「哪个班」，而是「这是哪门课的第几次课」：同一个定价实验放在
// 第 3 次课和第 7 次课，材料该强调的东西不一样，而班级只能说明学生水平。
// 课次信息进模型输入，班级信息不再需要——平行班共备一份材料。
// ---------------------------------------------------------------------------

import { and, asc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { visibleScope } from '../tenant/scope'
import { loadAgent } from '../runtime/agent-repository'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { logAgentCalls } from '../audit/service'
import { loadPreps, preparableSlots, type PrepStatus } from './lesson-prep'
import type { ChatMessage, Stage } from '../types'

export interface PrepPlanCandidate {
  stageKey: string
  stageTitle: string
  mediumKey: string
  mediumName: string
  container: 'html' | 'json' | 'audio'
  teachingFocus: string | null
  classroom: { minutes?: number; teacherAction?: string; studentAction?: string; evidence?: string; caveat?: string } | null
  defaultStyleKey: string | null
  /** 这个槽位当前备到了什么状态 */
  status: PrepStatus | 'empty'
}

export interface PrepPlanSlot {
  stageKey: string
  stageTitle: string
  mediumKey: string
  mediumName: string
  container: 'html' | 'json' | 'audio'
  reason: string
  status: PrepStatus | 'empty'
}

export interface PrepPlan {
  /** 为哪一次主题课出的方案 */
  topicId: string
  courseName: string | null
  seq: number | null
  lessonTitle: string
  modeKey: string
  modeName: string
  /** 教师提交的想法（原样回显） */
  idea: string
  summary: string
  intent: string
  styleKey: string
  styleName: string
  slots: PrepPlanSlot[]
  /** 模型推荐里被过滤掉的、或降级兜底的说明；没有就是空数组 */
  notes: string[]
  /** agent = 模型规划；rule = 模型不可用，按规则兜底（必须在界面上说明） */
  source: 'agent' | 'rule'
  agentKey: string | null
  agentVersion: number | null
}

export interface PlanPrepInput {
  tenantId: string
  /** 为哪一次主题课备课（课程里的第 N 次课） */
  topicId: string
  /** 教师选中的预设想法或自己输入的想法 */
  idea: string
}

// ---------------------------------------------------------------------------
// 纯函数：候选清单 → 给模型看的文本；模型输出 → 收口后的方案
// ---------------------------------------------------------------------------

export function describeCandidates(candidates: PrepPlanCandidate[]): string {
  if (!candidates.length) return '（这个模式没有可以提前备的槽位）'
  return candidates
    .map((item) => {
      const usage = item.classroom
      const usageText = usage
        ? `课堂用法：${usage.minutes ?? '?'} 分钟｜教师：${usage.teacherAction ?? '—'}｜学生：${usage.studentAction ?? '—'}${
            usage.caveat ? `｜注意：${usage.caveat}` : ''
          }`
        : '课堂用法：未登记'
      const statusText =
        item.status === 'empty'
          ? '未备'
          : item.status === 'generated'
            ? '已备好'
            : item.status === 'failed'
              ? '上次没备上'
              : '正在生成中'
      return [
        `- slotKey: ${item.stageKey}|${item.mediumKey}`,
        `  阶段：${item.stageTitle}`,
        `  介质：${item.mediumName}（${item.container === 'html' ? '页面' : item.container === 'json' ? '结构化' : '口播稿'}）`,
        `  教学定位：${item.teachingFocus ?? item.mediumName}`,
        `  ${usageText}`,
        `  现状：${statusText}`,
      ].join('\n')
    })
    .join('\n')
}

export interface PlanDraft {
  slots: { stageKey: string; mediumKey: string; reason: string }[]
  intent: string
  styleKey: string
  summary: string
}

/**
 * 把模型输出收口成一份可执行的方案草稿。
 *
 * 所有「可能让老师点了确认却失败」的东西都在这里拦住：
 * 不存在的槽位、不可备的槽位、重复槽位、不存在的风格。
 * 被拦下的写进 notes，不静默——老师应该看得到智能体说过什么、系统为什么没采纳。
 */
export function normalizePlanOutput(input: {
  raw: unknown
  candidates: PrepPlanCandidate[]
  styles: { key: string; name: string; isDefault?: boolean }[]
  /** 模型不可用时的降级说明 */
  degradedReason?: string
}): { draft: PlanDraft; notes: string[] } {
  const notes: string[] = []
  const allowed = new Map(input.candidates.map((item) => [`${item.stageKey}|${item.mediumKey}`, item]))
  const fallbackStyle = input.styles.find((style) => style.isDefault)?.key ?? input.styles[0]?.key ?? 'seminar'
  const fallbackIntent = ''

  const raw = (input.raw ?? {}) as Record<string, unknown>
  const rawSlots = Array.isArray(raw.slots) ? raw.slots : []

  const picked: PlanDraft['slots'] = []
  const seen = new Set<string>()
  const dropped: string[] = []
  for (const item of rawSlots) {
    if (!item || typeof item !== 'object') continue
    const entry = item as { slotKey?: unknown; reason?: unknown }
    const slotKey = typeof entry.slotKey === 'string' ? entry.slotKey.trim() : ''
    const candidate = allowed.get(slotKey)
    if (!candidate) {
      if (slotKey) dropped.push(slotKey)
      continue
    }
    if (seen.has(slotKey)) continue
    seen.add(slotKey)
    const reason = typeof entry.reason === 'string' && entry.reason.trim() ? entry.reason.trim() : '按教师想法补充这份材料。'
    picked.push({ stageKey: candidate.stageKey, mediumKey: candidate.mediumKey, reason })
  }
  if (dropped.length) {
    notes.push(
      `智能体推荐了 ${dropped.length} 个不在可备范围内的槽位（${dropped.slice(0, 3).join('、')}${
        dropped.length > 3 ? '…' : ''
      }），已忽略。`,
    )
  }

  // 模型一个都没给出可用槽位时按保守规则兜底：把还没备好的都备上。
  // 兜底不是静默的——notes 里说清楚，界面会把它标成「按规则给出」。
  if (!picked.length) {
    for (const item of input.candidates) {
      if (item.status === 'generated') continue
      picked.push({ stageKey: item.stageKey, mediumKey: item.mediumKey, reason: '尚未准备，按常规备齐。' })
    }
    if (picked.length) {
      notes.push(
        input.degradedReason
          ? `备课智能体暂不可用（${input.degradedReason}），已按「未备的都备一遍」兜底。`
          : '智能体没有给出可用槽位，已按「未备的都备一遍」兜底。',
      )
    } else if (input.candidates.length) {
      notes.push(
        input.degradedReason
          ? `备课智能体暂不可用（${input.degradedReason}），且可备的槽位都已备好。`
          : '可备的槽位都已经备好了；若想换一版，勾选要重做的槽位并打开「覆盖已备好的成品」。',
      )
    }
  }

  const rawStyleKey = typeof raw.styleKey === 'string' ? raw.styleKey.trim() : ''
  const styleKnown = input.styles.some((style) => style.key === rawStyleKey)
  if (rawStyleKey && !styleKnown) {
    notes.push(`智能体推荐的风格「${rawStyleKey}」不存在，已改回默认风格。`)
  }
  const styleKey = styleKnown ? rawStyleKey : fallbackStyle

  const intent = typeof raw.intent === 'string' && raw.intent.trim() ? raw.intent.trim().slice(0, 600) : fallbackIntent
  const summary =
    typeof raw.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim().slice(0, 200)
      : picked.length
        ? `为这次课准备了 ${picked.length} 份课前材料。`
        : '这次课目前没有需要提前准备的材料。'

  return { draft: { slots: picked, intent, styleKey, summary }, notes }
}

// ---------------------------------------------------------------------------
// 主流程：整理资产 → 调备课智能体 → 收口
// ---------------------------------------------------------------------------

const cap = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value)

export async function planPrep(input: PlanPrepInput): Promise<PrepPlan> {
  const idea = input.idea.trim()
  if (!idea) throw new Error('先说一句你的想法，或者从上面的选项里挑一个。')

  const db = await getDb()

  const [lesson] = await db
    .select({
      id: schema.topics.id,
      courseId: schema.topics.course_id,
      seq: schema.topics.seq,
      title: schema.topics.title,
      summary: schema.topics.summary,
      modeKey: schema.topics.mode_key,
      status: schema.topics.status,
      courseName: schema.courses.name,
    })
    .from(schema.topics)
    .leftJoin(schema.courses, eq(schema.courses.id, schema.topics.course_id))
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))
    .limit(1)
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (!lesson.modeKey) throw new Error('这次课还没绑定教学模式，先去课程页排好')

  const modeRows = await db
    .select()
    .from(schema.modes)
    .where(and(eq(schema.modes.key, lesson.modeKey), eq(schema.modes.status, 'active')))
    .limit(2)
  const mode = modeRows.find((row) => row.tenant_id === input.tenantId) ?? modeRows[0]
  if (!mode) throw new Error('找不到这个教学模式')

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  const preparable = preparableSlots(stages)
  if (!preparable.length) {
    throw new Error('这个模式没有可以提前备的阶段：它的每一个阶段都要等学生跑出结果之后才有内容。')
  }

  const candidateKeys = [...new Set(preparable.flatMap((slot) => slot.mediumKeys))]
  const defRows = await db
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
    .where(inArray(schema.mediumDefs.key, candidateKeys))
  const defOf = new Map(defRows.filter((def) => def.status === 'active').map((def) => [def.key, def]))

  const preps = await loadPreps(input.tenantId, input.topicId)
  const prepOf = new Map(preps.map((row) => [`${row.stageKey}:${row.mediumKey}`, row]))

  const candidates: PrepPlanCandidate[] = []
  for (const slot of preparable) {
    for (const mediumKey of slot.mediumKeys) {
      const def = defOf.get(mediumKey)
      if (!def) continue // 介质已停用或没定义：连勾都不能勾，更不能推荐给老师
      candidates.push({
        stageKey: slot.stageKey,
        stageTitle: slot.stageTitle,
        mediumKey,
        mediumName: def.name,
        container: def.container as 'html' | 'json' | 'audio',
        teachingFocus: def.teaching_focus ?? null,
        classroom: (def.classroom ?? null) as PrepPlanCandidate['classroom'],
        defaultStyleKey: def.default_style_key ?? null,
        status: prepOf.get(`${slot.stageKey}:${mediumKey}`)?.status ?? 'empty',
      })
    }
  }
  if (!candidates.length) {
    throw new Error('这个模式声明的介质都还没在介质管理里定义，先到「介质与风格」补上。')
  }

  const [styles, theoryRoles, theoryRows, crowdRows] = await Promise.all([
    db
      .select({ key: schema.styles.key, name: schema.styles.name, description: schema.styles.description, is_default: schema.styles.is_default })
      .from(schema.styles)
      .where(and(eq(schema.styles.status, 'active'), visibleScope(schema.styles.tenant_id, input.tenantId)))
      .orderBy(asc(schema.styles.name)),
    db
      .select({ name: schema.roles.name, theory_name: schema.roles.theory_name })
      .from(schema.roles)
      .where(
        and(
          eq(schema.roles.kind, 'theory'),
          eq(schema.roles.status, 'active'),
          visibleScope(schema.roles.tenant_id, input.tenantId),
        ),
      )
      .limit(40),
    db
      .select({ name: schema.theories.name, domain: schema.theories.domain })
      .from(schema.theories)
      .where(visibleScope(schema.theories.tenant_id, input.tenantId))
      .limit(40),
    db
      .select({ key: schema.crowds.key, name: schema.crowds.name, description: schema.crowds.description, size: schema.crowds.size })
      .from(schema.crowds)
      .where(and(eq(schema.crowds.status, 'active'), visibleScope(schema.crowds.tenant_id, input.tenantId)))
      .limit(20),
  ])

  const styleList = styles.map((style) => ({ key: style.key, name: style.name, description: style.description ?? '', isDefault: style.is_default }))

  const stageOutline = stages
    .map((stage, index) => {
      const tags: string[] = []
      if ((stage.crowds ?? []).length) tags.push('带数字人群（会结算）')
      if ((stage.media ?? []).length) tags.push(`声明介质：${(stage.media ?? []).join('、')}`)
      if ((stage.roles ?? []).length) tags.push(`角色：${(stage.roles ?? []).join('、')}`)
      return `${index + 1}. ${stage.title}（${stage.key}）${tags.length ? `｜${tags.join('；')}` : ''}\n   导读：${cap(stage.guidance ?? '', 140)}`
    })
    .join('\n')

  const lessonLabel = lesson.seq ? `第 ${lesson.seq} 次课 · ${lesson.title}` : lesson.title

  // 课次信息取代了旧的「班级」：智能体要知道这是这门课的第几次、
  // 上一次讲到哪，才不会把第 7 次课的材料写成第一次的入门稿。
  const modeBrief = [
    `课程：${lesson.courseName ?? '未命名课程'}`,
    `这次课：${lessonLabel}`,
    lesson.summary ? `这次课要解决：${cap(lesson.summary, 200)}` : '',
    `排定状态：${lesson.status === 'ready' ? '可上' : '还在排（草稿）'}`,
    `模式：${mode.name}（${mode.key}）`,
    `说明：${cap(mode.description ?? '', 240)}`,
    mode.pedagogy ? `教学法：${cap(mode.pedagogy, 200)}` : '',
    `全部阶段：\n${stageOutline}`,
  ]
    .filter(Boolean)
    .join('\n')

  const theoryNames = [
    ...new Set([
      ...theoryRoles.map((role) => (role.theory_name ? `${role.name}（${role.theory_name}）` : role.name)),
      ...theoryRows.map((row) => (row.domain ? `${row.name}（${row.domain}）` : row.name)),
    ]),
  ]

  const assetsBrief = [
    '【表达风格】',
    ...styleList.map((style) => `- ${style.key}：${style.name}${style.description ? `｜${cap(style.description, 60)}` : ''}`),
    '',
    '【理论体 / 理论角色】',
    theoryNames.length ? theoryNames.slice(0, 40).map((name) => `- ${name}`).join('\n') : '（暂无内置理论体）',
    '',
    '【数字人群】',
    crowdRows.length
      ? crowdRows.map((row) => `- ${row.name}（${row.key}，${row.size ?? 0} 人）${row.description ? `｜${cap(row.description, 60)}` : ''}`).join('\n')
      : '（暂无内置人群）',
  ].join('\n')

  const candidatesText = describeCandidates(candidates)

  // ── 调智能体：任何一步失败（没种、没配模型、模型抖动）都降级为规则兜底 ──
  let raw: unknown = null
  let degradedReason: string | undefined
  let agentKey: string | null = null
  let agentVersion: number | null = null

  try {
    const agent = await loadAgent('prep_planner', undefined, input.tenantId)
    agentKey = agent.key
    agentVersion = agent.version

    const llmConfig = await loadCapabilityConfig('llm')
    const maxTokens = Math.max(800, agent.params?.maxTokens ?? 2000)
    const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
      invokeLlm(messages, {
        config: llmConfig,
        temperature: params.temperature,
        maxTokens: params.maxTokens ?? maxTokens,
        timeoutMs: 120_000,
      })

    const result = await runAgent<Record<string, unknown>>(
      agent,
      {
        lessonLabel,
        courseName: lesson.courseName ?? '',
        modeName: mode.name,
        modeBrief,
        candidates: candidatesText,
        assets: assetsBrief,
        idea,
      },
      invoke,
    )
    await logAgentCalls(agent, result.calls, result.result)
    if (result.data && typeof result.data === 'object') {
      raw = result.data
    } else {
      degradedReason = '模型没有返回可用的方案结构'
    }
  } catch (error) {
    degradedReason = cap(error instanceof Error ? error.message : '调用失败', 80)
  }

  const { draft, notes } = normalizePlanOutput({
    raw,
    candidates,
    styles: styleList,
    degradedReason,
  })

  // 降级时 intent 至少要把老师的想法原样带给生成器，而不是留空
  const intent = draft.intent || `教师想法：${idea}`

  const candidateOf = new Map(candidates.map((item) => [`${item.stageKey}|${item.mediumKey}`, item]))
  const slots: PrepPlanSlot[] = draft.slots
    .map((slot) => {
      const candidate = candidateOf.get(`${slot.stageKey}|${slot.mediumKey}`)
      if (!candidate) return null
      return {
        stageKey: candidate.stageKey,
        stageTitle: candidate.stageTitle,
        mediumKey: candidate.mediumKey,
        mediumName: candidate.mediumName,
        container: candidate.container,
        reason: slot.reason,
        status: candidate.status,
      }
    })
    .filter((slot): slot is PrepPlanSlot => slot !== null)

  const style = styleList.find((item) => item.key === draft.styleKey)

  return {
    topicId: lesson.id,
    courseName: lesson.courseName ?? null,
    seq: lesson.seq ?? null,
    lessonTitle: lesson.title,
    modeKey: mode.key,
    modeName: mode.name,
    idea,
    summary: draft.summary,
    intent,
    styleKey: draft.styleKey,
    styleName: style?.name ?? draft.styleKey,
    slots,
    notes,
    source: raw ? 'agent' : 'rule',
    agentKey,
    agentVersion,
  }
}
