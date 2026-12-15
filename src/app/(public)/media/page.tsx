import Link from 'next/link'
import { desc, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'

export const dynamic = 'force-dynamic'

export default async function MediaLibrary() {
  const db = await getDb()
  const rows = await db
    .select({
      id: schema.mediumInstances.id,
      title: schema.mediumInstances.title,
      mediumKey: schema.mediumInstances.medium_key,
      createdAt: schema.mediumInstances.created_at,
      agent: schema.mediumInstances.generator_agent_key,
      agentVersion: schema.mediumInstances.generator_agent_version,
      style: schema.mediumInstances.style_key,
      content: schema.mediumInstances.content,
    })
    .from(schema.mediumInstances)
    .orderBy(desc(schema.mediumInstances.created_at))
    .limit(60)

  const defs = await db.select({ key: schema.mediumDefs.key, name: schema.mediumDefs.name, container: schema.mediumDefs.container, focus: schema.mediumDefs.teaching_focus }).from(schema.mediumDefs).where(eq(schema.mediumDefs.status, 'active'))
  const byKey = new Map(defs.map((def) => [def.key, def]))

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-indigo-700">介质库</p>
          <h1 className="mt-2 text-3xl">已经生成的教学介质</h1>
          <p className="mt-3 max-w-2xl leading-relaxed">
            每一份产物都记录了「哪条资料、哪个生成器版本、哪种风格」。同样的知识换生成器或换风格，就是另一份介质。
          </p>
        </div>
        <Link className="soft-btn soft-btn-primary min-h-11 px-5 text-sm" href="/workshop">
          去工坊生成
        </Link>
      </header>

      <section className="mb-8 grid gap-3 sm:grid-cols-3">
        {defs.map((def) => (
          <article key={def.key} className="soft-card p-4">
            <h2 className="text-sm text-gray-800">{def.name}</h2>
            <p className="mt-1 text-xs text-gray-500">{def.container === 'html' ? 'HTML 单文件' : def.container === 'audio' ? '音频脚本' : '结构化内容'}</p>
            {def.focus ? <p className="mt-2 text-xs leading-relaxed text-gray-400">{def.focus}</p> : null}
          </article>
        ))}
      </section>

      {rows.length === 0 ? (
        <p className="soft-card p-6 text-gray-600">
          还没有生成任何介质。先在工坊里选一条理论与一种介质生成一份，这里就会出现。
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row) => {
            const def = byKey.get(row.mediumKey)
            const content = (row.content ?? {}) as Record<string, unknown>
            const isHtml = typeof content.html === 'string'
            return (
              <li key={row.id}>
                <Link href={`/media/${row.id}`} className="soft-card soft-card-hover block h-full p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="soft-badge bg-indigo-50 text-indigo-800">{def?.name ?? row.mediumKey}</span>
                    <span className="text-xs text-gray-400">{isHtml ? 'HTML' : 'JSON'}</span>
                  </div>
                  <h3 className="mt-3 line-clamp-2 text-base text-gray-800">{row.title}</h3>
                  <p className="mt-2 text-xs text-gray-500">
                    {row.agent} v{row.agentVersion} · {row.style ?? '默认风格'}
                  </p>
                  <p className="mt-1 text-xs text-gray-400">{new Date(row.createdAt).toLocaleString('zh-CN')}</p>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </main>
  )
}
