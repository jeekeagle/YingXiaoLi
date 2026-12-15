// ---------------------------------------------------------------------------
// 教学设计：每个课次一份独立的、教师可读可改的授课文档
//
// 三段结构对应备课会上教师真正要回答的三个问题：
//
//   教学目标          这节课要达到什么（动词开头、可被检查）
//   教学过程          怎么一步步带到那里（按环节写清教师做什么、学生做什么）
//   需要同学们做的事   学生要动手做什么（课前/课中/课后，交什么）
//
// ── 为什么它既不是模式、也不是材料册 ──
//
//   模式      是「这一类课怎么教」的模板，全校共用一份
//   材料册    是「这次课要用的介质」的容器，产物由生成器写
//   教学设计  是「这一次课怎么上」的稿子，由教师自己写或让智能体起草
//
// 同一个模式上两次课，目标可以加一条、环节可以删一幕、学生任务可以换，
// 所以它挂在 topics（课次）上，不挂在 modes 上。
//
// ── 智能体只起草，不直接落库 ──
//
// draftDesign 只读不写：教师点「让智能体起草」，拿到的是一份可编辑的草稿，
// 他看过、改过、点保存之后才写进 topics.design。模型不可用时降级为规则稿
// （用模式声明的目标与阶段拼一份），并在界面上说明，不静默冒充模型产出。
// ---------------------------------------------------------------------------

import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { loadLesson, type LessonBrief } from './service'
import { loadLessonContext, type LessonContext } from '../medium/lesson-context'
import { loadAgent } from '../runtime/agent-repository'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { logAgentCalls } from '../audit/service'
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  describeMaterials,
  extractAttachmentText,
} from './attachments'
import type {
  ChatMessage,
  DesignAttachment,
  DesignInputs,
  DesignObjective,
  DesignProcessStep,
  DesignSource,
  DesignStudentTask,
  LessonDesign,
  ObjectiveLevel,
  StudentTaskTiming,
} from '../types'

const DESIGN_AGENT_KEY = 'design_planner'

const LEVELS: ObjectiveLevel[] = ['theory', 'method', 'transfer']
const SOURCES: DesignSource[] = ['mode', 'teacher', 'agent']
const TIMINGS: StudentTaskTiming[] = ['before', 'in', 'after']

const cap = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value)

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? cap(value.trim(), max) : ''

const optionalText = (value: unknown, max: number): string | null => {
  const result = text(value, max)
  return result ? result : null
}

const pick = <T extends string>(value: unknown, allowed: T[], fallback: T): T =>
  typeof value === 'string' && (allowed as string[]).includes(value) ? (value as T) : fallback

export function emptyDesign(): LessonDesign {
  return {
    objectives: [],
    process: [],
    studentTasks: [],
    notes: null,
    generatedBy: null,
    updatedAt: new Date().toISOString(),
    updatedBy: null,
  }
}

/**
 * 收口：把任何来源（表单 JSON / 模型输出 / 库里旧值）整成一份结构完整的教学设计。
 *
 * 与 study-media 的 normalize 同一个原则：模型只能给内容，不能决定结构边界。
 * 空项直接丢掉，条目数封顶，长度截断——界面永远拿得到能渲染的数组。
 */
export function normalizeDesign(raw: unknown): LessonDesign {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}

  const objectives: DesignObjective[] = (Array.isArray(source.objectives) ? source.objectives : [])
    .slice(0, 12)
    .map((entry): DesignObjective | null => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as Record<string, unknown>
      const statement = text(item.statement, 400)
      if (!statement) return null
      const level = typeof item.level === 'string' && LEVELS.includes(item.level as ObjectiveLevel)
        ? (item.level as ObjectiveLevel)
        : null
      return {
        id: text(item.id, 64) || newId(),
        statement,
        level,
        evidence: optionalText(item.evidence, 300),
        source: pick(item.source, SOURCES, 'teacher'),
      }
    })
    .filter((item): item is DesignObjective => item !== null)

  const process: DesignProcessStep[] = (Array.isArray(source.process) ? source.process : [])
    .slice(0, 20)
    .map((entry): DesignProcessStep | null => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as Record<string, unknown>
      const title = text(item.title, 120)
      const teacherAction = text(item.teacherAction, 600)
      const studentAction = text(item.studentAction, 600)
      if (!title && !teacherAction && !studentAction) return null
      const rawMinutes = Number(item.minutes)
      const minutes = Number.isFinite(rawMinutes) && rawMinutes > 0 ? Math.min(600, Math.round(rawMinutes)) : null
      return {
        id: text(item.id, 64) || newId(),
        title: title || '未命名环节',
        minutes,
        teacherAction,
        studentAction,
        evidence: optionalText(item.evidence, 300),
      }
    })
    .filter((item): item is DesignProcessStep => item !== null)

  const studentTasks: DesignStudentTask[] = (Array.isArray(source.studentTasks) ? source.studentTasks : [])
    .slice(0, 20)
    .map((entry): DesignStudentTask | null => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as Record<string, unknown>
      const title = text(item.title, 160)
      if (!title) return null
      return {
        id: text(item.id, 64) || newId(),
        title,
        detail: optionalText(item.detail, 400),
        timing: pick(item.timing, TIMINGS, 'in'),
        deliverable: optionalText(item.deliverable, 200),
      }
    })
    .filter((item): item is DesignStudentTask => item !== null)

  const generatedRaw = source.generatedBy && typeof source.generatedBy === 'object'
    ? (source.generatedBy as Record<string, unknown>)
    : null
  const generatedBy = generatedRaw
    ? {
        agentKey: text(generatedRaw.agentKey, 64) || DESIGN_AGENT_KEY,
        version: Math.max(0, Math.trunc(Number(generatedRaw.version) || 0)),
        source: pick(generatedRaw.source, ['agent', 'rule'] as const, 'agent'),
        at: text(generatedRaw.at, 40) || new Date().toISOString(),
      }
    : null

  return {
    objectives,
    process,
    studentTasks,
    notes: optionalText(source.notes, 2000),
    generatedBy,
    updatedAt: text(source.updatedAt, 40) || new Date().toISOString(),
    updatedBy: optionalText(source.updatedBy, 64),
  }
}

export interface LoadedDesign {
  lesson: LessonBrief
  design: LessonDesign
  /** 库里是否已经存过一份（区分「还没写」与「写了一份空稿」） */
  saved: boolean
}

/** 读一次课的教学设计。课次不存在或不属于本校时返回 null。 */
export async function loadDesign(input: { tenantId: string; topicId: string }): Promise<LoadedDesign | null> {
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) return null

  const db = await getDb()
  const [row] = await db
    .select({ design: schema.topics.design })
    .from(schema.topics)
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))
    .limit(1)
  if (!row) return null

  const saved = row.design !== null && row.design !== undefined
  return { lesson, design: saved ? normalizeDesign(row.design) : emptyDesign(), saved }
}

/** 保存教师编辑后的教学设计。课次必须属于本校。 */
export async function saveDesign(input: {
  tenantId: string
  topicId: string
  design: unknown
  updatedBy?: string | null
}): Promise<LessonDesign> {
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')

  const db = await getDb()
  const [current] = await db
    .select({ design: schema.topics.design })
    .from(schema.topics)
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))
    .limit(1)

  const design = normalizeDesign(input.design)
  // 教师手改保存时，客户端可能没把 generatedBy 带回来；沿用库里那份，
  // 否则「智能体起草」的出处会在第一次保存后凭空消失。
  if (!design.generatedBy && current?.design) {
    design.generatedBy = normalizeDesign(current.design).generatedBy
  }
  design.updatedAt = new Date().toISOString()
  design.updatedBy = input.updatedBy ?? null

  await db
    .update(schema.topics)
    .set({ design, updated_at: new Date() })
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))

  return design
}

export interface DesignDraft {
  design: LessonDesign
  /** 一句话说明这份草稿怎么来的 */
  summary: string
  notes: string[]
  source: 'agent' | 'rule'
  agentKey: string | null
  agentVersion: number | null
  /** 起草时读了几份附件、多少字（没有附件为 0） */
  materialFiles: number
  materialChars: number
}

// ---------------------------------------------------------------------------
// 附件：教师上传的教材 / 上课本，提取正文后随课次保存
// ---------------------------------------------------------------------------

export function normalizeDesignInputs(raw: unknown): DesignInputs {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const list = Array.isArray(source.attachments) ? source.attachments : []
  const attachments: DesignAttachment[] = list
    .slice(0, MAX_ATTACHMENTS)
    .map((entry): DesignAttachment | null => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as Record<string, unknown>
      const name = text(item.name, 200)
      if (!name) return null
      const kindRaw = text(item.kind, 16)
      const kind = (['pdf', 'docx', 'txt', 'image', 'other'] as const).includes(kindRaw as DesignAttachment['kind'])
        ? (kindRaw as DesignAttachment['kind'])
        : 'other'
      const body = typeof item.text === 'string' ? item.text.slice(0, 20_000) : ''
      return {
        id: text(item.id, 64) || newId(),
        name,
        kind,
        bytes: Math.max(0, Math.trunc(Number(item.bytes) || 0)),
        chars: Math.max(0, Math.trunc(Number(item.chars) || body.length)),
        text: body,
        note: optionalText(item.note, 400),
        addedAt: text(item.addedAt, 40) || new Date().toISOString(),
      }
    })
    .filter((item): item is DesignAttachment => item !== null)
  return { attachments }
}

/** 读一次课的教学设计输入（附件列表）。课次不存在时返回空列表。 */
export async function loadDesignInputs(input: { tenantId: string; topicId: string }): Promise<DesignInputs> {
  const db = await getDb()
  const [row] = await db
    .select({ inputs: schema.topics.design_inputs })
    .from(schema.topics)
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))
    .limit(1)
  return normalizeDesignInputs(row?.inputs)
}

async function writeDesignInputs(input: { tenantId: string; topicId: string; inputs: DesignInputs }) {
  const db = await getDb()
  await db
    .update(schema.topics)
    .set({ design_inputs: input.inputs, updated_at: new Date() })
    .where(and(eq(schema.topics.id, input.topicId), eq(schema.topics.tenant_id, input.tenantId)))
}

/** 添加一份附件：解析成正文、追加到这次课的输入里。课次必须属于本校。 */
export async function addDesignAttachment(input: {
  tenantId: string
  topicId: string
  name: string
  mime: string
  data: Uint8Array
}): Promise<{ attachment: DesignAttachment; inputs: DesignInputs }> {
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (!input.data.byteLength) throw new Error('这个文件是空的，换一份再试')
  if (input.data.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error(`文件超过 ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)}MB，请拆分后再上传`)
  }

  const current = await loadDesignInputs({ tenantId: input.tenantId, topicId: input.topicId })
  if (current.attachments.length >= MAX_ATTACHMENTS) {
    throw new Error(`一次课最多保留 ${MAX_ATTACHMENTS} 份附件，先移除不用的再上传`)
  }

  const extracted = await extractAttachmentText({ name: input.name, mime: input.mime, data: input.data })
  const attachment: DesignAttachment = {
    id: newId(),
    name: input.name.slice(0, 200) || '未命名文件',
    kind: extracted.kind,
    bytes: input.data.byteLength,
    chars: extracted.chars,
    text: extracted.text,
    note: extracted.note,
    addedAt: new Date().toISOString(),
  }
  const inputs: DesignInputs = { attachments: [...current.attachments, attachment] }
  await writeDesignInputs({ tenantId: input.tenantId, topicId: input.topicId, inputs })
  return { attachment, inputs }
}

/** 移除一份附件。找不到该附件时原样返回，不报错（重复点击是幂等的）。 */
export async function removeDesignAttachment(input: {
  tenantId: string
  topicId: string
  attachmentId: string
}): Promise<DesignInputs> {
  const current = await loadDesignInputs({ tenantId: input.tenantId, topicId: input.topicId })
  const next: DesignInputs = {
    attachments: current.attachments.filter((item) => item.id !== input.attachmentId),
  }
  await writeDesignInputs({ tenantId: input.tenantId, topicId: input.topicId, inputs: next })
  return next
}

/**
 * 让智能体为这次课起草一份教学设计（只读不写）。
 *
 * 失败降级：模型不可用或输出不可用时，按模式声明的教学目标与阶段拼一份规则稿。
 * 降级稿只写模式里本来就有的东西（目标原文、阶段标题、阶段指引），不编内容。
 */
export async function draftDesign(input: {
  tenantId: string
  topicId: string
  intent?: string
}): Promise<DesignDraft> {
  const lesson = await loadLesson({ tenantId: input.tenantId, lessonId: input.topicId })
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')

  const context = await loadLessonContext({ topicId: input.topicId, tenantId: input.tenantId }).catch(() => null)
  const stages = lesson.stages.filter((stage) => stage.enabled !== false)
  // 教师上传的教材 / 上课本：提取出的正文随 intent 一起送进设计智能体
  const inputs = await loadDesignInputs({ tenantId: input.tenantId, topicId: input.topicId }).catch(
    (): DesignInputs => ({ attachments: [] }),
  )
  const materials = describeMaterials(inputs.attachments)

  let raw: Record<string, unknown> | null = null
  let degradedReason: string | undefined
  let agentKey: string | null = null
  let agentVersion: number | null = null

  try {
    const agent = await loadAgent(DESIGN_AGENT_KEY, undefined, input.tenantId)
    agentKey = agent.key
    agentVersion = agent.version
    const llmConfig = await loadCapabilityConfig('llm')
    const maxTokens = Math.max(2400, agent.params?.maxTokens ?? 3000)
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
        coreContent: cap(context?.coreContent ?? lesson.coreContent ?? '（未填写）', 1200),
        assets: describeLessonAssets(context),
        objectives: lesson.objectives.length
          ? lesson.objectives
              .map((objective) => `- ${objective.key}：${objective.statement}（${objective.level}）`)
              .join('\n')
          : '（这个模式没有声明教学目标）',
        stages: stages.length
          ? stages
              .map((stage, index) => {
                const transition =
                  stage.transition === 'student' ? '学生自主推进' : stage.transition === 'teacher' ? '教师推进' : '自动推进'
                const guidance = stage.guidance ? `：${cap(stage.guidance, 160)}` : ''
                return `${index + 1}. ${stage.title}（${transition}）${guidance}`
              })
              .join('\n')
          : '（这个模式没有声明阶段）',
        intent: cap(input.intent?.trim() ?? '', 800),
        materials: materials.text,
      },
      invoke,
    )
    await logAgentCalls(agent, result.calls, result.result)
    if (result.data && typeof result.data === 'object') raw = result.data as Record<string, unknown>
    else degradedReason = '模型没有返回可用的设计结构'
  } catch (error) {
    degradedReason = cap(error instanceof Error ? error.message : '调用失败', 80)
  }

  if (raw) {
    const candidate = normalizeDesign({
      objectives: raw.objectives,
      process: raw.process,
      studentTasks: raw.studentTasks,
      notes: raw.notes,
      updatedAt: new Date().toISOString(),
      generatedBy: { agentKey: agentKey ?? DESIGN_AGENT_KEY, version: agentVersion ?? 0, source: 'agent', at: new Date().toISOString() },
    })
    if (candidate.objectives.length && candidate.process.length && candidate.studentTasks.length) {
      const summary =
        typeof raw.summary === 'string' && raw.summary.trim()
          ? cap(raw.summary.trim(), 200)
          : '智能体已按这次课的目标与阶段起草了一份教学设计，请检查后保存。'
      return {
        design: candidate,
        summary,
        notes: [],
        source: 'agent',
        agentKey,
        agentVersion,
        materialFiles: materials.usedFiles,
        materialChars: materials.usedChars,
      }
    }
    degradedReason = degradedReason ?? '模型给出的设计稿缺少目标、过程或学生任务'
  }

  const rule = ruleBasedDesign(lesson, agentKey, agentVersion)
  return {
    design: rule,
    summary: '已按这次课的模式目标与阶段拼出一份规则草稿，教师可自行改写。',
    notes: [
      degradedReason
        ? `教学设计智能体暂不可用（${degradedReason}），已改用规则草稿。`
        : '教学设计智能体没有给出可用的设计稿，已改用规则草稿。',
      ...(inputs.attachments.length
        ? ['规则草稿不会读取上传的附件：附件只在智能体起草时作为参考资料。']
        : []),
    ],
    source: 'rule',
    agentKey,
    agentVersion,
    materialFiles: 0,
    materialChars: 0,
  }
}

/** 规则草稿：只搬模式里本来就写着的目标、阶段与阶段指引，不编内容。 */
function ruleBasedDesign(lesson: LessonBrief, agentKey: string | null, agentVersion: number | null): LessonDesign {
  const objectives: DesignObjective[] = lesson.objectives.map((objective) => ({
    id: newId(),
    statement: objective.statement,
    level: objective.level,
    evidence: objective.evidence ?? null,
    source: 'mode',
  }))

  const stages = lesson.stages.filter((stage) => stage.enabled !== false)
  const process: DesignProcessStep[] = stages.map((stage) => {
    const guidance = stage.guidance?.trim() || ''
    const studentLed = stage.transition === 'student'
    return {
      id: newId(),
      title: stage.title,
      minutes: null,
      teacherAction: guidance || (studentLed ? `巡视「${stage.title}」的进度，只追问依据，不替学生作答。` : `推进「${stage.title}」，说明本环节要做的判断。`),
      studentAction: studentLed ? `在「${stage.title}」中自己做出判断，并记录依据。` : `跟随进入「${stage.title}」，完成本环节的思考与记录。`,
      evidence: null,
    }
  })

  const studentTasks: DesignStudentTask[] = stages
    .filter((stage) => stage.transition === 'student')
    .map((stage) => ({
      id: newId(),
      title: `完成「${stage.title}」`,
      detail: stage.guidance?.trim() || null,
      timing: 'in' as const,
      deliverable: '在本环节留下自己的判断与依据',
    }))

  if (!studentTasks.length && objectives.length) {
    studentTasks.push({
      id: newId(),
      title: '写下这次课带走的一条判断',
      detail: '用自己的话写下这次课最要紧的一条判断，并说明依据。',
      timing: 'after',
      deliverable: '一句话带走（写在课程总结里）',
    })
  }

  return {
    objectives,
    process,
    studentTasks,
    notes: null,
    generatedBy: {
      agentKey: agentKey ?? 'rule',
      version: agentVersion ?? 0,
      source: 'rule',
      at: new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
    updatedBy: null,
  }
}

function describeLessonAssets(context: LessonContext | null): string {
  if (!context) return '（这次课没有填写核心内容，也没有绑定理论与案例）'
  const lines: string[] = []
  const theories = context.theories ?? []
  const cases = context.cases ?? []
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
