// ---------------------------------------------------------------------------
// 单份介质试生成：验证「资料 → 生成器 → 契约/门禁 → 落库」整条链路
//
//   npm run medium:try -- --medium infographic --theory 价格歧视理论
//   npm run medium:try -- --medium quiz --case 瑞幸
//   npm run medium:try -- --medium lesson_page --theory STP 理论 --style swiss-grid
//
// 批量预生成见 scripts/generate-demo-media.ts。
// ---------------------------------------------------------------------------

import './load-env'
import { eq } from 'drizzle-orm'
import { getDb, schema } from '../src/db/client'
import { generateMedium, MediumError } from '../src/core/medium/service'
import { loadAgent } from '../src/core/runtime/agent-repository'

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index > -1 ? process.argv[index + 1] : undefined
}

async function main() {
  const mediumKey = arg('medium') ?? 'infographic'
  const theoryName = arg('theory')
  const caseName = arg('case')
  const styleOverride = arg('style')

  const db = await getDb()
  const [definition] = await db.select().from(schema.mediumDefs).where(eq(schema.mediumDefs.key, mediumKey)).limit(1)
  if (!definition) throw new Error(`库里没有介质定义 ${mediumKey}，先 npm run db:seed`)

  let source: string | null = null
  if (theoryName) {
    const [row] = await db.select().from(schema.theories).where(eq(schema.theories.name, theoryName)).limit(1)
    if (!row) throw new Error(`没有名为「${theoryName}」的理论`)
    source = `theory:${row.id}`
  } else if (caseName) {
    const rows = await db.select().from(schema.cases)
    const row = rows.find((item) => item.name.includes(caseName))
    if (!row) throw new Error(`没有名称包含「${caseName}」的案例`)
    source = `case:${row.id}`
  }
  if (!source) throw new Error('必须给 --theory 或 --case')

  if (!definition.generator_agent_key) throw new Error(`介质 ${mediumKey} 还没绑定生成器，先在管理端绑定或跑 npm run db:seed`)
  if (!definition.default_style_key) throw new Error(`介质 ${mediumKey} 还没设置默认风格`)

  const agent = await loadAgent(definition.generator_agent_key)
  const styleKey = styleOverride ?? definition.default_style_key

  console.log(`介质 ${definition.name}（${definition.container}）· 资料 ${source} · 风格 ${styleKey} · 生成器 ${agent.key} v${agent.version}`)
  const started = Date.now()
  try {
    const result = await generateMedium({ source, mediumKey, styleKey, agentKey: agent.key, agentVersion: agent.version })
    const seconds = ((Date.now() - started) / 1000).toFixed(1)
    const size = result.html ? `${Buffer.byteLength(result.html, 'utf8')} 字节` : '—'
    console.log(`✓ ${seconds}s · ${result.title} · ${size}${result.retries ? ` · 修正 ${result.retries} 次后过门禁` : ''}`)
    console.log(`  端点 ${result.calls.map((call) => `${call.endpointName}(${call.durationMs}ms)`).join(' → ')}`)
    console.log(`  /media/${result.id}`)
  } catch (error) {
    if (error instanceof MediumError) console.error(`✗ ${error.message}`)
    else console.error(`✗ ${error instanceof Error ? error.message : error}`)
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
