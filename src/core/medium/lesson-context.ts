// ---------------------------------------------------------------------------
// 课次资料加载：把 topics 表里教师排课的内容取出来，交给资料包
//
// topics 上有四列是教师排课时写的内容：summary / core_content /
// theory_refs / case_refs。它们决定了「同样一个模式，第 3 次课和第 7 次课
// 到底差在哪」——但在这之前没有任何一条链路读过它们，生成器拿到的只有
// 模式名与市场刻度，于是同一模式的两次课备出来是同一份材料。
//
// 这个模块只做一件事：把课次内容查出来、查全，变成 buildSessionBrief 能用的
// LessonContext。备课（lesson-prep）与运行时（session-service）共用它——
// 和资料包一样，两处各查一遍迟早对不上。
//
// ── 为什么按名称查理论 / 案例，而不是存 id ──
//
// theory_refs / case_refs 存的是名称（见 marketing-seeds 的 CaseSeed.theory_refs）。
// 名称在这里是稳定的教学标识：教师在界面上认的是「STP 理论」这五个字，
// 不是某个 uuid。代价是查不到就跳过——宁可少一条理论，也不能让
// 材料里出现一条库里没有的「理论」。
// ---------------------------------------------------------------------------

import { and, eq, inArray } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import type { LessonAssetRef, LessonContext } from './session-brief'

interface TopicContentRow {
  id: string
  seq: number | null
  title: string
  summary: string | null
  core_content: string | null
  theory_refs: unknown
  case_refs: unknown
  target_abilities: unknown
  course_id: string | null
}

const toNames = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [])
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim())

/**
 * 取一次课的教学内容。
 *
 * 查不到课次（学生从模式列表直接进来、没经过任何课次）时返回 null：
 * 资料包据此退化成「只有会话事实」的那一支，不会报错也不会编内容。
 */
export async function loadLessonContext(input: {
  topicId: string
  /** 归属学校：理论 / 案例可能各校自建，查的时候要收窄 */
  tenantId?: string | null
}): Promise<LessonContext | null> {
  const db = await getDb()
  const [row] = await db
    .select({
      id: schema.topics.id,
      seq: schema.topics.seq,
      title: schema.topics.title,
      summary: schema.topics.summary,
      core_content: schema.topics.core_content,
      theory_refs: schema.topics.theory_refs,
      case_refs: schema.topics.case_refs,
      target_abilities: schema.topics.target_abilities,
      course_id: schema.topics.course_id,
    })
    .from(schema.topics)
    .where(eq(schema.topics.id, input.topicId))
    .limit(1)
  if (!row) return null

  const theoryNames = toNames(row.theory_refs)
  const caseNames = toNames(row.case_refs)
  const abilities = (Array.isArray(row.target_abilities) ? row.target_abilities : [])
    .filter((item): item is { name: string; weight: number } =>
      Boolean(item) && typeof (item as { name?: unknown }).name === 'string')
    .map((item) => ({ name: item.name, weight: Number(item.weight ?? 0) || 0 }))

  // 只有真的引用了才查库：两次课没绑理论时不必多打两条查询
  const [courseName, theories, cases] = await Promise.all([
    row.course_id
      ? db.select({ name: schema.courses.name }).from(schema.courses).where(eq(schema.courses.id, row.course_id)).limit(1)
          .then((rows) => rows[0]?.name ?? null)
      : Promise.resolve(null),
    theoryNames.length ? loadTheoryRefs(theoryNames, input.tenantId) : Promise.resolve([]),
    caseNames.length ? loadCaseRefs(caseNames, input.tenantId) : Promise.resolve([]),
  ])

  return {
    label: row.seq ? `第 ${row.seq} 次课 · ${row.title}` : row.title,
    courseName,
    summary: row.summary,
    coreContent: row.core_content,
    theories,
    cases,
    abilities,
  }
}

/**
 * 理论条目 → 生成器读得懂的摘要。
 *
 * 只带核心问题与框架步骤名，不带 pitfalls / applicable 全文：
 * 资料包给的是「这条理论长什么样」，一份教学页要展开到什么程度由生成器自己决定。
 * 全量塞进去会让资料包体积失控，而 14000 token 的教学页本来就要跑 200 秒以上。
 */
async function loadTheoryRefs(names: string[], tenantId?: string | null): Promise<LessonAssetRef[]> {
  const db = await getDb()
  const rows = await db
    .select({
      name: schema.theories.name,
      coreQuestion: schema.theories.core_question,
      framework: schema.theories.framework,
      domain: schema.theories.domain,
    })
    .from(schema.theories)
    .where(and(inArray(schema.theories.name, names), eq(schema.theories.status, 'active')))

  const byName = new Map(rows.map((row) => [row.name, row]))
  // 按教师填的顺序返回，而不是查库顺序：他排的先后就是材料里的先后
  return names
    .map((name) => byName.get(name))
    .filter((row): row is NonNullable<typeof row> => Boolean(row))
    .map((row) => ({
      name: row.name,
      gist: row.coreQuestion?.trim() || `${row.domain}领域的理论`,
      points: (Array.isArray(row.framework) ? row.framework : [])
        .map((step) => (step as { name?: unknown }).name)
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 6),
    }))
}

/**
 * 案例条目 → 生成器读得懂的摘要。
 *
 * 只给处境与决策点，不给 outcome：结局是教师留着在复盘时揭晓的，
 * 课前材料里出现结局，学生做决策时就不再是自己判断了。
 */
async function loadCaseRefs(names: string[], tenantId?: string | null): Promise<LessonAssetRef[]> {
  const db = await getDb()
  const rows = await db
    .select({
      name: schema.cases.name,
      company: schema.cases.company,
      industry: schema.cases.industry,
      situation: schema.cases.situation,
      decisionPoints: schema.cases.decision_points,
    })
    .from(schema.cases)
    .where(and(inArray(schema.cases.name, names), eq(schema.cases.status, 'active')))

  const byName = new Map(rows.map((row) => [row.name, row]))
  return names
    .map((name) => byName.get(name))
    .filter((row): row is NonNullable<typeof row> => Boolean(row))
    .map((row) => ({
      name: row.name,
      gist: row.situation?.trim() || `${row.company ?? ''}（${row.industry ?? '未注明行业'}）`,
      points: (Array.isArray(row.decisionPoints) ? row.decisionPoints : [])
        .map((point) => (point as { question?: unknown }).question)
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 4),
    }))
}

export type { LessonContext, LessonAssetRef }
export type { TopicContentRow }
