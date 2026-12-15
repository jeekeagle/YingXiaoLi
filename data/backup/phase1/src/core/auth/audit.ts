// ---------------------------------------------------------------------------
// 管理操作审计
//
// 与 invocation_logs（模型调用）分工：这张表回答「人做了什么」。
// 全国平台必须能追溯：谁把谁的角色改了、谁发布了内置资产、谁删了班级。
//
// 审计是旁路：写失败不能影响业务操作本身（与 logAgentCalls 同一原则）。
// 但要在控制台留下痕迹，否则「审计没写进去」会一直没人知道。
// ---------------------------------------------------------------------------

import { getDb, schema } from '@/db/client'
import { newId } from '../util/id'

export interface AuditEntry {
  tenantId: string
  userId?: string | null
  actorName?: string | null
  /** membership.invite / membership.role_change / class.create / asset.publish … */
  action: string
  targetType?: string | null
  targetId?: string | null
  detail?: Record<string, unknown> | null
}

export async function logAdminAction(entry: AuditEntry): Promise<void> {
  try {
    const db = await getDb()
    await db.insert(schema.adminAuditLogs).values({
      id: newId(),
      tenant_id: entry.tenantId,
      user_id: entry.userId ?? null,
      actor_name: entry.actorName?.slice(0, 64) ?? null,
      action: entry.action.slice(0, 64),
      target_type: entry.targetType?.slice(0, 64) ?? null,
      target_id: entry.targetId?.slice(0, 64) ?? null,
      detail: entry.detail ?? null,
    })
  } catch (error) {
    // 审计写失败不回滚业务，但必须能被发现
    console.error('[audit] 写入失败', entry.action, error instanceof Error ? error.message : error)
  }
}
