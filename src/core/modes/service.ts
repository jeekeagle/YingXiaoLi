// ---------------------------------------------------------------------------
// 模式服务：建一节课的壳子
//
// 逻辑放在 core 而不是 server action 里，是为了能被脚本直接验一遍：
// 「新建出来的模式能不能过编排体检」这件事，不该靠点开页面才知道。
// ---------------------------------------------------------------------------

import { eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import type { Stage } from '../types'

export type ModeKind = 'dialogue' | 'pricing_world'

export interface DraftModeInput {
  key: string
  name: string
  description?: string
  pedagogy?: string
  kind: ModeKind
}

const KEY_PATTERN = /^[a-z][a-z0-9_]{1,63}$/

/** 新模式的第一个阶段：空的、交给教师放行——加了就生效不是好默认 */
export function draftStage(kind: ModeKind): Stage {
  return {
    key: 'start',
    title: '第一步',
    agents: [],
    roles: [],
    crowds: [],
    media: [],
    presentation: kind === 'pricing_world' ? 'workbench' : 'chat',
    transition: 'teacher',
    guidance: '',
    enabled: true,
  }
}

/**
 * 建模式。只建骨架，编排留给装配器。
 *
 * @throws Error 标识不合法 / 已被占用 / 需要世界但库里没有可复制的世界定义
 */
export async function createModeDraft(input: DraftModeInput): Promise<string> {
  const key = input.key.trim()
  const name = input.name.trim()
  if (!KEY_PATTERN.test(key)) throw new Error('标识不合法：小写字母开头，只能含小写字母、数字、下划线')
  if (key === 'new') throw new Error('new 是保留字（新建页的路由），换一个标识')
  if (!name) throw new Error('模式名称不能为空')

  const db = await getDb()
  const [conflict] = await db.select({ id: schema.modes.id }).from(schema.modes).where(eq(schema.modes.key, key)).limit(1)
  if (conflict) throw new Error(`标识 ${key} 已被占用，换一个`)

  let world: unknown = null
  if (input.kind === 'pricing_world') {
    // 结算引擎是确定性代码，不是配置项：目前只有定价引擎，别的引擎要新增函数
    const [source] = await db.select({ world: schema.modes.world }).from(schema.modes).where(eq(schema.modes.key, 'pricing_lab')).limit(1)
    const sourceWorld = (source?.world ?? null) as { engine?: string } | null
    if (!sourceWorld?.engine) throw new Error('找不到定价实验的世界定义，请先跑 npm run db:seed')
    world = source!.world
  }

  await db.insert(schema.modes).values({
    id: crypto.randomUUID(),
    key,
    name,
    description: input.description?.trim() || null,
    pedagogy: input.pedagogy?.trim() || null,
    stages: [draftStage(input.kind)],
    world,
    event_strategy: null,
    status: 'active',
  })
  return key
}

/** 删模式：只允许删从没开过局的，历史会话不该被一份配置带走 */
export async function deleteModeIfUnused(key: string): Promise<void> {
  const db = await getDb()
  const [mode] = await db.select({ id: schema.modes.id }).from(schema.modes).where(eq(schema.modes.key, key)).limit(1)
  if (!mode) throw new Error('找不到该模式')
  const sessions = await db.select({ id: schema.sessions.id }).from(schema.sessions).where(eq(schema.sessions.mode_id, mode.id)).limit(1)
  if (sessions.length) throw new Error('这个模式已经有人开过局，不能删——可以改编排，或停用它')
  await db.delete(schema.modes).where(eq(schema.modes.key, key))
}
