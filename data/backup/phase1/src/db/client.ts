// ---------------------------------------------------------------------------
// 数据库连接（服务端专用）
//
// 双驱动：
//   配置 DATABASE_URL  → 独立 PostgreSQL（面向全国使用时的生产形态）
//   未配置             → PGlite 嵌入式 PostgreSQL（本机零部署，课堂与演示用）
//
// 两者都是真 Postgres 引擎，同一份 schema、同一套 SQL。切换只改这里。
// 仅限服务端使用：只在 Server Component / Server Action / 脚本中导入，
// 不导入任何客户端组件（否则会把 PGlite 打进前端包）。
//
// ⚠️ 脚本收尾必须走 closeDb()，绝对不要直接 process.exit()。
//    PGlite 的检查点是异步落盘的，进程被硬杀会留下「控制文件指向的检查点
//    记录不完整」的 WAL，表现为启动时报 `invalid xl_info in checkpoint record`，
//    之后整个数据目录打不开——只有 pg_resetwal 能救（会丢掉最后一批未落盘事务）。
//    2026-12-12 实际踩过：一次 check-accounts.ts 的 process.exit(0) 让全站无法启动。
// ---------------------------------------------------------------------------
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite'
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import path from 'node:path'
import fs from 'node:fs'
import * as schema from './schema'

/**
 * 两个驱动的 query builder 接口完全一致，生成的 SQL 也一致，只差 session 层。
 * 因此对外只暴露一种类型：把 pg 实例按此类型收口，避免每个调用点写联合类型。
 * 这是有意为之的类型收敛，不是「类型撒谎」——Drizzle 的 pg 与 pglite 同源实现。
 */
export type Db = PgliteDatabase<typeof schema>

const DATA_DIR = process.env.YXL_DATA_DIR || path.join(process.cwd(), 'data', 'pgdata')
const DATABASE_URL = process.env.DATABASE_URL?.trim() || ''

declare global {
  // eslint-disable-next-line no-var
  var __yxlDb: Db | undefined
  // eslint-disable-next-line no-var
  var __yxlShutdownHooked: boolean | undefined
  // eslint-disable-next-line no-var
  var __yxlPglite: PGlite | undefined
  // eslint-disable-next-line no-var
  var __yxlPool: pg.Pool | undefined
  // eslint-disable-next-line no-var
  var __yxlDbInit: Promise<Db> | undefined
}

export function databaseMode(): 'postgres' | 'pglite' {
  return DATABASE_URL ? 'postgres' : 'pglite'
}

async function createDb(): Promise<Db> {
  if (DATABASE_URL) {
    const pool = new pg.Pool({
      connectionString: DATABASE_URL,
      // 全国部署时连接数要可控；小规模课堂用默认值也够
      max: Number(process.env.YXL_PG_POOL_MAX) || 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    })
    globalThis.__yxlPool = pool
    return drizzlePg(pool, { schema }) as unknown as Db
  }

  fs.mkdirSync(DATA_DIR, { recursive: true })
  // PGlite 打开数据目录是独占的：上一个进程被强杀后，目录可能短暂处于未释放状态。
  // 这里重试三次（间隔递增），把「重启服务后头几秒整站报错」变成「稍等即恢复」。
  let lastError: unknown
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const pglite = new PGlite(DATA_DIR)
      await pglite.waitReady
      globalThis.__yxlPglite = pglite
      hookShutdown()
      return drizzlePglite(pglite, { schema })
    } catch (error) {
      lastError = error
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 400))
      }
    }
  }
  throw new Error(describeOpenFailure(lastError))
}

/**
 * 把 PGlite 那句「failed to initialize properly」翻成能照着做的说明。
 *
 * 这行字几乎总是同一个原因：上一次进程被硬杀（任务管理器结束任务、
 * 容器 kill -9、IDE 的强制停止），WAL 停在一个控制文件对不上的位置。
 * 而它对使用者毫无信息量——不知道是自己操作错了、磁盘满了，还是数据没了。
 *
 * 所以这里给出三句话：是什么、为什么、怎么办（含确切的命令）。
 * 不自动删除任何目录：那里面有课堂数据，删不删由人决定。
 */
function describeOpenFailure(cause: unknown): string {
  const detail = cause instanceof Error ? cause.message : String(cause)
  const dir = DATA_DIR
  return [
    `数据库打不开：${detail}`,
    '',
    `数据目录：${dir}`,
    '',
    '最常见的原因是上一次进程被强制结束（任务管理器结束任务、kill -9、IDE 强制停止），',
    'PGlite 的检查点没落完，WAL 与控制文件对不上。这不是「代码坏了」，重启也好不了。',
    '',
    '处理办法（按顺序试）：',
    '  1) 确认没有别的进程占着这个目录：关掉所有 npm run dev / 脚本，再试一次。',
    '  2) 跑 npm run db:doctor —— 它只诊断、不删数据，会把能做的事列出来。',
    '  3) 数据可以重灌的话：把 data/pgdata 改名留档，再跑 npm run db:push && npm run db:seed。',
    '  4) 数据不能丢：把目录备份出来，用同版本 Postgres 的 pg_resetwal 救（会丢最后未落盘的事务）。',
    '',
    '下次别硬杀服务：Ctrl-C 会让它把库关干净（见本文件 hookShutdown）。',
  ].join('\n')
}

/**
 * 让 PGlite 能被「正常关掉」，这是数据目录不腐烂的唯一保障。
 *
 * 为什么必须有这一段（本文件开头那条注释的延伸）：
 *   PGlite 的检查点是异步落盘的。脚本里漏了 closeDb() 会坏库，这件事早就写在
 *   开头的警告里；但真正把库弄坏最多的不是脚本，是**服务本身**——
 *   `next dev` / `next start` 收到 Ctrl-C 或 SIGTERM 时没人调 closeDb()，
 *   进程一退，WAL 里最后一批事务就停在一个控制文件对不上的位置，
 *   下次启动直接 `PGlite failed to initialize properly`，整个数据目录报废。
 *   这个仓库 `data/` 下那一串 pgdata.corrupt-* / pgdata.broken-* 就是这么来的。
 *
 * 所以这里挂一次性的信号钩子：收到退出信号先把库关干净，再退出。
 * 只在 PGlite 模式下挂（走 DATABASE_URL 时 Postgres 有自己的崩溃恢复，不需要我们管）。
 *
 * 三个细节：
 *   · `once` 而不是 `on`：连按两次 Ctrl-C 时第二次走系统默认行为，不会被卡住。
 *   · 关库加超时：磁盘卡死时宁可丢最后几笔事务，也不要让窗口关不掉。
 *   · 不在 `exit` 里挂：那个事件里做不了异步操作，PGlite 的 checkpoint 需要 await。
 */
function hookShutdown(): void {
  if (globalThis.__yxlShutdownHooked) return
  globalThis.__yxlShutdownHooked = true

  const shutdown = async (signal: string) => {
    try {
      await Promise.race([
        closeDb(),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ])
    } catch {
      // 关库失败也要退：留着进程只会让人以为服务还在，实际整个站点已经不可用
    }
    // 用 writeSync 写 stderr，不用 console.log：进程 0ms 后就要退出，
    // 标准输出在 Windows 上是异步写入，最后一行日志会丢——而这一行正是
    // 「钩子真的跑了」的唯一凭证。
    try {
      fs.writeSync(2, `[db] 收到 ${signal}，数据库已关闭\n`)
    } catch {
      // 忽略：写不出日志不该影响关库
    }
    process.exit(0)
  }

  // SIGBREAK 也要挂：Windows 的 Ctrl-Break 走这个信号，而 Windows 上
  // SIGTERM 是被模拟成强制终止的（处理函数不会执行），只有 SIGINT / SIGBREAK
  // 能真正跑到我们的代码里。所以 Windows 下「按下 Ctrl-C 就安全」这句话，
  // 靠的就是这两个。
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) {
    process.once(signal, () => {
      void shutdown(signal)
    })
  }
}

/**
 * 获取数据库实例（单例）。
 * 并发首调时共享同一个初始化 Promise，避免重复创建 PGlite 实例（会锁文件）。
 *
 * 失败必须清掉缓存的 Promise：布局与页面会在同一次请求里并发首调，
 * 若初始化因瞬时原因失败（数据目录被短暂占用、IO 抖动），把 rejected Promise
 * 留在全局会让**之后所有请求**都拿到同一个失败——整站永久不可用，
 * 而这类失败本来重试一次就好。
 */
export async function getDb(): Promise<Db> {
  if (globalThis.__yxlDb) return globalThis.__yxlDb
  if (!globalThis.__yxlDbInit) {
    globalThis.__yxlDbInit = createDb().then(
      (db) => {
        globalThis.__yxlDb = db
        return db
      },
      (error) => {
        // 关键：失败即清除，下一次调用会重新尝试，而不是永远复用这个失败
        globalThis.__yxlDbInit = undefined
        throw error
      },
    )
  }
  return globalThis.__yxlDbInit
}

/**
 * 原始 PGlite 实例（建表 / 播种等 DDL 操作用）。
 * 走 Postgres 时返回 null —— 调用方收尾请改用 closeDb()。
 */
export async function getPglite(): Promise<PGlite | null> {
  await getDb()
  return globalThis.__yxlPglite ?? null
}

/**
 * 释放连接。
 * PGlite 单例持有文件锁，不显式关闭进程不会退出；
 * pg.Pool 不关闭，脚本跑完也会挂住。脚本收尾统一调这个。
 */
export async function closeDb(): Promise<void> {
  if (globalThis.__yxlPglite) {
    await globalThis.__yxlPglite.close().catch(() => undefined)
    globalThis.__yxlPglite = undefined
  }
  if (globalThis.__yxlPool) {
    await globalThis.__yxlPool.end().catch(() => undefined)
    globalThis.__yxlPool = undefined
  }
  globalThis.__yxlDb = undefined
  globalThis.__yxlDbInit = undefined
}

export { schema }
