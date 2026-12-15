// ---------------------------------------------------------------------------
// 冒烟：会话级智能体版本锁定（需要真库，不进 node:test）
//
//   npm run smoke:agents
//
// 走一遍「开一局把人格钉住 → 后台派生出新版本 → 会话仍用旧版本」，
// 顺带验证缺 key 时的回写补钉。跑完把自己造的会话与新版本清掉。
// ---------------------------------------------------------------------------

import assert from 'node:assert/strict'
import { and, desc, eq } from 'drizzle-orm'
import { getDb, schema } from '../src/db/client'
import { createSession, loadSessionBundle } from '../src/core/experiment/session-service'
import { createSessionAgentLoader, pinVersionsForMode, resolveActiveVersions, type AgentVersionMap } from '../src/core/runtime/session-agents'
import type { Stage } from '../src/core/types'

const STUDENT = 'SMOKE-VERSION-LOCK'

async function main() {
  const db = await getDb()
  const [mode] = await db
    .select()
    .from(schema.modes)
    .where(and(eq(schema.modes.key, 'pricing_lab'), eq(schema.modes.status, 'active')))
    .limit(1)
  assert.ok(mode, '库里没有 pricing_lab 模式，先 npm run db:seed')

  const stages = (mode.stages ?? []) as Stage[]
  const roleKeys = [...new Set(stages.flatMap((stage) => stage.roles ?? []))]
  const expected = await pinVersionsForMode(stages, roleKeys)
  assert.ok(Object.keys(expected).length > 0, '模式没有挂任何智能体，钉不住版本')

  const sessionId = await createSession({ modeKey: 'pricing_lab', studentId: STUDENT, studentName: '版本锁定冒烟' })
  let derivedId: string | null = null
  try {
    // 1. 建会话时已经写入版本表
    const bundle = await loadSessionBundle(sessionId)
    const pinned = (bundle.session.agent_versions ?? null) as AgentVersionMap | null
    assert.ok(pinned, 'sessions.agent_versions 为空')
    for (const [key, version] of Object.entries(expected)) {
      assert.equal(pinned![key], version, `${key} 未钉住，期望 v${version}`)
    }
    console.log(`[1] 开一局钉住 ${Object.keys(pinned!).length} 位：${JSON.stringify(pinned)}`)

    // 2. 后台给其中一个智能体派生新版本
    const targetKey = Object.keys(pinned!)[0]
    const [base] = await db
      .select()
      .from(schema.agents)
      .where(eq(schema.agents.key, targetKey))
      .orderBy(desc(schema.agents.version))
      .limit(1)
    assert.ok(base, `找不到智能体 ${targetKey}`)
    derivedId = crypto.randomUUID()
    await db.insert(schema.agents).values({
      ...base,
      id: derivedId,
      base_agent_id: base.id,
      version: base.version + 1,
      status: 'active',
      source: 'teacher',
      author: 'smoke',
    })
    console.log(`[2] 派生出 ${targetKey} v${base.version + 1}`)

    // 3. 会话仍按钉住的版本加载
    const loader = createSessionAgentLoader(sessionId, pinned)
    const agent = await loader(targetKey)
    assert.equal(agent.version, pinned![targetKey], '会话里的人格版本漂移了')
    console.log(`[3] 会话仍用 ${targetKey} v${agent.version}（不是 v${base.version + 1}）`)

    // 4. 旧会话（版本表为空）缺 key 时按 active 加载并回写补钉
    const fresh = await resolveActiveVersions([targetKey])
    const legacyLoader = createSessionAgentLoader(sessionId, {})
    const first = await legacyLoader(targetKey)
    assert.equal(first.version, fresh[targetKey], '缺 key 时应按 active 加载')
    await new Promise((resolve) => setTimeout(resolve, 50))
    const [row] = await db
      .select({ current: schema.sessions.agent_versions })
      .from(schema.sessions)
      .where(eq(schema.sessions.id, sessionId))
      .limit(1)
    const backfilled = (row?.current ?? {}) as AgentVersionMap
    assert.equal(backfilled[targetKey], first.version, '缺 key 时没有回写补钉')
    console.log(`[4] 空版本表已回写补钉：${targetKey} v${backfilled[targetKey]}`)
  } finally {
    await db.delete(schema.messages).where(eq(schema.messages.session_id, sessionId))
    await db.delete(schema.sessions).where(eq(schema.sessions.id, sessionId))
    if (derivedId) await db.delete(schema.agents).where(eq(schema.agents.id, derivedId))
    console.log('[✓] 清理完成')
  }

  console.log('版本锁定冒烟通过')
  // PGlite 持有文件句柄，跑完显式退出，否则进程挂住
  process.exit(0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
