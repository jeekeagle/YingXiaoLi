// ---------------------------------------------------------------------------
// 管理端的会话视图
//
// 教师要回答的问题很具体：今天这节课谁开了、走到第几轮、交没交方案、复盘生成了没有。
// 学生档案页（/me）是学生自己的视角，这里补的是教师视角：按模式、状态、学号筛选。
//
// 只读。教师不该在后台改学生的决策记录——那会毁掉复盘的证据链。
// ---------------------------------------------------------------------------

import { and, count, desc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { visibleScope } from '../tenant/scope'

export interface AdminSessionRow {
  id: string
  studentId: string
  studentName: string | null
  modeKey: string
  modeName: string
  kind: 'experiment' | 'seminar' | 'case'
  status: string
  round: number
  totalRounds: number
  messageCount: number
  hasReview: boolean
  createdAt: Date
  href: string
}

export interface SessionFilter {
  student?: string
  modeKey?: string
  status?: string
  limit?: number
  /**
   * 必填的收窄条件。
   *
   * 这里曾经是可选的（默认查全部），结果 /admin/sessions 既没有守卫也不收窄——
   * 任何登录用户打开这一页，都能看到**所有学校**的课堂会话、学生姓名与学号。
   * 多租户平台里这是最严重的一类问题：不是数据被改，而是被看见。
   *
   * 做成必填而不是「默认当前租户」：默认值会让下一个调用方在忘了传的时候
   * 悄悄退回全量查询，而这类漏洞不会报错，只会安静地泄露。
   *
   * ownerId 传了就再收窄到「这个老师自己带的班」——教师有 session.read_all，
   * 但那只说明他这个角色能看会话，不代表能看全校的（见 permissions.ts 的注释）。
   */
  scope: { tenantId: string; ownerId?: string | null }
}

const CASE_MODE = 'case_review'
const SEMINAR_MODE = 'theory_seminar'

export async function loadAdminSessions(filter: SessionFilter): Promise<{
  rows: AdminSessionRow[]
  modes: { key: string; name: string }[]
  total: number
}> {
  const db = await getDb()
  // 模式列表同样要收窄：它出现在筛选下拉里，不收窄等于把别家学校的课程名列出来
  const modes = await db
    .select({ key: schema.modes.key, name: schema.modes.name, world: schema.modes.world })
    .from(schema.modes)
    .where(and(eq(schema.modes.status, 'active'), visibleScope(schema.modes.tenant_id, filter.scope.tenantId)))
  const modeByKey = new Map(modes.map((row) => [row.key, row]))
  const modeById = new Map<string, { key: string; name: string }>()

  const modeRows = await db
    .select({ id: schema.modes.id, key: schema.modes.key, name: schema.modes.name })
    .from(schema.modes)
    .where(visibleScope(schema.modes.tenant_id, filter.scope.tenantId))
  for (const row of modeRows) modeById.set(row.id, row)

  const where = [eq(schema.sessions.tenant_id, filter.scope.tenantId)]

  // 教师只看他自己带的班。session.read_all 说的是「能看会话」，
  // 不是「能看全校的会话」——行级收窄在这里，权限矩阵管不到这一层。
  if (filter.scope.ownerId) {
    const ownClassIds = (
      await db
        .select({ id: schema.classes.id })
        .from(schema.classes)
        .where(and(eq(schema.classes.tenant_id, filter.scope.tenantId), eq(schema.classes.owner_id, filter.scope.ownerId)))
    ).map((row) => row.id)
    if (!ownClassIds.length) return { rows: [], modes, total: 0 }
    where.push(inArray(schema.sessions.class_id, ownClassIds))
  }

  if (filter.student) where.push(eq(schema.sessions.student_id, filter.student))
  if (filter.status) where.push(eq(schema.sessions.status, filter.status))
  if (filter.modeKey) {
    const [target] = modeRows.filter((row) => row.key === filter.modeKey)
    if (!target) return { rows: [], modes, total: 0 }
    where.push(eq(schema.sessions.mode_id, target.id))
  }

  const shape = (row: typeof schema.sessions.$inferSelect): AdminSessionRow => {
    const mode = modeById.get(row.mode_id)
    const modeKey = mode?.key ?? 'unknown'
    const world = (modeByKey.get(modeKey)?.world ?? null) as { rounds?: number } | null
    const state = (row.world_state ?? {}) as { round?: number }
    const kind: AdminSessionRow['kind'] =
      modeKey === CASE_MODE ? 'case' : modeKey === SEMINAR_MODE ? 'seminar' : world ? 'experiment' : 'seminar'
    const round = state.round ?? row.current_stage ?? 0
    return {
      id: row.id,
      studentId: row.student_id,
      studentName: row.student_name,
      modeKey,
      modeName: mode?.name ?? modeKey,
      kind,
      status: row.status,
      round,
      totalRounds: world?.rounds ?? 0,
      messageCount: 0,
      hasReview: Boolean(row.review),
      createdAt: row.created_at,
      href: kind === 'case' ? `/case/${row.id}` : kind === 'experiment' ? `/experiment/${row.id}` : `/seminar/${row.id}`,
    }
  }

  const limit = Math.min(200, Math.max(10, filter.limit ?? 60))
  const rows = await db
    .select()
    .from(schema.sessions)
    .where(and(...where))
    .orderBy(desc(schema.sessions.created_at))
    .limit(limit)

  const ids = rows.map((row) => row.id)
  const counts = ids.length
    ? await db
        .select({ sessionId: schema.messages.session_id, value: count() })
        .from(schema.messages)
        .where(inArray(schema.messages.session_id, ids))
        .groupBy(schema.messages.session_id)
    : []
  const countBySession = new Map(counts.map((row) => [row.sessionId, Number(row.value)]))

  return {
    rows: rows.map((row) => ({ ...shape(row), messageCount: countBySession.get(row.id) ?? 0 })),
    modes: modes.map((row) => ({ key: row.key, name: row.name })),
    total: rows.length,
  }
}
