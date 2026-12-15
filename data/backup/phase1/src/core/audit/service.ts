// ---------------------------------------------------------------------------
// 调用审计
//
// 平台的质量指标不是「生成得像不像」，而是这些能算出来的数：
//   · 契约失败率 —— 智能体有没有守格式（守不住 = 页面会崩，学生看到乱码）
//   · failover 次数 —— 主端点是不是在偷偷挂，靠备端点撑着
//   · 平均耗时 —— 学生等多久
//   · 降级比例 —— 有多少内容是兜底产物而不是真模型的产出
//
// 写入侧：记录失败绝不影响主流程（日志丢一条是小事，学生那条回答发不出去是大事）。
// 读取侧：只在管理端用，按智能体与端点聚合。
// ---------------------------------------------------------------------------

import { desc, eq, gte } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import type { CallMeta, ResolvedAgent } from '../types'

export interface AuditRow {
  sessionId?: string | null
  agentKey: string | null
  agentVersion: number | null
  capability?: string
  endpointName: string | null
  endpointAttempts: number
  contractResult: string | null
  durationMs: number
  ok: boolean
  error?: string | null
}

/** 把一次 runAgent 的多轮调用记下来；失败静默，不阻断教学流程 */
export async function logAgentCalls(
  agent: Pick<ResolvedAgent, 'key' | 'version'>,
  calls: CallMeta[],
  contractResult: string,
  options: { sessionId?: string | null; error?: string | null } = {},
): Promise<void> {
  if (!calls.length) return
  try {
    const db = await getDb()
    await db.insert(schema.invocationLogs).values(
      calls.map((call) => ({
        id: newId(),
        session_id: options.sessionId ?? null,
        agent_key: agent.key,
        agent_version: agent.version,
        capability: 'llm',
        endpoint_name: call.endpointName,
        endpoint_attempts: call.endpointAttempts,
        contract_result: contractResult,
        duration_ms: call.durationMs,
        ok: !options.error,
        error: options.error ?? null,
      })),
    )
  } catch {
    // 审计是旁路：写不进去只影响统计，不影响这次回答
  }
}

export interface AuditSummary {
  total: number
  failed: number
  failovers: number
  degraded: number
  retried: number
  avgDuration: number
  /** 契约失败率：非 ok/skipped 的比例 */
  contractFailRate: number
  byAgent: { key: string; name: string; calls: number; failovers: number; degraded: number; avgDuration: number }[]
  byEndpoint: { name: string; calls: number; failovers: number; avgDuration: number }[]
  recent: {
    id: string
    agentKey: string
    agentName: string
    endpointName: string
    attempts: number
    contractResult: string
    durationMs: number
    ok: boolean
    createdAt: Date
  }[]
}

const RECENT_LIMIT = 120

export async function loadAuditSummary(days = 7): Promise<AuditSummary> {
  const db = await getDb()
  const since = new Date(Date.now() - days * 86400_000)

  const [rows, recentRows, agentRows] = await Promise.all([
    db
      .select({
        agentKey: schema.invocationLogs.agent_key,
        endpointName: schema.invocationLogs.endpoint_name,
        attempts: schema.invocationLogs.endpoint_attempts,
        contractResult: schema.invocationLogs.contract_result,
        durationMs: schema.invocationLogs.duration_ms,
        ok: schema.invocationLogs.ok,
      })
      .from(schema.invocationLogs)
      .where(gte(schema.invocationLogs.created_at, since)),
    db
      .select()
      .from(schema.invocationLogs)
      .orderBy(desc(schema.invocationLogs.created_at))
      .limit(RECENT_LIMIT),
    db.select({ key: schema.agents.key, name: schema.agents.name, version: schema.agents.version }).from(schema.agents).orderBy(desc(schema.agents.version)),
  ])

  const names = new Map<string, string>()
  for (const row of agentRows) if (!names.has(row.key)) names.set(row.key, row.name)

  const agentAgg = new Map<string, { calls: number; failovers: number; degraded: number; total: number }>()
  const endpointAgg = new Map<string, { calls: number; failovers: number; total: number }>()
  let failed = 0
  let failovers = 0
  let degraded = 0
  let retried = 0
  let durationSum = 0

  for (const row of rows) {
    const duration = row.durationMs ?? 0
    durationSum += duration
    if (!row.ok) failed++
    if ((row.attempts ?? 1) > 1) failovers++
    if (row.contractResult === 'degraded') degraded++
    if (row.contractResult === 'retried') retried++

    const agentKey = row.agentKey ?? '(未标注)'
    const agent = agentAgg.get(agentKey) ?? { calls: 0, failovers: 0, degraded: 0, total: 0 }
    agent.calls++
    agent.total += duration
    if ((row.attempts ?? 1) > 1) agent.failovers++
    if (row.contractResult === 'degraded') agent.degraded++
    agentAgg.set(agentKey, agent)

    const endpointName = row.endpointName ?? '(未标注)'
    const endpoint = endpointAgg.get(endpointName) ?? { calls: 0, failovers: 0, total: 0 }
    endpoint.calls++
    endpoint.total += duration
    if ((row.attempts ?? 1) > 1) endpoint.failovers++
    endpointAgg.set(endpointName, endpoint)
  }

  const contractChecked = rows.filter((row) => row.contractResult && row.contractResult !== 'skipped').length
  const contractBad = rows.filter(
    (row) => row.contractResult && row.contractResult !== 'skipped' && row.contractResult !== 'ok',
  ).length

  return {
    total: rows.length,
    failed,
    failovers,
    degraded,
    retried,
    avgDuration: rows.length ? Math.round(durationSum / rows.length) : 0,
    contractFailRate: contractChecked ? contractBad / contractChecked : 0,
    byAgent: [...agentAgg.entries()]
      .map(([key, value]) => ({
        key,
        name: names.get(key) ?? key,
        calls: value.calls,
        failovers: value.failovers,
        degraded: value.degraded,
        avgDuration: value.calls ? Math.round(value.total / value.calls) : 0,
      }))
      .sort((a, b) => b.calls - a.calls),
    byEndpoint: [...endpointAgg.entries()]
      .map(([name, value]) => ({
        name,
        calls: value.calls,
        failovers: value.failovers,
        avgDuration: value.calls ? Math.round(value.total / value.calls) : 0,
      }))
      .sort((a, b) => b.calls - a.calls),
    recent: recentRows.map((row) => ({
      id: row.id,
      agentKey: row.agent_key ?? '—',
      agentName: names.get(row.agent_key ?? '') ?? (row.agent_key ?? '—'),
      endpointName: row.endpoint_name ?? '—',
      attempts: row.endpoint_attempts,
      contractResult: row.contract_result ?? '—',
      durationMs: row.duration_ms ?? 0,
      ok: row.ok,
      createdAt: row.created_at,
    })),
  }
}

/** 会话里的一次调用到底用了哪个版本——排查「同一局人格不一致」时的第一手证据 */
export async function loadSessionInvocations(sessionId: string, limit = 40) {
  const db = await getDb()
  const rows = await db
    .select({
      agentKey: schema.invocationLogs.agent_key,
      agentVersion: schema.invocationLogs.agent_version,
      endpointName: schema.invocationLogs.endpoint_name,
      contractResult: schema.invocationLogs.contract_result,
      durationMs: schema.invocationLogs.duration_ms,
      createdAt: schema.invocationLogs.created_at,
    })
    .from(schema.invocationLogs)
    .where(eq(schema.invocationLogs.session_id, sessionId))
    .orderBy(desc(schema.invocationLogs.created_at))
    .limit(limit)
  return rows
}
