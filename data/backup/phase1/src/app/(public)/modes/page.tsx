import Link from 'next/link'
import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import type { Stage, WorldConfig } from '@/core/types'
import { modeEntryHref, modeNature } from '@/core/modes/routes'
import { currentTenantId } from '@/core/tenant/current'
import { visibleScope } from '@/core/tenant/scope'

export const dynamic = 'force-dynamic'

// ---------------------------------------------------------------------------
// 判定：一个模式到底是不是一场虚拟教学实验
//
// 判定规则放在页面里、不写进 core，因为它是一句教学法主张（缺一层就换了一种课），
// 不是运行时约束。规则只读已有字段，不引入任何新的数据：
//   world 且 world.engine   → 有会被决策改变状态的世界，也有把它换算成后果的引擎
//   world 但无 engine       → 状态会变，但没人结算，变化只能事后由人解释
//   无 world                → 没有处境也没有结算，判断落不到后果上
// ---------------------------------------------------------------------------
type ModeAudit = {
  /** 排序用：构成实验的排前面，谱系从强到弱读下来 */
  rank: number
  tone: 'experiment' | 'partial' | 'dialogue'
  badge: string
  reason: string
}

function auditMode(world: WorldConfig | null): ModeAudit {
  // engine 在类型上是必填的，但 world 来自 jsonb：教师手写的配置可能没有这一项，
  // 所以按可选读，判定才不会因为一次漏填就把它算成实验。
  const engine = (world as { engine?: string } | null)?.engine ?? ''
  if (world && engine) {
    const variables = Array.isArray(world.variables) ? world.variables.length : 0
    return {
      rank: 0,
      tone: 'experiment',
      badge: '构成虚拟教学实验',
      reason: `处境层与结算层都在：${variables} 个状态变量随学生的决策改变，${
        world.rounds ? `${world.rounds} 轮` : '按教师设定的轮次'
      }由 ${engine} 引擎逐人结算出后果。判断因此可以被检验，而不只是被评价。`,
    }
  }
  if (world) {
    return {
      rank: 1,
      tone: 'partial',
      badge: '有世界，不构成实验：缺结算层',
      reason:
        '学生的决策会改动状态，但没有引擎把它换算成确定的后果——缺结算层。变化只能事后由人解释，同一个种子、同一组决策不保证得到同一组结果，也就无从对账。',
    }
  }
  return {
    rank: 2,
    tone: 'dialogue',
    badge: '不构成实验：缺处境层与结算层',
    reason:
      '没有会被改动的世界，也没有数值结算，学生的判断落不到后果上，因此不能承担「判断可被检验」这件事。它的价值在另一条线上：把模糊的困惑逼成可以被理论回答的问题，或让互相冲突的立场同时审读一份方案——这条价值不依赖结算，也不因为不构成实验而打折。',
  }
}

const LAYERS = [
  {
    name: '处境层',
    test: '市场已经存在，约束先于选择：竞品已定价、预算已限定、渠道已固化。',
    fallback: '缺了 → 退化为自由创作',
    evidence: '看有没有一份开课前就定好的初始刻度（价格、成本、预算、竞品强度）',
  },
  {
    name: '主体层',
    test: '异质的人群、有立场的对手、按触发条件出场的角色，反应不由学生指定。',
    fallback: '缺了 → 退化为单人计算题',
    evidence: '看每一幕有没有挂上角色与人群，而不只是挂一段提示词',
  },
  {
    name: '结算层',
    test: '确定性函数把决策变成后果，逐人结算，同种子同决策必得同结果。',
    fallback: '缺了 → 退化为演讲比赛',
    evidence: '看有没有结算引擎与轮次，且数值不由模型生成',
  },
  {
    name: '命名层',
    test: '理论在后果之后出现，把刚经历的事叫出名字，并给一个可检验的反事实。',
    fallback: '缺了 → 退化为游戏',
    evidence: '看课末有没有一幕收口，把体验压成一句能带走的话，并留一个反事实',
  },
]

export default async function ModesPage() {
  const db = await getDb()
  const tenantId = await currentTenantId()
  const modes = await db.select().from(schema.modes).where(and(
    eq(schema.modes.status, 'active'),
    visibleScope(schema.modes.tenant_id, tenantId),
  ))

  // 结构与判定先算出来，排序才能按「谱系位置」而不是按建库顺序读
  const cards = modes
    .map((mode) => {
      const stages = ((mode.stages ?? []) as Stage[]).filter((stage) => stage.enabled !== false)
      const world = mode.world as WorldConfig | null
      const audit = auditMode(world)
      const nature = modeNature({ key: mode.key, world })
      const meta = world
        ? [
            world.engine ? `${world.engine} 引擎` : '无结算引擎',
            world.rounds ? `${world.rounds} 轮` : '轮次由教师设定',
            `${stages.length} 幕`,
          ].join(' · ')
        : [nature.label, `${stages.length} 幕`].join(' · ')
      return { mode, stages, world, audit, meta }
    })
    .sort((a, b) => a.audit.rank - b.audit.rank)

  const experimentCount = cards.filter((card) => card.audit.tone === 'experiment').length

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8">
        <p className="text-sm font-medium text-indigo-700">教学模式</p>
        <h1 className="mt-2 text-3xl">课型是一个谱系，虚拟教学实验只占其中一格</h1>
        <p className="mt-4 max-w-3xl leading-relaxed">
          虚拟教学实验，是把一个决策处境压缩成可复现的模型，让学生在课堂内承担后果、反复试错，
          从而为抽象理论建立经验锚点的一种教学形式。它的判据不是「像不像真的」，而是「学生的判断能不能被检验」。
        </p>
        <p className="mt-4 max-w-3xl leading-relaxed text-gray-600">
          下面这些模式共用同一套资产：智能体的提示词、介质与风格、角色与人群。
          差别只在两处——阶段怎么编排，以及有没有一个会被学生决策改变状态的世界。
        </p>
        <p className="mt-4 max-w-3xl leading-relaxed text-gray-600">
          所以这一页不是一份能力清单，是一张判定表：先给判据，再逐个模式回答它构不构成一场实验、依据是哪一层。
          至于它与仿真、案例课、角色扮演的分界，写在
          <Link className="mx-1 font-medium text-indigo-700 underline decoration-indigo-200 underline-offset-2" href="/experiment">
            虚拟教学实验
          </Link>
          那一页。
        </p>
      </header>

      <section className="mb-10">
        <h2 className="text-base text-slate-900">判据：四层结构，缺一层就换了一种课</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-600">
          这四项不是教学建议，是成立条件。缺任何一层，这堂课仍然能上，只是它已经变成了另一种东西。
        </p>
        <ol className="soft-card mt-4 divide-y divide-slate-100">
          {LAYERS.map((layer, index) => (
            <li key={layer.name} className="grid gap-2 px-5 py-4 sm:grid-cols-[6.5rem_1fr] sm:gap-4">
              <div className="text-sm font-medium text-slate-900">
                <span className="mr-2 text-slate-400">{index + 1}</span>
                {layer.name}
              </div>
              <div>
                <p className="text-sm leading-relaxed text-gray-600">{layer.test}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {layer.fallback}　·　{layer.evidence}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base text-slate-900">逐个模式判定</h2>
          <p className="text-sm text-gray-500">
            当前在架 {cards.length} 种课型，其中 {experimentCount} 种构成虚拟教学实验
          </p>
        </div>

        {cards.length === 0 ? (
          <div className="soft-card p-6">
            <p className="text-gray-600">当前没有在架的模式。课程的装配在管理端完成，装配后才会出现在这里。</p>
          </div>
        ) : null}

        <div className="space-y-5">
          {cards.map(({ mode, stages, world, audit, meta }) => {
            const href = modeEntryHref({ key: mode.key, world })
            const experiment = audit.tone === 'experiment'
            return (
              <article key={mode.id} className="soft-card p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xl">{mode.name}</h3>
                    <p className="mt-1 text-xs text-gray-500">{meta}</p>
                  </div>
                  <Link
                    className={`soft-btn min-h-11 px-5 text-sm ${experiment ? 'soft-btn-primary' : 'soft-btn-secondary'}`}
                    href={href}
                  >
                    进入这种模式
                  </Link>
                </div>
                <p className="mt-3 leading-relaxed text-gray-600">{mode.description}</p>

                <div
                  className={`mt-4 rounded-xl border px-4 py-3 ${
                    experiment ? 'border-indigo-100 bg-indigo-50/60' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <p className={`text-xs font-medium ${experiment ? 'text-indigo-800' : 'text-slate-600'}`}>
                    {audit.badge}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-gray-600">{audit.reason}</p>
                </div>

                {mode.pedagogy ? (
                  <p className="mt-3 whitespace-pre-line rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-gray-500">
                    {mode.pedagogy}
                  </p>
                ) : null}
                <ol className="mt-4 flex flex-wrap gap-2 text-xs text-gray-600">
                  {stages.map((stage, index) => (
                    <li key={stage.key} className="rounded-lg bg-indigo-50/70 px-2.5 py-1 text-indigo-900">
                      {index + 1}. {stage.title}
                    </li>
                  ))}
                </ol>
              </article>
            )
          })}
        </div>
      </section>
    </main>
  )
}
