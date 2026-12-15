// ---------------------------------------------------------------------------
// 内置课程备课：把 COURSE_SEEDS 里每一次课的可提前备材料全部生成好
//
//   npm run prep:builtin                 只补缺的（已备好的跳过）
//   npm run prep:builtin -- --force      全部重生成
//   npm run prep:builtin -- --only 1,4   只备指定序位的课次（跨课程）
//   npm run prep:builtin -- --retries 2  每份材料失败后重试次数（默认 1）
//
// ── 为什么串行而不是并发 ──
//
// 与 scripts/generate-demo-media.ts 同一条理由：端点有速率限制，而这些介质
// 动辄 9000–16000 token 输出，并发只会让每一条都更容易被砍断。
// 一份教学页实测 200 秒以上，24 份串行要一个多小时——
// 但「慢一点、全成功」比「快一点、一半失败」有用得多：备失败的课，
// 上课时学生会在第一幕等 200 秒，而那 200 秒本该用来读题。
//
// ── 为什么逐份等待，而不是一次全登记 ──
//
// runKit / startPrep 的设计是「登记后立刻返回，生成在后台跑」，
// 那是给界面用的：教师点一下按钮不能盯着转圈等半小时。
// 脚本没有界面，可以而且应该等：一次把 24 份全登记出去，
// 端点会同时收到 24 个大请求，失败率会显著上升，而且失败了也不便归因。
//
// ── 为什么失败要重试 ──
//
// HTML 介质有硬门禁（完整单文件、内联样式、禁止外链/iframe/form/fetch/storage）。
// 模型偶尔会漏一个 </html>，这类失败带原因重试一次通常就过了。
// 重试仍然失败就落 failed 并把原因打出来——不静默当成完成。
// ---------------------------------------------------------------------------

import './load-env'
import { getDb, closeDb, schema } from '../src/db/client'
import { startPrep, waitPreps, loadPreps } from '../src/core/medium/lesson-prep'
import { COURSE_SEEDS } from '../src/content/course-seeds'
import { and, eq } from 'drizzle-orm'

const TENANT_ID = '11111111-1111-4111-8111-111111111111'

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}
function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : undefined
}

const fmt = (ms: number) => `${(ms / 1000).toFixed(0)}s`

async function main() {
  const force = flag('force')
  const only = arg('only')?.split(',').map((item) => Number(item.trim())).filter((n) => Number.isFinite(n))
  const retries = Math.max(0, Number(arg('retries') ?? 1) || 0)
  const timeoutMs = Math.max(120_000, Number(arg('timeout') ?? 900) * 1000)

  const db = await getDb()
  const started = Date.now()

  // 课程内容以种子为准，但只备库里真的存在的课次：
  // 种子和库不一致时（比如刚改完还没重灌），不去猜库里有什么。
  const rows = await db
    .select({
      id: schema.topics.id,
      courseId: schema.topics.course_id,
      seq: schema.topics.seq,
      title: schema.topics.title,
      modeKey: schema.topics.mode_key,
    })
    .from(schema.topics)
    .where(and(eq(schema.topics.tenant_id, TENANT_ID), eq(schema.topics.status, 'ready')))
  const rowOf = new Map(rows.map((row) => [row.id, row]))

  const targets: { courseName: string; lessonId: string; seq: number; title: string }[] = []
  for (const course of COURSE_SEEDS) {
    for (const lesson of course.lessons) {
      const row = rowOf.get(lesson.id)
      if (!row) {
        console.warn(`  ! 课次「${lesson.title}」不在库里，先跑 npm run db:seed`)
        continue
      }
      if (only?.length && !only.includes(lesson.seq)) continue
      targets.push({ courseName: course.name, lessonId: lesson.id, seq: lesson.seq, title: lesson.title })
    }
  }
  if (!targets.length) {
    console.log('没有要备的课次。')
    await closeDb()
    return
  }

  console.log(`内置备课：${targets.length} 次课 · 逐份串行 · 失败重试 ${retries} 次${force ? ' · 强制重生成' : ''}\n`)

  const summary: { label: string; generated: number; failed: { slot: string; error: string }[] }[] = []

  for (const target of targets) {
    const label = `${target.courseName} · 第 ${target.seq} 次课 · ${target.title}`
    console.log(`── ${label}`)

    // 登记：只取这次课可提前备的全部槽位（不传 slots 就是全部）
    const result = await startPrep({
      tenantId: TENANT_ID,
      topicId: target.lessonId,
      intent: '内置课程的标准备课：按这次课绑定的理论与案例生成，不要写成通用稿。',
      force,
    })
    for (const item of result.started) {
      console.log(`   开始 ${item.stageKey}:${item.mediumKey}（${item.mediumName}）`)
    }
    for (const note of result.skipped) console.log(`   跳过 ${note}`)
    if (!result.started.length) {
      const existing = await loadPreps(TENANT_ID, target.lessonId)
      const done = existing.filter((row) => row.status === 'generated').length
      console.log(`   已备 ${done} 份，无需重做`)
      summary.push({ label, generated: done, failed: [] })
      continue
    }

    // 等这一批全部结束（generating / pending 都算没结束）
    const before = Date.now()
    await waitPreps(TENANT_ID, target.lessonId, { timeoutMs })

    // 重试：只挑 failed 的槽位单独重做，避免把已经成功的也重跑一遍
    for (let attempt = 1; attempt <= retries; attempt += 1) {
      const current = await loadPreps(TENANT_ID, target.lessonId)
      const failed = current.filter((row) => row.status === 'failed')
      if (!failed.length) break
      console.log(`   重试 ${attempt}/${retries}：${failed.map((row) => `${row.stageKey}:${row.mediumKey}`).join('、')}`)
      for (const row of failed) {
        await startPrep({
          tenantId: TENANT_ID,
          topicId: target.lessonId,
          slots: [{ stageKey: row.stageKey, mediumKey: row.mediumKey }],
          intent: '内置课程的标准备课：按这次课绑定的理论与案例生成，不要写成通用稿。',
          force: true,
        })
        await waitPreps(TENANT_ID, target.lessonId, { timeoutMs })
      }
    }

    const final = await loadPreps(TENANT_ID, target.lessonId)
    const generated = final.filter((row) => row.status === 'generated').length
    const failedRows = final
      .filter((row) => row.status !== 'generated')
      .map((row) => ({ slot: `${row.stageKey}:${row.mediumKey}`, error: row.error ?? row.status }))
    console.log(`   完成 ${generated}/${final.length} 份 · ${fmt(Date.now() - before)}`)
    for (const item of failedRows) console.log(`   ✗ ${item.slot}：${item.error}`)
    summary.push({ label, generated, failed: failedRows })
  }

  const totalGenerated = summary.reduce((sum, item) => sum + item.generated, 0)
  const totalFailed = summary.reduce((sum, item) => sum + item.failed.length, 0)
  console.log(`\n══ 备课完成 ${fmt(Date.now() - started)} ══`)
  console.log(`已备 ${totalGenerated} 份，失败 ${totalFailed} 份`)
  if (totalFailed) {
    console.log('\n失败明细：')
    for (const item of summary.filter((entry) => entry.failed.length)) {
      console.log(`  ${item.label}`)
      for (const failure of item.failed) console.log(`    ✗ ${failure.slot}：${failure.error}`)
    }
  }
  await closeDb()
  if (totalFailed) process.exitCode = 1
}

main().catch(async (error) => {
  console.error(error)
  await closeDb().catch(() => undefined)
  process.exitCode = 1
})
