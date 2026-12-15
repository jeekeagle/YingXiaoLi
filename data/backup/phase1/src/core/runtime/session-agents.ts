// ---------------------------------------------------------------------------
// 会话级智能体版本锁定
//
// 问题：教师在会话进行到第 2 轮时改了一位角色智能体的提示词并派生出新版本，
// 如果运行时每次都取「当前 active 版本」，同一个学生会在同一局里遇到两个版本的人格——
// 第 1 轮和第 3 轮说话的不是同一个「竞品总监」。学生会觉得前后矛盾，评委也会。
//
// 做法：会话创建时把这次要用到的智能体 key 对应的版本号记进 sessions.agent_versions，
// 此后整个会话只认这张表；表里没有的 key（历史会话）按 active 加载一次并回写补钉，
// 保证「一旦开始，人格不再漂移」。
// ---------------------------------------------------------------------------

import { desc, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import type { ResolvedAgent, Stage } from '../types'
import { loadAgent } from './agent-repository'

export type AgentVersionMap = Record<string, number>

/** 一个模式会用到的全部智能体 key：阶段声明的 + 阶段所启用角色背后的 */
export function agentsOfMode(stages: Stage[] | null | undefined): string[] {
  const keys = new Set<string>()
  for (const stage of (stages ?? []).filter((item) => item.enabled !== false)) {
    for (const key of stage.agents ?? []) if (key) keys.add(key)
  }
  return [...keys].sort()
}

export function mergeVersions(current: AgentVersionMap | null | undefined, next: AgentVersionMap): AgentVersionMap {
  return { ...(current ?? {}), ...next }
}

/** 查一批智能体当前的 active 版本；库里没有的 key 直接忽略（会话照样能开） */
export async function resolveActiveVersions(keys: string[]): Promise<AgentVersionMap> {
  if (!keys.length) return {}
  const db = await getDb()
  const rows = await db
    .select({ key: schema.agents.key, version: schema.agents.version })
    .from(schema.agents)
    .where(eq(schema.agents.status, 'active'))
    .orderBy(desc(schema.agents.version))
  const map: AgentVersionMap = {}
  const wanted = new Set(keys)
  for (const row of rows) {
    if (!wanted.has(row.key)) continue
    // 已按 version 降序，第一条就是最高的 active 版本
    if (map[row.key] === undefined) map[row.key] = row.version
  }
  return map
}

/** 角色背后指向的智能体 key（角色本身不带版本，它指到智能体） */
export async function roleAgentKeys(roleKeys: string[]): Promise<string[]> {
  if (!roleKeys.length) return []
  const db = await getDb()
  const rows = await db.select().from(schema.roles).where(eq(schema.roles.status, 'active'))
  const wanted = new Set(roleKeys)
  return [...new Set(
    rows
      .filter((row) => wanted.has(row.key) && Boolean(row.agent_key))
      .map((row) => row.agent_key as string),
  )]
}

/** 会话创建时调用：算出该钉住的版本表 */
export async function pinVersionsForMode(stages: Stage[], roleKeys: string[]): Promise<AgentVersionMap> {
  const keys = agentsOfMode(stages)
  const roleAgents = await roleAgentKeys(roleKeys)
  return resolveActiveVersions([...new Set([...keys, ...roleAgents])])
}

/**
 * 造一个「按会话版本表加载智能体」的函数，可以直接塞进各处 deps.loadAgent。
 * 版本表里没有的 key 会按 active 加载一次并回写补钉——只影响这一次调用之后的读取。
 */
export function createSessionAgentLoader(
  sessionId: string,
  versions: AgentVersionMap | null | undefined,
): (key: string) => Promise<ResolvedAgent> {
  let table: AgentVersionMap = { ...(versions ?? {}) }
  let writing: Promise<void> | null = null

  return async (key: string): Promise<ResolvedAgent> => {
    const pinned = table[key]
    if (pinned !== undefined) return loadAgent(key, pinned)

    const agent = await loadAgent(key)
    table = { ...table, [key]: agent.version }
    // 补钉只在缺 key 时发生，合并写入避免并发相互覆盖
    if (!writing) {
      writing = (async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
        const snapshot = table
        writing = null
        const db = await getDb()
        const [row] = await db.select({ current: schema.sessions.agent_versions }).from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
        if (!row) return
        const existing = (row.current ?? {}) as AgentVersionMap
        const changed = Object.entries(snapshot).some(([k, v]) => existing[k] !== v)
        if (!changed) return
        await db
          .update(schema.sessions)
          .set({ agent_versions: mergeVersions(existing, snapshot), updated_at: new Date() })
          .where(eq(schema.sessions.id, sessionId))
      })().catch(() => {
        writing = null
      })
    }
    return agent
  }
}

/** 给界面用：把版本表读成人能看的列表 */
export function describeVersions(map: AgentVersionMap | null | undefined): { key: string; version: number }[] {
  return Object.entries(map ?? {})
    .map(([key, version]) => ({ key, version }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

/**
 * 同上，但补上智能体名字（取该 key 任意一版的 name；名字不随版本变）。
 * 查库失败时退回显示 key，页面不该因为这段展示而打不开。
 */
export async function describeSessionAgents(
  map: AgentVersionMap | null | undefined,
): Promise<{ key: string; name: string; version: number }[]> {
  const rows = describeVersions(map)
  if (!rows.length) return []
  const names = new Map<string, string>()
  try {
    const db = await getDb()
    const records = await db
      .select({ key: schema.agents.key, name: schema.agents.name })
      .from(schema.agents)
      .orderBy(desc(schema.agents.version))
    for (const record of records) if (!names.has(record.key)) names.set(record.key, record.name)
  } catch {
    // 名称只是展示用，失败就用 key
  }
  return rows.map((row) => ({ ...row, name: names.get(row.key) ?? row.key }))
}
