import Link from 'next/link'
import { and, eq } from 'drizzle-orm'
import { Scale } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { loadCapabilityConfig, resolveCredential } from '@/core/runtime/model-capability'
import { loadCaseOptions } from '@/core/casereview/service'
import { loadSettings } from '@/core/settings/service'
import { CASE_MODE_KEY } from '@/content/case-review-seeds'
import { buildCaseDemos } from '@/core/demo/presets'
import { currentTenantId } from '@/core/tenant/current'
import { visibleScope } from '@/core/tenant/scope'
import { PlanForm } from './plan-form'

export const dynamic = 'force-dynamic'

export default async function CaseHome() {
  const db = await getDb()
  const tenantId = await currentTenantId()
  const [mode] = await db
    .select({ key: schema.modes.key, name: schema.modes.name })
    .from(schema.modes)
    .where(and(
      eq(schema.modes.status, 'active'),
      eq(schema.modes.key, CASE_MODE_KEY),
      visibleScope(schema.modes.tenant_id, tenantId),
    ))
    .limit(1)

  const [cases, settings] = await Promise.all([loadCaseOptions(tenantId), loadSettings()])
  const llm = await loadCapabilityConfig('llm')
  const llmReady = llm.endpoints.some((endpoint) => endpoint.enabled && Boolean(resolveCredential(endpoint.apiKey)))
  const demos = mode ? await buildCaseDemos() : []

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <p className="text-sm font-medium text-indigo-700">方案评审课</p>
        <h1 className="mt-2 text-3xl">交一份方案，被四个立场同时审</h1>
        <p className="mt-4 max-w-3xl leading-relaxed">
          财务总监只问这笔钱收不收得回来，目标消费者只问我会不会买，竞品市场总监盯着你的差异点能不能被抄，
          渠道负责人只问下周一谁先动手。他们看的东西不一样，结论会打架——打架的地方才是你要自己判断的地方。
        </p>
      </header>

      {llmReady ? null : (
        <div className="mb-6 rounded-2xl border border-amber-100 bg-amber-50/70 px-5 py-4 text-sm text-amber-900">
          还没有可用的语言模型端点。硬检查（预算加总、单位贡献毛利、获客回本）照样会算，
          但没有评审打分就不会有综合分，主持人的点评会退回模板。
          <Link className="ml-2 font-medium underline" href="/ops/models">
            去配置模型能力
          </Link>
        </div>
      )}

      {!mode ? (
        <div className="soft-card p-6">
          <p className="text-gray-600">尚未装配「方案评审课」模式。请先在管理端装配，或执行一次种子导入。</p>
          <Link className="soft-btn soft-btn-secondary mt-4 inline-flex min-h-11 px-4" href="/admin/modes">
            前往教学模式
          </Link>
        </div>
      ) : (
        <PlanForm cases={cases} voiceEnabled={settings.voiceEnabled} demos={demos} />
      )}

      <section className="mt-10 grid gap-4 sm:grid-cols-3">
        {[
          { title: '分数由权重表算出来', text: '五个维度、每位评审的职权权重全部写死在代码里。同一份方案算两次，综合分一定一样。' },
          { title: '立场被故意做成冲突', text: '消费者给高分的地方，财务可能给低分。主持人必须指出分歧，不许和稀泥。' },
          { title: '先算账，再讲道理', text: '预算是加总的、毛利是减出来的、回本是要算次数的。这三件事没有第二种答案。' },
        ].map((item) => (
          <article key={item.title} className="soft-card p-5">
            <div className="soft-icon mb-3 size-10"><Scale aria-hidden="true" size={18} /></div>
            <h2 className="text-base">{item.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">{item.text}</p>
          </article>
        ))}
      </section>
    </main>
  )
}
