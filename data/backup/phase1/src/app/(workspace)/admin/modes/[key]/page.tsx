import Link from 'next/link'
import { notFound } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { adminTokenConfigured } from '@/core/auth/admin'
import { loadAssemblerCatalog } from '@/core/modes/catalog'
import { modeEntryHref, modeNature } from '@/core/modes/routes'
import type { Stage, WorldConfig } from '@/core/types'
import { DeleteModeForm, ModeProfileForm } from '@/components/admin/mode-forms'
import { Assembler } from './assembler'
import { ScenarioForm, type ScenarioValues } from './scenario-form'

export const dynamic = 'force-dynamic'

export default async function ModeAssemblerPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const db = await getDb()
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.key, key)).limit(1)
  if (!mode) notFound()

  const stages = (mode.stages ?? []) as Stage[]
  const world = mode.world as WorldConfig | null
  const catalog = await loadAssemblerCatalog()
  const nature = modeNature({ key: mode.key, world: mode.world })
  const sessionCount = await db.select({ id: schema.sessions.id }).from(schema.sessions).where(eq(schema.sessions.mode_id, mode.id))

  return (
    <main>
      <header className="mb-6">
        <Link href="/admin/modes" className="text-sm text-indigo-700 hover:underline">
          ← 教学模式
        </Link>
        <h1 className="mt-2 text-2xl">{mode.name}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-500">
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{mode.key}</code>
          <span className="soft-badge bg-slate-100 text-gray-600">{nature.label}</span>
          <span>{nature.hint}</span>
        </p>
        {mode.description ? <p className="mt-3 max-w-3xl leading-relaxed text-gray-600">{mode.description}</p> : null}
        <p className="mt-3 text-xs text-gray-400">
          已开过 {sessionCount.length} 局 · 改写编排不会影响已经开局的会话（那些局已锁定人格版本）
          {world ? ` · 世界变量 ${world.variables?.length ?? 0} 个 · ${world.rounds ?? '—'} 轮` : ''}
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <Link className="soft-btn soft-btn-ghost min-h-9 px-3 text-xs" href={modeEntryHref({ key: mode.key, world: mode.world })}>
            以学生身份打开入口
          </Link>
        </div>

        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-gray-500">基本信息 / 世界轮次 / 事件策略</summary>
          {sessionCount.length ? null : (
            <DeleteModeForm modeKey={mode.key} tokenRequired={adminTokenConfigured()} />
          )}
          <ModeProfileForm
            modeKey={mode.key}
            name={mode.name}
            description={mode.description ?? ''}
            pedagogy={mode.pedagogy ?? ''}
            rounds={world?.rounds ?? null}
            eventsEnabled={Boolean((mode.event_strategy as { enabled?: boolean } | null)?.enabled)}
            intensity={((mode.event_strategy as { intensity?: string } | null)?.intensity ?? 'mild')}
            tokenRequired={adminTokenConfigured()}
          />
        </details>
      </header>

      <Assembler
        modeKey={mode.key}
        initialStages={stages}
        catalog={catalog}
        hasWorld={Boolean(world?.engine)}
        tokenRequired={adminTokenConfigured()}
      />

      {/* 刻度只在带结算世界的模式上有意义：纯对话课没有数字可算 */}
      {world?.engine ? (
        <div className="mt-5">
          <ScenarioForm
            modeKey={mode.key}
            values={(mode.scenario ?? {}) as ScenarioValues}
            tokenRequired={adminTokenConfigured()}
          />
        </div>
      ) : null}
    </main>
  )
}
