import Link from 'next/link'
import { and, eq } from 'drizzle-orm'
import { GitCompare } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { currentTenantId } from '@/core/tenant/current'
import { visibleScope } from '@/core/tenant/scope'
import { CF_MODE_KEY } from '@/core/counterfactual/service'
import { SHIFTS } from '@/content/counterfactual-seed'
import { StartCfForm } from './start-form'

export const dynamic = 'force-dynamic'

export default async function CounterfactualHome() {
  const db = await getDb()
  const tenantId = await currentTenantId()
  const [mode] = await db
    .select({ key: schema.modes.key, name: schema.modes.name })
    .from(schema.modes)
    .where(and(
      eq(schema.modes.status, 'active'),
      eq(schema.modes.key, CF_MODE_KEY),
      visibleScope(schema.modes.tenant_id, tenantId),
    ))
    .limit(1)

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8">
        <p className="text-sm font-medium text-indigo-700">反事实拆解课</p>
        <h1 className="mt-2 text-3xl">同一个决策，两个世界</h1>
        <p className="mt-4 max-w-3xl leading-relaxed">
          你的决策会在两个世界里各结算一次：一个世界是真实条件，另一个世界只改掉一个条件。
          人群、随机种子、决策完全相同，所以差值里不会混进别的东西。
          你要做的不是找出系统改了什么——那在第一幕就明说了——而是把这条差归到自己判断里的某一条上。
        </p>
      </header>

      {!mode ? (
        <div className="soft-card p-6">
          <p className="text-gray-600">尚未装配「反事实拆解课」模式。请先在管理端装配，或执行一次种子导入。</p>
          <Link className="soft-btn soft-btn-secondary mt-4 inline-flex min-h-11 px-4" href="/admin/modes">
            前往教学模式
          </Link>
        </div>
      ) : (
        <>
          <section className="soft-card mb-6 p-6">
            <h2 className="flex items-center gap-2 text-lg">
              <GitCompare className="h-5 w-5 text-indigo-600" />
              可被改动的条件（选一个）
            </h2>
            <p className="mt-1 text-sm text-gray-500">每一项都只改一个数。选哪一个，决定了这一课你在拆解什么。</p>
            <ul className="mt-4 grid gap-2 text-sm">
              {SHIFTS.map((shift) => (
                <li key={shift.key} className="rounded-xl bg-gray-50 px-4 py-3">
                  <p className="font-medium text-gray-700">{shift.label}</p>
                  <p className="mt-1 text-gray-600">{shift.describe}</p>
                </li>
              ))}
            </ul>
          </section>

          <StartCfForm shifts={SHIFTS.map((shift) => ({ key: shift.key, label: shift.label }))} />
        </>
      )}
    </main>
  )
}
