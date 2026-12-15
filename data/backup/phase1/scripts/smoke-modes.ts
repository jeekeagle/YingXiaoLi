// ---------------------------------------------------------------------------
// 冒烟：库里所有模式的编排体检（需要真库）
//
//   npm run smoke:modes
//
// 编排坏了最迟应该在管理端首页被看见，而不是等学生点开一片空白。
// 这里把种子数据里三个真实模式拉出来跑一遍，确认上线状态是干净的。
// ---------------------------------------------------------------------------

import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import { getDb, schema } from '../src/db/client'
import { loadAssemblerCatalog } from '../src/core/modes/catalog'
import { summarize, validateStages, validateWorld } from '../src/core/modes/assembler'
import { createModeDraft, deleteModeIfUnused } from '../src/core/modes/service'
import { createSeminar, loadSeminar } from '../src/core/seminar/service'
import type { Stage, WorldConfig } from '../src/core/types'

async function main() {
  const db = await getDb()
  const catalog = await loadAssemblerCatalog()
  console.log(`资产目录：${catalog.agents.length} 智能体 / ${catalog.roles.length} 角色 / ${catalog.crowds.length} 人群 / ${catalog.media.length} 介质`)

  const modes = await db.select().from(schema.modes).where(eq(schema.modes.status, 'active'))
  assert.ok(modes.length > 0, '库里没有模式，先 npm run db:seed')

  let failed = 0
  for (const mode of modes) {
    const stages = (mode.stages ?? []) as Stage[]
    const hasWorld = Boolean((mode.world as WorldConfig | null)?.engine)
    const issues = [...validateStages(stages, catalog), ...validateWorld(stages, hasWorld)]
    const stats = summarize(stages, issues)
    const errors = issues.filter((issue) => issue.level === 'error')
    const warns = issues.filter((issue) => issue.level === 'warn')
    console.log(
      `${errors.length ? '✗' : '✓'} ${mode.key}：${stats.enabled}/${stats.stages} 阶段 · ${stats.agents} 智能体` +
        `${hasWorld ? ' · 带世界' : ''}${warns.length ? ` · ${warns.length} 条提醒` : ''}`,
    )
    for (const issue of errors) console.log(`    必须先修：${issue.message}`)
    for (const issue of warns) console.log(`    提醒：${issue.message}`)
    failed += errors.length
  }

  assert.equal(failed, 0, `${failed} 条编排硬错`)

  // 新建空模式的骨架也必须过体检，否则「建好就能用」是空话
  const draftKey = `smoke_draft_${Date.now().toString(36)}`
  await createModeDraft({ key: draftKey, name: '冒烟：新建空模式', kind: 'dialogue' })
  let smokeSessionId: string | null = null
  try {
    const [draft] = await db.select().from(schema.modes).where(eq(schema.modes.key, draftKey)).limit(1)
    const draftStages = (draft.stages ?? []) as Stage[]
    const draftIssues = validateStages(draftStages, catalog)
    const draftErrors = draftIssues.filter((issue) => issue.level === 'error')
    console.log(`${draftErrors.length ? '✗' : '✓'} 新建空模式：${draftStages.length} 个阶段起步，${draftErrors.length} 条硬错`)
    for (const issue of draftErrors) console.log(`    必须先修：${issue.message}`)
    assert.equal(draftErrors.length, 0, '新建出来的骨架不应该有硬错')

    // 新建的对话模式必须真的能开一局：否则「教师能自己排课」只是界面上的说法
    const [withAgent] = await db.select().from(schema.modes).where(eq(schema.modes.key, draftKey)).limit(1)
    const staged = [{ ...draftStages[0], agents: ['seminar_tutor'] }]
    await db.update(schema.modes).set({ stages: staged }).where(eq(schema.modes.id, withAgent.id))
    smokeSessionId = await createSeminar({ modeKey: draftKey, studentId: 'SMOKE-MODE', problem: '冒烟：新建模式能不能开一局' })
    const bundle = await loadSeminar(smokeSessionId)
    assert.equal(bundle.mode.key, draftKey, '会话没有落到新模式上')
    assert.equal(bundle.stage?.agents?.[0], 'seminar_tutor', '阶段编排没有被运行器读到')
    console.log(`✓ 新建模式可开局：会话落在 ${draftKey}，第 1 阶段首个智能体 ${bundle.stage?.agents?.[0]}`)
  } finally {
    if (smokeSessionId) {
      await db.delete(schema.messages).where(eq(schema.messages.session_id, smokeSessionId))
      await db.delete(schema.sessions).where(eq(schema.sessions.id, smokeSessionId))
    }
    await deleteModeIfUnused(draftKey)
    console.log('[✓] 已删掉冒烟模式')
  }

  console.log('编排体检通过')
  // PGlite 持有文件句柄，跑完显式退出，否则进程挂住
  process.exit(0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
