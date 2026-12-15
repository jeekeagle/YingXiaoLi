import { and, desc, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { PLATFORM_TENANT_ID, visibleScope } from '../tenant/scope'
import type { AgentKind, AgentParams, JsonSchema, ResolvedAgent } from '../types'

/**
 * 加载智能体。
 *
 * tenantId 省略时按「平台内置」解析——脚本与平台内核调用属于这种情况。
 * 教学运行时必须传真实 tenantId：学校可以派生自己的版本，本校版优先。
 *
 * 正在进行的教学会话应传入固定版本；缺失时显式失败，不切换到其他版本。
 */
export async function loadAgent(key: string, version?: number, tenantId?: string): Promise<ResolvedAgent> {
  const db = await getDb()
  const rows = await db
    .select()
    .from(schema.agents)
    .where(
      and(
        eq(schema.agents.key, key),
        version === undefined ? eq(schema.agents.status, 'active') : eq(schema.agents.version, version),
        visibleScope(schema.agents.tenant_id, tenantId ?? PLATFORM_TENANT_ID),
      ),
    )
    .orderBy(desc(schema.agents.version))

  const row = rows.find((item) => item.tenant_id === (tenantId ?? PLATFORM_TENANT_ID)) ?? rows[0]
  if (!row) throw new Error('找不到指定的智能体版本')
  return {
    key: row.key, name: row.name, kind: row.kind as AgentKind, version: row.version,
    systemPrompt: row.system_prompt, userPrompt: row.user_prompt, forcePrompt: row.force_prompt,
    contractSchema: row.contract_schema as JsonSchema | null, contractVersion: row.contract_version,
    params: (row.params ?? {}) as AgentParams, source: 'db',
  }
}
