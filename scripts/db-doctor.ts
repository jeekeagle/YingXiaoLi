// ---------------------------------------------------------------------------
// 数据库体检：只诊断，不动数据。
//
// 用法：npm run db:doctor
//
// 为什么需要它：PGlite 打不开时只回一句 `PGlite failed to initialize properly`，
// 这句话既不说明原因，也不告诉你该做什么。而这类故障在这一项目里出现得不算少
// （开发时顺手 kill -9 一下就够了），每次都要人重新想一遍「是磁盘满了、
// 还是进程占着、还是 WAL 坏了」。
//
// 这个脚本只做三件事：能不能打开、里面有没有东西、不能打开时把可选动作列清楚。
// **它绝不删除、不改名、不重建任何目录**——数据目录里有课堂数据，
// 删不删由人决定，不由脚本决定。
// ---------------------------------------------------------------------------

import path from 'node:path'
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const DATA_DIR = process.env.YXL_DATA_DIR || path.join(process.cwd(), 'data', 'pgdata')
const DATABASE_URL = process.env.DATABASE_URL?.trim() || ''

function humanSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`
}

function dirSize(dir: string): number {
  let total = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    try {
      total += entry.isDirectory() ? dirSize(full) : fs.statSync(full).size
    } catch {
      // 单个文件读不到不影响整体判断
    }
  }
  return total
}

async function main() {
  if (DATABASE_URL) {
    console.log('当前使用独立 Postgres（DATABASE_URL 已配置），PGlite 体检不适用。')
    console.log('  DATABASE_URL =', DATABASE_URL.replace(/:\/\/[^@]*@/, '://<已隐藏>@'))
    console.log('  连接不上时请看 Postgres 自己的日志，本脚本不介入。')
    return
  }

  console.log('驱动：PGlite')
  console.log('数据目录：', DATA_DIR)

  if (!fs.existsSync(DATA_DIR)) {
    console.log('\n目录不存在 —— 还没初始化。跑 npm run db:push 建表，再 npm run db:seed 灌种子。')
    return
  }

  const walDir = path.join(DATA_DIR, 'pg_wal')
  const walFiles = fs.existsSync(walDir) ? fs.readdirSync(walDir).filter((f) => /^[0-9A-F]{24}$/.test(f)) : []
  console.log('目录大小：', humanSize(dirSize(DATA_DIR)), `· WAL 段 ${walFiles.length} 个`)

  // 数据目录旁边留档的坏库：列出来，让人知道自己不是第一次遇到
  const siblings = fs
    .readdirSync(path.dirname(DATA_DIR))
    .filter((name) => /^pgdata[.-]/.test(name))
  if (siblings.length) {
    console.log('同目录下还有留档：', siblings.join('、'))
  }

  let db: PGlite | null = null
  try {
    db = new PGlite(DATA_DIR)
    await db.waitReady
    const tables = await db.query<{ n: number }>(
      "select count(*)::int as n from information_schema.tables where table_schema = 'public'",
    )
    const count = Number(tables.rows[0]?.n ?? 0)
    console.log(`\n✓ 可以打开：public schema 有 ${count} 张表。`)

    if (count === 0) {
      console.log('  但一张表都没有 —— 跑 npm run db:push 建表。')
    } else {
      for (const [table, label] of [
        ['courses', '课程'],
        ['topics', '课次'],
        ['classes', '班级'],
        ['lesson_preps', '备课槽位'],
        ['medium_instances', '介质产物'],
      ] as const) {
        try {
          const r = await db.query<{ n: number }>(`select count(*)::int as n from ${table}`)
          console.log(`  ${label.padEnd(5)} ${table.padEnd(18)} ${r.rows[0]?.n ?? 0}`)
        } catch {
          console.log(`  ${label.padEnd(5)} ${table.padEnd(18)} 表不存在（schema 落后，跑 npm run db:push）`)
        }
      }
    }
    await db.close()
  } catch (error) {
    if (db) await db.close().catch(() => undefined)
    const detail = error instanceof Error ? error.message : String(error)
    console.log(`\n✗ 打不开：${detail}`)
    console.log('\n这几乎总是「上一次进程被硬杀，WAL 与控制文件对不上」。可以做的：')
    console.log('  1) 先确认没有服务或脚本还占着这个目录（关掉所有 npm run dev / tsx）。')
    console.log(`  2) 数据可以重灌：把 ${path.basename(DATA_DIR)} 改名留档，再 npm run db:push && npm run db:seed。`)
    console.log('  3) 数据不能丢：整目录备份后，用同版本 Postgres 的 pg_resetwal 修（会丢最后未落盘的事务）。')
    console.log('  4) 路线 2 之后再遇到：跑服务时用 Ctrl-C 停，不要用任务管理器结束任务。')
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
