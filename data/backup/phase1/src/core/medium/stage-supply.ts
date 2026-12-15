// ---------------------------------------------------------------------------
// 阶段介质供给：让 stage.media 真的在课堂里发生
//
// 缺口：模式里每个阶段都声明了 media（如 brief 阶段声明 lesson_brief），
// 但运行时从来没有读过它——loadSessionBundle 只装载人群与角色，submitRound
// 只跑结算与发声。messages 表有一列 media_ids 也从未被写过。
// 结果是「多介质供给」这件事在实验里根本没有发生：介质只能在工坊里手工生成，
// 生成完和这堂课、和这一轮的结算事实没有任何关系。
//
// 这个模块补的就是那条缺失的链路：
//   阶段声明的介质 → 找到定义与生成器 → 用「本堂课的事实」作资料 → 生成 → 挂到会话上
//
// 四条设计约束：
//
// 1. 资料是「本堂课的事实」，不是理论或案例条目。
//    工坊的输入是 theories / cases 表里的一行；这里的输入是这一局的场景、
//    上一轮的方案与结算结果。同样是生成介质，前者讲知识，后者讲你自己。
//    介质因此与结算绑定，学生看到的每一份材料都能对回他做过的决定。
//
// 2. 只生成一次，按会话缓存。
//    阶段介质在学生进入该阶段时登记一次，落在 medium_instances 并把 id 记进
//    sessions.media_map（JSON）。之后每次打开页面都读缓存，不重复调模型——
//    否则刷新一次页面就重新生成一次，学生会看到两份不同的简报。
//
// 3. 失败不阻塞上课，也不挡着阶段交接。
//    介质是增强，不是前置条件。生成失败（端点不可用、契约不过、HTML 门禁不过）
//    都只把那一行标成 failed 并记下原因，阶段照常进入。
//
// 4. 供给是后台的：登记立刻返回，生成在后面跑。
//    这是第 3 条的必然推论。一份 14000 token 的图解实测要 200 秒以上，
//    而阶段交接是学生点一下按钮就要看到下一页的事。同步 await 会让
//    「进入下一阶段」变成「盯着转圈等三分钟」——教学流程被介质绑架了。
//    所以这里登记一行 status = generating 就返回，界面上显示「正在生成」，
//    生成完学生刷新（或下一次进页面）就能看到。
// ---------------------------------------------------------------------------

import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { loadAgent } from '../runtime/agent-repository'
import { loadCapabilityConfig } from '../runtime/model-capability'
import { invokeLlm } from '../runtime/model-router'
import { runAgent } from '../runtime/agent-runner'
import { generateHtmlMedium } from './html'
import { generateBrief } from './brief'
import { findPreppedMedium } from './lesson-prep'
import { DEFAULT_TOPIC_ID } from './service'
import { buildSessionBrief } from './session-brief'
import { logAgentCalls } from '../audit/service'
import type { ChatMessage, InvokeResult, ResolvedAgent, Stage } from '../types'

// 资料包函数搬去了 ./session-brief（备课包也要用它，留在本文件会形成循环依赖）。
// 这里重新导出，session-service 等既有调用方不用改。
export { buildSessionBrief }

/** 会话级介质缓存：`阶段key:介质key` → medium_instances.id */
export type SessionMediaMap = Record<string, string>

export interface StageMediumView {
  id: string
  stageKey: string
  mediumKey: string
  mediumName: string
  title: string
  container: 'html' | 'json' | 'audio'
  /** generating / generated / failed —— 界面上三种状态要长得不一样 */
  status: string
  /** 失败原因；只有 failed 有 */
  error?: string
  /** html 容器：可直接放进 iframe 的单文件 */
  html?: string
  /** json 容器：按契约返回的结构化产物 */
  json?: unknown
  generatedAt: string
  /** 生成溯源，界面上要能看见「这份材料是怎么来的」 */
  agentKey?: string
  styleKey?: string
}

export interface SupplyResult {
  media: StageMediumView[]
  /** 登记时就发现的问题（介质定义不存在、没配生成器）；非空表示这份材料不会有 */
  warnings: string[]
}

function emptyResult(warnings: string[] = []): SupplyResult {
  return { media: [], warnings }
}

/** 按容器分派到对应管线；返回可直接存进 medium_instances.content 的产物 */
async function generateByContainer(input: {
  container: 'html' | 'json' | 'audio'
  mediumKey: string
  agent: ResolvedAgent
  payload: Record<string, unknown>
  styleSpec: string
  contract: { intent: string; requirements: string[] } | null
  invoke: (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) => Promise<InvokeResult>
}): Promise<{ content: unknown; title: string; calls: Parameters<typeof logAgentCalls>[1]; contractResult: 'ok' | 'retried' | 'degraded' | 'skipped' }> {
  const { container, agent, payload, styleSpec, contract, invoke } = input

  if (container === 'html') {
    const result = await generateHtmlMedium(agent, { source: payload, style: styleSpec, contract }, invoke)
    const title = typeof payload.阶段 === 'string' ? `${payload.阶段} · ${input.mediumKey}` : input.mediumKey
    return { content: { html: result.html }, title, calls: result.calls, contractResult: result.retries === 0 ? 'ok' : 'retried' }
  }

  if (input.mediumKey === 'lesson_brief') {
    const { brief, calls, contractResult } = await generateBrief(agent, payload, styleSpec, invoke)
    return { content: brief, title: brief.title, calls, contractResult }
  }

  const { data, calls } = await runAgent<Record<string, unknown>>(
    agent,
    { source: JSON.stringify(payload, null, 2), style: styleSpec, params: '{}' },
    invoke,
  )
  const title = typeof data?.title === 'string' && data.title.trim() ? data.title.trim() : input.mediumKey
  return { content: data, title, calls, contractResult: 'ok' }
}

/**
 * 登记一个阶段声明的介质，并立刻返回。
 *
 * 每个介质先落一行 status = generating 并记进 media_map，生成在后台跑。
 * 幂等：media_map 里已有这一项就跳过——学生重复进同一阶段、页面刷新、
 * 两个请求同时到达，都不会各生成一份。
 *
 * `force` 是教师点「重新生成」用的：把已有的那一行重置成 generating 再跑一遍。
 *
 * `prepScope` 是备课包的归属（一次主题课）。给了就先去查这次课
 * 有没有备好的成品，有则直接把 media_map 指向它、不调模型——这就是「备课优先」。
 * 查不到（没备、或备失败了）才现场生成，课堂不断档。
 *
 * 为什么让 media_map 指向备课成品，而不是在读取侧特殊处理：
 * media_map 是「这一局每个阶段给什么材料」的唯一真相。学生端、复盘页、导出
 * 都从它读，读取侧不需要知道这份材料是备出来的还是现场生成的。
 */
export async function startStageSupply(input: {
  sessionId: string
  stage: Stage
  tenantId?: string | null
  brief: Record<string, unknown>
  /** 强制重新生成（界面上点「重新生成」） */
  force?: boolean
  /**
   * 备课包归属：这一局上的是哪一次主题课。
   * 不传则退回会话自己的 topic_id——两者应当一致，传它是为了让调用方不必先查会话。
   */
  prepScope?: { topicId: string } | null
}): Promise<SupplyResult> {
  const keys = (input.stage.media ?? []).filter(Boolean)
  if (!keys.length) return emptyResult()

  const db = await getDb()
  const [session] = await db
    .select({ mediaMap: schema.sessions.media_map, topicId: schema.sessions.topic_id })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, input.sessionId))
    .limit(1)
  if (!session) return emptyResult(['会话不存在'])

  const cached = (session.mediaMap ?? {}) as SessionMediaMap
  const warnings: string[] = []
  const media: StageMediumView[] = []
  const nextMap: SessionMediaMap = { ...cached }
  /** 登记完才真正要生成的任务；登记失败的不进这里 */
  const jobs: { id: string; mediumKey: string; cacheKey: string }[] = []

  // 产物挂到哪次课：备课归属优先，其次会话自己记的那次课。
  // 两者都空（学生从模式列表直接进来、也没经过任何课次）才落到平台占位主题，
  // 因为 medium_instances.topic_id 是非空列。
  const topicId = input.prepScope?.topicId ?? session.topicId ?? DEFAULT_TOPIC_ID

  const defs = await db.select().from(schema.mediumDefs)
  const defOf = new Map(defs.map((def) => [def.key, def]))

  for (const mediumKey of keys) {
    const cacheKey = `${input.stage.key}:${mediumKey}`
    const existingId = cached[cacheKey]

    if (existingId) {
      const [row] = await db
        .select()
        .from(schema.mediumInstances)
        .where(eq(schema.mediumInstances.id, existingId))
        .limit(1)
      // 缓存指向的行还在，且不是失败态：直接沿用，不重新生成
      if (row && row.status !== 'failed' && !input.force) {
        media.push(toView(row, input.stage.key, defOf.get(row.medium_key)))
        continue
      }
      if (row && input.force) {
        // 同一行重置成 generating：换内容不换 id，media_map 不用改
        await db
          .update(schema.mediumInstances)
          .set({ status: 'generating', error: null, content: null, updated_at: new Date() })
          .where(eq(schema.mediumInstances.id, row.id))
        media.push(toView({ ...row, status: 'generating', error: null, content: null }, input.stage.key, defOf.get(row.medium_key)))
        jobs.push({ id: row.id, mediumKey, cacheKey })
        continue
      }
      // 行不见了（被清理或换了库）：当作没缓存过，往下重新登记
    }

    const definition = defOf.get(mediumKey)
    if (!definition || definition.status !== 'active') {
      warnings.push(`阶段「${input.stage.title}」声明的介质 ${mediumKey} 不存在，已跳过。`)
      continue
    }
    if (!definition.generator_agent_key) {
      warnings.push(`介质「${definition.name}」没有配置生成器智能体，已跳过。`)
      continue
    }

    // ── 备课优先：这次主题课备过这份材料吗 ──
    //
    // 只在还没有缓存时查：已经有缓存说明这一局给过材料了，
    // 此刻教师改了备课包也不该换掉学生正在看的那一份。
    if (input.prepScope && !input.force) {
      const prepped = await findPreppedMedium({
        topicId: input.prepScope.topicId,
        stageKey: input.stage.key,
        mediumKey,
      }).catch(() => null)
      if (prepped) {
        const [row] = await db
          .select()
          .from(schema.mediumInstances)
          .where(eq(schema.mediumInstances.id, prepped.instanceId))
          .limit(1)
        if (row) {
          nextMap[cacheKey] = row.id
          media.push(toView(row, input.stage.key, definition))
          continue
        }
      }
      // 查不到就往下走现场生成：没备课的课照常能上
    }

    const id = newId()
    const row: typeof schema.mediumInstances.$inferInsert = {
      id,
      topic_id: topicId,
      medium_key: mediumKey,
      title: `${input.stage.title} · ${definition.name}`,
      // tenant_id 非空且默认平台内置：没有学校归属时省略这一列，让它落默认占位值。
      // 写 null 会被 Postgres 拒绝（NOT NULL），而这类介质本来就不属于任何学校。
      generator_agent_key: definition.generator_agent_key,
      style_key: definition.default_style_key ?? 'seminar',
      // params 记下它是为哪一局、哪一阶段生成的：介质从此可以追溯到课堂
      params: { sessionId: input.sessionId, stageKey: input.stage.key },
      status: 'generating',
    }
    if (input.tenantId) row.tenant_id = input.tenantId
    await db.insert(schema.mediumInstances).values(row)

    nextMap[cacheKey] = id
    media.push({
      id,
      stageKey: input.stage.key,
      mediumKey,
      mediumName: definition.name,
      title: row.title,
      container: definition.container as 'html' | 'json' | 'audio',
      status: 'generating',
      generatedAt: new Date().toISOString(),
      agentKey: definition.generator_agent_key,
      styleKey: row.style_key ?? undefined,
    })
    jobs.push({ id, mediumKey, cacheKey })
  }

  const changed =
    Object.keys(nextMap).length !== Object.keys(cached).length ||
    Object.entries(nextMap).some(([key, value]) => cached[key] !== value)
  if (changed) {
    await db
      .update(schema.sessions)
      .set({ media_map: nextMap, updated_at: new Date() })
      .where(eq(schema.sessions.id, input.sessionId))
  }

  // 后台生成：不 await。失败只把那一行标成 failed，不影响已经返回的阶段交接。
  for (const job of jobs) {
    void generateInto({
      instanceId: job.id,
      sessionId: input.sessionId,
      mediumKey: job.mediumKey,
      stageKey: input.stage.key,
      tenantId: input.tenantId ?? null,
      brief: input.brief,
    }).catch(() => undefined)
  }

  return { media, warnings }
}

/**
 * 真正调模型生成一份介质，写进已经登记好的那一行。
 *
 * 任何一步失败都落到 status = failed + error：界面上能看到「这份材料没供上、为什么」，
 * 教师可以据此决定是重新生成还是就这样上课。静默失败是这里最不该出现的事。
 */
async function generateInto(input: {
  instanceId: string
  sessionId: string
  mediumKey: string
  stageKey: string
  tenantId: string | null
  brief: Record<string, unknown>
}): Promise<void> {
  const db = await getDb()
  try {
    const [definition] = await db
      .select()
      .from(schema.mediumDefs)
      .where(and(eq(schema.mediumDefs.key, input.mediumKey), eq(schema.mediumDefs.status, 'active')))
      .limit(1)
    if (!definition) throw new Error(`介质 ${input.mediumKey} 不存在`)

    const agent = await loadAgent(definition.generator_agent_key!, undefined, input.tenantId ?? undefined)
    const styleKey = definition.default_style_key ?? 'seminar'
    const [style] = await db
      .select({ designSpec: schema.styles.design_spec, name: schema.styles.name })
      .from(schema.styles)
      .where(and(eq(schema.styles.key, styleKey), eq(schema.styles.status, 'active')))
      .limit(1)

    const llmConfig = await loadCapabilityConfig('llm')
    // 超时按输出长度给：一份 14000 token 的图解实测要 200 秒以上，
    // 一刀切的 90 秒必然把它砍在最后一章，表现为「缺 </html>」或直接 timeout。
    // 系数 30 秒/千 token 与工坊一致（src/core/medium/service.ts 的实测反推）。
    const timeoutFor = (maxTokens: number) =>
      Math.min(600_000, Math.max(90_000, Math.round(maxTokens * 30)))
    const invoke = (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) =>
      invokeLlm(messages, {
        config: llmConfig,
        temperature: params.temperature,
        maxTokens: params.maxTokens ?? 2048,
        timeoutMs: timeoutFor(params.maxTokens ?? 2048),
      })

    const { content, title, calls, contractResult } = await generateByContainer({
      container: definition.container as 'html' | 'json' | 'audio',
      mediumKey: input.mediumKey,
      agent,
      payload: input.brief,
      styleSpec: style?.designSpec ?? style?.name ?? '清晰、克制、适合投影',
      contract: (definition.html_contract ?? null) as { intent: string; requirements: string[] } | null,
      invoke,
    })

    await db
      .update(schema.mediumInstances)
      .set({
        title,
        content,
        generator_agent_key: agent.key,
        generator_agent_version: agent.version,
        style_key: styleKey,
        status: 'generated',
        error: null,
        updated_at: new Date(),
      })
      .where(eq(schema.mediumInstances.id, input.instanceId))

    await logAgentCalls(agent, calls, contractResult, { sessionId: input.sessionId })
  } catch (error) {
    const message = error instanceof Error ? error.message : '生成失败'
    await db
      .update(schema.mediumInstances)
      .set({ status: 'failed', error: message, updated_at: new Date() })
      .where(eq(schema.mediumInstances.id, input.instanceId))
      .catch(() => undefined)
  }
}

/**
 * 等一个阶段登记过的介质全部生成完（脚本与测试用；页面不会调它）。
 *
 * 页面靠轮询/刷新读状态；这条同步路径是给冒烟脚本用的——脚本要断言
 * 「介质真的生成了」，不能看一眼 generating 就往下走。
 */
export async function waitStageMedia(
  sessionId: string,
  /** 只等某一个阶段；不传则等整个会话的全部阶段介质 */
  stageKey?: string,
  options: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<StageMediumView[]> {
  const deadline = Date.now() + (options.timeoutMs ?? 600_000)
  const interval = options.intervalMs ?? 1500
  while (Date.now() < deadline) {
    const media = await loadSessionMedia(sessionId, stageKey)
    if (media.length && media.every((item) => item.status !== 'generating')) return media
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  return loadSessionMedia(sessionId, stageKey)
}

/** 读一个会话已供给的阶段介质，供页面渲染；generating 与 failed 也一并返回 */
export async function loadSessionMedia(
  sessionId: string,
  stageKey?: string,
): Promise<StageMediumView[]> {
  const db = await getDb()
  const [session] = await db
    .select({ mediaMap: schema.sessions.media_map })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId))
    .limit(1)
  if (!session) return []

  const map = (session.mediaMap ?? {}) as SessionMediaMap
  const entries = Object.entries(map).filter(([key]) => !stageKey || key.startsWith(`${stageKey}:`))
  if (!entries.length) return []

  // 容器与中文名来自介质定义：登记时还没生成，content 是空的，
  // 靠 content 猜容器会把一份正在生成的 HTML 图解显示成 JSON。
  const defs = await db.select().from(schema.mediumDefs)
  const defOf = new Map(defs.map((def) => [def.key, def]))

  const rows = await Promise.all(
    entries.map(async ([cacheKey, id]) => {
      const [row] = await db
        .select()
        .from(schema.mediumInstances)
        .where(eq(schema.mediumInstances.id, id))
        .limit(1)
      if (!row) return null
      return toView(row, cacheKey.split(':')[0], defOf.get(row.medium_key))
    }),
  )
  return rows.filter((row): row is StageMediumView => row !== null)
}

function toView(
  row: typeof schema.mediumInstances.$inferSelect,
  stageKey: string,
  definition?: typeof schema.mediumDefs.$inferSelect,
): StageMediumView {
  const content = (row.content ?? {}) as { html?: string }
  const container = (definition?.container ?? ('html' in content ? 'html' : 'json')) as 'html' | 'json' | 'audio'
  return {
    id: row.id,
    stageKey,
    mediumKey: row.medium_key,
    mediumName: definition?.name ?? row.medium_key,
    title: row.title,
    container,
    status: row.status,
    error: row.error ?? undefined,
    html: typeof content.html === 'string' ? content.html : undefined,
    json: row.content,
    generatedAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    agentKey: row.generator_agent_key ?? undefined,
    styleKey: row.style_key ?? undefined,
  }
}
