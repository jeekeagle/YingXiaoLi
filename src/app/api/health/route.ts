// ---------------------------------------------------------------------------
// 健康检查（给部署方看的，不是给学生的）
//
// 一个平台「在线」不等于「能用」：数据库可能连不上、模式可能编排坏了、
// 模型端点可能全挂而系统还在跑兜底。这个接口把这些分别报出来，
// 让运维/教师一眼判断「现在能不能上课」，而不是等学生点开一片空白。
// ---------------------------------------------------------------------------

import { NextResponse } from 'next/server'
import { count, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { loadAssemblerCatalog } from '@/core/modes/catalog'
import { validateStages, validateWorld } from '@/core/modes/assembler'
import { CAPABILITY_KEYS, loadAllCapabilities, resolveCredential } from '@/core/runtime/model-capability'
import type { Stage, WorldConfig } from '@/core/types'

export async function GET() {
  const started = Date.now()
  const checks: { name: string; status: 'ok' | 'warn' | 'fail'; detail: string }[] = []

  let dbOk = true
  try {
    const db = await getDb()
    await db.select({ value: count() }).from(schema.sessions)
    checks.push({ name: 'database', status: 'ok', detail: 'PGlite 可读写' })
  } catch (error) {
    dbOk = false
    checks.push({
      name: 'database',
      status: 'fail',
      detail: error instanceof Error ? error.message : '数据库不可用',
    })
  }

  if (dbOk) {
    // 模式编排体检：硬错直接算 fail，因为学生点开会是空页
    try {
      const db = await getDb()
      const [catalog, modes] = await Promise.all([
        loadAssemblerCatalog(),
        db.select().from(schema.modes).where(eq(schema.modes.status, 'active')),
      ])
      let errors = 0
      let warns = 0
      for (const mode of modes) {
        const stages = (mode.stages ?? []) as Stage[]
        const hasWorld = Boolean((mode.world as WorldConfig | null)?.engine)
        for (const issue of [...validateStages(stages, catalog), ...validateWorld(stages, hasWorld)]) {
          if (issue.level === 'error') errors++
          else warns++
        }
      }
      checks.push({
        name: 'modes',
        status: errors ? 'fail' : warns ? 'warn' : 'ok',
        detail: `${modes.length} 个启用模式，${errors} 条硬错、${warns} 条提醒`,
      })
    } catch (error) {
      checks.push({ name: 'modes', status: 'warn', detail: error instanceof Error ? error.message : '编排体检失败' })
    }
  }

  // 模型能力：没有任何可用端点时是 warn 不是 fail——结算与硬检查仍然工作
  try {
    const capabilities = await loadAllCapabilities()
    const status = CAPABILITY_KEYS.map((key) => {
      const config = capabilities[key]
      const ready = config.endpoints.filter(
        (endpoint) => endpoint.enabled && Boolean(resolveCredential(endpoint.apiKey)),
      ).length
      return { key, ready, fallback: config.fallback }
    })
    const llmReady = (status.find((item) => item.key === 'llm')?.ready ?? 0) > 0
    checks.push({
      name: 'model',
      status: llmReady ? 'ok' : 'warn',
      detail: llmReady
        ? status.map((item) => `${item.key}:${item.ready}`).join(' ')
        : '没有可用的语言模型端点：角色与评审不会开口，结算与评分仍然工作',
    })
  } catch (error) {
    checks.push({ name: 'model', status: 'warn', detail: error instanceof Error ? error.message : '模型配置读取失败' })
  }

  const failed = checks.some((check) => check.status === 'fail')
  const warned = checks.some((check) => check.status === 'warn')
  return NextResponse.json(
    {
      status: failed ? 'fail' : warned ? 'degraded' : 'ok',
      service: 'yingxiaoli',
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      checks,
    },
    { status: failed ? 503 : 200, headers: { 'Cache-Control': 'no-store' } },
  )
}
