// ---------------------------------------------------------------------------
// 系统设置
//
// `system_configs` 是键值表：一条设置一行，值可以是任意 JSON。
// 这里做三件事：
//   1. 用一张「有默认值的定义表」把死键表变成有类型的设置项（缺行即用默认值）；
//   2. 只允许改定义表里列出的键——不能让界面写进一个没人读的键，
//      那种「设置了但没生效」比没有设置更伤人；
//   3. 按租户隔离：平台默认（PLATFORM_TENANT_ID）与各校覆盖共存同一张表，
//      读取时本校优先，写入时只写自己那一行。
//
// 第 3 条为什么不能省：
//   表里有 tenant_id，唯一索引也是 (tenant_id, key)，但读写一旦不带上这一列，
//   任何一所学校的管理员保存设置都会改掉全平台的默认值——
//   A 校把「每日开局上限」设成 5，B 校的老师就再也开不了第六局，
//   而两边的界面都显示「已设置」，谁也查不出是谁改的。
// ---------------------------------------------------------------------------

import { and, count, eq, gte, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { PLATFORM_TENANT_ID } from '../../db/schema'
import { currentTenantId } from '../tenant/current'
import { newId } from '../util/id'
import { coerceSetting, SETTING_DEFS } from './defs'

export { SETTING_DEFS } from './defs'
export type { SettingDef } from './defs'

export interface PlatformSettings {
  platformName: string
  platformTagline: string
  voiceEnabled: boolean
  answerMaxLength: number
  dailyLimit: number
  /** 库里真正存了值的键（用于界面上区分「默认值」与「已设置」） */
  stored: Record<string, unknown>
  /** 这些值来自哪所学校（平台租户 = 全平台默认） */
  tenantId: string
}

/**
 * 解析设置所属的学校。
 *
 * 调用方显式传 tenantId 时直接用（Server Action 已经拿到了 auth）。
 * 没传时读当前请求的学校；读不到（脚本、无请求上下文）就退回平台默认——
 * 宁可读全平台默认，也不要凭空猜一所学校。
 */
async function resolveTenantId(tenantId?: string): Promise<string> {
  if (tenantId) return tenantId
  try {
    return await currentTenantId()
  } catch {
    return PLATFORM_TENANT_ID
  }
}

export async function loadSettings(tenantId?: string): Promise<PlatformSettings> {
  const scope = await resolveTenantId(tenantId)
  const stored: Record<string, unknown> = {}
  try {
    const db = await getDb()
    // 平台默认 + 本校覆盖一起读；下面按「本校优先」覆盖，顺序不能反
    const rows = await db
      .select({ tenantId: schema.systemConfigs.tenant_id, key: schema.systemConfigs.key, value: schema.systemConfigs.value })
      .from(schema.systemConfigs)
      .where(inArray(schema.systemConfigs.tenant_id, scope === PLATFORM_TENANT_ID ? [PLATFORM_TENANT_ID] : [PLATFORM_TENANT_ID, scope]))
    for (const row of rows) {
      if (row.tenantId === scope || stored[row.key] === undefined) stored[row.key] = row.value
    }
  } catch {
    // 设置读不出来就用默认值：不能让一条配置把整站打不开
  }

  const pick = (key: string) => {
    const def = SETTING_DEFS.find((item) => item.key === key)!
    return coerceSetting(def, stored[key])
  }

  return {
    platformName: String(pick('platform.name')),
    platformTagline: String(pick('platform.tagline')),
    voiceEnabled: Boolean(pick('voice.enabled')),
    answerMaxLength: Number(pick('answer.maxLength')),
    dailyLimit: Number(pick('session.dailyLimit')),
    stored,
    tenantId: scope,
  }
}

/** 只接受定义表里的键；返回被忽略的键，便于界面上如实告知。只写 scope 这一所学校。 */
export async function saveSettings(
  entries: Record<string, unknown>,
  tenantId?: string,
): Promise<{ saved: string[]; ignored: string[] }> {
  const scope = await resolveTenantId(tenantId)
  const db = await getDb()
  const saved: string[] = []
  const ignored: string[] = []

  for (const [key, rawValue] of Object.entries(entries)) {
    const def = SETTING_DEFS.find((item) => item.key === key)
    if (!def) {
      ignored.push(key)
      continue
    }
    const value = coerceSetting(def, rawValue)
    const [existing] = await db
      .select({ id: schema.systemConfigs.id })
      .from(schema.systemConfigs)
      .where(and(eq(schema.systemConfigs.tenant_id, scope), eq(schema.systemConfigs.key, key)))
      .limit(1)
    if (existing) {
      await db
        .update(schema.systemConfigs)
        .set({ value, description: def.label, updated_at: new Date() })
        .where(eq(schema.systemConfigs.id, existing.id))
    } else {
      await db.insert(schema.systemConfigs).values({
        id: newId(),
        tenant_id: scope,
        key,
        value,
        description: def.label,
      })
    }
    saved.push(key)
  }

  return { saved, ignored }
}

/**
 * 每天的开展上限（0 = 不限制）
 *
 * 为什么放在创建会话这一侧：课堂上最常见的坏数据不是「答案错」，
 * 而是一个学号误点出十几个空局，把档案页和统计搅浑。
 */
export async function checkDailyLimit(studentId: string, tenantId?: string): Promise<void> {
  const { dailyLimit } = await loadSettings(tenantId)
  if (!dailyLimit) return
  const from = new Date()
  from.setHours(0, 0, 0, 0)
  const db = await getDb()
  const [row] = await db
    .select({ value: count() })
    .from(schema.sessions)
    .where(and(eq(schema.sessions.student_id, studentId), gte(schema.sessions.created_at, from)))
  const used = row?.value ?? 0
  if (used >= dailyLimit) {
    throw new Error(`这个学号今天已经开过 ${used} 局，达到上限（${dailyLimit}）。明天再试，或请教师在设置里放宽。`)
  }
}
