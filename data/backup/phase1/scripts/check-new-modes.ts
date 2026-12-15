import { PGlite } from '@electric-sql/pglite'

async function main() {
  const db = new PGlite(process.env.YXL_DATA_DIR || 'data/pgdata-fresh')
  await db.waitReady

  const modes = await db.query<{ key: string; name: string; stages: unknown }>(
    `select key, name, stages from modes order by created_at`,
  )
  console.log('模式共', modes.rows.length, '个：')
  for (const row of modes.rows) {
    const stages = Array.isArray(row.stages) ? row.stages : []
    console.log(`  ${row.key}  ${row.name}  阶段 ${stages.length}  ${stages.map((s: { key: string }) => s.key).join(' / ')}`)
  }

  const agents = await db.query<{ key: string; name: string }>(
    `select key, name from agents where key in ('trial_defender','trial_referee','bet_coach','cf_probe') order by key`,
  )
  console.log('新智能体', agents.rows.length, '个：', agents.rows.map((r) => `${r.key}(${r.name})`).join('、'))

  const roles = await db.query<{ key: string }>(
    `select key from roles where key in ('rival_pm','channel_partner','segment_theory','positioning_theory') order by key`,
  )
  console.log('被引用的角色', roles.rows.length, '个：', roles.rows.map((r) => r.key).join('、'))

  const crowd = await db.query<{ key: string; size: number }>(`select key, size from crowds where key = 'mass_market'`)
  console.log('人群 mass_market：', crowd.rows[0]?.size ?? '缺失')

  await db.close()
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
