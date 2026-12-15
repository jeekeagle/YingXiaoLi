// ---------------------------------------------------------------------------
// 一键演示内容
//
// 演示要解决的是一个具体问题：现场只有几分钟，没人手打一屏表单。
// 所以这里不是「填几个默认值」——是三套能自圆其说的教学情境，
// 每一套都把「学生要做什么决定」压在真实商业张力上，
// 让引擎算出来的结果本身就有争议可讲。
//
// 三条硬规矩：
//   1. 演示数据必须让引擎真的有东西可算——价格要在成本与需求上限之间，
//      预算要在「够做但不够全做」的区间；填成极端值，后果就没有讨论价值。
//   2. 案例评审的数字要自己加得平——三项预算合计等于总预算，
//      否则第一条硬检查就会报警，演示一开始就变成在解释自己的填表错误。
//   3. 不写死数据库 ID——理论/案例按名称匹配，种子重灌后仍然有效。
//      匹配不上时页面要明说「演示内容未装配」，而不是静默退化成空表单。
// ---------------------------------------------------------------------------

/** 定价决策实验的演示情境 */
export interface ExperimentDemo {
  key: string
  title: string
  /** 一句话说清这场实验在争什么 */
  tension: string
  studentId: string
  studentName: string
  problem: string
  basePrice: number
  baseDemand: number
  unitCost: number
  budget: number
  /** 演示时学生第一轮该试什么——给主持人的提示，不进表单 */
  coachNote: string
  /** 预选的模式 key；不填就是定价实验 */
  modeKey?: string
}

/**
 * 营销方案实验的演示情境。
 *
 * 与定价实验的关键差别：这里的「争什么」不是价格高低，
 * 而是**同一份预算下先解决哪一件事**——认知、渠道、还是主张。
 * 所以每个情境都对应一条明确的教学路径，不是随手填的参数。
 */
export interface CampaignDemo {
  key: string
  title: string
  tension: string
  studentId: string
  studentName: string
  problem: string
  basePrice: number
  baseDemand: number
  unitCost: number
  budget: number
  coachNote: string
}

/** 理论对话课的演示情境 */
export interface SeminarDemo {
  key: string
  title: string
  studentId: string
  studentName: string
  problem: string
  /** 理论名称（按名匹配，不写死 id） */
  theoryName: string
  coachNote: string
}

/** 方案评审课的演示方案 */
export interface CaseDemo {
  key: string
  title: string
  tension: string
  studentId: string
  studentName: string
  /** 案例名称（按名匹配；留空表示自己写情境） */
  caseName: string
  brand: string
  audience: string
  positioning: string
  price: number
  unitCost: number
  channelCut: number
  budget: number
  content: number
  ads: number
  channel: number
  targetCustomers: number
  expectedRepeat: number
  risks: string
  coachNote: string
}

/** 介质工坊的一键组合：资料 + 介质 + 风格 */
export interface WorkshopDemo {
  key: string
  title: string
  /** 理论或案例的名称 */
  sourceName: string
  sourceKind: 'theory' | 'case'
  mediumKey: string
  styleKey: string
  /** 这一份在演示里要让人看到什么 */
  expect: string
}

export const EXPERIMENT_DEMOS: ExperimentDemo[] = [
  {
    key: 'tea-price-hike',
    title: '涨价会不会把老客赶走',
    tension: '毛利率只有 55%，但竞品在打价格战。涨价能救利润，也可能毁掉复购。',
    studentId: 'demo01',
    studentName: '演示学生 A',
    problem: '原料涨了 12%，我想把售价从 19 提到 22，但不确定老客会不会直接转去竞品。',
    basePrice: 19,
    baseDemand: 2400,
    unitCost: 8.5,
    budget: 80000,
    coachNote: '第一轮先原价不动，只加投放，看销量和利润各自怎么动——这样第二轮涨价才有对照。',
  },
  {
    key: 'coffee-premium',
    title: '高端线到底该定多高',
    tension: '成本 26 元的精品咖啡，需求上限不大。定低了不赚钱，定高了没人买。',
    studentId: 'demo02',
    studentName: '演示学生 B',
    problem: '我们的豆子和门店都比连锁品牌好，但消费者只愿意按连锁的价格买单。',
    basePrice: 39,
    baseDemand: 1500,
    unitCost: 26,
    budget: 120000,
    coachNote: '第一轮可以故意定低到 34，看销量上去了利润却没上去——为第三轮的提价做铺垫。',
  },
  {
    key: 'snack-squeeze',
    title: '被两头夹住的零食',
    tension: '单位成本 6.2 元，渠道扣点重。降价抢量会亏，不降价又没声量。',
    studentId: 'demo03',
    studentName: '演示学生 C',
    problem: '量贩零食把价格打到 7.9 元，我跟价就没有毛利，不跟就丢货架。',
    basePrice: 12.9,
    baseDemand: 4200,
    unitCost: 6.2,
    budget: 60000,
    coachNote: '第一轮按 12.9 原价跑，第二轮降到 9.9，第三轮再试 15.9——三档对比最容易看出需求弹性。',
  },
]

// ---------------------------------------------------------------------------
// 营销方案实验的演示情境
//
// 参数口径沿用实验默认（基准价 100、成本 45、需求 2000、预算 6 万），
// 这是标定过的一组值：基准方案转化落在 30% 左右，做对了能到 60%，
// 做砸了跌到 5% 以下。换掉这组数会让「做对 / 做砸」的对比失去刻度，
// 所以演示情境只在「争什么」上变，不在市场刻度上变。
// ---------------------------------------------------------------------------

export const CAMPAIGN_DEMOS: CampaignDemo[] = [
  {
    key: 'tea-channel-first',
    title: '同样的钱，先砸广告还是先铺货',
    tension:
      '你的产品在便利店买得到、在外卖上买不到，而这批人四成靠外卖下单。投放加满也会有人「想买但买不到」。',
    studentId: 'demo01',
    studentName: '演示学生 A',
    problem: '预算只有 6 万。是该先让更多人知道我，还是先让我在更多人常买的地方出现？',
    basePrice: 100,
    baseDemand: 2000,
    unitCost: 45,
    budget: 60000,
    coachNote:
      '第一轮故意选「外卖/线上」但只投 1 万，会看到大量「渠道买不到」——第二轮把渠道换成便利店再看归因怎么变。',
  },
  {
    key: 'tea-claim-mismatch',
    title: '好产品讲错了话',
    tension:
      '你的配料确实干净，但这批人里六成不太在意健康。对所有人讲控糖，等于对一半人说废话。',
    studentId: 'demo02',
    studentName: '演示学生 B',
    problem: '我们主打零添加，复购却一直上不去。到底是我说错了，还是人群选错了？',
    basePrice: 100,
    baseDemand: 2000,
    unitCost: 45,
    budget: 60000,
    coachNote:
      '第一轮讲「控糖与健康」跑一遍，第二轮换成「高性价比」——主张类流失会明显下降，转化率会自己说话。',
  },
  {
    key: 'tea-price-trap',
    title: '降价为什么反而亏',
    tension: '降到 70 元，买你的人确实变多了，但预算照花、成本照付，利润是负的。',
    studentId: 'demo03',
    studentName: '演示学生 C',
    problem: '竞品卖 95，我想卖 70 抢份额。销量上去了，钱却亏了，问题出在哪？',
    basePrice: 100,
    baseDemand: 2000,
    unitCost: 45,
    budget: 60000,
    coachNote:
      '第一轮定 70 元配 4 万投放，看转化率和利润同时出现——这是全课最值得停一下的地方：份额不是目的。',
  },
]

export const SEMINAR_DEMOS: SeminarDemo[] = [
  {
    key: 'loyalty-paradox',
    title: '贵 20% 还在复购，为什么',
    studentId: 'demo01',
    studentName: '演示学生 A',
    problem: '我们产品比竞品贵 20%，老客户还是在复购，但我不知道这是为什么，也不知道能撑多久。',
    theoryName: '价格歧视理论',
    coachNote: '导师会追问「这些老客户和流失的新客户有什么不同」——这正是价格歧视的识别条件。',
  },
  {
    key: 'anchor-doubt',
    title: '定价是不是全靠心理作用',
    studentId: 'demo02',
    studentName: '演示学生 B',
    problem: '我们把标价从 199 改成 299 再打七折，销量反而涨了。这算不算骗人？',
    theoryName: '锚定效应定价',
    coachNote: '导师会逼你分清「锚」和「信息」——如果折扣掩盖了真实质量差异，伦理问题就出现了。',
  },
  {
    key: 'segment-doubt',
    title: '我们的用户到底该分几类',
    studentId: 'demo03',
    studentName: '演示学生 C',
    problem: '后台有三千份问卷，我做了聚类但营销同事说没法用。问题出在哪？',
    theoryName: 'STP 理论',
    coachNote: '导师会追问你「这些分类在行为上真的不一样吗」——细分要有可观测的差异，不只是态度不同。',
  },
]

export const CASE_DEMOS: CaseDemo[] = [
  {
    key: 'qingting-tea',
    title: '0 糖气泡茶饮「清汀」',
    tension: '预算只够把一件事做透，内容、投流、渠道三项都要钱。财务和渠道会给出相反的意见。',
    studentId: 'demo01',
    studentName: '演示学生 A',
    caseName: '',
    brand: '气泡茶饮「清汀」0 糖系列',
    audience: '一线城市 25–32 岁的互联网从业者，工作日晚上九点后还在加班，第二天早上还要早起。',
    positioning: '加班到十点的人，喝不胖的甜。',
    price: 28,
    unitCost: 9,
    channelCut: 0.25,
    budget: 300000,
    content: 80000,
    ads: 160000,
    channel: 60000,
    targetCustomers: 6000,
    expectedRepeat: 1.5,
    risks: '我假设「加班场景」能带来复购。如果三个月内人均复购低于 1.2 次，说明这只是尝鲜，投放就该停。',
    coachNote: '评审会在这里打架：财务算获客回本会嫌 6000 人太少，渠道会嫌 6 万门店费不够铺货。',
  },
  {
    key: 'sanjia-coffee',
    title: '冷萃咖啡「三时」',
    tension: '单价高、复购低。要么把预算全砸投放换新客，要么全砸内容做复购。',
    studentId: 'demo02',
    studentName: '演示学生 B',
    caseName: '',
    brand: '冷萃咖啡「三时」',
    audience: '写字楼里 28–40 岁的女性管理者，上午需要提神但不想喝奶咖，也不想摄入糖。',
    positioning: '下午三点前不犯困的冷萃。',
    price: 22,
    unitCost: 7.5,
    channelCut: 0.2,
    budget: 200000,
    content: 90000,
    ads: 70000,
    channel: 40000,
    targetCustomers: 5000,
    expectedRepeat: 2.4,
    risks: '我假设冷萃的复购来自「每天固定时刻」。如果两个月内复购集中在周末，说明场景不成立，要改定位。',
    coachNote: '消费者评审会给高分（场景对），财务评审会算 2.4 次复购够不够回本——分歧就在这里。',
  },
  {
    key: 'guoli-snack',
    title: '坚果零食「果粒记」',
    tension: '成本被原料卡住，渠道扣点高。这份方案在算术上就很紧，评审会直接戳。',
    studentId: 'demo03',
    studentName: '演示学生 C',
    caseName: '',
    brand: '每日坚果「果粒记」',
    audience: '二三线城市 30–45 岁的家庭主妇，给上小学的孩子准备课间加餐，在意配料表干净。',
    positioning: '配料表只有坚果和水果干。',
    price: 39,
    unitCost: 21,
    channelCut: 0.3,
    budget: 150000,
    content: 50000,
    ads: 60000,
    channel: 40000,
    targetCustomers: 4000,
    expectedRepeat: 1.8,
    risks: '我假设家长愿意为干净配料多付 15%。如果首月复购低于 1.5 次，说明溢价撑不住，要改成大包装走量。',
    coachNote: '这份方案的毛利最薄——财务评审的批评最狠，正好用来展示「先算账再讲道理」。',
  },
]

export const WORKSHOP_DEMOS: WorkshopDemo[] = [
  {
    key: 'price-discrimination-lesson',
    title: '教学页 · 价格歧视',
    sourceName: '价格歧视理论',
    sourceKind: 'theory',
    mediumKey: 'lesson_page',
    styleKey: 'soft-ui',
    expect: '六到八页可翻的教学页，投屏讲「什么时候可以差别定价、什么时候会失效」。',
  },
  {
    key: 'stp-infographic',
    title: '信息图 · STP',
    sourceName: 'STP 理论',
    sourceKind: 'theory',
    mediumKey: 'infographic',
    styleKey: 'swiss-grid',
    expect: '高信息密度的速查图，网格对齐，适合发给学生课后自查。',
  },
  {
    key: 'luckin-case-debrief',
    title: '案例复盘 · 瑞幸 × 茅台',
    sourceName: '瑞幸 × 茅台「酱香拿铁」：品牌联名的爆品逻辑',
    sourceKind: 'case',
    mediumKey: 'case_debrief',
    styleKey: 'editorial',
    expect: '杂志版式的深度复盘：联名为什么爆、能不能复制。',
  },
  {
    key: 'anchor-plain',
    title: '白话解读 · 锚定效应',
    sourceName: '锚定效应定价',
    sourceKind: 'theory',
    mediumKey: 'plain_language',
    styleKey: 'blackboard',
    expect: '板书风的白话版，把术语翻译成学生能自己复述的话。',
  },
  {
    key: 'anchor-quiz',
    title: '判分练习 · 锚定效应',
    sourceName: '锚定效应定价',
    sourceKind: 'theory',
    mediumKey: 'quiz',
    styleKey: 'seminar',
    expect: '结构化判分练习，答完即出分与解析。',
  },
  {
    key: 'anchor-audio',
    title: '讲稿 · 锚定效应',
    sourceName: '锚定效应定价',
    sourceKind: 'theory',
    mediumKey: 'audio_script',
    styleKey: 'seminar',
    expect: '逐句讲稿，配音后就是一段可直接播放的课堂音频。',
  },
]
