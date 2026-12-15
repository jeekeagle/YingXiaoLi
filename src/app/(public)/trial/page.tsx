import Link from 'next/link'
import { and, eq } from 'drizzle-orm'
import { Scale } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { currentTenantId } from '@/core/tenant/current'
import { visibleScope } from '@/core/tenant/scope'
import { loadCapabilityConfig, resolveCredential } from '@/core/runtime/model-capability'
import { TRIAL_MODE_KEY, TRIAL_REPORT, FLAWED_IDS, TRIAL_ROUNDS, MAX_CHALLENGES_PER_ROUND, SCORE_HIT, SCORE_HALF, SCORE_MISS } from '@/content/evidence-trial-seed'
import { StartTrialForm } from './start-form'

export const dynamic = 'force-dynamic'

export default async function TrialHome() {
  const db = await getDb()
  const tenantId = await currentTenantId()
  const [mode] = await db
    .select({ key: schema.modes.key, name: schema.modes.name })
    .from(schema.modes)
    .where(and(
      eq(schema.modes.status, 'active'),
      eq(schema.modes.key, TRIAL_MODE_KEY),
      visibleScope(schema.modes.tenant_id, tenantId),
    ))
    .limit(1)

  const llm = await loadCapabilityConfig('llm')
  const llmReady = llm.endpoints.some((endpoint) => endpoint.enabled && Boolean(resolveCredential(endpoint.apiKey)))

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8">
        <p className="text-sm font-medium text-indigo-700">证据质证课</p>
        <h1 className="mt-2 text-3xl">拆掉一份读起来很顺的报告</h1>
        <p className="mt-4 max-w-3xl leading-relaxed">
          报告里的每一个数字都是真的。但其中若干句把观察当成了推断、把同时发生当成了因果、
          把 31 份问卷当成了全城。任务是把这些句子逐条指认出来——每指认一条，报告作者会拿数据表反驳你。
        </p>
      </header>

      {!mode ? (
        <div className="soft-card p-6">
          <p className="text-gray-600">尚未装配「证据质证课」模式。请先在管理端装配，或执行一次种子导入。</p>
          <Link className="soft-btn soft-btn-secondary mt-4 inline-flex min-h-11 px-4" href="/admin/modes">
            前往教学模式
          </Link>
        </div>
      ) : (
        <>
          {llmReady ? null : (
            <div className="mb-6 rounded-2xl border border-amber-100 bg-amber-50/70 px-5 py-4 text-sm text-amber-900">
              还没有可用的语言模型端点。判分由公开规则计算，不受影响；报告作者的辩护会缺席，
              裁判的点评会退回结构化结论。
              <Link className="ml-2 font-medium underline" href="/ops/models">
                去配置模型能力
              </Link>
            </div>
          )}

          <section className="soft-card mb-6 p-6">
            <h2 className="flex items-center gap-2 text-lg">
              <Scale className="h-5 w-5 text-indigo-600" />
              规则（判分可复算）
            </h2>
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-xl bg-gray-50 px-4 py-3">
                <p className="font-medium text-gray-700">报告共 {TRIAL_REPORT.length} 句</p>
                <p className="mt-1 text-gray-600">其中 {FLAWED_IDS.length} 句有问题，其余站得住。指认站得住的句子会扣分。</p>
              </div>
              <div className="rounded-xl bg-gray-50 px-4 py-3">
                <p className="font-medium text-gray-700">{TRIAL_ROUNDS} 回合 × 每回合最多 {MAX_CHALLENGES_PER_ROUND} 条</p>
                <p className="mt-1 text-gray-600">机会比缺陷多——乱指一定会被扣分。</p>
              </div>
              <div className="rounded-xl bg-gray-50 px-4 py-3">
                <p className="font-medium text-gray-700">命中 +{SCORE_HIT}｜半命中 +{SCORE_HALF}｜误判 {SCORE_MISS}</p>
                <p className="mt-1 text-gray-600">指认对句但说错类型算半命中；漏报不计分，但结算时会逐条列出。</p>
              </div>
              <div className="rounded-xl bg-gray-50 px-4 py-3">
                <p className="font-medium text-gray-700">撤回不计分</p>
                <p className="mt-1 text-gray-600">看过反驳后可以撤回：误判的撤回不扣分，命中的撤回会丢掉得分。</p>
              </div>
            </div>
          </section>

          <StartTrialForm />
        </>
      )}
    </main>
  )
}
