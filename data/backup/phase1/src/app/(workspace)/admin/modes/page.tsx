import Link from 'next/link'
import { eq } from 'drizzle-orm'
import { ChevronRight } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { adminTokenConfigured } from '@/core/auth/admin'
import { loadAssemblerCatalog } from '@/core/modes/catalog'
import { summarize, validateStages, validateWorld } from '@/core/modes/assembler'
import { modeNature } from '@/core/modes/routes'
import type { Stage, WorldConfig } from '@/core/types'
import { DuplicateModeForm, ModeStagesForm } from '@/components/admin/asset-forms'

export const dynamic = 'force-dynamic'

export default async function ModesPage() {
  const db = await getDb()
  const rows = await db.select().from(schema.modes).where(eq(schema.modes.status, 'active'))
  const catalog = await loadAssemblerCatalog()
  const tokenRequired = adminTokenConfigured()

  // 每个模式一进来就先体检：坏掉的编排不该等到学生点开才发现
  const checked = rows.map((row) => {
    const stages = (row.stages ?? []) as Stage[]
    const world = row.world as WorldConfig | null
    const issues = [...validateStages(stages, catalog), ...validateWorld(stages, Boolean(world?.engine))]
    return { row, stages, world, issues, stats: summarize(stages, issues) }
  })

  const broken = checked.filter((item) => item.stats.errors > 0)

  return (
    <main>
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">系统配置</p>
        <h1 className="mt-2 text-2xl">教学模式</h1>
        <p className="mt-3 max-w-3xl leading-relaxed">
          模式 = 把智能体、介质、角色、人群按阶段编排成的一节课。虚拟教学实验只是其中一种：
          它多了一个带状态的结算世界（world），纯对话型模式没有 world，只有阶段与角色。
          点进任意一个模式，可以在装配器里直接排出阶段顺序、改呈现方式、换挂的智能体。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link className="soft-btn soft-btn-primary min-h-9 px-4 text-xs" href="/admin/modes/new">
            新建教学模式
          </Link>
        </div>
        {broken.length ? (
          <p className="mt-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {broken.length} 个模式的编排跑不起来：{broken.map((item) => item.row.name).join('、')}。下面标红的原因修掉即可。
          </p>
        ) : null}
      </header>

      <div className="space-y-5">
        {checked.map(({ row, stages, world, issues, stats }) => {
          const nature = modeNature({ key: row.key, world: row.world })
          const eventStrategy = (row.event_strategy ?? {}) as { enabled?: boolean; intensity?: string }
          return (
            <article key={row.id} className="soft-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base">
                    {row.name}
                    <code className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-gray-500">{row.key}</code>
                  </h2>
                  <p className="mt-1 text-xs text-gray-500">
                    {nature.label} · {stats.enabled}/{stats.stages} 个阶段启用 · {stats.agents} 个智能体
                  </p>
                </div>
                <Link
                  className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                  href={`/admin/modes/${row.key}`}
                >
                  打开装配器
                  <ChevronRight aria-hidden="true" size={14} className="ml-1" />
                </Link>
              </div>
              {row.description ? <p className="mt-2 text-sm text-gray-600">{row.description}</p> : null}

              <ol className="mt-4 flex flex-wrap gap-2">
                {stages.map((stage, index) => (
                  <li
                    key={`${stage.key}-${index}`}
                    className={`rounded-xl px-3 py-2 text-xs ${
                      stage.enabled === false ? 'bg-slate-50 text-gray-400 line-through' : 'bg-slate-100 text-gray-700'
                    }`}
                  >
                    {index + 1}. {stage.title}
                    <span className="ml-1 text-gray-400">{stage.presentation ?? 'chat'}</span>
                  </li>
                ))}
              </ol>

              {issues.length ? (
                <ul className="mt-3 space-y-1 text-xs">
                  {issues.map((issue, index) => (
                    <li key={index} className={issue.level === 'error' ? 'text-rose-700' : 'text-amber-700'}>
                      {issue.level === 'error' ? '必须先修：' : '提醒：'}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-xs text-emerald-700">体检通过：阶段、引用、世界都对得上。</p>
              )}

              <p className="mt-3 text-xs text-gray-400">
                事件策略：{eventStrategy.enabled ? `启用（${eventStrategy.intensity ?? 'mild'}）` : '未启用'}
                {world ? ` · 世界变量 ${world.variables?.length ?? 0} 个` : ''}
              </p>

              <details className="mt-3">
                <summary className="cursor-pointer text-xs text-gray-500">复制成新模式</summary>
                <DuplicateModeForm sourceKey={row.key} tokenRequired={tokenRequired} />
              </details>

              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-gray-500">直接编辑阶段 JSON（高级）</summary>
                <ModeStagesForm modeKey={row.key} stages={JSON.stringify(stages, null, 2)} tokenRequired={tokenRequired} />
              </details>
            </article>
          )
        })}
        {rows.length === 0 ? <p className="soft-card p-6 text-gray-600">还没有装配任何教学模式。</p> : null}
      </div>
    </main>
  )
}
