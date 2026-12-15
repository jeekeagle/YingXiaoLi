// ---------------------------------------------------------------------------
// 把已备好的内置课程材料导出成随包数据：npm run prep:export
//
// ── 为什么需要这一步 ──
//
// 备课要调语言模型，一份教学页实测 200 秒以上，24 份串行备完要一小时出头。
// 而部署上线时沙箱里的库是全新的（db:push + db:seed 重建），种子只灌课程与
// 课次，不灌材料——于是线上会是「12 次课都在、材料册全空」。
//
// 教师点「全部重做一遍」要等一小时；不点，学生上课时现场生成也要等 200 秒。
// 两条路都不可接受。所以备好的成品必须跟着包走：导出成 JSON，种子负责灌回去。
//
// ── 导出什么、不导出什么 ──
//
// 只导出 lesson_preps 指向的那 24 份成品，不导出整个 medium_instances：
// 库里还有别的成品（平台示例、演示用介质），它们不属于「内置课程的备课」，
// 一起导出去会把无关内容塞进包，也让这份文件失去「可核对」的性质——
// 24 份对应 24 条备课记录，多一条少一条都能看出来。
//
// 不导出 created_by / 时间戳：这两列随机器与时刻变化，导出去会让每次导出
// 产生无意义的差异，而种子反正要按固定时间写入。
// ---------------------------------------------------------------------------

import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import './load-env'
import { getDb, closeDb, schema } from '../src/db/client'

const OUT_DIR = path.join(process.cwd(), 'src', 'content', 'generated')
const OUT_FILE = path.join(OUT_DIR, 'builtin-preps.json')

interface ExportedInstance {
  id: string
  mediumKey: string
  title: string
  content: unknown
  generatorAgentKey: string | null
  generatorAgentVersion: number | null
  styleKey: string | null
  params: unknown
}

interface ExportedPrep {
  topicId: string
  /** 课堂介质 / 学习介质：两类介质各自占槽，重灌时必须靠它区分 */
  scope: string
  stageKey: string
  mediumKey: string
  intent: string | null
  params: unknown
  instance: ExportedInstance
}

async function main() {
  const db = await getDb()
  const preps = await db.select().from(schema.lessonPreps)
  const instances = await db.select().from(schema.mediumInstances)
  const byId = new Map(instances.map((row) => [row.id, row]))

  const rows: ExportedPrep[] = []
  const missing: string[] = []

  for (const prep of preps) {
    const instance = prep.medium_instance_id ? byId.get(prep.medium_instance_id) : undefined
    if (!instance) {
      missing.push(`${prep.topic_id} / ${prep.stage_key} / ${prep.medium_key}`)
      continue
    }
    rows.push({
      topicId: prep.topic_id,
      scope: prep.scope,
      stageKey: prep.stage_key,
      mediumKey: prep.medium_key,
      intent: prep.intent ?? null,
      params: prep.params ?? null,
      instance: {
        id: instance.id,
        mediumKey: instance.medium_key,
        title: instance.title,
        content: instance.content,
        generatorAgentKey: instance.generator_agent_key ?? null,
        generatorAgentVersion: instance.generator_agent_version ?? null,
        styleKey: instance.style_key ?? null,
        params: instance.params ?? null,
      },
    })
  }

  // 缺成品不算导出失败，但要吵：静默少一份，线上就少一份材料，
  // 而线上的教师只会看到「这次课少了一册」，查不到是导出时漏的。
  if (missing.length) {
    console.error(`✗ 有 ${missing.length} 条备课记录找不到成品，未导出：`)
    for (const item of missing) console.error(`    ${item}`)
    await closeDb()
    process.exitCode = 1
    return
  }

  mkdirSync(OUT_DIR, { recursive: true })
  const payload = {
    note: '内置课程已备好的材料。由 `npm run prep:export` 从数据库导出，种子脚本灌回。勿手改。',
    count: rows.length,
    preps: rows,
  }
  writeFileSync(OUT_FILE, JSON.stringify(payload, null, 1) + '\n', 'utf8')

  const bytes = JSON.stringify(payload).length
  console.log(`✓ 导出 ${rows.length} 份备课材料 → ${path.relative(process.cwd(), OUT_FILE)}（${(bytes / 1024).toFixed(0)} KB）`)
  await closeDb()
}

main().catch(async (error) => {
  console.error(error)
  await closeDb().catch(() => undefined)
  process.exitCode = 1
})
