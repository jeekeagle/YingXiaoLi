// ---------------------------------------------------------------------------
// 数据体检：确认数据目录可打开、每张表可读、关键资产没被清空。
//
// 什么时候用：
//   · 服务启动后页面报数据库错误，先跑这个区分「库坏了」与「代码坏了」
//   · 迁移 / 播种 / 批量生成介质之后，确认数据真的在
//   · 怀疑数据目录被写坏（本脚本会给出症状，不负责修复）
//
// 收尾走 closeDb()：PGlite 的检查点异步落盘，process.exit 硬杀会留下坏 WAL。
// ---------------------------------------------------------------------------
import { getDb, closeDb, databaseMode } from '../src/db/client'
import { sql } from 'drizzle-orm'

const TABLES = [
  'tenants', 'users', 'memberships', 'classes', 'enrollments',
  'agents', 'theories', 'cases', 'styles', 'medium_defs', 'medium_instances',
  'roles', 'crowds', 'topics', 'modes', 'sessions', 'messages',
  'system_configs', 'invocation_logs', 'user_sessions', 'admin_audit_logs',
]

/** 关键资产的最低行数——低于这个数说明资产被意外清空，不是「本来就没有」 */
const FLOORS: Record<string, number> = {
  tenants: 2, users: 1, agents: 1, theories: 1, styles: 1, medium_defs: 1, modes: 1,
}

async function main() {
  console.log(`驱动: ${databaseMode()}`)
  const db = await getDb()
  const problems: string[] = []
  const counts: Record<string, number> = {}

  for (const table of TABLES) {
    try {
      const result = await db.execute(sql.raw(`select count(*)::int as c from ${table}`))
      const count = Number((result as any).rows?.[0]?.c ?? (result as any)[0]?.c ?? 0)
      counts[table] = count
      const floor = FLOORS[table]
      const low = floor !== undefined && count < floor
      console.log(`${table.padEnd(22)} ${String(count).padStart(5)}${low ? `  ✗ 低于下限 ${floor}` : ''}`)
      if (low) problems.push(`${table} 只有 ${count} 行，低于下限 ${floor}`)
    } catch (error: any) {
      problems.push(`${table} 读取失败：${error?.message?.slice(0, 120)}`)
      console.log(`${table.padEnd(22)}     ✗ ${error?.message?.slice(0, 90)}`)
    }
  }

  // 介质不能是空壳：内容短于 100 字节的几乎一定是生成失败留下的残骸
  const media = await db.execute(sql.raw(
    `select count(*)::int as total,
            count(*) filter (where length(coalesce(content::text, '')) < 100)::int as tiny
     from medium_instances`,
  ))
  const mediaRow = (media as any).rows?.[0] ?? (media as any)[0]
  console.log(`介质健康              共 ${mediaRow.total} 份，空壳 ${mediaRow.tiny} 份`)
  if (Number(mediaRow.tiny) > 0) problems.push(`有 ${mediaRow.tiny} 份介质内容不足 100 字节`)

  await closeDb()

  if (problems.length) {
    console.log('\n=== 问题 ===')
    problems.forEach((p) => console.log(' ✗', p))
    process.exitCode = 1
  } else {
    console.log('\n全部表可读，关键资产齐全。')
  }
}

main().catch(async (error) => {
  console.error('体检失败：', error?.message ?? error)
  // 打开就失败通常意味着数据目录损坏（坏 WAL / 检查点不完整），
  // 这时不要 closeDb——实例根本没起来，调用 close 只会掩盖真实错误。
  process.exitCode = 2
})
