// ---------------------------------------------------------------------------
// 对话型会话服务
//
// 同一个 sessions 表、同一套 messages 表，只是没有 world_state。
// 阶段推进规则很朴素：同一阶段里学生说满两轮，就交给下一阶段。
// 这样"编排"这件事就真的只由阶段的 agents/guidance 决定，不依赖代码分支。
// ---------------------------------------------------------------------------

import { asc, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { scopeColumns, type SessionScope } from '../sessions/scope'

import { logAgentCalls } from '../audit/service'
import { checkDailyLimit, loadSettings } from '../settings/service'
import { createSessionAgentLoader, pinVersionsForMode, type AgentVersionMap } from '../runtime/session-agents'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { resolveLessonForClass } from '../course/service'
import type { ChatMessage, Stage, Theory } from '../types'
import { SEMINAR_MODE_KEY } from '../../content/seminar-seeds'

export const MESSAGES_PER_STAGE = 2

export interface SeminarBundle {
  session: typeof schema.sessions.$inferSelect
  mode: typeof schema.modes.$inferSelect
  stages: Stage[]
  stage: Stage | null
  stageIndex: number
  theory: Theory | null
  messages: (typeof schema.messages.$inferSelect)[]
}

export async function createSeminar(input: {
  studentId: string
  studentName?: string
  problem: string
  theoryId?: string
  modeKey?: string
  /** 归属：学校 / 班级 / 名册 */
  scope?: SessionScope
  /** 这次讨论属于哪一次课（topics.id）；不传则按「班 + 模式」推 */
  topicId?: string | null
}): Promise<string> {
  const db = await getDb()
  const modeKey = input.modeKey ?? SEMINAR_MODE_KEY
  const [mode] = await db
    .select()
    .from(schema.modes)
    .where(eq(schema.modes.key, modeKey))
    .limit(1)
  if (!mode) throw new Error('找不到可用的对话型教学模式')
  // 带结算世界的模式要走实验入口：那边的世界状态、决策表单、结算引擎才是它对的那一半
  if (mode.world) throw new Error('这个模式带结算世界，请从实验入口进入')
  await checkDailyLimit(input.studentId, input.scope?.tenantId ?? undefined)

  let theory: { id: string; name: string } | null = null
  if (input.theoryId) {
    const [row] = await db
      .select({ id: schema.theories.id, name: schema.theories.name })
      .from(schema.theories)
      .where(eq(schema.theories.id, input.theoryId))
      .limit(1)
    theory = row ?? null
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
  const stages = (mode.stages ?? []) as Stage[]
  const agentVersions = await pinVersionsForMode(stages, [...new Set(stages.flatMap((stage) => stage.roles ?? []))])
  await db.insert(schema.sessions).values({
    id,
    ...scopeColumns(input.scope),
    mode_id: mode.id,
    topic_id: topicId,
    student_id: input.studentId,
    student_name: input.studentName ?? null,
    problem: input.problem,
    scenario: theory ? { theoryId: theory.id, theoryName: theory.name } : {},
    agent_versions: agentVersions,
    current_stage: 0,
    status: 'active',
  })

  await db.insert(schema.messages).values({
    id: newId(),
    session_id: id,
    stage_key: (mode.stages as Stage[])[0]?.key ?? null,
    role: 'system',
    speaker: 'platform',
    content: theory
      ? `本次讨论围绕《${theory.name}》。先说你想弄明白的那件事，导师会把它翻译成这条理论能处理的问题。`
      : '先说你想弄明白的那件事，导师会帮你选一条能回答它的理论。',
    kind: 'event',
    payload: theory ? { theoryId: theory.id } : {},
  })

  return id
}

export async function loadSeminar(sessionId: string): Promise<SeminarBundle> {
  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
  if (!session) throw new Error('会话不存在')
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.id, session.mode_id)).limit(1)
  if (!mode) throw new Error('会话关联的教学模式已被删除')

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  const stageIndex = Math.min(session.current_stage, Math.max(0, stages.length - 1))
  const scenario = (session.scenario ?? {}) as { theoryId?: string }
  let theory: Theory | null = null
  if (scenario.theoryId) {
    const [row] = await db.select().from(schema.theories).where(eq(schema.theories.id, scenario.theoryId)).limit(1)
    if (row) {
      theory = {
        id: row.id,
        name: row.name,
        domain: row.domain,
        core_question: row.core_question ?? undefined,
        framework: (row.framework ?? []) as Theory['framework'],
        key_concepts: (row.key_concepts ?? []) as Theory['key_concepts'],
        pitfalls: (row.pitfalls ?? []) as string[],
        applicable: (row.applicable ?? []) as string[],
      }
    }
  }
  const messages = await db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.session_id, sessionId))
    .orderBy(asc(schema.messages.created_at))

  return { session, mode, stages, stage: stages[stageIndex] ?? null, stageIndex, theory, messages }
}

function theoryToPrompt(theory: Theory | null): string {
  if (!theory) return '（未指定理论：请判断学生的问题该由哪条营销理论处理，并在回应中说明理由）'
  const framework = (theory.framework ?? []).map((step) => `${step.step}. ${step.name}：${step.guide}`).join('\n')
  const concepts = (theory.key_concepts ?? []).map((concept) => `${concept.name}：${concept.definition}`).join('\n')
  return [
    `理论名：${theory.name}`,
    `核心问题：${theory.core_question ?? '—'}`,
    framework ? `框架步骤：\n${framework}` : '',
    concepts ? `关键概念：\n${concepts}` : '',
    theory.pitfalls?.length ? `易错点：${theory.pitfalls.join('；')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export interface SeminarReply {
  ok: boolean
  error?: string
  reply?: string
  followUp?: string
  anchor?: string
  stageChanged?: boolean
  completed?: boolean
}

export async function postSeminarMessage(sessionId: string, text: string): Promise<SeminarReply> {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false, error: '消息不能为空' }

  const bundle = await loadSeminar(sessionId)
  // 按这次会话所属的学校读设置：字数上限是学校自己定的，不该被别的学校影响
  const { answerMaxLength } = await loadSettings(bundle.session.tenant_id ?? undefined)
  if (trimmed.length > answerMaxLength) {
    return { ok: false, error: `单条消息不要超过 ${answerMaxLength} 字（可在系统设置里调整）` }
  }

  if (bundle.session.status !== 'active') return { ok: false, error: '这次讨论已经结束。' }

  // 谁说这句话由编排决定：阶段里挂的第一个智能体；没挂才退回默认导师
  const speakerKey = bundle.stage?.agents?.[0] ?? 'seminar_tutor'
  const agent = await createSessionAgentLoader(sessionId, (bundle.session.agent_versions ?? null) as AgentVersionMap | null)(speakerKey)
  const llmConfig = await loadCapabilityConfig('llm')
  const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
    invokeLlm(messages, { config: llmConfig, temperature: params.temperature, maxTokens: params.maxTokens })

  const history = bundle.messages
    .filter((message) => message.role !== 'system')
    .slice(-10)
    .map((message) => `${message.role === 'student' ? '学生' : '导师'}：${message.content}`)
    .join('\n')

  const result = await runAgent<{ reply: string; followUp: string; anchor: string }>(
    agent,
    {
      theory: theoryToPrompt(bundle.theory),
      stage: bundle.stage?.title ?? '对话',
      guidance: bundle.stage?.guidance ?? '',
      history: history || '（这是学生第一次开口）',
      message: trimmed,
    },
    invoke,
  )

  const data: { reply?: string; followUp?: string; anchor?: string } = result.data ?? {}
  const reply = typeof data.reply === 'string' ? data.reply.trim() : ''
  if (!reply) return { ok: false, error: '导师没有给出有效回应，请稍后重试。' }

  const db = await getDb()
  const studentTurns = bundle.messages.filter(
    (message) => message.role === 'student' && message.stage_key === (bundle.stage?.key ?? null),
  ).length
  const nextStageIndex = studentTurns + 1 >= MESSAGES_PER_STAGE ? bundle.stageIndex + 1 : bundle.stageIndex
  const advanced = nextStageIndex > bundle.stageIndex && nextStageIndex < bundle.stages.length
  const completed = studentTurns + 1 >= MESSAGES_PER_STAGE && bundle.stageIndex >= bundle.stages.length - 1

  await db.transaction(async (tx) => {
    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: bundle.stage?.key ?? null,
      role: 'student',
      speaker: bundle.session.student_name ?? '学生',
      content: trimmed,
      kind: 'chat',
      payload: null,
    })
    await tx.insert(schema.messages).values({
      id: newId(),
      session_id: sessionId,
      stage_key: bundle.stage?.key ?? null,
      role: 'agent',
      speaker: agent.name || speakerKey,
      content: reply,
      kind: 'chat',
      payload: { followUp: data.followUp ?? '', anchor: data.anchor ?? '' },
    })
    if (advanced || completed) {
      await tx
        .update(schema.sessions)
        .set({
          current_stage: completed ? bundle.stageIndex : nextStageIndex,
          status: completed ? 'completed' : 'active',
          updated_at: new Date(),
        })
        .where(eq(schema.sessions.id, sessionId))
    }
  })

  // 审计是旁路：事务外写，失败不抛
  await logAgentCalls(agent, result.calls, result.result, { sessionId })

  return {
    ok: true,
    reply,
    followUp: typeof data.followUp === 'string' ? data.followUp : '',
    anchor: typeof data.anchor === 'string' ? data.anchor : '',
    stageChanged: advanced,
    completed,
  }
}
