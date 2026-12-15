// ---------------------------------------------------------------------------
// 介质生成服务：工坊页面与批量脚本共用同一条路
//
// 为什么把生成逻辑从 workshop/actions.ts 抽到这里：
// 「一键预生成一批演示介质」是脚本要干的事，脚本不能调 Server Action。
// 如果两处各写一遍，迟早出现「页面上能生成、脚本里生成的东西不一样」的分裂。
// ---------------------------------------------------------------------------

import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { loadAgent } from '../runtime/agent-repository'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { generateBrief, briefContract } from './brief'
import { generateHtmlMedium } from './html'
import { logAgentCalls } from '../audit/service'
import type { ChatMessage } from '../types'
import type { z } from 'zod'

export const DEFAULT_TOPIC_ID = '00000000-0000-4000-8000-000000000001'

export interface GenerateMediumInput {
  /** `theory:<uuid>` 或 `case:<uuid>` */
  source: string
  mediumKey: string
  styleKey: string
  agentKey: string
  agentVersion: number
}

export interface GenerateMediumOutput {
  id: string
  mediumKey: string
  mediumName: string
  title: string
  container: 'html' | 'json' | 'audio'
  html?: string
  brief?: z.infer<typeof briefContract>
  json?: unknown
  retries?: number
  /** 模型调用信息，供批量脚本汇报耗时与端点 */
  calls: { endpointName: string; endpointAttempts: number; durationMs: number }[]
}

export class MediumError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MediumError'
  }
}

/** 把理论或案例行整理成给生成器看的资料包 */
export function buildSourcePayload(source: Record<string, unknown>): Record<string, unknown> {
  if ('framework' in source) {
    return {
      kind: '营销理论',
      name: source.name,
      domain: source.domain,
      coreQuestion: source.core_question,
      framework: source.framework,
      concepts: source.key_concepts,
      pitfalls: source.pitfalls,
      applicable: source.applicable,
    }
  }
  return {
    kind: '商业案例',
    name: source.name,
    company: source.company,
    industry: source.industry,
    level: source.level,
    situation: source.situation,
    decisionPoints: source.decision_points,
    outcome: source.outcome,
    theoryRefs: source.theory_refs,
  }
}

export async function generateMedium(input: GenerateMediumInput): Promise<GenerateMediumOutput> {
  const [kind, sourceId] = input.source.split(':')
  if (kind !== 'theory' && kind !== 'case') throw new MediumError('教学资料标识不合法')
  if (!/^[0-9a-f-]{36}$/i.test(sourceId)) throw new MediumError('教学资料标识不合法')

  const db = await getDb()
  const table = kind === 'theory' ? schema.theories : schema.cases
  const [[source], [style], [definition], [topic], agent] = await Promise.all([
    db.select().from(table).where(and(eq(table.id, sourceId), eq(table.status, 'active'))).limit(1),
    db.select().from(schema.styles).where(and(eq(schema.styles.key, input.styleKey), eq(schema.styles.status, 'active'))).limit(1),
    db.select().from(schema.mediumDefs).where(and(eq(schema.mediumDefs.key, input.mediumKey), eq(schema.mediumDefs.status, 'active'))).limit(1),
    db.select({ id: schema.topics.id }).from(schema.topics).where(eq(schema.topics.id, DEFAULT_TOPIC_ID)).limit(1),
    loadAgent(input.agentKey, input.agentVersion),
  ])
  if (!source || !style || !definition || !topic || agent.kind !== 'generator') {
    throw new MediumError('指定的备课资产不可用，请刷新后重选。')
  }

  const payload = buildSourcePayload(source as unknown as Record<string, unknown>)
  const styleSpec = style.design_spec ?? style.name
  const llmConfig = await loadCapabilityConfig('llm')
  // 超时按输出长度给：一份 12000 token 的教学页，20 秒的默认超时必然砍断，
  // 而被砍断的 HTML 过不了门禁（缺 </html>），用户只会看到一句「未通过门禁」。
  //
  // 上限为什么是 600 秒而不是 240 秒：批量预生成实测，12000–16000 token 的
  // 教学页、案例库、展示页单份要 200–310 秒才收尾，240 秒的上限把它们全部
  // 砍在最后一章（表现为「缺 </html>」或直接 timeout）。
  // 系数取 30 秒/千 token 是从实测反推的：32KB 产物 ≈ 252 秒。
  const timeoutFor = (maxTokens: number) =>
    Math.min(600_000, Math.max(60_000, Math.round(maxTokens * 30)))
  const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
    invokeLlm(messages, {
      config: llmConfig,
      temperature: params.temperature,
      maxTokens: params.maxTokens ?? 2048,
      timeoutMs: timeoutFor(params.maxTokens ?? 2048),
    })

  const id = newId()
  const container = definition.container as 'html' | 'json' | 'audio'
  const contract = (definition.html_contract ?? null) as { intent: string; requirements: string[] } | null
  const sourceRef = { sourceId, kind }

  // ── HTML：过门禁才保存 ──
  if (container === 'html') {
    const result = await generateHtmlMedium(agent, { source: payload, style: styleSpec, contract }, invoke)
    const title = `${source.name} · ${definition.name}`
    await db.insert(schema.mediumInstances).values({
      id,
      topic_id: topic.id,
      medium_key: definition.key,
      title,
      content: { html: result.html },
      generator_agent_key: agent.key,
      generator_agent_version: agent.version,
      style_key: style.key,
      params: sourceRef,
      status: 'generated',
    })
    await logAgentCalls(agent, result.calls, result.retries === 0 ? 'ok' : 'retried')
    return { id, mediumKey: definition.key, mediumName: definition.name, title, container, html: result.html, retries: result.retries, calls: result.calls }
  }

  // ── 教学简报：走自己的契约 ──
  if (definition.key === 'lesson_brief') {
    const { brief, calls, contractResult } = await generateBrief(agent, payload, styleSpec, invoke)
    await db.insert(schema.mediumInstances).values({
      id,
      topic_id: topic.id,
      medium_key: definition.key,
      title: brief.title,
      content: brief,
      generator_agent_key: agent.key,
      generator_agent_version: agent.version,
      style_key: style.key,
      params: sourceRef,
      status: 'generated',
    })
    await logAgentCalls(agent, calls, contractResult)
    return { id, mediumKey: definition.key, mediumName: definition.name, title: brief.title, container, brief, calls }
  }

  // ── 其他 JSON 容器：字段由智能体自己的契约决定 ──
  const { data, calls } = await runAgent<Record<string, unknown>>(
    agent,
    { source: JSON.stringify(payload, null, 2), style: styleSpec, params: '{}' },
    invoke,
  )
  const title =
    typeof data?.title === 'string' && data.title.trim() ? data.title.trim() : `${source.name} · ${definition.name}`
  await db.insert(schema.mediumInstances).values({
    id,
    topic_id: topic.id,
    medium_key: definition.key,
    title,
    content: data,
    generator_agent_key: agent.key,
    generator_agent_version: agent.version,
    style_key: style.key,
    params: sourceRef,
    status: 'generated',
  })
  await logAgentCalls(agent, calls, 'ok')
  return { id, mediumKey: definition.key, mediumName: definition.name, title, container, json: data, calls }
}
