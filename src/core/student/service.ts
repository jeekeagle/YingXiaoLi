// ---------------------------------------------------------------------------
// 学生档案：把「我上过哪些课、做到哪一步」还给学生
//
// 没有登录，所以这个视图的身份就是学号本身。
// 它不做权限判定，也不假装安全，只解决两个真实问题：
//   1. 学生换了设备回不来，实验做到一半就丢了；
//   2. 教师想知道某个学生在这一门课里到底完成了多少。
// ---------------------------------------------------------------------------

import { and, desc, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import type { Stage, WorldConfig, WorldState } from '../types'

export interface StudentSessionRow {
  id: string
  modeKey: string
  modeName: string
  /** experiment = 有世界状态的多轮模式；case = 方案评审；seminar = 纯对话模式 */
  kind: 'experiment' | 'case' | 'seminar'
  status: string
  problem: string | null
  seed: number
  round: number
  totalRounds: number
  stageTitle: string
  hasReview: boolean
  createdAt: string
  updatedAt: string
}

export interface StudentOverview {
  studentId: string
  studentName: string | null
  sessions: StudentSessionRow[]
  totals: {
    total: number
    experiments: number
    cases: number
    completed: number
    rounds: number
    reviewed: number
  }
}

export async function loadStudentOverview(studentId: string): Promise<StudentOverview> {
  const db = await getDb()
  const rows = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.student_id, studentId))
    .orderBy(desc(schema.sessions.created_at))

  const modeIds = [...new Set(rows.map((row) => row.mode_id))]
  const modes = modeIds.length
    ? await db.select().from(schema.modes).where(inArray(schema.modes.id, modeIds))
    : []
  const modeById = new Map(modes.map((mode) => [mode.id, mode]))

  const sessions: StudentSessionRow[] = rows.map((row) => {
    const mode = modeById.get(row.mode_id)
    const world = (mode?.world ?? null) as WorldConfig | null
    const stages = (mode?.stages ?? []) as Stage[]
    const state = (row.world_state ?? { round: 0 }) as WorldState
    return {
      id: row.id,
      modeKey: mode?.key ?? 'unknown',
      modeName: mode?.name ?? '已删除的模式',
      kind: world ? 'experiment' : mode?.key === 'case_review' ? 'case' : 'seminar',
      status: row.status,
      problem: row.problem,
      seed: row.seed,
      round: state.round ?? 0,
      totalRounds: world?.rounds ?? 0,
      stageTitle: stages[row.current_stage]?.title ?? '',
      hasReview: Boolean(row.review),
      createdAt: row.created_at?.toISOString?.() ?? '',
      updatedAt: row.updated_at?.toISOString?.() ?? '',
    }
  })

  return {
    studentId,
    studentName: rows.find((row) => row.student_name)?.student_name ?? null,
    sessions,
    totals: {
      total: sessions.length,
      experiments: sessions.filter((item) => item.kind === 'experiment').length,
      cases: sessions.filter((item) => item.kind === 'case').length,
      completed: sessions.filter((item) => item.status === 'completed').length,
      rounds: sessions.reduce((acc, item) => acc + item.round, 0),
      reviewed: sessions.filter((item) => item.hasReview).length,
    },
  }
}

/** 教师用：把某个学号的全部会话导出成一份可归档的 JSON */
export async function exportStudentRecords(studentId: string) {
  const db = await getDb()
  const overview = await loadStudentOverview(studentId)
  const ids = overview.sessions.map((item) => item.id)
  if (!ids.length) return { overview, sessions: [], messages: [] }

  const [sessionRows, messageRows] = await Promise.all([
    db.select().from(schema.sessions).where(and(eq(schema.sessions.student_id, studentId), inArray(schema.sessions.id, ids))),
    db.select().from(schema.messages).where(inArray(schema.messages.session_id, ids)).orderBy(schema.messages.created_at),
  ])

  return {
    overview,
    sessions: sessionRows,
    messages: messageRows,
  }
}
