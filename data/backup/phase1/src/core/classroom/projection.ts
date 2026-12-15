// ---------------------------------------------------------------------------
// 静态投影屏
//
// 这一屏要解决的是过去的一个真问题：投影内容由智能体现场写，
// 于是每次上课都要等它想十几秒，而且同一幕两次投影可能写出不一样的话——
// 教师在讲台上按一下刷新，屏幕上的措辞就变了，学生看到的是「系统在即兴发挥」。
//
// 投影不该是生成物。它是**课前就该定好的东西**：
// 这一幕叫什么、要讨论什么、既定目标是什么、用哪个理论、几轮、多少人。
// 这些全部来自教师配置与真实会话统计，没有一句需要模型现编。
//
// 所以这里只有读库与拼装，不调模型、不花 token、秒开。
// 唯一还会变的数字是「已入场 / 进行中 / 第几轮」——它们每 8 秒轻量刷新一次，
// 因为那是课堂里真实在动的东西。
//
// 与旧板的关系：loadClassroomBoard() 仍在，供教师端「让智能体写一版本幕提示」用；
// 但投影屏不再依赖它。生成物可以有，但不该是投影的唯一来源。
// ---------------------------------------------------------------------------

import { and, eq, gte, inArray, or } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { visibleScope } from '@/core/tenant/scope'
import { buildProgress, type ClassroomProgress, type ClassroomStats } from './board'
import type { LearningObjective, Stage } from '../types'
import { lessonsForClass, resolveLessonForClass } from '../course/service'

export interface ProjectionObjective {
  key: string
  statement: string
  level: LearningObjective['level']
  /** 这一目标在本幕是否在练 */
  inThisStage: boolean
  /**
   * 这条目标挂在哪几幕（阶段 key）。
   *
   * 投影上「本幕不练判断」那一格需要它：光说「另有 3 条」不够，
   * 要说清那 3 条分别在哪一幕练到，学生才知道往后看哪里。
   * 只给布尔值的话，界面只能显示一个计数，说了等于没说。
   */
  stages: string[]
}

export interface ProjectionTheory {
  /** 角色名（本幕的理论体） */
  roleName: string
  /** 指向的理论名 */
  theoryName: string | null
  /** 理论的核心问题，一句 */
  coreQuestion: string | null
  /** 关键概念三到四个 */
  concepts: string[]
}

export interface ProjectionPrep {
  title: string
  /** 有 HTML 的课前材料可以就地打开给学生看 */
  mediumInstanceId: string
  isHtml: boolean
}

export interface ProjectionBoard extends ClassroomProgress {
  classId: string
  className: string
  courseName: string | null
  /** 「第 3 次课 · 价格与销量」 */
  lessonLabel: string | null
  modeKey: string
  modeName: string
  /** 教师在这一幕写的导言（stages[].guidance）。没有就留空，不要编 */
  guidance: string | null
  /** 本幕挂着的介质种类数，用于提示「这一幕要用 N 份材料」 */
  mediumCount: number
  /** 本幕的角色数（含非理论角色） */
  roleCount: number
  /** 本幕是否带人群 */
  hasCrowd: boolean
  objectives: ProjectionObjective[]
  theory: ProjectionTheory[]
  /** 本幕已备好的课前材料（投影时可直接打开） */
  prep: ProjectionPrep | null
  /** 世界状态的初始刻度，供教师口头核对 */
  world: { engine: string; rounds: number; variables: { label: string; init: number; unit?: string }[] } | null
  generatedAt: string
}

/**
 * 拼一屏静态投影。
 *
 * 与 loadClassroomBoard 共用 loadProgressContext 的口径（同一「当前幕」判定），
 * 否则教师端显示第 3 幕、投影上写第 2 幕，讲台上会当场穿帮。
 */
export async function loadProjectionBoard(input: {
  tenantId: string
  classId: string
  modeKey: string
}): Promise<ProjectionBoard> {
  const db = await getDb()

  const [klassRow] = await db
    .select({
      id: schema.classes.id,
      name: schema.classes.name,
      courseId: schema.classes.course_id,
      courseName: schema.courses.name,
    })
    .from(schema.classes)
    .leftJoin(schema.courses, eq(schema.courses.id, schema.classes.course_id))
    .where(and(eq(schema.classes.id, input.classId), eq(schema.classes.tenant_id, input.tenantId)))
    .limit(1)
  if (!klassRow) throw new Error('班级不存在或不属于本校')

  const modeRows = await db
    .select()
    .from(schema.modes)
    .where(
      and(
        eq(schema.modes.key, input.modeKey),
        eq(schema.modes.status, 'active'),
        visibleScope(schema.modes.tenant_id, input.tenantId),
      ),
    )
    .limit(2)
  const mode = modeRows.find((row) => row.tenant_id === input.tenantId) ?? modeRows[0] ?? null
  if (!mode) throw new Error('找不到这个教学模式')

  const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
  if (!stages.length) throw new Error('这个模式还没有配置阶段')

  // 课次：投影上要写出「这是第几次课」，与上课台签到卡片一致。
  // 判定用 resolveLessonForClass（它会优先挑没人上过的那一次），
  // 再从 lessonsForClass 里取 seq 与 title——两处口径必须一致，
  // 否则教师端显示第 3 次课、投影上写第 3 次课却对应另一次，讲台上当场穿帮。
  const resolvedId = klassRow.courseId
    ? await resolveLessonForClass({
        tenantId: input.tenantId,
        classId: klassRow.id,
        modeKey: input.modeKey,
      }).catch(() => null)
    : null
  const lessonRows = klassRow.courseId
    ? (await lessonsForClass({ tenantId: input.tenantId, classId: klassRow.id })).lessons
    : []
  const lesson = resolvedId ? (lessonRows.find((item) => item.id === resolvedId) ?? null) : null
  const lessonLabel = lesson
    ? `${lesson.seq ? `第 ${lesson.seq} 次课 · ` : ''}${lesson.title}`
    : null

  // ── 会话统计：与 board.ts 同一口径 ──
  const since = new Date(Date.now() - 12 * 60 * 60 * 1000)
  const sessionRows = await db
    .select({
      current_stage: schema.sessions.current_stage,
      world_state: schema.sessions.world_state,
      status: schema.sessions.status,
      student_id: schema.sessions.student_id,
    })
    .from(schema.sessions)
    .where(
      and(
        eq(schema.sessions.tenant_id, input.tenantId),
        eq(schema.sessions.class_id, klassRow.id),
        eq(schema.sessions.mode_id, mode.id),
        or(gte(schema.sessions.created_at, since), eq(schema.sessions.status, 'active')),
      ),
    )

  const byStage = new Array<number>(stages.length).fill(0)
  const activeSessions = sessionRows.filter((row) => row.status === 'active')
  for (const row of activeSessions) {
    const index = Math.min(Math.max(0, row.current_stage ?? 0), stages.length - 1)
    byStage[index] += 1
  }

  let currentIndex = 0
  if (activeSessions.length) {
    let best = 0
    for (let i = 0; i < byStage.length; i += 1) {
      if (byStage[i] >= byStage[best] && byStage[i] > 0) best = i
    }
    currentIndex = best
  } else if (sessionRows.length) {
    currentIndex = Math.min(Math.max(0, ...sessionRows.map((row) => row.current_stage ?? 0)), stages.length - 1)
  }

  const roundCounts = new Map<number, number>()
  for (const row of activeSessions.length ? activeSessions : sessionRows) {
    const world = (row.world_state ?? {}) as { round?: number }
    const round = typeof world.round === 'number' ? world.round : 0
    roundCounts.set(round, (roundCounts.get(round) ?? 0) + 1)
  }
  let round = 0
  let bestCount = -1
  for (const [value, count] of roundCounts) {
    if (count > bestCount || (count === bestCount && value > round)) {
      round = value
      bestCount = count
    }
  }

  const worldCfg = (mode.world ?? null) as
    | { engine?: string; rounds?: number; variables?: { label: string; init: number; unit?: string }[] }
    | null
  const stats: ClassroomStats = {
    joined: new Set(sessionRows.map((row) => row.student_id)).size,
    active: activeSessions.length,
    completed: sessionRows.filter((row) => row.status === 'completed').length,
    round,
    totalRounds: worldCfg?.rounds ?? 0,
    byStage,
  }

  const stage = stages[currentIndex]
  const stageKey = stage.key

  // ── 学习目标：全课的都列出来，标出本幕在练哪几条 ──
  const objectivesRaw = (mode.objectives ?? []) as LearningObjective[]
  const objectives: ProjectionObjective[] = objectivesRaw.map((item) => ({
    key: item.key,
    statement: item.statement,
    level: item.level,
    inThisStage: (item.stages ?? []).includes(stageKey),
    stages: item.stages ?? [],
  }))

  // ── 本幕理论体：只看这一幕挂了哪些 theory 角色 ──
  const roleKeys = [...new Set((stage.roles ?? []).filter(Boolean))]
  let theory: ProjectionTheory[] = []
  if (roleKeys.length) {
    const roleRows = await db
      .select({
        key: schema.roles.key,
        name: schema.roles.name,
        theory_name: schema.roles.theory_name,
      })
      .from(schema.roles)
      .where(
        and(
          inArray(schema.roles.key, roleKeys),
          eq(schema.roles.kind, 'theory'),
          eq(schema.roles.status, 'active'),
          visibleScope(schema.roles.tenant_id, input.tenantId),
        ),
      )
    const theoryNames = [...new Set(roleRows.map((row) => row.theory_name).filter((name): name is string => Boolean(name)))]
    const docs = theoryNames.length
      ? await db
          .select({
            name: schema.theories.name,
            core_question: schema.theories.core_question,
            key_concepts: schema.theories.key_concepts,
          })
          .from(schema.theories)
          .where(
            and(
              inArray(schema.theories.name, theoryNames.slice(0, 6)),
              eq(schema.theories.status, 'active'),
              visibleScope(schema.theories.tenant_id, input.tenantId),
            ),
          )
      : []
    const docOf = new Map(docs.map((doc) => [doc.name, doc]))
    theory = roleRows.map((row) => {
      const doc = row.theory_name ? docOf.get(row.theory_name) : undefined
      const concepts = Array.isArray(doc?.key_concepts)
        ? (doc.key_concepts as { name?: string }[])
            .map((item) => (typeof item?.name === 'string' ? item.name : ''))
            .filter(Boolean)
            .slice(0, 4)
        : []
      return {
        roleName: row.name,
        theoryName: row.theory_name ?? null,
        coreQuestion: doc?.core_question ?? null,
        concepts,
      }
    })
  }

  // ── 本幕已备好的课前材料：投影时可以一键打开给学生看 ──
  let prep: ProjectionPrep | null = null
  if (lesson?.id) {
    const [row] = await db
      .select({
        title: schema.mediumInstances.title,
        id: schema.mediumInstances.id,
        content: schema.mediumInstances.content,
      })
      .from(schema.lessonPreps)
      .innerJoin(schema.mediumInstances, eq(schema.mediumInstances.id, schema.lessonPreps.medium_instance_id))
      .where(
        and(
          eq(schema.lessonPreps.tenant_id, input.tenantId),
          eq(schema.lessonPreps.topic_id, lesson.id),
          eq(schema.lessonPreps.stage_key, stageKey),
          eq(schema.lessonPreps.status, 'generated'),
        ),
      )
      .limit(1)
    if (row) {
      const content = (row.content ?? {}) as { html?: string }
      prep = { title: row.title, mediumInstanceId: row.id, isHtml: typeof content.html === 'string' }
    }
  }

  const progress: ClassroomProgress = {
    stageIndex: currentIndex,
    stageKey,
    stageTitle: stage.title,
    stageCount: stages.length,
    progress: buildProgress(stages, currentIndex),
    stats,
  }

  return {
    classId: klassRow.id,
    className: klassRow.name,
    courseName: klassRow.courseName ?? null,
    lessonLabel,
    modeKey: mode.key,
    modeName: mode.name,
    ...progress,
    guidance: stage.guidance?.trim() || null,
    mediumCount: (stage.media ?? []).length,
    roleCount: (stage.roles ?? []).length,
    hasCrowd: (stage.crowds ?? []).length > 0,
    objectives,
    theory,
    prep,
    world: worldCfg
      ? {
          engine: worldCfg.engine ?? '',
          rounds: worldCfg.rounds ?? 0,
          variables: (worldCfg.variables ?? []).map((item) => ({
            label: item.label,
            init: item.init,
            unit: item.unit,
          })),
        }
      : null,
    generatedAt: new Date().toISOString(),
  }
}