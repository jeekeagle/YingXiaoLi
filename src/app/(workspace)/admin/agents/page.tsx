import Link from 'next/link'
import { desc, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'

export const dynamic = 'force-dynamic'

const kindLabels: Record<string, string> = {
  platform: '平台内核',
  teaching: '教学',
  role: '角色',
  crowd: '人群',
  generator: '介质生成',
}

export default async function AgentsPage() {
  const db = await getDb()
  const rows = await db.select().from(schema.agents).orderBy(schema.agents.key, desc(schema.agents.version))

  const grouped = new Map<string, typeof rows>()
  for (const row of rows) {
    const list = grouped.get(row.key) ?? []
    list.push(row)
    grouped.set(row.key, list)
  }

  return (
    <main>
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">系统配置</p>
        <h1 className="mt-2 text-2xl">智能体与提示词版本</h1>
        <p className="mt-3 max-w-3xl leading-relaxed">
          每个智能体的提示词在物理上分三段存放：系统提示词定义它是谁，用户提示词定义它看到什么，
          强制性提示词定义它必须返回什么格式。改任何一段都会生成新版本，旧版本继续服务进行中的会话。
        </p>
      </header>

      <div className="space-y-4">
        {[...grouped.entries()].map(([key, versions]) => {
          const active = versions.find((row) => row.status === 'active') ?? versions[0]
          return (
            <article key={key} className="soft-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base">
                    {active.name}
                    <code className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-gray-500">{key}</code>
                  </h2>
                  <p className="mt-1 text-xs text-gray-500">
                    {kindLabels[active.kind] ?? active.kind} · 共 {versions.length} 个版本 · 当前启用 v{active.version}
                  </p>
                </div>
                <Link className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" href={`/admin/agents/${key}`}>
                  编辑 / 查看版本
                </Link>
              </div>
              <p className="mt-3 line-clamp-2 text-sm text-gray-600">{active.system_prompt}</p>
            </article>
          )
        })}
        {grouped.size === 0 ? (
          <p className="soft-card p-6 text-gray-600">还没有智能体。执行一次种子导入，或从下方新建。</p>
        ) : null}
      </div>

      <form action="/admin/agents/new" className="mt-6">
        <button className="soft-btn soft-btn-primary min-h-11 px-5 text-sm" type="submit">
          新建智能体
        </button>
      </form>
    </main>
  )
}
