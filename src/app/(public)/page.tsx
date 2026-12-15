import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { currentAuth, homeFor } from '@/core/auth/context'
import { ROLE_LABELS } from '@/core/auth/permissions'
import { currentStudent, hasClass } from '@/core/auth/student'
import { modeEntryHref, modeNature } from '@/core/modes/routes'
import { loadSettings } from '@/core/settings/service'
import { EXPERIMENT_CROWD_PROFILE, EXPERIMENT_STRATA } from '@/content/experiment-seeds'
import { generateCrowdFromProfile } from '@/core/crowd/sampling'
import { settleCampaign, type Choice } from '@/core/settle/campaign'
import type { WorldState } from '@/core/types'
import { LedgerBoard, type LedgerStrategy } from './ledger'

export const dynamic = 'force-dynamic'

// ---------------------------------------------------------------------------
// 首页陈述的是教学主张与教学结构，不是功能清单。
//
// 整页回答四个问题，顺序不能换：
//   命名（这是什么东西，不是什么）→ 痛点（现在的课堂卡在哪）
//   → 创新（我们换了什么结构）→ 闭环（一堂课具体怎么走）
//
// 为什么把「命名」提到最前面：教育产品的受众是教师与教务，而「虚拟教学实验」
// 这个词目前还没有公认所指——它可能被读成仿真软件、案例课、或者一个会说话的角色扮演。
// 若不先把定义与三条分界摆出来，后面所有论述都会被读者按他脑子里那个旧类别来理解，
// 「我们不一样」这句话就永远没有落点。定义在前，痛点才有对照物。
//
// 为什么痛点仍排在创新前面：先有困难，结构设计才算答案。
// 只说「我们这样设计」而不说「不这样会怎样」，读者无从判断这是不是必要。
//
// 点阵留着的理由：它是全页唯一一处「拿证据说话」的地方，
// 而且它证明的不是技术，是教学事实——学生面对的不是一个平均消费者，
// 是 600 个各自盘算的人。图注旁边给出流失归因，是为了让这张图不止好看：
// 它同时展示了本平台最核心的那个主张——不报「转化率 31%」，
// 报「248 人渠道买不到」。若图上只有三个计数，这句话就没有落点。
//
// 为什么做成可切换而不是一张静图：
// 静图只能证明「人是异质的」，切换才能证明「换一个杠杆，被漏掉的是另一批人」。
// 后者才是经营判断的实质——大多数学生的直觉是「降价能多卖」，
// 而四个策略摆在一起时，他会看到自己那个最省事的答案各漏掉了谁。
// 切换是这一页唯一需要交互的地方，其余部分保持静态：一页之内若有两处动，
// 读者就不知道该看哪一处。
// ---------------------------------------------------------------------------

const LEDGER_DOTS = 600

/**
 * 分群 key → 中文标签。
 *
 * 结算引擎的 segments 用的是 key（price_hunter…），那是代码标识符；
 * 直接显示在首页上，读者看到的是一串英文变量名，而这一页在讲「600 个具体的人」。
 * 标签取自人群画像的同一份定义，不在这里另起一套——两处各写一份迟早对不上。
 */
const STRATUM_LABELS = new Map(EXPERIMENT_STRATA.map((item) => [item.key, item.label]))

/**
 * 四份策略，用来演示「换一个策略，同一批人的反应就不一样」。
 *
 * 为什么是这四个而不是随便四个：它们各自押了一个不同的杠杆，
 * 结果因此不是「好一点/差一点」的单调关系，而是各有人被说服、各有人被漏掉。
 * 若四个方案只有一个维度不同（比如只有价格），图上就是同一片区域整体变深变浅，
 * 看不出「换一个杠杆，被漏掉的换了一批人」——而这才是经营判断的核心。
 *
 * 参数取自引擎标定过的真实区间（见 settle/campaign.ts 的 CALIBRATION 注释），
 * 不是为了让图好看而调出来的漂亮数字。
 */
const STRATEGIES = [
  {
    key: 'value',
    name: '低价铺便利店',
    note: '押价格与可达性：定价贴近竞品，投放过半，主打便利店的高性价比。',
    price: 92,
    campaignSpend: 35000,
    serviceQuality: 0.7,
    channel: 'convenience' as const,
    claim: 'value' as const,
  },
  {
    key: 'premium',
    name: '高质高价',
    note: '押品质人群：定在竞品之上，用服务与主张把高收入、重健康的客群拉过来，放弃价格敏感的那一半。',
    price: 128,
    campaignSpend: 42000,
    serviceQuality: 0.88,
    channel: 'supermarket' as const,
    claim: 'quality' as const,
  },
  {
    key: 'wide',
    name: '广投放打潮流',
    note: '押认知与社交：几乎把预算全砸进投放，做年轻人吃的那套话题，价格维持中位。',
    price: 105,
    campaignSpend: 58000,
    serviceQuality: 0.62,
    channel: 'delivery' as const,
    claim: 'trend' as const,
  },
  {
    key: 'lean',
    name: '极简低成本',
    note: '押毛利：几乎不投广告，只靠既有认知与最低服务成本跑量，价格压到成本线附近。',
    price: 82,
    campaignSpend: 8000,
    serviceQuality: 0.45,
    channel: 'convenience' as const,
    claim: 'value' as const,
  },
]

/** 方案摘要的中文写法：数字与文案分开拼，避免在 JSX 里散落一堆 toFixed */
function describePlan(plan: (typeof STRATEGIES)[number]): string {
  const channelLabel = plan.channel === 'convenience' ? '便利店' : plan.channel === 'delivery' ? '外卖/线上' : '商超'
  const claimLabel =
    plan.claim === 'value' ? '高性价比' : plan.claim === 'quality' ? '原料与品质' : plan.claim === 'trend' ? '潮流与社交' : '控糖与健康'
  return `定价 ${plan.price} 元、投放 ${(plan.campaignSpend / 10000).toFixed(1)} 万、主打${channelLabel}、主张「${claimLabel}」`
}

/**
 * 用真实人群与真实引擎把四份策略各算一次，给首页当插图。
 *
 * 为什么不摆一个装饰性图形：这张图的论点是「每个人按自己的处境独立选择」。
 * 若不是引擎算出来的，它就只是斑点图案，而这一页剩下的所有话都会跟着失去分量。
 *
 * 为什么四份策略共用同一批人与同一副市场参数：
 * 换了人，读者看到的是「另一群人买了」，学不到东西；同一批人换了决策，
 * 看到的才是「同一个群体对不同杠杆的反应差异」——这正是实验要教的事。
 *
 * 不查库、只依赖纯函数：同 seed 同方案必然同一张图，
 * 也因此首页不会因为数据目录为空而开天窗。
 */
function buildLedgers(): LedgerStrategy[] {
  try {
    const crowd = generateCrowdFromProfile(EXPERIMENT_CROWD_PROFILE, LEDGER_DOTS, 'landing-ledger').members

    // 按收入从低到高重排：让相邻的点处境相近，图上才看得出
    // 「同一个方案对不同人群的说服力并不一样」。混排只会得到一片噪点。
    // 这一份位置表四份策略共用——否则每张图的点序不同，切换时无法对照。
    const position = new Map(
      crowd
        .map((member, index) => ({ index, income: member.income }))
        .sort((a, b) => a.income - b.income)
        .map((item, pos) => [item.index, pos] as const),
    )

    const built: LedgerStrategy[] = []
    for (const plan of STRATEGIES) {
      const state: WorldState = { round: 0, variables: {}, history: [] }
      const outcome = settleCampaign(
        state,
        {
          basePrice: 100,
          baseDemand: 2000,
          unitCost: 45,
          budget: 60000,
          rivalPrice: 95,
          rivalStrength: 0.55,
          seed: 20261213,
          crowd,
        },
        plan,
      )
      if (!outcome.accepted) continue

      const bucket: Record<Choice, number[]> = { me: [], rival: [], exit: [] }
      outcome.choices.forEach((row, index) => {
        const pos = position.get(index)
        if (pos !== undefined && pos < LEDGER_DOTS) bucket[row.choice].push(pos)
      })

      const lost = bucket.rival.length + bucket.exit.length
      built.push({
        key: plan.key,
        name: plan.name,
        note: plan.note,
        plan: describePlan(plan),
        me: bucket.me,
        rival: bucket.rival,
        exit: bucket.exit,
        meCount: bucket.me.length,
        rivalCount: bucket.rival.length,
        exitCount: bucket.exit.length,
        reasons: outcome.reasons
          .filter((item) => item.count > 0)
          .sort((a, b) => b.count - a.count)
          .slice(0, 4)
          .map((item) => ({ label: item.label, count: item.count, share: lost ? item.count / lost : 0 })),
        segments: [...outcome.segments]
          .sort((a, b) => b.size - a.size)
          .slice(0, 4)
          .map((item) => ({ ...item, segment: STRATUM_LABELS.get(item.segment) ?? item.segment })),
        conversionRate: outcome.metrics.conversionRate,
        profit: outcome.metrics.profit,
        diagnosis: outcome.diagnosis,
      })
    }
    return built
  } catch {
    // 插图失败不该让首页挂掉——整块不渲染，主张照常陈述。
    return []
  }
}

/**
 * 定义句里的三个限定词，每个都在排除一种做法。
 *
 * 逐字解释的原因：这半句话读快了像修辞，读细了才知道每一处都在设边界——
 * 没有边界的定义等于没有定义，谁都能说自己也是。
 */
const QUALIFIERS = [
  {
    word: '压缩',
    excludes: '排除照搬现实',
    body: '现实太厚，一学期装不下，也没法重复。压缩是指留下会改变判断的那几个变量，把其余的折成常数——被折掉的部分要能被指名，而不是悄悄省掉。',
  },
  {
    word: '可复现',
    excludes: '排除运气',
    body: '同一个决策、同一个种子，必须得到同一个结果。否则学生无法判断「这次赢了」是因为判断对了，还是因为恰好碰上，课堂也就失去了对账的可能。',
  },
  {
    word: '在课堂内',
    excludes: '排除课后作业',
    body: '后果必须在学生还在场的时候发生。等一周后再看到结果，讨论的冲动已经散了，理论登场的时机也就过了——这是把它做进课时、而不是做成作业的理由。',
  },
]

/**
 * 虚拟教学实验的定义。这一句是全站的词源，其他页面只能引用、不能改写——
 * 同一个词在四个页面上有三种说法，读者会认为这个词是我们临时编的。
 */
const DEFINITION =
  '虚拟教学实验，是把一个决策处境压缩成可复现的模型，让学生在课堂内承担后果、反复试错，从而为抽象理论建立经验锚点的一种教学形式。'

/** 判据是定义的落点：没有判据的「实验」只是活动。 */
const CRITERION = '它的判据不是「像不像真的」，而是「学生的判断能不能被检验」。'

/**
 * 构成一场虚拟教学实验的四个条件。
 *
 * 为什么用「缺则退化为」而不是「包含以下要素」：要素清单是描述性的，
 * 谁都能把自己往清单上靠；退化说明是判定性的，读者可以拿它反过来检验我们。
 * 这一格是整页唯一愿意被证伪的地方，也是这个词能立住的原因。
 */
const LAYERS = [
  {
    key: 'L1',
    title: '处境',
    body: '市场先于学生存在：竞品已定价、预算已限定、渠道已固化。约束不是背景板，是判断的压力来源。',
    degrades: '自由创作',
  },
  {
    key: 'L2',
    title: '主体',
    body: '异质的人群、有立场的对手、按条件出场的角色。他们怎么反应不由学生指定，学生只能猜，然后被打脸。',
    degrades: '单人计算题',
  },
  {
    key: 'L3',
    title: '结算',
    body: '确定性函数把决策变成后果，逐人结算，同一种子同一决策必得同一结果。数字不经过语言模型。',
    degrades: '演讲比赛',
  },
  {
    key: 'L4',
    title: '命名',
    body: '理论在后果之后出现，给刚发生的事一个名字，并留下一个可检验的反事实。先做，后命名。',
    degrades: '游戏',
  },
]

/**
 * 三种最常被误认成的东西。
 *
 * 为什么必须逐条否认：这个词目前没有公认所指，读者一定会按他熟悉的旧类别来理解。
 * 若不先把这些类别挡掉，后面所有论述都会被读成「哦，又一个仿真软件」。
 * 每条只讲判据上的差别，不讲优劣——贬低别人的做法不会让我们显得更好。
 */
const MISREADS = [
  {
    misread: '虚拟仿真',
    verdict: '不是仿真',
    body: '仿真追求保真度，实验追求可证伪性。飞行模拟器要像飞机；实验不要求市场「像」，只要求因果链闭合——学生说降价能提量，系统就要回答提了没有、提到什么程度、增量被谁吃掉了。',
  },
  {
    misread: '案例教学',
    verdict: '不是案例',
    body: '案例是已经闭合的历史，结论唯一，讨论只是在还原一个已知答案；实验是尚未闭合的当下，结论由学生的决策现场生成。案例问「他当年为什么这么做」，实验问「你会怎么做——然后看它发生」。',
  },
  {
    misread: '角色扮演',
    verdict: '不是扮演',
    body: '扮演的价值在体验共情，「演得像」即算成功；实验的价值在对账，「演得像」不算数，判断对不对才算数。角色在实验里是压力的来源，不是氛围的来源。',
  },
]

/**
 * 反向设计的三个动作。
 *
 * 这套顺序在教育设计里叫「逆向设计」（backward design）：先定预期结果，
 * 再定什么算达成的证据，最后才排学习活动。它本身不是新发明，
 * 但文科与经管类课程长期没有真的这么备——原因见页面正文：
 * 这类学科不存在「必须先教才能做」的操作顺序，先讲后练只是沿袭，不是必需。
 */
const DESIGN_MOVES = [
  {
    index: '01',
    title: '先定判据',
    lead: '不从「这门课要讲哪几章」开始，从「学完之后，学生能在什么处境下做出什么判断」开始。',
    body: '判据必须能被一次结算验证，所以它不能写成「理解定价策略」，只能写成「给定竞品价格与成本结构，定出一个不亏的价格，并说清依据」。写不出这条，后面的处境就没有设计目标。',
  },
  {
    index: '02',
    title: '再造处境',
    lead: '把判据需要的那种两难，压进一个可运行的模型里。',
    body: '预算有限、竞品盯着你的价格带、渠道只给你一个货架位。约束越紧，可选动作越少，判断越显形——一个什么都能做的市场，考不出任何判断。处境的唯一存在理由，是让那条判据有机会被违反。',
  },
  {
    index: '03',
    title: '后置解释',
    lead: '后果先于解释到达，而且必须具体到人。',
    body: '系统先算出「119 人本来要买，被竞品抢走」，再让理论登场解释这件事；而不是课前把「价格弹性」发下去，再让学生找一个例子来套。解释若先于后果到达，理论就退回成需要背诵的条目。',
  },
]

/** 三道坎：不是「教得不好」，是教学结构上绕不过去的三件事 */
const PAINS = [
  {
    index: '01',
    title: '概念先于经验',
    status: '课堂的顺序是先给定义，再做练习。',
    cost: '学生在还没见过问题的时候先拿到了答案。理论成了需要背诵的条目，而不是解释经验的工具——考完就还给了老师，因为从来没有一件事需要它。',
  },
  {
    index: '02',
    title: '案例是别人的结论',
    status: '案例课讲的是「某品牌当年做对了什么」。',
    cost: '学生复述的是结论，从未在预算、渠道与竞品的约束下自己算过一次账。判断力不是听出来的，是算错几次之后才有的。',
  },
  {
    index: '03',
    title: '评价没有客观基准',
    status: '方案评分依赖教师印象，或直接交给模型打分。',
    cost: '同一份方案两次评出不同分数，学生无从判断自己错在哪，也就无从改进。分数结束讨论，命名才开启讨论。',
  },
]

/** 三项创新：与上面三道坎一一对应，不是功能，是教学结构上的替换 */
const INNOVATIONS = [
  {
    index: '01',
    title: '决策先于概念',
    lead: '学生先做决定，理论在后果发生之后出现。',
    body: '一堂课四轮，每轮提交一次方案、承受一次后果、修正一次方案。理论此时承担的是解释功能——学生记住的不是定义，是「原来我刚才那个决定撞上了这个」。',
  },
  {
    index: '02',
    title: '后果由确定性引擎结算',
    lead: '转化率、销量、利润与流失归因由确定性函数逐人算出，模型只负责解释。',
    body: '同一决策在同一 seed 下必然得到同一结果，课堂上可以对账。语言模型不参与任何数值，它拿到的只是已经发生的事实。这是教学前提而非技术洁癖：数字若可以商量，学生学会的就是怎么让系统满意。',
  },
  {
    index: '03',
    title: '课程由教师编排',
    lead: '平台不提供标准课程，只提供四种能力与一套装配器。',
    body: '谁在什么时候说话、以什么身份、产出什么介质，由教师决定。平台做的是把坏编排拦住、把好编排的成本降下来，而不是替所有学校决定一门课该长什么样。',
  },
]

/**
 * 一堂课的三幕编排。
 *
 * 这一栏是「新型模式」最直白的说明：一堂课不是一段提示词，
 * 而是「哪一幕、用什么身份、产出什么、谁决定往下走」的编排表。
 */
const STAGES = [
  {
    act: '第一幕',
    title: '情境与约束',
    who: '教学智能体',
    output: '情境简报',
    gate: '学生读完进入下一幕',
    note: '开场只给约束，不给答案：市场已经存在、竞品已经定价、预算有限。',
  },
  {
    act: '第二幕',
    title: '四轮决策',
    who: '600 人群 · 竞品 · 渠道商 · 理论导师',
    output: '逐轮结算 + 流失归因 + 角色发言',
    gate: '轮次跑满才允许交接',
    note: '每轮先结算、后发声。带人群的阶段必须跑满轮次——这是教学约束，不是技术限制。',
  },
  {
    act: '第三幕',
    title: '复盘与迁移',
    who: '理论导师',
    output: '能力画像 + 点评 + 反事实追问',
    gate: '由教师决定何时进入',
    note: '先算出理论最优作基准，再逐轮重放学生的决策，能算出基准的维度才给分。',
  },
]

/** 一轮决策的四步。顺序本身就是主张：先做，后命名 */
const LOOP = [
  {
    title: '提交方案',
    text: '定价、投放、渠道、主张、服务——五个旋钮互相牵制：降价换来转化也抹掉利润，加投放买到认知但前三分之一的预算就买走了大部分。',
  },
  {
    title: '六百人各自做一次选择',
    text: '不是先算一个转化率再倒推人群。每人在自己的收入、渠道习惯与价格敏感度里，比较「买你」「买竞品」「这次不买」哪一个更值。',
  },
  {
    title: '缺口被叫出名字',
    text: '系统不报「你得了 47 分」。它报：你丢的 204 人里，多数是因为他们常去的渠道里根本买不到你。',
  },
  {
    title: '改一处，再看一次',
    text: '同一个市场、同一批人，只动一处，流向因此变化。学生这才知道是哪一步起了作用。方案是被改对的，不是被讲对的。',
  },
]

/** 平台提供的四种能力。一句话一件，不展开——它们是零件，不是主张 */
const ABILITIES = [
  { title: '介质供给', text: '同一份知识可生成教学页、简报、学习单、板书、图谱、判分练习等 24 种教学形态；备课时预先生成，学生进场零等待。' },
  { title: '角色扮演', text: '竞品、渠道商、消费者由智能体扮演。人格版本在开局那一刻锁定，教师中途改提示词不影响进行中的一局。' },
  { title: '人群模拟', text: '600 名带维度与相关性的消费者，按精确名额抽样，代表性可量化校验，而不是一个平均值。' },
  { title: '后果结算', text: '确定性函数按人群逐人结算，并给出理论最优解作为客观基准——能算出基准的维度才给分。' },
]

export default async function Home() {
  const db = await getDb()
  const [settings, auth, student] = await Promise.all([
    loadSettings(),
    currentAuth().catch(() => null),
    currentStudent().catch(() => null),
  ])

  const modes = await db
    .select({ key: schema.modes.key, name: schema.modes.name, world: schema.modes.world, stages: schema.modes.stages })
    .from(schema.modes)
    .where(eq(schema.modes.status, 'active'))

  const ledgers = buildLedgers()
  const studentHref = student && hasClass(student) ? '/app' : '/join'
  const teacherHref = auth ? homeFor(auth) : '/login'

  return (
    <main className="lp">
      {/* ───────────────────────── 定位 ───────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 pt-12 sm:pt-16 lg:px-10">
        <div className="lp-rule flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b pb-5">
          <span className="lp-mono">{settings.platformName} · 市场营销虚拟教学实验平台</span>
          <span className="lp-mono">面向普通高校 · 多校独立部署</span>
        </div>

        <h1 className="lp-display mt-12 max-w-[22ch] text-[clamp(2.2rem,5vw,3.85rem)] sm:mt-16">
          让学生先做决策，
          <br />
          再由后果<span className="text-[#4f46e5]">教会他理论</span>。
        </h1>

        <p className="lp-body mt-9 max-w-[42em] sm:mt-11">
          营小理把一个由消费者、竞品与渠道构成的真实市场装进课堂：学生提交方案，
          确定性引擎逐人结算后果，智能体把后果解释给学生听。平台提供能力，课程由教师编排。
        </p>

        {/* 入口紧跟主张，排在定义之前。
            定义段有三张说明卡，加起来近四百像素——把它放在前面，
            首屏就只剩标题，教师要点滚动才能看见登录口。
            营销页的第一屏必须能进得去，论述是给愿意往下读的人看的。 */}
        <div className="mt-9 flex flex-wrap items-center gap-x-8 gap-y-3 sm:mt-11">
          <Link
            href={teacherHref}
            className="group inline-flex items-center gap-2 rounded-full bg-[#101317] px-6 py-3 text-sm text-white transition hover:bg-[#4f46e5]"
          >
            {auth ? '回到你的工作台' : '教师与管理员登录'}
            <ArrowUpRight aria-hidden="true" size={15} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </Link>
          <Link
            href={studentHref}
            className="inline-flex items-center gap-2 border-b border-[#8f8a7f] pb-1 text-sm text-[#2c3138] transition-colors hover:border-[#4f46e5] hover:text-[#4f46e5]"
          >
            {student && hasClass(student) ? '打开我的班级' : '学生凭班级码进入'}
          </Link>
          <span className="lp-mono">学生无需账号 · 扫码即可入场</span>
        </div>

        {/* 定义：紧跟在入口之后，不与痛点混在一起。
            读者读完第一句会问「这叫什么」，此时给名字，名字才挂得住。 */}
        <div className="lp-rule mt-12 border-t pt-8 sm:mt-14">
          <p className="lp-mono">它叫什么</p>
          <p className="mt-4 max-w-[40em] text-[clamp(1.0625rem,1.6vw,1.25rem)] font-light leading-[1.75] text-[#101317] text-pretty">
            {DEFINITION}
          </p>
          <p className="lp-body mt-4 max-w-[42em] text-[13.5px]">{CRITERION}</p>

          {/* 三个限定词逐个拆开：定义句如果只被读成修辞，就等于没有设边界 */}
          <dl className="mt-8 grid gap-px overflow-hidden rounded-xl border border-[#ddd8cf] bg-[#ddd8cf] sm:grid-cols-3">
            {QUALIFIERS.map((item) => (
              <div key={item.word} className="bg-[#fbfaf8] px-5 py-5">
                <dt className="flex items-baseline gap-2">
                  <span className="text-[0.9375rem] text-[#101317]">{item.word}</span>
                  <span className="font-mono text-[10.5px] tracking-[0.08em] text-[#6e737b]">{item.excludes}</span>
                </dt>
                <dd className="mt-2.5 text-[12.5px] leading-[1.85] text-[#4a4f57] text-pretty">{item.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ───────────────────────── 证据：一次真实结算 ───────────────────────── */}
      {ledgers.length ? (
        <section aria-label="四种策略下的真实结算" className="mx-auto mt-16 max-w-6xl px-6 sm:mt-20 lg:px-10">
          <LedgerBoard strategies={ledgers} />
        </section>
      ) : null}

      {/* ───────────────────────── 分界 ───────────────────────── */}
      {/* 放在证据之后：读者刚看完一次真实结算，再告诉他「这不是仿真、不是案例、
          不是角色扮演」，此时三种误认都已经被那张图顶掉一半了。 */}
      <section className="mx-auto mt-24 max-w-6xl px-6 sm:mt-28 lg:px-10">
        <div className="max-w-[40em]">
          <p className="lp-mono">一 · 它不是什么</p>
          <h2 className="lp-display mt-4 text-[clamp(1.5rem,2.3vw,1.95rem)]">
            三种最容易被认成的东西
          </h2>
          <p className="lp-body mt-4 text-[13.5px]">
            这个词还没有公认所指，所以读者一定会按自己熟悉的那一类来理解。
            先把这三类挡开，后面的话才不会被读成「又一个仿真软件」。
          </p>
        </div>

        <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-[#ddd8cf] bg-[#ddd8cf] sm:mt-14 lg:grid-cols-3">
          {MISREADS.map((item) => (
            <article key={item.verdict} className="bg-[#fbfaf8] p-7 sm:p-8">
              {/* 被误认的名字划掉，判据立在上方：读者先看到差别在哪一栏 */}
              <p className="font-mono text-[11px] tracking-[0.13em] text-[#a8a49b] line-through">
                {item.misread}
              </p>
              <h3 className="mt-2 text-[1.0625rem] font-medium text-[#101317]">{item.verdict}</h3>
              <p className="lp-body mt-4 text-[13.5px]">{item.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ───────────────────────── 痛点 ───────────────────────── */}
      <section className="mx-auto mt-24 max-w-6xl px-6 sm:mt-28 lg:px-10">
        <div className="max-w-[40em]">
          <p className="lp-mono">二 · 解决的问题</p>
          <h2 className="lp-display mt-4 text-[clamp(1.5rem,2.3vw,1.95rem)]">
            市场营销专业教学绕不过去的三道坎
          </h2>
          <p className="lp-body mt-4 text-[13.5px]">
            这三件事不是「教得不够好」，而是教学结构上的顺序问题——换一种结构才能绕过去。
          </p>
        </div>

        <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-[#ddd8cf] bg-[#ddd8cf] sm:mt-14 lg:grid-cols-3">
          {PAINS.map((item) => (
            <article key={item.index} className="bg-[#fbfaf8] p-7 sm:p-8">
              <div className="flex items-baseline gap-3">
                <span className="lp-index">{item.index}</span>
                <h3 className="text-[1.0625rem] font-medium text-[#101317]">{item.title}</h3>
              </div>
              <p className="mt-4 text-[14px] leading-[1.85] text-[#2c3138]">{item.status}</p>
              <p className="lp-body mt-3 border-t border-[#e6e1d8] pt-3 text-[13.5px]">{item.cost}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ───────────────────────── 反向设计 ───────────────────────── */}
      {/* 这一节回答的是「凭什么说它是一种教学形式，而不是一次活动」。
          论证重点不在方法新颖（逆向设计本身不新），而在说明为什么文科与经管类
          课程长期没有真的这么备课——这是全页最专业、也最容易被追问的一段。 */}
      <section className="mx-auto mt-24 max-w-6xl px-6 sm:mt-28 lg:px-10">
        <div className="max-w-[42em]">
          <p className="lp-mono">三 · 方法论：反向设计</p>
          <h2 className="lp-display mt-4 text-[clamp(1.5rem,2.3vw,1.95rem)]">
            从「学完能判断什么」倒着备课
          </h2>
          <p className="lp-body mt-4 text-[13.5px]">
            在教育设计里这叫逆向设计：先定预期结果，再定什么算达成的证据，最后才排学习活动。
            方法本身不新，但文科与经管类课程很少真的这么备——原因值得说清楚。
          </p>
        </div>

        {/* 论证段：为什么这类学科特别需要倒着来 */}
        <div className="lp-rule mt-12 grid gap-8 border-t pt-8 sm:mt-14 lg:grid-cols-2 lg:gap-14">
          <div>
            <h3 className="text-[0.9375rem] font-medium text-[#101317]">理工科有硬约束，文科没有</h3>
            <p className="lp-body mt-3 text-[13.5px]">
              讲电路必须先讲基尔霍夫定律，否则学生连题都读不懂；讲编程必须先讲语法，
              否则第一行代码就报错。这类学科的知识存在
              <span className="text-[#101317]">操作上的前后依赖</span>
              ，「先理论后实践」不是教学选择，是物理事实。
            </p>
            <p className="lp-body mt-3 text-[13.5px]">
              市场营销、管理学、经济学没有这种依赖。不知道「价格弹性」这个词，
              照样能在小卖部前判断该不该涨价——学生带着十几年的生活经验进教室，
              而这些经验里已经包含了大量未经命名的正确判断。
            </p>
          </div>
          <div>
            <h3 className="text-[0.9375rem] font-medium text-[#101317]">于是「先讲后练」变成了沿袭</h3>
            <p className="lp-body mt-3 text-[13.5px]">
              既然不存在非如此不可的顺序，沿用「先讲概念、再举例、最后做练习」就只是习惯，
              而且是一个有代价的习惯：概念在经验之前到达，学生只能靠记忆把它挂住，
              挂不住就掉了。考试考完归还给老师，是这条顺序的必然结果，不是学生不用功。
            </p>
            <p className="mt-3 border-l-2 border-[#4f46e5] pl-4 text-[13.5px] leading-[1.9] text-[#101317]">
              虚拟教学实验做的事情很朴素：把这些学科的顺序也变成有依赖的——
              先让学生撞上后果，理论才有必须到场的位置。
            </p>
          </div>
        </div>

        {/* 三个动作：编号标题在左、论述在右，与上文创新段同一版式，但少一档留白 */}
        <div className="mt-12 sm:mt-14">
          {DESIGN_MOVES.map((item) => (
            <article
              key={item.index}
              className="lp-rule grid gap-4 border-t py-9 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] md:gap-10 md:py-10"
            >
              <div className="flex items-baseline gap-3">
                <span className="lp-index">{item.index}</span>
                <h3 className="text-[1.0625rem] font-medium text-[#101317]">{item.title}</h3>
              </div>
              <div className="max-w-[44em]">
                <p className="text-[14.5px] leading-[1.85] text-[#101317]">{item.lead}</p>
                <p className="lp-body mt-3 text-[13.5px]">{item.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ───────────────────────── 创新 ───────────────────────── */}
      <section className="mx-auto mt-24 max-w-6xl px-6 sm:mt-28 lg:px-10">
        <div className="max-w-[40em]">
          <p className="lp-mono">四 · 教学创新</p>
          <h2 className="lp-display mt-4 text-[clamp(1.5rem,2.3vw,1.95rem)]">
            三项结构上的替换
          </h2>
          <p className="lp-body mt-4 text-[13.5px]">
            与上面三道坎一一对应。每一项都可以被反驳——我们正是拿它们当判据。
          </p>
        </div>

        {/* 一条一横排：编号标题在左，论述在右。中文段落需要足够行宽，
            三栏均分会把一段话切成二十来个字一行，读起来是碎的。 */}
        <div className="mt-12 sm:mt-14">
          {INNOVATIONS.map((item) => (
            <article
              key={item.index}
              className="lp-rule grid gap-4 border-t py-9 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] md:gap-10 md:py-10"
            >
              <div className="flex items-baseline gap-3">
                <span className="lp-index">{item.index}</span>
                <h3 className="text-[1.0625rem] font-medium text-[#101317]">{item.title}</h3>
              </div>
              <div className="max-w-[44em]">
                <p className="text-[14.5px] leading-[1.85] text-[#101317]">{item.lead}</p>
                <p className="lp-body mt-3 text-[13.5px]">{item.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ───────────────────────── 新型模式：编排表 ───────────────────────── */}
      {/* 整条换底色：这是全页唯一一次「换纸」，
          用一个几乎察觉不到的色差把「主张」和「方法」分卷。 */}
      <section className="mt-24 bg-[#f6f3ed] py-20 sm:mt-28 sm:py-24">
        <div className="mx-auto max-w-6xl px-6 lg:px-10">
          <div className="max-w-[42em]">
            <p className="lp-mono">五 · 新型模式</p>
            <h2 className="lp-display mt-4 text-[clamp(1.5rem,2.3vw,1.95rem)]">
              一堂课是一张编排表，不是一段提示词
            </h2>
            <p className="lp-body mt-4 text-[13.5px]">
              市面上多数教学智能体是「一个场景 + 一段提示词」。这里把课拆成可编排的幕：
              哪一幕、谁在场、产出什么、谁决定往下走，每一项都是配置，教师改一行数据就换一门课。
            </p>
          </div>

          {/* 四层结构：把定义句变成一张可勾的清单。
              少了这一块，上面那句定义仍然只是修辞——读者没法拿它去检验任何东西。
              每一层都注明缺了会退化成什么，这是判据的用法，不是免责声明。 */}
          <div className="mt-10 sm:mt-12">
            <p className="lp-mono">构成一场实验的四个条件</p>
            <div className="mt-4 grid gap-px overflow-hidden rounded-xl border border-[#ddd8cf] bg-[#ddd8cf] sm:grid-cols-2 lg:grid-cols-4">
              {LAYERS.map((layer) => (
                <div key={layer.key} className="bg-[#f6f3ed] px-5 py-5">
                  <div className="flex items-baseline gap-2">
                    <span className="lp-index">{layer.key}</span>
                    <h3 className="text-[0.9375rem] text-[#101317]">{layer.title}</h3>
                  </div>
                  <p className="mt-2.5 text-[12.5px] leading-[1.85] text-[#4a4f57] text-pretty">{layer.body}</p>
                  <p className="mt-3 border-t border-[#e2ddd3] pt-2.5 font-mono text-[10.5px] leading-[1.7] tracking-[0.04em] text-[#8b8578]">
                    缺则退化为{layer.degrades}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-[#ddd8cf] bg-[#ddd8cf] sm:mt-14 lg:grid-cols-3">
            {STAGES.map((stage) => (
              <article key={stage.act} className="bg-[#f6f3ed] p-7 sm:p-8">
                <div className="flex items-baseline gap-3">
                  <span className="lp-index">{stage.act}</span>
                  <h3 className="text-[1.0625rem] font-medium text-[#101317]">{stage.title}</h3>
                </div>

                <dl className="mt-5 grid gap-3 text-[13px]">
                  <div>
                    <dt className="lp-mono">在场</dt>
                    <dd className="mt-1 text-[#2c3138]">{stage.who}</dd>
                  </div>
                  <div>
                    <dt className="lp-mono">产出</dt>
                    <dd className="mt-1 text-[#2c3138]">{stage.output}</dd>
                  </div>
                  <div>
                    <dt className="lp-mono">交接</dt>
                    <dd className="mt-1 text-[#2c3138]">{stage.gate}</dd>
                  </div>
                </dl>

                <p className="lp-body mt-5 border-t border-[#e2ddd3] pt-3 text-[13px]">{stage.note}</p>
              </article>
            ))}
          </div>

          <p className="lp-rule mt-8 max-w-[48em] border-t pt-6 text-[13.5px] leading-[1.9] text-[#4a4f57]">
            同一套智能体、介质、人群与结算引擎，换一种编排就是另一种课：
            带人群与结算的是虚拟教学实验，没有数值只有追问的是理论对话课，
            交一份方案让四位评审分头看的是方案评审课。
            <span className="text-[#101317]">换资产就是换课，零代码改动。</span>
          </p>
        </div>
      </section>

      {/* ───────────────────────── 闭环 ───────────────────────── */}
      <section className="mx-auto mt-24 max-w-6xl px-6 sm:mt-28 lg:px-10">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:gap-16">
          <div className="lg:sticky lg:top-24 lg:self-start">
            <p className="lp-mono">六 · 一轮决策</p>
            <h2 className="lp-display mt-4 text-[clamp(1.5rem,2.3vw,1.95rem)]">四步闭环</h2>
            <p className="lp-body mt-4 max-w-[30em] text-[13.5px]">
              学生每轮改一次方案，市场每轮给一次回答；讨论发生在两次回答之间，而不是在课前。
            </p>
          </div>

          <ol>
            {LOOP.map((step, i) => (
              <li
                key={step.title}
                className="lp-rule grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-5 border-t py-6 first:border-t-0 first:pt-0 sm:grid-cols-[3rem_minmax(0,1fr)] sm:gap-x-6"
              >
                <span className="lp-index pt-1">{`0${i + 1}`}</span>
                <div>
                  <h3 className="text-[1.0625rem] font-medium text-[#101317]">{step.title}</h3>
                  <p className="lp-body mt-2 max-w-[40em] text-[14px]">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="lp-rule mt-10 max-w-[46em] border-t pt-6 text-[13.5px] leading-[1.9] text-[#4a4f57]">
          课前可预生成这堂课要用的教学介质，学生进场直接读，不必等生成。
          带人群的决策阶段必须跑满轮次才能交接，后面的诊断与复盘则只能现场生成——备课时不会让你白做一份用不到的材料。
        </p>

        {/* 收尾：把「反向设计」从方法落回它的教育意图。
            全页唯一一次引用教育学术语，且必须给出处——不给处方的引用只是借势。 */}
        <div className="lp-rule mt-12 max-w-[52em] border-t pt-8">
          <p className="lp-body text-[13.5px]">
            这套设计并非我们首创。杜威在《民主主义与教育》里区分过两种学习：
            一种是先把材料装进脑子、留着以后用，另一种是在做事的过程中因需要而获得知识。
            前者省事、可考、可批量，后者麻烦、难评、无法标准化——一百年来课堂选择前者，理由充分。
          </p>
          <p className="mt-4 text-[13.5px] leading-[1.9] text-[#101317]">
            虚拟教学实验要做的，是让后者的成本降到前者的水平：
            处境可以复用，后果可以复算，判据可以事先写死。
            <span className="text-[#4f46e5]">当「在做事中获得知识」不比「背下来」更贵时，教学才有得选。</span>
          </p>
        </div>
      </section>

      {/* ───────────────────────── 能力 ───────────────────────── */}
      <section className="mx-auto mt-24 max-w-6xl px-6 sm:mt-28 lg:px-10">
        <div className="max-w-[40em]">
          <p className="lp-mono">七 · 平台能力</p>
          <h2 className="lp-display mt-4 text-[clamp(1.5rem,2.3vw,1.95rem)]">
            四种能力，一套装配器
          </h2>
          <p className="lp-body mt-4 text-[13.5px]">
            平台本身不绑定任何一种教学方法。教师用装配器把这四种能力按阶段排成一节课，
            课的形态由教师决定，不由平台决定。
          </p>
        </div>

        <div className="mt-12 grid gap-8 sm:mt-14 sm:grid-cols-2 lg:grid-cols-4">
          {ABILITIES.map((item) => (
            <div key={item.title} className="lp-rule border-t pt-5">
              <h3 className="text-[0.9375rem] font-medium text-[#101317]">{item.title}</h3>
              <p className="lp-body mt-2.5 text-[13px]">{item.text}</p>
            </div>
          ))}
        </div>

        {/* 已装配的模式：一行清单，标出各自的交互性质——它们是指路，不是卖点 */}
        {modes.length ? (
          <div className="lp-rule mt-12 border-t pt-6">
            <p className="lp-mono">已装配模式 · 换资产就是换课</p>
            <div className="mt-4 grid gap-px overflow-hidden rounded-xl border border-[#ddd8cf] bg-[#ddd8cf] sm:grid-cols-2 lg:grid-cols-3">
              {modes.map((mode) => {
                const nature = modeNature(mode)
                const stageCount = ((mode.stages ?? []) as { enabled?: boolean }[]).filter((s) => s.enabled !== false).length
                return (
                  <Link
                    key={mode.key}
                    href={modeEntryHref({ key: mode.key, world: mode.world })}
                    className="group bg-[#fbfaf8] px-5 py-4 transition-colors hover:bg-white"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm text-[#101317] group-hover:text-[#4f46e5]">{mode.name}</span>
                      <span className="font-mono text-[11px] tabular-nums text-[#6b7078]">{stageCount} 幕</span>
                    </div>
                    <p className="mt-1 text-[12px] text-[#6b7078]">{nature.label}</p>
                  </Link>
                )
              })}
            </div>
          </div>
        ) : null}
      </section>

      {/* ───────────────────────── 入口 ───────────────────────── */}
      <section aria-label="进入方式" className="mx-auto mt-24 max-w-6xl px-6 sm:mt-28 lg:px-10">
        <div className="lp-rule grid gap-10 border-t pt-10 sm:grid-cols-2 sm:gap-16">
          <Link href={teacherHref} className="group block">
            <p className="lp-mono">{auth ? '你已登录' : '教师与管理员'}</p>
            {/* 下划线必须挂在文字自己的 span 上，不能挂在这个 flex 上：
                text-decoration 不会传播到 flex 子项，挂在外层等于没画。 */}
            <p className="lp-display mt-3 flex items-baseline gap-2 text-[1.4375rem]">
              <span className="inline-block border-b border-[#8f8a7f] pb-2 transition-colors group-hover:border-[#4f46e5]">
                {auth ? '回到你的工作台' : '进入工作台'}
              </span>
              <ArrowUpRight
                aria-hidden="true"
                size={17}
                className="translate-y-0.5 text-[#4f46e5] transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              />
            </p>
            <p className="lp-body mt-3 text-[13.5px]">
              {auth
                ? `${auth.user.name} · ${ROLE_LABELS[auth.role]} · ${auth.tenant.name}`
                : '用邮箱与密码登录。配置、备课、上课三条工作线各自独立，进入后只显示当前需要的那几项。'}
            </p>
          </Link>

          <Link href={studentHref} className="group block">
            <p className="lp-mono">{student && hasClass(student) ? '你已在班级里' : '学生'}</p>
            <p className="lp-display mt-3 flex items-baseline gap-2 text-[1.4375rem]">
              <span className="inline-block border-b border-[#8f8a7f] pb-2 transition-colors group-hover:border-[#4f46e5]">
                {student && hasClass(student) ? '打开我的班级' : '凭班级码进入'}
              </span>
              <ArrowUpRight
                aria-hidden="true"
                size={17}
                className="translate-y-0.5 text-[#4f46e5] transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              />
            </p>
            <p className="lp-body mt-3 text-[13.5px]">
              {student && hasClass(student)
                ? `${student.studentName ?? student.studentNo} · 学号 ${student.studentNo}`
                : '不需要账号。课堂上扫老师投影的签到码即可直接进入；也可以用班级码加学号姓名进入。'}
            </p>
          </Link>
        </div>
      </section>

      <footer className="mx-auto mt-16 max-w-6xl px-6 pb-16 lg:px-10">
        <div className="lp-rule flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t pt-6">
          <p className="lp-mono">多校独立部署 · 学校之间资产与数据隔离 · 学生无需账号</p>
          <Link href="/demo" className="lp-mono transition-colors hover:text-[#4f46e5]">
            演示台 ↗
          </Link>
        </div>
        <p className="mt-5 text-[11px] leading-relaxed tracking-[0.06em] text-[#74797f]">
          {settings.platformName} · {settings.platformTagline}
        </p>
      </footer>
    </main>
  )
}
