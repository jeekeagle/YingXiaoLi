// ---------------------------------------------------------------------------
// 装配器的资产目录
//
// 编排界面要能「从下拉里挑」而不是靠背 key：先把库里在用的资产读成一份目录。
// 目录只读，不含编辑逻辑——编辑在各自的资产页。
// ---------------------------------------------------------------------------

import { desc, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import type { AssemblerCatalog } from './assembler'

export async function loadAssemblerCatalog(): Promise<AssemblerCatalog> {
  const db = await getDb()
  // 同一 key 多版本，只取最高版本的展示信息
  const agentRows = await db
    .select({ key: schema.agents.key, name: schema.agents.name, kind: schema.agents.kind })
    .from(schema.agents)
    .where(eq(schema.agents.status, 'active'))
    .orderBy(desc(schema.agents.version))
  const agents = new Map<string, { key: string; name: string; kind: string }>()
  for (const row of agentRows) if (!agents.has(row.key)) agents.set(row.key, row)

  const roleRows = await db
    .select({ key: schema.roles.key, name: schema.roles.name, agentKey: schema.roles.agent_key })
    .from(schema.roles)
    .where(eq(schema.roles.status, 'active'))
  const crowdRows = await db
    .select({ key: schema.crowds.key, name: schema.crowds.name, size: schema.crowds.size })
    .from(schema.crowds)
    .where(eq(schema.crowds.status, 'active'))
  const mediumRows = await db
    .select({ key: schema.mediumDefs.key, name: schema.mediumDefs.name })
    .from(schema.mediumDefs)
    .where(eq(schema.mediumDefs.status, 'active'))

  return {
    agents: [...agents.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key)),
    roles: roleRows.map((row) => ({ key: row.key, name: row.name, agentKey: row.agentKey })).sort((a, b) => a.key.localeCompare(b.key)),
    crowds: crowdRows.map((row) => ({ key: row.key, name: row.name, size: row.size })).sort((a, b) => a.key.localeCompare(b.key)),
    media: mediumRows.map((row) => ({ key: row.key, name: row.name })).sort((a, b) => a.key.localeCompare(b.key)),
  }
}
