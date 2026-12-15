// ---------------------------------------------------------------------------
// 冒烟：平台级能力（设置 / 每日上限 / 资产导出 / 跨校隔离）
//
//   npm run smoke:platform
//
// 这些事都不能只靠点页面确认：设置写进去没生效、上限没拦住、导出缺表、
// A 校改了设置 B 校跟着变——都是「看起来正常」的错误。跑完把自己写的东西恢复原状。
//
// 收尾必须走 closeDb()：PGlite 的检查点异步落盘，process.exit() 硬杀会留下坏 WAL。
// 2026-12-12 数据目录损坏就是这样来的。
// ---------------------------------------------------------------------------

import assert from 'node:assert/strict'
import { and, eq } from 'drizzle-orm'
import { getDb, schema, closeDb } from '../src/db/client'
import { PLATFORM_TENANT_ID } from '../src/db/schema'
import { loadSettings, saveSettings, checkDailyLimit } from '../src/core/settings/service'
import { createModeDraft, deleteModeIfUnused } from '../src/core/modes/service'
import { createSeminar } from '../src/core/seminar/service'
import { GET as exportRoute } from '../src/app/api/admin/export/route'

/** 冒烟用的假学校：跑完删掉，不留痕迹 */
const PROBE_TENANT = '99999999-9999-4999-8999-999999999999'

async function main() {
  const db = await getDb()

  // ── 1. 设置：写入 → 读回 → 未知键被忽略 ──────────────────────────────
  const before = await loadSettings(PLATFORM_TENANT_ID)
  const { saved, ignored } = await saveSettings(
    {
      'platform.tagline': '冒烟测试的定位',
      'answer.maxLength': 99999,
      'session.dailyLimit': 1,
      'nobody.reads.this': 'x',
    },
    PLATFORM_TENANT_ID,
  )
  assert.deepEqual(saved.sort(), ['answer.maxLength', 'platform.tagline', 'session.dailyLimit'])
  assert.deepEqual(ignored, ['nobody.reads.this'], '未定义的键必须被忽略并如实上报')

  const after = await loadSettings(PLATFORM_TENANT_ID)
  assert.equal(after.platformTagline, '冒烟测试的定位')
  assert.equal(after.answerMaxLength, 8000, '越界值应夹到上限')
  assert.equal(after.dailyLimit, 1)
  console.log(`[1] 设置写入生效：tagline 已改、字数上限夹到 ${after.answerMaxLength}、忽略 ${ignored.length} 个未知键`)

  // ── 2. 跨校隔离：一所学校改了设置，不能改掉平台默认 ──────────────────
  await db
    .insert(schema.tenants)
    .values({ id: PROBE_TENANT, slug: 'smoke-probe', name: '冒烟探针学校', kind: 'school', plan: 'standard', status: 'active' })
    .onConflictDoNothing()

  await saveSettings({ 'platform.tagline': '探针学校自己的定位', 'session.dailyLimit': 9 }, PROBE_TENANT)

  const probe = await loadSettings(PROBE_TENANT)
  const platform = await loadSettings(PLATFORM_TENANT_ID)
  assert.equal(probe.platformTagline, '探针学校自己的定位', '本校覆盖没有生效')
  assert.equal(probe.dailyLimit, 9)
  assert.equal(platform.platformTagline, '冒烟测试的定位', '平台默认被学校覆盖污染了')
  assert.equal(platform.dailyLimit, 1, '平台默认的每日上限被学校改掉了')

  // 未覆盖的键仍要落到平台默认
  assert.equal(probe.answerMaxLength, platform.answerMaxLength, '未覆盖的键应当继承平台默认')
  console.log('[2] 跨校隔离成立：探针学校覆盖 2 项、平台默认未被改动、未覆盖项正常继承')

  // ── 3. 每日上限：第二局必须被拒，且只对该校生效 ─────────────────────
  const draftKey = `smoke_limit_${Date.now().toString(36)}`
  await createModeDraft({ key: draftKey, name: '冒烟：每日上限', kind: 'dialogue' })
  const [draft] = await db.select().from(schema.modes).where(eq(schema.modes.key, draftKey)).limit(1)
  await db
    .update(schema.modes)
    .set({ stages: [{ ...(draft.stages as { key: string }[])[0], agents: ['seminar_tutor'] }] })
    .where(eq(schema.modes.id, draft.id))

  const student = `SMOKE-LIMIT-${Date.now().toString(36)}`
  const scope = { tenantId: PLATFORM_TENANT_ID }
  const first = await createSeminar({ modeKey: draftKey, studentId: student, problem: '第一局，应该被允许', scope })
  let blocked = ''
  try {
    await createSeminar({ modeKey: draftKey, studentId: student, problem: '第二局，应该被拦下', scope })
  } catch (error) {
    blocked = error instanceof Error ? error.message : String(error)
  }
  assert.match(blocked, /达到上限/, '每日上限没有拦住第二局')

  // 同一学号在上限为 0（不限）的学校里不该被拦
  let crossBlocked = ''
  try {
    await checkDailyLimit(student, PROBE_TENANT)
  } catch (error) {
    crossBlocked = error instanceof Error ? error.message : String(error)
  }
  assert.equal(crossBlocked, '', `另一所学校的上限误伤了本校学生：${crossBlocked}`)
  console.log(`[3] 每日上限按校生效：平台租户被拦（${blocked.slice(0, 20)}…），探针学校不受影响`)

  await db.delete(schema.messages).where(eq(schema.messages.session_id, first))
  await db.delete(schema.sessions).where(eq(schema.sessions.id, first))
  await deleteModeIfUnused(draftKey)

  // ── 4. 导出：资产齐全、不含教学数据 ────────────────────────────────
  const response = await exportRoute(new Request('http://localhost/api/admin/export'))
  assert.equal(response.status, 200)
  const payload = (await response.json()) as {
    format: string
    counts: Record<string, number>
    assets: Record<string, unknown[]>
    excluded: string[]
  }
  assert.equal(payload.format, 'yingxiaoli.assets')
  for (const key of ['agents', 'modes', 'roles', 'crowds', 'media', 'settings']) {
    assert.ok(Array.isArray(payload.assets[key]), `导出缺少 ${key}`)
    assert.equal(payload.assets[key].length, payload.counts[key], `${key} 计数与内容不一致`)
  }
  assert.deepEqual(payload.excluded.sort(), ['invocation_logs', 'messages', 'sessions'])
  console.log(
    `[4] 资产导出：${payload.counts.agents} 智能体 / ${payload.counts.modes} 模式 / ${payload.counts.roles} 角色，` +
      `不含 ${payload.excluded.join('、')}`,
  )

  // ── 收尾：恢复原状 ──────────────────────────────────────────────────
  await saveSettings(
    {
      'platform.tagline': before.platformTagline,
      'answer.maxLength': before.answerMaxLength,
      'session.dailyLimit': before.dailyLimit,
    },
    PLATFORM_TENANT_ID,
  )
  await db.delete(schema.systemConfigs).where(eq(schema.systemConfigs.tenant_id, PROBE_TENANT))
  await db.delete(schema.tenants).where(eq(schema.tenants.id, PROBE_TENANT))
  // 探针学校若残留任何设置行，一并清掉
  const leftover = await db
    .select({ id: schema.systemConfigs.id })
    .from(schema.systemConfigs)
    .where(and(eq(schema.systemConfigs.tenant_id, PROBE_TENANT)))
  assert.equal(leftover.length, 0, '探针学校的设置行没有清干净')
  console.log('[✓] 设置已恢复、探针学校已清除')
  console.log('平台级冒烟通过')

  await closeDb()
}

main().catch(async (error) => {
  console.error(error)
  await closeDb().catch(() => undefined)
  process.exitCode = 1
})
