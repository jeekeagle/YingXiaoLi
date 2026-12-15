import Link from 'next/link'
import { and, asc, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { SEMINAR_MODE_KEY } from '@/content/seminar-seeds'
import { MODE_ROUTES } from '@/core/modes/routes'
import { StartSeminarForm } from './start-form'
import { buildSeminarDemos } from '@/core/demo/presets'
import { currentTenantId } from '@/core/tenant/current'
import { visibleScope } from '@/core/tenant/scope'

export const dynamic = 'force-dynamic'

export default async function SeminarHome({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>
}) {
  const { mode: requested } = await searchParams
  const db = await getDb()
  const tenantId = await currentTenantId()
  const wantedKey = requested && /^[a-z][a-z0-9_]{1,63}$/.test(requested) ? requested : SEMINAR_MODE_KEY
  // 有专属入口的模式不该被塞进研讨运行器：方案评审有自己的提交表单与评分页
  const dedicated = MODE_ROUTES[wantedKey]
  const misplaced = dedicated && dedicated !== '/seminar' ? dedicated : null
  const [[mode], theories, demos] = await Promise.all([
    db.select().from(schema.modes).where(and(
      eq(schema.modes.key, wantedKey),
      eq(schema.modes.status, 'active'),
      visibleScope(schema.modes.tenant_id, tenantId),
    )).limit(1),
    db
      .select({ id: schema.theories.id, name: schema.theories.name, domain: schema.theories.domain })
      .from(schema.theories)
      .where(and(eq(schema.theories.status, 'active'), visibleScope(schema.theories.tenant_id, tenantId)))
      .orderBy(asc(schema.theories.domain), asc(schema.theories.name)),
    // 只有理论对话课给一键演示：别的对话模式没有理论库，填了也选不上
    wantedKey === SEMINAR_MODE_KEY ? buildSeminarDemos() : Promise.resolve([]),
  ])

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">
          {mode?.key === SEMINAR_MODE_KEY || !mode ? '第二种教学模式' : '对话型教学模式'}
        </p>
        <h1 className="mt-2 text-3xl">{mode?.key === SEMINAR_MODE_KEY || !mode ? '理论对话课' : (mode?.name ?? '对话课')}</h1>
        <p className="mt-4 max-w-2xl leading-relaxed">
          这里没有数值结算，也没有市场。你带着一个真实困惑进来，和一位导师对话三轮：
          先把问题说清楚，再被追问证据，最后把它压成一句你自己能用的判断。
        </p>
      </header>

      {misplaced ? (
        <p className="soft-card p-6 text-gray-600">
          「{wantedKey}」有自己的入口，不在对话运行器里跑。
          <Link className="mx-1 text-indigo-700 hover:underline" href={misplaced}>
            去那边
          </Link>
        </p>
      ) : !mode ? (
        <p className="soft-card p-6 text-gray-600">
          尚未装配「{wantedKey}」。执行一次种子导入即可，或到
          <Link className="mx-1 text-indigo-700 hover:underline" href="/admin/modes">
            教学模式
          </Link>
          里查看已有编排。
        </p>
      ) : (
        <>
          <section className="mb-6 soft-card p-5">
            <h2 className="text-base">{mode.name}</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">{mode.description}</p>
            <p className="mt-3 whitespace-pre-line text-xs leading-relaxed text-gray-400">{mode.pedagogy}</p>
          </section>
          <StartSeminarForm
            theories={theories}
            modeKey={mode.key}
            requiresTheory={mode.key === SEMINAR_MODE_KEY}
            demos={demos}
          />
        </>
      )}
    </main>
  )
}
