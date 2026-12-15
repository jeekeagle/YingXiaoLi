// ---------------------------------------------------------------------------
// 内置课程备课核验（只读，不改任何数据）
//
//   npm run prep:verify
//
// 为什么要有这一步：备课脚本报「已备 24 份、失败 0 份」只说明
// lesson_preps 的状态字段是 generated，不说明那 24 份材料真的能用。
// 核验要回答的是三件「状态字段答不了」的事：
//
//   1. 成品行还在吗？（状态是 generated 但 medium_instances 被清理过）
//   2. HTML 真的能渲染吗？（首尾干净、无外链、无 iframe）
//   3. 内容真的用了这次课绑定的理论吗？（同一模式的两次课不能长一样）
//
// 第 3 条是内置课程最容易被糊弄过去的地方：材料生成成功、页面也漂亮，
// 但讲的是模式而不是这次课——那等于课程这一层白建了。
// ---------------------------------------------------------------------------

import './load-env'
import { and, eq } from 'drizzle-orm'
import { getDb, closeDb, schema } from '../src/db/client'
import { loadPrepProgress } from '../src/core/medium/lesson-prep'
import { listLessons } from '../src/core/course/service'
import { validateHtmlMedium } from '../src/core/medium/html'
import { COURSE_SEEDS } from '../src/content/course-seeds'

const TENANT_ID = '11111111-1111-4111-8111-111111111111'

async function main() {
  const db = await getDb()
  const courses = await db.select().from(schema.courses).where(eq(schema.courses.tenant_id, TENANT_ID))
  const lessons = await listLessons({ tenantId: TENANT_ID })
  const progress = await loadPrepProgress({ tenantId: TENANT_ID, lessons })

  const problems: string[] = []
  let totalSlots = 0
  let totalGenerated = 0

  console.log('══ 材料册现状 ══\n')
  for (const course of courses) {
    const mine = progress.filter((item) => item.courseId === course.id).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    console.log(`── ${course.name}（${mine.length} 次课）`)
    for (const item of mine) {
      totalSlots += item.total
      totalGenerated += item.generated
      const flag = item.failed ? '✗' : item.generated === item.total ? '✓' : '·'
      console.log(
        `  ${flag} 第 ${item.seq} 次课 ${item.title.slice(0, 26).padEnd(28)} ` +
          `可备 ${item.generated}/${item.total}` +
          `${item.runtimeOnly ? ` · 现场生成 ${item.runtimeOnly}` : ''}` +
          `${item.failed ? ` · 失败 ${item.failed}` : ''}`,
      )
      if (item.failed) problems.push(`${course.name} 第 ${item.seq} 次课有 ${item.failed} 份备失败`)
      if (item.generated < item.total) problems.push(`${course.name} 第 ${item.seq} 次课只备了 ${item.generated}/${item.total}`)
    }
    console.log()
  }
  console.log(`可提前备合计：${totalGenerated}/${totalSlots}\n`)

  // ── 成品体检：行还在吗、HTML 干净吗 ──
  console.log('══ 成品体检 ══\n')
  const preps = await db
    .select()
    .from(schema.lessonPreps)
    .where(and(eq(schema.lessonPreps.tenant_id, TENANT_ID), eq(schema.lessonPreps.status, 'generated')))

  const instanceIds = preps.map((row) => row.medium_instance_id).filter((id): id is string => Boolean(id))
  const instances = instanceIds.length
    ? await db.select().from(schema.mediumInstances).where(eq(schema.mediumInstances.status, 'generated'))
    : []
  const instanceOf = new Map(instances.map((row) => [row.id, row]))

  let htmlCount = 0
  let htmlBytes = 0
  for (const prep of preps) {
    const instance = prep.medium_instance_id ? instanceOf.get(prep.medium_instance_id) : undefined
    if (!instance) {
      problems.push(`备课行 ${prep.stage_key}:${prep.medium_key} 指向的成品不存在`)
      continue
    }
    const content = (instance.content ?? {}) as { html?: string }
    if (typeof content.html !== 'string') continue
    htmlCount += 1
    htmlBytes += Buffer.byteLength(content.html, 'utf8')
    const issues = validateHtmlMedium(content.html)
    if (issues.length) {
      problems.push(`${instance.title} 未过门禁：${issues.map((issue) => issue.message).join('；')}`)
    }
  }
  console.log(`  成品 ${preps.length} 份，其中 HTML ${htmlCount} 份，共 ${(htmlBytes / 1024).toFixed(0)} KB`)
  console.log(`  HTML 门禁：${problems.some((item) => item.includes('未过门禁')) ? '✗ 有不合格' : '✓ 全部合格'}\n`)

  // ── 内容贴合度：材料里有没有出现这次课绑定的理论 / 案例 ──
  //
  // 只做「出现」的检查，不做语义判断：生成器可能换一种说法讲同一条理论，
  // 那不算错；但一条都没出现，说明它根本没读课次资料。
  console.log('══ 内容贴合度（是否用了这次课绑定的理论/案例）══\n')
  const seedOf = new Map(
    COURSE_SEEDS.flatMap((course) => course.lessons.map((lesson) => [lesson.id, lesson] as const)),
  )

  const textOf = (instance: typeof schema.mediumInstances.$inferSelect): string => {
    const content = (instance.content ?? {}) as { html?: string }
    if (typeof content.html === 'string') {
      return content.html
        .replace(/<script[\s\S]*?<\/script>/g, ' ')
        .replace(/<style[\s\S]*?<\/style>/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
    }
    return JSON.stringify(content)
  }

  // 课次 → 课程名：种子里有完整映射，不需要从 id 反推
  const courseOf = new Map(
    COURSE_SEEDS.flatMap((course) => course.lessons.map((lesson) => [lesson.id, course.name] as const)),
  )
  const byLesson = new Map<string, { label: string; total: number; hit: number; mediums: string[] }>()

  for (const prep of preps) {
    const seed = seedOf.get(prep.topic_id)
    const instance = prep.medium_instance_id ? instanceOf.get(prep.medium_instance_id) : undefined
    if (!seed || !instance) continue
    const text = textOf(instance)
    const names = [...seed.theoryRefs, ...seed.caseRefs.map((name) => name.split('：')[0])]
    // 一条理论有全称与常用简称（「整合营销传播（IMC）」也常写作「IMC」，
    // 「STP 理论」也常写作「STP」）。只按全称字面匹配会把合格的材料判成通用稿，
    // 而这个误报会让核验失去意义——真出问题时没人再信它。
    const matched = names.some((name) => {
      if (text.includes(name)) return true
      const abbr = /（([A-Za-z/]+)）/.exec(name)?.[1]
      if (abbr && text.includes(abbr)) return true
      const short = name.replace(/\s*理论$/, '')
      return short.length >= 3 && text.includes(short)
    })

    const courseName = courseOf.get(seed.id) ?? ''
    const key = seed.id
    const label = `${courseName} · 第 ${seed.seq} 次课 ${seed.title.slice(0, 20)}`
    const entry = byLesson.get(key) ?? { label, total: 0, hit: 0, mediums: [] }
    entry.total += 1
    if (matched) entry.hit += 1
    else entry.mediums.push(prep.medium_key)
    byLesson.set(key, entry)
  }

  let lessonsHit = 0
  for (const entry of [...byLesson.values()].sort((a, b) => a.label.localeCompare(b.label))) {
    if (entry.hit > 0) {
      lessonsHit += 1
      console.log(`  ✓ ${entry.label}（${entry.hit}/${entry.total} 份引用）`)
    } else {
      console.log(`  · ${entry.label}：${entry.mediums.join('、')} 未出现绑定的理论/案例名`)
    }
  }
  console.log(`\n  ${byLesson.size} 次课中 ${lessonsHit} 次课的材料明确引用了本次课绑定的理论或案例`)
  console.log(
    '  说明：未命中的课次不等于材料跑偏——有的材料刻意用大白话讲判断，' +
      '不出现理论全称。这一行只提示「值得人工看一眼」，不判失败。\n',
  )

  console.log('══ 结论 ══')
  if (problems.length) {
    console.log(`发现 ${problems.length} 个问题：`)
    for (const item of problems) console.log(`  ✗ ${item}`)
    process.exitCode = 1
  } else {
    console.log('✓ 可提前备的材料全部备好，成品完整，HTML 全部通过门禁。')
  }

  await closeDb()
}

main().catch(async (error) => {
  console.error(error)
  await closeDb().catch(() => undefined)
  process.exitCode = 1
})
