// ---------------------------------------------------------------------------
// 建表脚本：从 drizzle schema 生成 DDL 并应用。
// 用法：npm run db:push
//
// 不依赖 drizzle-kit，直接用 drizzle 内置的 DDL 能力，保证 schema.ts 是唯一真源。
// 支持双驱动：DATABASE_URL 存在则连独立 Postgres，否则用本地 PGlite。
//
// 三件事：
//   1. 建表（CREATE TABLE IF NOT EXISTS）
//   2. 补列（schema 加字段后旧库必须跟上，否则运行时在查询深处报 column does not exist）
//   3. 删旧唯一索引（多租户改造后，唯一约束从「key」变成「tenant_id + key」，
//      旧的单列唯一索引若留着，学校永远无法创建同 key 的自有资产）
// ---------------------------------------------------------------------------
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'
import path from 'node:path'
import fs from 'node:fs'
import * as schema from '../src/db/schema'

const DATA_DIR = process.env.YXL_DATA_DIR || path.join(process.cwd(), 'data', 'pgdata')
const DATABASE_URL = process.env.DATABASE_URL?.trim() || ''

const q = (name: string) => `"${name.replace(/"/g, '""')}"`

type TableColumn = ReturnType<typeof getTableConfig>['columns'][number]

/**
 * 单列定义。
 * ctx='create' 用于建表（含主键与 NOT NULL），ctx='alter' 用于补列——
 * 补列时无默认值的列不能带 NOT NULL（既有行没有值），有默认值则允许。
 */
function columnDef(col: TableColumn, ctx: 'create' | 'alter' = 'create'): string {
  let def = `${q(col.name)} ${col.getSQLType()}`
  if (ctx === 'create') {
    if (col.primary) def += ' PRIMARY KEY'
    else if (col.notNull) def += ' NOT NULL'
  }

  const d = col.default
  if (d !== undefined && d !== null) {
    if (typeof d === 'number' || typeof d === 'boolean') {
      def += ` DEFAULT ${String(d)}`
    } else if (typeof d === 'string') {
      // drizzle 把字符串默认值视为 SQL 片段；中文/标识符类字面量必须加引号，
      // 纯 SQL 关键字与函数调用原样透传。
      const isSqlKeyword = /^[a-z_]+\(\)$/i.test(d) || /^(true|false|null)$/i.test(d)
      def += isSqlKeyword ? ` DEFAULT ${d}` : ` DEFAULT '${d.replace(/'/g, "''")}'`
    } else if (typeof d === 'object') {
      // SQL 片段对象（now() / gen_random_uuid()）：从 queryChunks 取出原始表达式
      const chunks = (d as { queryChunks?: { value?: string[] }[] }).queryChunks
      const expr = chunks
        ?.map((c) => (Array.isArray(c.value) ? c.value.join('') : ''))
        .join('')
        .trim()
      if (expr) def += ` DEFAULT ${expr}`
    }
  }

  if (ctx === 'alter' && col.notNull && def.includes(' DEFAULT ')) def += ' NOT NULL'
  return def
}

/** 建表语句（不含索引） */
function buildCreateTable(table: PgTable): string {
  const cfg = getTableConfig(table)
  const cols = cfg.columns.map((col) => columnDef(col, 'create'))
  return `CREATE TABLE IF NOT EXISTS ${q(cfg.name)} (\n  ${cols.join(',\n  ')}\n);`
}

/**
 * 索引语句。
 * 必须放在补列之后执行：新建的索引可能引用的正是刚补上的列，
 * 先建索引会报 column does not exist，进而让整张表的迁移被跳过。
 */
function buildIndexes(table: PgTable): string[] {
  const cfg = getTableConfig(table)
  return cfg.indexes.map((idx) => {
    const cols = idx.config.columns.map((c) => q((c as { name: string }).name)).join(', ')
    const unique = idx.config.unique ? 'UNIQUE ' : ''
    return `CREATE ${unique}INDEX IF NOT EXISTS ${q(
      idx.config.name ?? `${cfg.name}_${idx.config.columns.length}_idx`,
    )} ON ${q(cfg.name)} (${cols});`
  })
}

/**
 * 多租户改造前的单列唯一索引。
 * 留着它们，学校永远无法创建同 key 的自有资产（UNIQUE(key) 会先撞上平台那条）。
 */
const LEGACY_UNIQUE_INDEXES = [
  'agents_key_version_idx',
  'theories_name_idx',
  'cases_name_idx',
  'styles_key_idx',
  'medium_defs_key_idx',
  'roles_key_idx',
  'crowds_key_idx',
  'modes_key_idx',
  'system_configs_key_idx',
  // 备课从「班 + 模式」改挂到「课次」之后，旧唯一索引
  // (class_id, mode_key, stage_key, medium_key) 必须删掉：
  // 它的 class_id / mode_key 两列已经不存在，留着会挡住新索引建不起来。
  'lesson_preps_slot_idx',
  'lesson_preps_class_idx',
  // 备课分出「课堂介质 / 学习介质」两类之后，唯一键多了 scope 列，
  // 索引随之改名。不删旧名，IF NOT EXISTS 会以为它已存在而留下旧定义，
  // 学习介质的备课记录会被课堂介质的同名槽位覆盖。
  'lesson_preps_topic_slot_idx',
]

/**
 * 已经不该存在的列。建表脚本只管「加」，不管「减」——
 * 而改组织模型时必然有列要退场。留着它们不会立刻报错，但会让
 * schema 与库长期不一致：哪天有人照着库里的列去查，就会见到一列
 * 应用层永远不写的死数据（比如 classes.course_name 上停在两年前的课名）。
 *
 * 只删「应用层已经完全不读也不写」的列。删之前请确认全仓 grep 过。
 */
const LEGACY_COLUMNS: { table: string; column: string }[] = [
  // 课程名与「布置了哪些模式」两列随「先有课程，才有班级」一起退场：
  // 课名在 courses.name，上哪几次课在 topics。
  { table: 'classes', column: 'course_name' },
  { table: 'classes', column: 'assignments' },
  // 备课不再按班、按模式：维度换成 topic_id。
  { table: 'lesson_preps', column: 'class_id' },
  { table: 'lesson_preps', column: 'mode_key' },
]

interface RawDb {
  exec(sql: string): Promise<void>
  query<T>(sql: string, params?: unknown[]): Promise<T[]>
  close(): Promise<void>
  label: string
}

async function openRaw(): Promise<RawDb> {
  if (DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 2 })
    // 连不上就立刻失败，而不是让后续每条语句各自超时
    await pool.query('select 1')
    return {
      label: 'postgres',
      async exec(sql) { await pool.query(sql) },
      async query<T>(sql: string, params?: unknown[]) {
        const res = await pool.query(sql, params as unknown[])
        return res.rows as T[]
      },
      async close() { await pool.end() },
    }
  }

  fs.mkdirSync(DATA_DIR, { recursive: true })
  const pglite = new PGlite(DATA_DIR)
  await pglite.waitReady
  return {
    label: 'pglite',
    async exec(sql) { await pglite.exec(sql) },
    async query<T>(sql: string, params?: unknown[]) {
      const res = await pglite.query<T>(sql, params as unknown[])
      return res.rows
    },
    async close() { await pglite.close() },
  }
}

async function existingColumns(db: RawDb, table: string): Promise<Set<string>> {
  const rows = await db.query<{ column_name: string }>(
    `select column_name from information_schema.columns where table_name = $1`,
    [table],
  )
  return new Set(rows.map((row) => row.column_name))
}

async function main() {
  const db = await openRaw()
  const tables = Object.values(schema).filter((v) => v instanceof PgTable)

  console.log(`[db:push] 驱动 ${db.label} · 发现 ${tables.length} 张表`)
  let ok = 0
  let added = 0
  for (const t of tables) {
    const cfg = getTableConfig(t)
    try {
      await db.exec(buildCreateTable(t))
      const present = await existingColumns(db, cfg.name)
      for (const col of cfg.columns) {
        if (present.has(col.name)) continue
        await db.exec(`ALTER TABLE ${q(cfg.name)} ADD COLUMN ${columnDef(col, 'alter')};`)
        console.log(`  +   ${cfg.name}.${col.name}`)
        added += 1
      }
      // 索引最后建：它可能引用刚补上的列
      for (const stmt of buildIndexes(t)) await db.exec(stmt)
      console.log(`  ok  ${cfg.name}`)
      ok += 1
    } catch (err) {
      console.error(`  FAIL ${cfg.name}: ${(err as Error).message}`)
    }
  }

  // 删旧唯一索引（放在最后：新表的复合唯一索引已经建好，删旧的不会留下空窗）
  let dropped = 0
  for (const name of LEGACY_UNIQUE_INDEXES) {
    try {
      await db.exec(`DROP INDEX IF EXISTS ${q(name)};`)
      dropped += 1
    } catch (err) {
      console.warn(`  ! 旧索引 ${name} 删除失败：${(err as Error).message}`)
    }
  }

  // 删退场列（放在索引清理之后：索引可能引用这些列，先删索引再删列）
  let removedCols = 0
  for (const item of LEGACY_COLUMNS) {
    try {
      await db.exec(`ALTER TABLE ${q(item.table)} DROP COLUMN IF EXISTS ${q(item.column)};`)
      console.log(`  -   ${item.table}.${item.column}`)
      removedCols += 1
    } catch (err) {
      console.warn(`  ! 旧列 ${item.table}.${item.column} 删除失败：${(err as Error).message}`)
    }
  }

  await db.close()
  console.log(
    `[db:push] 完成 ${ok}/${tables.length}${added ? `，补充 ${added} 个字段` : ''}` +
      `${removedCols ? `，清理 ${removedCols} 个退场列` : ''}` +
      `${dropped ? `，清理 ${dropped} 个旧唯一索引` : ''}`,
  )
  if (ok < tables.length) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
