// ---------------------------------------------------------------------------
// 资产导出（迁移 / 备份 / 交付）
//
// 一个平台能不能被带走，是它成熟度的试纸：数据全在配置表里，就该能一键导成 JSON，
// 换个部署直接导回去。这里只导出「资产」，不导出学生学习记录——
// 学生数据属于学校，不属于配置包。
//
// 口令：设了 YXL_ADMIN_TOKEN 就必须带（query ?token= 或 header x-admin-token）。
// ---------------------------------------------------------------------------

import { NextResponse } from 'next/server'
import { desc } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'

function unauthorized() {
  return NextResponse.json({ error: '需要管理口令：用 header x-admin-token 或 ?token= 传入' }, { status: 401 })
}

export async function GET(request: Request) {
  const expected = process.env.YXL_ADMIN_TOKEN
  if (expected && expected.length >= 16) {
    const url = new URL(request.url)
    const provided = request.headers.get('x-admin-token') ?? url.searchParams.get('token') ?? ''
    if (provided !== expected) return unauthorized()
  }

  const db = await getDb()
  // 同一 key 多版本按版本升序导出，导入时顺序即历史
  const agents = await db.select().from(schema.agents).orderBy(schema.agents.key, schema.agents.version)
  const modes = await db.select().from(schema.modes).orderBy(schema.modes.key)
  const roles = await db.select().from(schema.roles).orderBy(schema.roles.key)
  const crowds = await db.select().from(schema.crowds).orderBy(schema.crowds.key)
  const media = await db.select().from(schema.mediumDefs).orderBy(schema.mediumDefs.key)
  const styles = await db.select().from(schema.styles)
  const theories = await db.select().from(schema.theories)
  const cases = await db.select().from(schema.cases)
  const settings = await db.select().from(schema.systemConfigs)
  const latest = await db.select({ version: schema.invocationLogs.agent_version }).from(schema.invocationLogs).orderBy(desc(schema.invocationLogs.created_at)).limit(1)

  const payload = {
    format: 'yingxiaoli.assets',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    counts: {
      agents: agents.length,
      modes: modes.length,
      roles: roles.length,
      crowds: crowds.length,
      media: media.length,
      styles: styles.length,
      theories: theories.length,
      cases: cases.length,
      settings: settings.length,
    },
    assets: { agents, modes, roles, crowds, media, styles, theories, cases, settings },
    /** 导出不含学生学习记录：sessions / messages / invocation_logs 属于教学数据，单独归档 */
    excluded: ['sessions', 'messages', 'invocation_logs'],
    lastInvocationVersion: latest[0]?.version ?? null,
  }

  const stamp = new Date().toISOString().slice(0, 10)
  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="yingxiaoli-assets-${stamp}.json"`,
      'Cache-Control': 'no-store',
    },
  })
}
