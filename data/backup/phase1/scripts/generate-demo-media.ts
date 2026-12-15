// ---------------------------------------------------------------------------
// 批量预生成演示介质
//
//   npm run demo:media            只补缺的（库里已有同「资料 + 介质 + 风格」就跳过）
//   npm run demo:media -- --force 全部重生成
//   npm run demo:media -- --only lesson_page,quiz  只跑指定介质
//
// 为什么要有这一步：演示时现点「生成」要等 20–60 秒，HTML 介质更久，
// 讲到关键处卡在转圈上很难看。先跑一遍把好东西放进库，演示只需要打开看。
//
// 为什么不做并发：端点有速率限制，而且这些介质动辄 12000 token 输出，
// 并发只会让每一条都更容易被砍断。慢一点、全成功，比快一点、一半失败有用。
// ---------------------------------------------------------------------------

import './load-env'
import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '../src/db/client'
import { generateMedium, MediumError } from '../src/core/medium/service'
import { loadAgent } from '../src/core/runtime/agent-repository'

/**
 * 预生成清单。
 * 覆盖全部 19 种介质——每种至少一份，教学页与讲稿这两个最常用的多给几份，
 * 好让演示时有「同一理论、不同介质」的横向对比可看。
 */
interface PlanItem {
  sourceKind: 'theory' | 'case'
  sourceName: string
  mediumKey: string
  styleKey: string
}

const PLAN: PlanItem[] = [
  // ── 平台原生十种 ──
  { sourceKind: 'theory', sourceName: '价格歧视理论', mediumKey: 'lesson_page', styleKey: 'soft-ui' },
  { sourceKind: 'theory', sourceName: 'STP 理论', mediumKey: 'lesson_page', styleKey: 'swiss-grid' },
  { sourceKind: 'case', sourceName: '瑞幸 × 茅台「酱香拿铁」：品牌联名的爆品逻辑', mediumKey: 'lesson_page', styleKey: 'editorial' },
  { sourceKind: 'theory', sourceName: '锚定效应定价', mediumKey: 'audio_script', styleKey: 'seminar' },
  { sourceKind: 'theory', sourceName: '损失厌恶与前景理论', mediumKey: 'audio_script', styleKey: 'seminar' },
  { sourceKind: 'theory', sourceName: 'STP 理论', mediumKey: 'infographic', styleKey: 'swiss-grid' },
  { sourceKind: 'theory', sourceName: '4P 营销组合', mediumKey: 'infographic', styleKey: 'swiss-grid' },
  { sourceKind: 'theory', sourceName: '价格歧视理论', mediumKey: 'cheat_sheet', styleKey: 'swiss-grid' },
  { sourceKind: 'theory', sourceName: '波特五力模型', mediumKey: 'cheat_sheet', styleKey: 'swiss-grid' },
  { sourceKind: 'theory', sourceName: '锚定效应定价', mediumKey: 'question_deck', styleKey: 'soft-ui' },
  { sourceKind: 'case', sourceName: '三顿半：超即溶咖啡的品类开创与返航计划', mediumKey: 'case_debrief', styleKey: 'editorial' },
  { sourceKind: 'case', sourceName: '东方甄选：知识直播的转型突围', mediumKey: 'case_debrief', styleKey: 'editorial' },
  { sourceKind: 'theory', sourceName: '价格歧视理论', mediumKey: 'plain_language', styleKey: 'blackboard' },
  { sourceKind: 'theory', sourceName: '锚定效应定价', mediumKey: 'plain_language', styleKey: 'blackboard' },
  { sourceKind: 'theory', sourceName: 'STP 理论', mediumKey: 'concept_graph', styleKey: 'seminar' },
  { sourceKind: 'theory', sourceName: '4P 营销组合', mediumKey: 'concept_graph', styleKey: 'seminar' },
  { sourceKind: 'theory', sourceName: '价格歧视理论', mediumKey: 'quiz', styleKey: 'seminar' },
  { sourceKind: 'theory', sourceName: '锚定效应定价', mediumKey: 'quiz', styleKey: 'seminar' },
  { sourceKind: 'case', sourceName: '蜜雪冰城：极致供应链下的低价护城河', mediumKey: 'podcast_script', styleKey: 'seminar' },
  { sourceKind: 'theory', sourceName: '长尾理论', mediumKey: 'lesson_brief', styleKey: 'seminar' },

  // ── 迁移来的九种精品 ──
  { sourceKind: 'theory', sourceName: '价格歧视理论', mediumKey: 'reading', styleKey: 'academic_paper' },
  { sourceKind: 'case', sourceName: '蔚来汽车：从卖车到经营用户企业', mediumKey: 'reading', styleKey: 'academic_paper' },
  { sourceKind: 'theory', sourceName: '损失厌恶与前景理论', mediumKey: 'annotation', styleKey: 'academic_paper' },
  { sourceKind: 'theory', sourceName: '产品生命周期理论', mediumKey: 'timeline', styleKey: 'parallax_editorial' },
  { sourceKind: 'case', sourceName: '拼多多：五环外市场与社交裂变逆袭', mediumKey: 'case_library', styleKey: 'editorial' },
  { sourceKind: 'theory', sourceName: '蓝海战略', mediumKey: 'theory_analysis', styleKey: 'swiss-grid' },
  { sourceKind: 'theory', sourceName: '免费增值定价模式', mediumKey: 'challenge', styleKey: 'swiss-grid' },
  { sourceKind: 'theory', sourceName: '心理账户', mediumKey: 'origin_trace', styleKey: 'ink_wash' },
  { sourceKind: 'case', sourceName: '泡泡玛特：情绪价值与盲盒机制的争议平衡', mediumKey: 'showcase', styleKey: 'glassmorphism_nocturne' },
  { sourceKind: 'theory', sourceName: '心理账户', mediumKey: 'audiobook_script', styleKey: 'seminar' },
]

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : undefined
}

async function main() {
  const force = flag('force')
  const only = arg('only')?.split(',').map((item) => item.trim()).filter(Boolean)
  const plan = only?.length ? PLAN.filter((item) => only.includes(item.mediumKey)) : PLAN

  const db = await getDb()
  const [theories, cases, media, styles, generators] = await Promise.all([
    db.select({ id: schema.theories.id, name: schema.theories.name }).from(schema.theories).where(eq(schema.theories.status, 'active')),
    db.select({ id: schema.cases.id, name: schema.cases.name }).from(schema.cases).where(eq(schema.cases.status, 'active')),
    db.select().from(schema.mediumDefs).where(eq(schema.mediumDefs.status, 'active')),
    db.select({ key: schema.styles.key }).from(schema.styles).where(eq(schema.styles.status, 'active')),
    db.select({ key: schema.agents.key, version: schema.agents.version })
      .from(schema.agents).where(and(eq(schema.agents.status, 'active'), eq(schema.agents.kind, 'generator'))),
  ])
  const existing = await db.select({ medium_key: schema.mediumInstances.medium_key, style_key: schema.mediumInstances.style_key, params: schema.mediumInstances.params }).from(schema.mediumInstances)

  console.log(`预生成计划：${plan.length} 份${force ? '（强制重生成）' : '（跳过已存在的）'}\n`)

  let done = 0
  const failed: { item: string; reason: string }[] = []
  const totalStarted = Date.now()

  for (const [index, item] of plan.entries()) {
    const label = `${String(index + 1).padStart(2, '0')}/${plan.length} ${item.sourceName} · ${item.mediumKey} · ${item.styleKey}`
    const pool = item.sourceKind === 'theory' ? theories : cases
    const source = pool.find((row) => row.name === item.sourceName)
    if (!source) {
      console.log(`· ${label}\n   跳过：知识库里没有「${item.sourceName}」`)
      failed.push({ item: label, reason: '资料不存在' })
      continue
    }
    const definition = media.find((row) => row.key === item.mediumKey)
    if (!definition) {
      console.log(`· ${label}\n   跳过：库里没有介质 ${item.mediumKey}`)
      failed.push({ item: label, reason: '介质不存在' })
      continue
    }
    if (!styles.some((row) => row.key === item.styleKey)) {
      console.log(`· ${label}\n   跳过：库里没有风格 ${item.styleKey}`)
      failed.push({ item: label, reason: '风格不存在' })
      continue
    }
    if (!force) {
      const already = existing.find((row) => {
        const params = (row.params ?? {}) as { sourceId?: string }
        return params.sourceId === source.id && row.medium_key === item.mediumKey && row.style_key === item.styleKey
      })
      if (already) {
        console.log(`· ${label}\n   已有，跳过`)
        done += 1
        continue
      }
    }

    const agent = await loadAgent(definition.generator_agent_key ?? '')
    const started = Date.now()
    process.stdout.write(`· ${label}\n   生成中…`)
    let lastReason = ''
    // 单份失败再试一次：实测失败原因集中在两类瞬时段——端点读超时与
    // fetch failed（本机网络抖动）。同一份重跑通常就过，不必人工介入。
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await generateMedium({
          source: `${item.sourceKind}:${source.id}`,
          mediumKey: item.mediumKey,
          styleKey: item.styleKey,
          agentKey: agent.key,
          agentVersion: agent.version,
        })
        const seconds = ((Date.now() - started) / 1000).toFixed(1)
        const size = result.html ? `${(Buffer.byteLength(result.html, 'utf8') / 1024).toFixed(0)}KB` : ''
        const retryNote = attempt > 1 ? `（第 ${attempt} 次尝试）` : ''
        process.stdout.write(`\r   ✓ ${seconds}s ${size}${result.retries ? ` · 修正 ${result.retries} 次` : ''}${retryNote}  ${result.title}\n`)
        done += 1
        lastReason = ''
        break
      } catch (error) {
        lastReason = error instanceof MediumError ? error.message : error instanceof Error ? error.message : String(error)
        if (attempt === 1) process.stdout.write(`\r   第 1 次失败，重试中…（${lastReason}）`)
      }
    }
    if (lastReason) {
      process.stdout.write(`\r   ✗ ${((Date.now() - started) / 1000).toFixed(1)}s ${lastReason}\n`)
      failed.push({ item: label, reason: lastReason })
    }
  }

  const minutes = ((Date.now() - totalStarted) / 60000).toFixed(1)
  console.log(`\n完成 ${done}/${plan.length} 份，耗时 ${minutes} 分钟`)
  if (failed.length) {
    console.log(`失败 ${failed.length} 项：`)
    for (const item of failed) console.log(`  - ${item.item}：${item.reason}`)
    process.exitCode = 1
  }
}

main()
  .finally(async () => {
    // 统一走 closeDb()：PGlite 持文件锁不关进程不会退；
    // 走 Postgres 时 getPglite() 返回 null，直接 .close() 会崩。
    const { closeDb } = await import('../src/db/client')
    await closeDb()
  })
