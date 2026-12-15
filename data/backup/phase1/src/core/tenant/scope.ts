// ---------------------------------------------------------------------------
// 资产的租户作用域
//
// 规则只有一条，但必须处处一致：
//   平台内置资产（tenant_id = PLATFORM_TENANT_ID）对所有学校可见、不可改；
//   学校自有资产只对本校可见；
//   同 key 同时存在时，本校覆盖优先。
//
// 如果这个优先级散落写在各处，早晚出现「管理端看到的是本校版、学生端用的是平台版」
// 这种最难排查的错。所以统一收到这里。
// ---------------------------------------------------------------------------

import { inArray } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import { PLATFORM_TENANT_ID } from '../../db/schema'

export { PLATFORM_TENANT_ID }

/** 可见范围：平台内置 + 本校 */
export function visibleScope(column: PgColumn, tenantId: string) {
  // 平台租户自己看全部内置资产，不需要把同一个 id 写两遍
  return tenantId === PLATFORM_TENANT_ID
    ? inArray(column, [PLATFORM_TENANT_ID])
    : inArray(column, [PLATFORM_TENANT_ID, tenantId])
}

/**
 * 本校覆盖优先。
 * 传入的 rows 必须已经按「版本降序」排好，这里只做归属优先级，不再改顺序。
 */
export function preferTenant<T extends { tenant_id: string }>(rows: T[], tenantId: string, key?: (row: T) => string): T | undefined {
  if (!rows.length) return undefined
  if (!key) return rows.find((row) => row.tenant_id === tenantId) ?? rows[0]
  const wanted = key(rows[0])
  const sameKey = rows.filter((row) => key(row) === wanted)
  return sameKey.find((row) => row.tenant_id === tenantId) ?? sameKey[0] ?? rows[0]
}

/** 按 key 分组后逐组取「本校优先」的那一条 */
export function preferTenantAll<T extends { tenant_id: string }>(rows: T[], tenantId: string, key: (row: T) => string): T[] {
  const grouped = new Map<string, T[]>()
  for (const row of rows) {
    const k = key(row)
    const bucket = grouped.get(k)
    if (bucket) bucket.push(row)
    else grouped.set(k, [row])
  }
  const result: T[] = []
  for (const bucket of grouped.values()) {
    const picked = bucket.find((row) => row.tenant_id === tenantId) ?? bucket[0]
    if (picked) result.push(picked)
  }
  return result
}

/** 这条资产是不是本校可改的（平台内置只读） */
export function isEditable(row: { tenant_id: string }, tenantId: string): boolean {
  return row.tenant_id === tenantId && tenantId !== PLATFORM_TENANT_ID
}
