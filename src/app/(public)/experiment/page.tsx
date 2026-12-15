import Link from 'next/link'
import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { StartForm } from './start-form'
import { loadCapabilityConfig, resolveCredential } from '@/core/runtime/model-capability'
import { buildCampaignDemos, buildExperimentDemos } from '@/core/demo/presets'
import { currentTenantId } from '@/core/tenant/current'
import { visibleScope } from '@/core/tenant/scope'

export const dynamic = 'force-dynamic'

export default async function ExperimentHome() {
  const db = await getDb()
  const tenantId = await currentTenantId()
  // 所有带结算引擎的模式都能开：定价引擎（单变量优化）与营销方案引擎（三向选择 + 流失归因）。
  // 新建的带世界模式因此才真的能被学生打开。
  const rows = await db
    .select({
      key: schema.modes.key,
      name: schema.modes.name,
      description: schema.modes.description,
      pedagogy: schema.modes.pedagogy,
      world: schema.modes.world,
    })
    .from(schema.modes)
    .where(and(eq(schema.modes.status, 'active'), visibleScope(schema.modes.tenant_id, tenantId)))
  const SETTLE_ENGINES = new Set(['pricing', 'campaign'])
  const available = rows
    .filter((row) => SETTLE_ENGINES.has(((row.world ?? null) as { engine?: string } | null)?.engine ?? ''))
    .sort((a, b) => (a.key === 'pricing_lab' ? -1 : b.key === 'pricing_lab' ? 1 : a.key.localeCompare(b.key)))
    .map(({ world, ...rest }) => ({
      ...rest,
      engine: ((world ?? null) as { engine?: string } | null)?.engine ?? 'pricing',
    }))

  const llm = await loadCapabilityConfig('llm')
  const llmReady = llm.endpoints.some((endpoint) => endpoint.enabled && Boolean(resolveCredential(endpoint.apiKey)))
  // 两组预设：定价实验与营销方案实验。演示时点哪个就进哪门课，不用先选模式再填表。
  const demos = [...(await buildExperimentDemos()), ...(await buildCampaignDemos())]

  const boundaries = [
    {
      label: '不是仿真',
      reason:
        '仿真追求保真度，实验追求可证伪性。飞行模拟器要像飞机；实验不要求市场「像」，要求因果链闭合——学生说降价能提量，系统就要回答提了没有、提到什么程度、增量被谁吃掉了。',
    },
    {
      label: '不是案例',
      reason:
        '案例是已经闭合的历史，结论唯一；实验是尚未闭合的当下，结论由学生的决策生成。案例考的是复述别人怎么选，实验要回答你自己选完之后发生了什么。',
    },
    {
      label: '不是角色扮演',
      reason:
        '角色扮演的价值在体验共情，「演得像」即成功；实验的价值在对账，「演得像」不算数，判断对不对才算数。',
    },
  ]

  // 四层结构每层都带一条「在本页哪里能看见」的证据。
  // 只写定义不写证据，读者就得相信我们的话；给出证据，他可以自己去核。
  const layers = [
    {
      name: '处境层',
      text: '市场先于选择存在。需求、成本结构、渠道规则在开课前已经定好，学生只能在给定约束里出方案，不能改自己的题目。',
      evidence: '开课前就已定好：基准价、单件成本、总预算、竞品价格与强度。',
      degrade: '缺这一层 → 退化为自由创作',
    },
    {
      name: '主体层',
      text: '六百个有名字、有偏好的消费者抽样成人群，竞品盯着价格空档，渠道商算自己的毛利。他们按各自立场和触发条件反应，不由学生指定。',
      evidence: '消费者、竞品、渠道商由智能体扮演，只能解释已发生的事实，不能改结果。',
      degrade: '缺这一层 → 退化为单人计算题',
    },
    {
      name: '结算层',
      text: '确定性函数把每一份方案逐人结算成转化、销量、毛利。同种子同决策必得同结果，课上可以逐条对账。',
      evidence: '转化率、销量、利润全部来自确定性结算，不经过语言模型。',
      degrade: '缺这一层 → 退化为演讲比赛',
    },
    {
      name: '命名层',
      text: '每轮结算后理论才出现，把学生刚经历的事叫出名字，并给出一个可检验的反事实，让他们下一轮去试。',
      evidence: '每轮结算后自动浮现解释该结果的理论，并附一个可验证的反事实。',
      degrade: '缺这一层 → 退化为游戏',
    },
  ]

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <p className="text-sm font-medium text-indigo-700">虚拟教学实验</p>
        <h1 className="mt-2 text-3xl">让判断可被检验的教学形式</h1>
        <p className="mt-4 max-w-3xl leading-relaxed">
          虚拟教学实验，是把一个决策处境压缩成可复现的模型，让学生在课堂内承担后果、反复试错，从而为抽象理论建立经验锚点的一种教学形式。它的判据不是「像不像真的」，而是「学生的判断能不能被检验」。
        </p>
        <div className="mt-4 max-w-3xl space-y-2 text-sm leading-relaxed text-gray-600">
          <p>
            <span className="font-medium text-slate-900">压缩</span>
            排除了全景写生：不是把整个行业搬到屏幕上，只保留会改变判断的那几个变量，以及它们之间的因果。
          </p>
          <p>
            <span className="font-medium text-slate-900">可复现</span>
            排除了不可复算的现场感：同一个种子、同一组决策，换谁来跑都得到同一组数字，出问题能查到底是谁的哪一步。
          </p>
          <p>
            <span className="font-medium text-slate-900">在课堂内</span>
            排除了课后自学：承担后果、试错、命名要在同一段教学时间里闭合，否则只是一次体验。
          </p>
        </div>
      </header>

      {llmReady ? null : (
        <div className="mb-6 rounded-2xl border border-amber-100 bg-amber-50/70 px-5 py-4 text-sm text-amber-900">
          还没有可用的语言模型端点。实验照样能跑完四轮结算（数值全部由确定性引擎给出），但消费者、竞品、渠道商不会开口，理论也不会浮现。
          <Link className="ml-2 font-medium underline" href="/ops/models">
            去配置模型能力
          </Link>
        </div>
      )}

      {/* 入口排在论证之前。
          这一页有两位读者：从「我的班级」过来的学生只想立刻开始，第一次来的访客想弄懂这是什么。
          把定义讲完再放按钮，学生要划四屏才能进课；把按钮提前，访客跳过论证也不损失什么——
          论证是给他往下滚的时候读的，不是入场券。 */}
      {available.length === 0 ? (
        <div className="soft-card p-6">
          <p className="text-gray-600">尚未装配可用的实验模式。请先在管理端装配「定价决策实验」，或执行一次种子导入。</p>
          <Link className="soft-btn soft-btn-secondary mt-4 inline-flex min-h-11 px-4" href="/admin/modes">
            前往教学模式
          </Link>
        </div>
      ) : (
        <StartForm modes={available} demos={demos} />
      )}

      <section className="mt-12">
        <h2 className="text-base text-slate-900">三条分界</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-600">
          这门课常被归到三个熟悉的类别里，但它的成立条件与三者都不同。判断一种课型是不是实验，
          看的不是它像不像，而是它能不能让学生的判断被检验。
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {boundaries.map((item) => (
            <article key={item.label} className="soft-card p-5">
              <h3 className="text-sm font-medium text-indigo-700">{item.label}</h3>
              <p className="mt-2 text-sm leading-relaxed text-gray-600">{item.reason}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-base text-slate-900">四层结构</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-600">
          下面四项是一节实验课的构成条件，不是教学建议。缺任何一层，这堂课仍然能上，
          只是它已经变成了另一种东西——每一层都注明了缺了会退化成什么。
        </p>
        <ol className="soft-card mt-4 divide-y divide-slate-100">
          {layers.map((layer, index) => (
            <li key={layer.name} className="grid gap-2 px-5 py-4 sm:grid-cols-[6rem_1fr] sm:gap-4">
              <div className="text-sm font-medium text-slate-900">
                <span className="mr-2 text-slate-400">{index + 1}</span>
                {layer.name}
              </div>
              <div>
                <p className="text-sm leading-relaxed text-gray-600">{layer.text}</p>
                {/* 证据与退化并列：一条说明「这一层在本页哪里能看见」，
                    一条说明「缺了会变成什么」。前者可核，后者可判。 */}
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  <span className="text-indigo-700">本页证据</span>　{layer.evidence}
                </p>
                <p className="mt-1 text-xs text-slate-400">{layer.degrade}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* 收尾不再是三张卖点卡——上面四层已把「本页证据」逐条写过了，
          再讲一遍「数值不由模型生成」只是重复。这里改成一句边界说明：
          这一页能做什么、不能做什么，比再夸一遍更可信。 */}
      <p className="mt-10 max-w-3xl border-t border-slate-200 pt-6 text-sm leading-relaxed text-gray-500">
        这一页能做的是一次完整的四轮实验：给定约束、提交方案、逐人结算、理论登场。
        它不能替你决定这门课该教什么——判据、处境与最后那一层的命名方式，仍由教师编排。
        如果你要看的是课型之间的关系，去
        <Link className="mx-1 font-medium text-indigo-700 underline decoration-indigo-200 underline-offset-2" href="/modes">
          教学模式
        </Link>
        ；想看现成的成品，去
        <Link className="mx-1 font-medium text-indigo-700 underline decoration-indigo-200 underline-offset-2" href="/demo">
          演示台
        </Link>
        。
      </p>
    </main>
  )
}
