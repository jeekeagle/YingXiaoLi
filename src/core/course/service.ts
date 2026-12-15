// ---------------------------------------------------------------------------
// 课程与主题课：教学组织的一级结构
//
// 组织形式是「先有课程，才有班级」：
//
//   课程（这门课，一学期）
//     └─ 主题课（第 1 次…第 8 次，每次绑定一个模式）
//           └─ 备课 / 介质编队（材料挂在这一次课上）
//   班级（这一届学生）——挂在课程下，上的就是这门课的那 N 次
//
// 为什么这张表必须存在（改之前系统里没有它）：
//
//   旧模型里「这门课讲到第几次了」系统答不出来。教师能指的只有「班 + 模式」，
//   而模式是教学法、不是课次：同一个定价实验，第 3 次课和第 7 次课要的东西
//   完全不同（一次是第一次见到边际成本，一次是换到渠道冲突里再判断一遍），
//   但系统里这两次是同一个东西，于是备课、发码、看数据全都只能退到模式粒度。
//
// 所以这个服务层只做一件事：把「课程 → 第 N 次课」变成可查询、可维护的记录，
// 让备课、签到码、会话、成绩都能挂到一个具体序位上。
//
// ── 为什么学习目标不写在课程上 ──
//
// 目标挂在模式（modes.objectives）上。一次课绑定一个模式，它的目标就是那个
// 模式的目标；课程的目标 = 这 N 次课目标的并集。再在课程上写一份，
// 就会出现两套口径，而它们一定会不同步——那时教师不知道该以哪份为准。
// ---------------------------------------------------------------------------

import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import { visibleScope } from '../tenant/scope'
import type { LearningObjective, Stage } from '../types'

/** 主题课的状态：draft 还在排（学生看不到）/ ready 可上（能发码、能备课） */
export type LessonStatus = 'draft' | 'ready'

export interface CourseBrief {
  id: string
  name: string
  term: string | null
  description: string | null
  ownerId: string
  status: string
  /** 排了几次课 */
  lessonCount: number
  /** 有几个班在修 */
  classCount: number
  /** 已经排定（ready）的课次数 */
  readyCount: number
}

export interface LessonBrief {
  id: string
  courseId: string | null
  courseName: string | null
  seq: number | null
  title: string
  summary: string | null
  modeKey: string | null
  modeName: string | null
  status: LessonStatus
  /** 这个模式的阶段编排；备课/材料册要按它排序与算分母 */
  stages: Stage[]
  objectives: LearningObjective[]
  /** 这个模式有没有世界刻度（决定这次课是不是虚拟教学实验） */
  hasWorld: boolean
  /**
   * 这次课的内容四列。界面上新建的课次从前是空的——而 loadLessonContext 读的
   * 正是这四列，于是教师在界面上排的课次，备出来的材料与同模式的另一次课
   * 长得一模一样。这一层必须把它们带出来，课程页才谈得上「排内容」。
   */
  coreContent: string | null
  theoryRefs: string[]
  caseRefs: string[]
  abilities: { name: string; weight: number }[]
  /** 学习介质清单（topics.study_media）；只回已收口的结构，原文留在库里 */
  studyMedia: { mediumKey: string; objectiveKeys: string[]; focus: string | null; intent: string | null }[]
  /** 这次课是否已经写过教学设计（topics.design 非空）；列表页据此显示入口状态 */
  hasDesign: boolean
}

const toLessonStatus = (value: string | null): LessonStatus => (value === 'ready' ? 'ready' : 'draft')

// ---------------------------------------------------------------------------
// 课程
// ---------------------------------------------------------------------------

/**
 * 课程列表。ownerId 传了就只看这个人开的课；不传看全校（校管与课程负责人）。
 *
 * 三个计数（几次课 / 几个班 / 几次课已排定）在 SQL 里算，不让页面自己数：
 * 页面各算一遍，就会出现「课程列表说 8 次、课程页说 7 次」这种事，
 * 而那通常意味着某处漏了一个 status 条件。
 */
export async function listCourses(input: {
  tenantId: string
  ownerId?: string | null
}): Promise<CourseBrief[]> {
  const db = await getDb()
  const rows = await db
    .select({
      id: schema.courses.id,
      name: schema.courses.name,
      term: schema.courses.term,
      description: schema.courses.description,
      ownerId: schema.courses.owner_id,
      status: schema.courses.status,
    })
    .from(schema.courses)
    .where(
      input.ownerId
        ? and(eq(schema.courses.tenant_id, input.tenantId), eq(schema.courses.owner_id, input.ownerId))
        : eq(schema.courses.tenant_id, input.tenantId),
    )
    .orderBy(asc(schema.courses.created_at))

  if (!rows.length) return []
  const ids = rows.map((row) => row.id)

  // 主题课只数「已经绑了模式」的：没绑模式的空课次不算一次课，
  // 否则教师新建课程后立刻看到「8 次课」，而一次都上不了。
  const lessonCounts = await db
    .select({
      courseId: schema.topics.course_id,
      total: sql<number>`count(*)::int`,
      ready: sql<number>`sum(case when ${schema.topics.status} = 'ready' then 1 else 0 end)::int`,
    })
    .from(schema.topics)
    .where(inArray(schema.topics.course_id, ids))
    .groupBy(schema.topics.course_id)
  const lessonOf = new Map(lessonCounts.map((row) => [row.courseId, row]))

  const classCounts = await db
    .select({ courseId: schema.classes.course_id, total: sql<number>`count(*)::int` })
    .from(schema.classes)
    .where(and(eq(schema.classes.tenant_id, input.tenantId), inArray(schema.classes.course_id, ids)))
    .groupBy(schema.classes.course_id)
  const classOf = new Map(classCounts.map((row) => [row.courseId, Number(row.total)]))

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    term: row.term ?? null,
    description: row.description ?? null,
    ownerId: row.ownerId,
    status: row.status,
    lessonCount: Number(lessonOf.get(row.id)?.total ?? 0),
    readyCount: Number(lessonOf.get(row.id)?.ready ?? 0),
    classCount: classOf.get(row.id) ?? 0,
  }))
}

export async function createCourse(input: {
  tenantId: string
  name: string
  term?: string | null
  description?: string | null
  ownerId: string
}): Promise<string> {
  const name = input.name.trim().slice(0, 128)
  if (!name) throw new Error('课程要有名字')
  const db = await getDb()
  const id = newId()
  await db.insert(schema.courses).values({
    id,
    tenant_id: input.tenantId,
    name,
    term: input.term?.trim().slice(0, 32) || null,
    description: input.description?.trim() || null,
    owner_id: input.ownerId,
    status: 'active',
  })
  return id
}

export async function updateCourse(input: {
  tenantId: string
  courseId: string
  name?: string
  term?: string | null
  description?: string | null
  status?: 'active' | 'archived'
}): Promise<void> {
  const db = await getDb()
  const patch: Partial<typeof schema.courses.$inferInsert> = { updated_at: new Date() }
  if (input.name !== undefined) {
    const name = input.name.trim().slice(0, 128)
    if (!name) throw new Error('课程要有名字')
    patch.name = name
  }
  if (input.term !== undefined) patch.term = input.term?.trim().slice(0, 32) || null
  if (input.description !== undefined) patch.description = input.description?.trim() || null
  if (input.status !== undefined) patch.status = input.status

  await db
    .update(schema.courses)
    .set(patch)
    .where(and(eq(schema.courses.id, input.courseId), eq(schema.courses.tenant_id, input.tenantId)))
}

export async function loadCourse(input: {
  tenantId: string
  courseId: string
}): Promise<{ course: CourseBrief; lessons: LessonBrief[] } | null> {
  const db = await getDb()
  const [row] = await db
    .select()
    .from(schema.courses)
    .where(and(eq(schema.courses.id, input.courseId), eq(schema.courses.tenant_id, input.tenantId)))
    .limit(1)
  if (!row) return null

  const lessons = await listLessons({ tenantId: input.tenantId, courseId: input.courseId })
  const classCount = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.classes)
    .where(and(eq(schema.classes.tenant_id, input.tenantId), eq(schema.classes.course_id, input.courseId)))

  return {
    course: {
      id: row.id,
      name: row.name,
      term: row.term ?? null,
      description: row.description ?? null,
      ownerId: row.owner_id,
      status: row.status,
      lessonCount: lessons.length,
      readyCount: lessons.filter((lesson) => lesson.status === 'ready').length,
      classCount: Number(classCount[0]?.total ?? 0),
    },
    lessons,
  }
}

// ---------------------------------------------------------------------------
// 主题课（课次）
// ---------------------------------------------------------------------------

export interface LessonQuery {
  tenantId: string
  courseId?: string
  /** 只取这些课次（上课台/材料册按 id 拿） */
  lessonIds?: string[]
  /** 只要可上的（学生端、发码列表用） */
  onlyReady?: boolean
}

/**
 * 课次列表，带上模式的阶段与目标。
 *
 * 模式在这里一次 join 进来，而不是让每个调用方各查一遍：
 * 备课要 stages、材料册要 stages、学生列表要 modeName、课程页要目标数。
 * 四处各查一次，就会出现四种口径（比如某处忘了过滤 status='active'）。
 */
export async function listLessons(query: LessonQuery): Promise<LessonBrief[]> {
  const db = await getDb()
  const filters = [eq(schema.topics.tenant_id, query.tenantId)]
  if (query.courseId) filters.push(eq(schema.topics.course_id, query.courseId))
  if (query.lessonIds?.length) filters.push(inArray(schema.topics.id, query.lessonIds))
  if (query.onlyReady) filters.push(eq(schema.topics.status, 'ready'))

  const rows = await db
    .select({
      id: schema.topics.id,
      courseId: schema.topics.course_id,
      courseName: schema.courses.name,
      seq: schema.topics.seq,
      title: schema.topics.title,
      summary: schema.topics.summary,
      coreContent: schema.topics.core_content,
      theoryRefs: schema.topics.theory_refs,
      caseRefs: schema.topics.case_refs,
      abilities: schema.topics.target_abilities,
      studyMedia: schema.topics.study_media,
      design: schema.topics.design,
      modeKey: schema.topics.mode_key,
      status: schema.topics.status,
      modeName: schema.modes.name,
      stages: schema.modes.stages,
      objectives: schema.modes.objectives,
      world: schema.modes.world,
      modeStatus: schema.modes.status,
      modeTenant: schema.modes.tenant_id,
    })
    .from(schema.topics)
    .leftJoin(schema.courses, eq(schema.courses.id, schema.topics.course_id))
    .leftJoin(
      schema.modes,
      and(
        eq(schema.modes.key, schema.topics.mode_key),
        // 同一 key 可能有平台内置与本校自有两条：本校那条优先，靠 tenant 匹配让 join 落到它
        visibleScope(schema.modes.tenant_id, query.tenantId),
      ),
    )
    .where(and(...filters))
    .orderBy(asc(schema.topics.course_id), asc(schema.topics.seq), asc(schema.topics.created_at))

  return rows
    .filter((row) => row.courseId)
    .map((row) => ({
      id: row.id,
      courseId: row.courseId,
      courseName: row.courseName ?? null,
      seq: row.seq ?? null,
      title: row.title,
      summary: row.summary ?? null,
      modeKey: row.modeKey ?? null,
      modeName: row.modeName ?? null,
      status: toLessonStatus(row.status),
      // 模式停用或不存在时退回空编排：界面据此显示「这个模式不可用」，而不是崩
      stages: row.modeStatus === 'active' ? ((row.stages ?? []) as Stage[]) : [],
      objectives: (row.objectives ?? []) as LearningObjective[],
      hasWorld: Boolean(row.world),
      coreContent: row.coreContent ?? null,
      theoryRefs: toStringList(row.theoryRefs),
      caseRefs: toStringList(row.caseRefs),
      abilities: toAbilities(row.abilities),
      // 这里只做结构整形，不做收口：收口要查介质定义与目标表，
      // 那是 study-media 的职责。列表页只回「存了什么」，不替它判「算不算数」。
      studyMedia: toStudyMedia(row.studyMedia),
      hasDesign: row.design !== null && row.design !== undefined,
    }))
}

const toStringList = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [])
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim())

const toAbilities = (value: unknown): { name: string; weight: number }[] =>
  (Array.isArray(value) ? value : [])
    .filter((item) => Boolean(item) && typeof (item as { name?: unknown }).name === 'string')
    .map((item) => ({
      name: (item as { name: string }).name,
      weight: Number((item as { weight?: unknown }).weight ?? 0) || 0,
    }))

const toStudyMedia = (
  value: unknown,
): { mediumKey: string; objectiveKeys: string[]; focus: string | null; intent: string | null }[] =>
  (Array.isArray(value) ? value : [])
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null
      const item = entry as { mediumKey?: unknown; objectiveKeys?: unknown; focus?: unknown; intent?: unknown }
      const mediumKey = typeof item.mediumKey === 'string' ? item.mediumKey.trim() : ''
      if (!mediumKey) return null
      return {
        mediumKey,
        objectiveKeys: toStringList(item.objectiveKeys),
        focus: typeof item.focus === 'string' && item.focus.trim() ? item.focus.trim() : null,
        intent: typeof item.intent === 'string' && item.intent.trim() ? item.intent.trim() : null,
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)

export async function loadLesson(input: {
  tenantId: string
  lessonId: string
}): Promise<LessonBrief | null> {
  const [row] = await listLessons({ tenantId: input.tenantId, lessonIds: [input.lessonId] })
  return row ?? null
}

/**
 * 在课程下新增一次课。seq 不传就排到末尾（max+1），最短是 1。
 *
 * 只允许绑定「本校可用且启用」的模式：绑一个不存在的模式，这次课
 * 从备课到发码全是死路，而这错误在保存那一刻就能拦住。
 */
export async function createLesson(input: {
  tenantId: string
  courseId: string
  title: string
  modeKey: string
  summary?: string | null
  seq?: number | null
  status?: LessonStatus
  /** 这次课的核心内容（生成器读的那一列）；不传就是空壳课次 */
  coreContent?: string | null
  theoryRefs?: string[]
  caseRefs?: string[]
  abilities?: { name: string; weight: number }[]
}): Promise<string> {
  const title = input.title.trim().slice(0, 255)
  if (!title) throw new Error('这次课要有个标题')
  const db = await getDb()

  const [course] = await db
    .select({ id: schema.courses.id })
    .from(schema.courses)
    .where(and(eq(schema.courses.id, input.courseId), eq(schema.courses.tenant_id, input.tenantId)))
    .limit(1)
  if (!course) throw new Error('课程不存在或不属于本校')

  const [mode] = await db
    .select({ key: schema.modes.key })
    .from(schema.modes)
    .where(
      and(
        eq(schema.modes.key, input.modeKey),
        eq(schema.modes.status, 'active'),
        visibleScope(schema.modes.tenant_id, input.tenantId),
      ),
    )
    .limit(1)
  if (!mode) throw new Error('找不到这个教学模式，或它已停用')

  let seq = input.seq ?? null
  if (!seq) {
    const [last] = await db
      .select({ max: sql<number>`coalesce(max(${schema.topics.seq}), 0)::int` })
      .from(schema.topics)
      .where(eq(schema.topics.course_id, input.courseId))
    seq = Number(last?.max ?? 0) + 1
  }

  const id = newId()
  await db.insert(schema.topics).values({
    id,
    tenant_id: input.tenantId,
    course_id: input.courseId,
    seq,
    mode_key: input.modeKey,
    title,
    summary: input.summary?.trim() || null,
    core_content: input.coreContent?.trim() || null,
    theory_refs: input.theoryRefs?.length ? input.theoryRefs : null,
    case_refs: input.caseRefs?.length ? input.caseRefs : null,
    target_abilities: input.abilities?.length ? input.abilities : null,
    status: input.status ?? 'ready',
  })
  return id
}

export async function updateLesson(input: {
  tenantId: string
  lessonId: string
  title?: string
  summary?: string | null
  modeKey?: string
  seq?: number
  status?: LessonStatus
  coreContent?: string | null
  theoryRefs?: string[]
  caseRefs?: string[]
  abilities?: { name: string; weight: number }[]
}): Promise<void> {
  const db = await getDb()
  const patch: Partial<typeof schema.topics.$inferInsert> = { updated_at: new Date() }
  if (input.title !== undefined) {
    const title = input.title.trim().slice(0, 255)
    if (!title) throw new Error('这次课要有个标题')
    patch.title = title
  }
  if (input.summary !== undefined) patch.summary = input.summary?.trim() || null
  if (input.coreContent !== undefined) patch.core_content = input.coreContent?.trim() || null
  if (input.theoryRefs !== undefined) patch.theory_refs = input.theoryRefs.length ? input.theoryRefs : null
  if (input.caseRefs !== undefined) patch.case_refs = input.caseRefs.length ? input.caseRefs : null
  if (input.abilities !== undefined) patch.target_abilities = input.abilities.length ? input.abilities : null
  if (input.modeKey !== undefined) {
    const [mode] = await db
      .select({ key: schema.modes.key })
      .from(schema.modes)
      .where(
        and(
          eq(schema.modes.key, input.modeKey),
          eq(schema.modes.status, 'active'),
          visibleScope(schema.modes.tenant_id, input.tenantId),
        ),
      )
      .limit(1)
    if (!mode) throw new Error('找不到这个教学模式，或它已停用')

    // 换模式必须清掉学习介质清单：清单里的 objectiveKeys 指向旧模式的教学目标，
    // 留在库里只会让每一项都被收口判成「不属于这次课」而静默丢弃——
    // 教师看到的是「我配好的四份材料不见了」，而界面上没有任何线索说为什么。
    //
    // 但只在模式真的变了时才清：编辑表单每次都会提交 modeKey（它是个下拉框，
    // 不选也带着当前值），照「提交了就清」实现，教师改一句摘要就会丢掉整份清单。
    const [current] = await db
      .select({ modeKey: schema.topics.mode_key })
      .from(schema.topics)
      .where(and(eq(schema.topics.id, input.lessonId), eq(schema.topics.tenant_id, input.tenantId)))
      .limit(1)
    if (current && current.modeKey !== input.modeKey) patch.study_media = null
    patch.mode_key = input.modeKey
  }
  if (input.seq !== undefined) patch.seq = Math.max(1, Math.trunc(input.seq))
  if (input.status !== undefined) patch.status = input.status

  await db
    .update(schema.topics)
    .set(patch)
    .where(and(eq(schema.topics.id, input.lessonId), eq(schema.topics.tenant_id, input.tenantId)))
}

/**
 * 删一次课。
 *
 * 只删课次记录本身：已经备好的材料（lesson_preps / medium_instances）不级联删除。
 * 理由是那些是教师花了几分钟模型时间产出的东西，删一次课就一起蒸发，
 * 而「不加确认就删」这件事在课堂数据上不该发生。材料册里会显示为孤儿，
 * 教师能看见并单独撤掉。
 */
export async function removeLesson(input: { tenantId: string; lessonId: string }): Promise<void> {
  const db = await getDb()
  await db
    .update(schema.topics)
    .set({ course_id: null, mode_key: null, status: 'draft', updated_at: new Date() })
    .where(and(eq(schema.topics.id, input.lessonId), eq(schema.topics.tenant_id, input.tenantId)))
}

// ---------------------------------------------------------------------------
// 班级 → 课程 → 课次
// ---------------------------------------------------------------------------

/**
 * 一个班能上的课次：它那门课程里已经排定（ready）的那些。
 *
 * 学生端、上课台、发码列表都用这一个函数，避免三处各写一遍
 * 「class → course → topics」的 join 而后各漏一个 status 条件。
 */
export async function lessonsForClass(input: {
  tenantId: string
  classId: string
}): Promise<{ courseName: string | null; lessons: LessonBrief[] }> {
  const db = await getDb()
  const [klass] = await db
    .select({ id: schema.classes.id, courseId: schema.classes.course_id })
    .from(schema.classes)
    .where(and(eq(schema.classes.id, input.classId), eq(schema.classes.tenant_id, input.tenantId)))
    .limit(1)
  if (!klass?.courseId) return { courseName: null, lessons: [] }

  const [course] = await db
    .select({ name: schema.courses.name })
    .from(schema.courses)
    .where(eq(schema.courses.id, klass.courseId))
    .limit(1)

  const lessons = await listLessons({
    tenantId: input.tenantId,
    courseId: klass.courseId,
    onlyReady: true,
  })
  return { courseName: course?.name ?? null, lessons }
}

/**
 * 这个班这次要上的是哪一次课：按模式找这门课里最近一次「还没上过」的课次。
 *
 * 用在「学生没扫码、直接从班级列表点进来」这条路上：他要读的材料
 * 与教师备好的那一份必须是同一次课。找不到就直接返回 null——
 * 宁可现场生成，也不能猜一次错的课把别人的备课材料发给他。
 *
 * 判定「上过」用 sessions.topic_id 是否已经存在：同一次课重复开新局是允许的
 * （学生重做、教师演示），所以只用来在多个同模式的课次里挑一个，
 * 不是硬性去重。
 */
export async function resolveLessonForClass(input: {
  tenantId: string
  classId: string
  modeKey: string
}): Promise<string | null> {
  const { lessons } = await lessonsForClass({ tenantId: input.tenantId, classId: input.classId })
  const candidates = lessons.filter((lesson) => lesson.modeKey === input.modeKey)
  if (!candidates.length) return null
  if (candidates.length === 1) return candidates[0].id

  const db = await getDb()
  const used = await db
    .select({ topicId: schema.sessions.topic_id, c: sql<number>`count(*)::int` })
    .from(schema.sessions)
    .where(
      and(
        eq(schema.sessions.class_id, input.classId),
        inArray(
          schema.sessions.topic_id,
          candidates.map((lesson) => lesson.id),
        ),
      ),
    )
    .groupBy(schema.sessions.topic_id)
  const countOf = new Map(used.map((row) => [row.topicId, Number(row.c)]))

  // 没人上过的排前面，其次按序位：这样「第 3 次课还没人开过」会先被选中
  const sorted = [...candidates].sort(
    (a, b) => (countOf.get(a.id) ?? 0) - (countOf.get(b.id) ?? 0) || (a.seq ?? 0) - (b.seq ?? 0),
  )
  return sorted[0]?.id ?? null
}
