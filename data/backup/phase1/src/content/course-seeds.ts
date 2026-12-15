// ---------------------------------------------------------------------------
// 内置课程：一学期排好的市场营销课，备课内容随种子落库
//
// 为什么课程内容要单独成一个文件，而不是塞进 db-seed.ts：
// 种子脚本负责「怎么写进库」，这里负责「写什么」。混在一起之后，
// 改一句课次摘要要在一堆 insert 语句里翻，而课程内容本身是要被人反复读的。
//
// ── 这些课为什么这样排 ──
//
// 虚拟教学实验的判据是「学生的判断能不能被检验」，所以每一次课都必须
// 落在一次可被结算、可被复盘的判断上。排课因此遵守三条：
//
//   1. 先决策，后理论：前几次课全部是带结算的实验，理论在后果之后出现；
//      理论对话课排在学生已经撞过墙之后，那时他才知道自己缺的是哪一步。
//   2. 同一个模式换内容就是另一堂课：定价实验上两次，一次讲成本结构、
//      一次讲涨价，差别全在这次课绑定的理论与案例上——这正是课次这一层
//      存在的意义（见 core/medium/lesson-context.ts）。
//   3. 越靠后越要学生自己判断：案例课与评审课把「对错」交给数字人和四位
//      立场冲突的评审，教师不再给标准答案。
//
// ── 每一列都不能省 ──
//
//   summary        学生看到的这次课要做什么
//   core_content   生成器读到的这次课到底要讲什么（比 summary 具体得多）
//   theory_refs    这次课只允许用的理论（按名称查库，查不到就跳过）
//   case_refs      这次课参照的真实案例（结局不进课前材料，见 lesson-context）
//   target_abilities  这次课要练的能力，课程总结据此回扣
//
// 少写 core_content，生成器就只剩模式名与市场刻度，备出来的材料会和
// 同一模式的另一次课长得一模一样——那是「内置课程」最常见的失败方式。
// ---------------------------------------------------------------------------

export interface LessonSeed {
  /** 固定 id：种子要幂等，改了内容重灌即可，不能每次生成新 id */
  id: string
  seq: number
  title: string
  modeKey: string
  summary: string
  coreContent: string
  theoryRefs: string[]
  caseRefs: string[]
  abilities: { name: string; weight: number }[]
  /**
   * 学习介质清单：这次课学生课前课后自己读哪几份、每份服务于哪条教学目标。
   *
   * 它不挂在模式上（见 schema 的 topics.study_media 注释）：同一模式上两次课，
   * 第 3 次讲边际成本、第 7 次讲渠道冲突，要配的学习介质必然不同。
   * objectiveKeys 必须逐字对得上 modes.objectives 的 key——对不上会被收口丢掉。
   */
  studyMedia: { mediumKey: string; objectiveKeys: string[]; focus: string }[]
}

export interface CourseSeed {
  id: string
  name: string
  term: string
  description: string
  /** 配套班级：固定 id + 班级码。班级 id 不能由课程 id 推导——推导出来的与历史值不同， */
  /** 重灌会在库里留下一个课程指向旧班、新班另起一个的孤儿班 */
  classId: string
  classCode: string
  lessons: LessonSeed[]
}

/**
 * 固定 id 前缀：一眼能看出是内置课程，不是运行时生成的。
 *
 * 前三位沿用旧种子里的课次 id（…4401 / …4402 / …4403）：
 * 改用另一套 id 重灌，旧的三行会作为孤儿留在库里，而它们的 seq 与新课次撞在一起——
 * 课程页会显示「第 1 次课」出现两次，而库里没有任何约束会拦住这件事。
 */
const LESSON_ID = (n: number) => `44444444-4444-4444-8444-4444444444${String(n).padStart(2, '0')}`

// ===========================================================================
// 课程一 · 市场营销学（主线，八次课）
//
// 从「定一个价」开始，到「让四个立场同时审你的方案」结束。
// 八次课覆盖平台全部七种模式：五种带结算的实验、一种理论对话、一种方案评审。
// ===========================================================================

const MARKETING_CORE: LessonSeed[] = [
  {
    id: LESSON_ID(1),
    seq: 1,
    title: '定价决策：价格、投放与利润曲线',
    modeKey: 'pricing_lab',
    summary:
      '在给定成本结构下连续四轮定价与投放，每一轮都看到真实的转化率、销量与利润。目标不是把价格定高或定低，而是找到「再降一元会少赚多少」的那条边界。',
    coreContent: [
      '这一课只解决一个判断：价格不是一个数字，是一条需求曲线上的一个点。',
      '学生最容易犯的错是把「降价能多卖」当成结论。结算会告诉他：降价多卖的那部分，可能正好吃掉全部利润。',
      '四条必须自己撞一次才知道的边界：',
      '一、需求上限存在。价格降到某个点之后，销量不再涨——那部分人本来就不买这个品类。',
      '二、投放与价格不是独立的。把预算全砸在低价上，等于用广告费买本该由价格承担的让利。',
      '三、服务质量是有代价的变量。它能提高转化，但它吃掉的成本要靠价格或销量补回来。',
      '四、竞品强度是外生的。你降价，竞品也降价；你涨到某个点，竞品会吃掉你腾出来的份额。',
      '课堂上不要提前讲「需求弹性」这个词。让学生先跑完四轮，再在复盘里把弹性这件事说出来。',
    ].join('\n'),
    theoryRefs: ['价格歧视理论', '心理定价', '锚定效应定价', '4P 营销组合'],
    caseRefs: ['蜜雪冰城：极致供应链下的低价护城河'],
    abilities: [
      { name: '在成本与需求之间找价格边界', weight: 0.4 },
      { name: '区分「多卖」与「多赚」', weight: 0.35 },
      { name: '读懂竞品反应对定价的约束', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'plain_language', objectiveKeys: ['pricing_wtp_layers'], focus: '读完能用自己的话说清：为什么同一件商品可以对不同的人定不同的价。' },
      { mediumKey: 'concept_graph', objectiveKeys: ['pricing_anchor_order', 'pricing_counterfactual'], focus: '看清「报价 → 锚定 → 下一轮改动」这三个概念是怎么连起来的。' },
      { mediumKey: 'quiz', objectiveKeys: ['pricing_wtp_layers', 'pricing_transfer'], focus: '暴露「降价就能多卖」这个直觉错在哪一题上。' },
    ],
  },
  {
    id: LESSON_ID(2),
    seq: 2,
    title: '营销方案：把预算分配到渠道与人群',
    modeKey: 'campaign_lab',
    summary:
      '交出一整套方案：对谁说、说什么、在哪卖、定多贵。数字人各自做三向选择——买你、买竞品、还是干脆不买。真正要读的不是转化率，而是「没买的人去了哪里」。',
    coreContent: [
      '这一课的核心动作是分配，而不是选择。预算有限时，给谁、不给谁，本身就是定位。',
      '必须让学生分清三种流失，它们的下一个动作完全不同：',
      '一、不知道你（认知问题）→ 该加投放或换渠道，而不是降价。',
      '二、知道你但不选你（主张问题）→ 该改价值主张或人群，而不是加预算。',
      '三、想买但买不到（渠道问题）→ 该铺渠道，降价毫无意义。',
      '把「转化率 31%」翻译成「248 人渠道买不到、141 人主张不对路」，是这一课要带走的方法。',
      '教师在复盘时不要给标准方案。同一份预算有不止一种合理分配，学生的判断是否成立，',
      '取决于他能不能从归因里读出下一个动作，而不是取决于他的方案和教师的一样。',
    ].join('\n'),
    theoryRefs: ['STP 理论', '定位理论', '4P 营销组合', '整合营销传播（IMC）'],
    caseRefs: ['元气森林：气泡水赛道的差异化切入'],
    abilities: [
      { name: '把流失归因到可执行的动作', weight: 0.45 },
      { name: '在预算约束下做人群与渠道取舍', weight: 0.35 },
      { name: '用数字人的去向检验自己的假设', weight: 0.2 },
    ],
    studyMedia: [
      { mediumKey: 'cheat_sheet', objectiveKeys: ['campaign_channel_fit', 'campaign_hypothesis'], focus: '做投放决策前能先查一遍：渠道与人群错配长什么样。' },
      { mediumKey: 'plain_language', objectiveKeys: ['campaign_segment'], focus: '读完能说出「对谁说话」和「对所有人说同一句」差在哪。' },
      { mediumKey: 'quiz', objectiveKeys: ['campaign_segment', 'campaign_transfer'], focus: '把「转化率低」拆成认知 / 主张 / 渠道三类时，能选对是哪一类。' },
    ],
  },
  {
    id: LESSON_ID(3),
    seq: 3,
    title: '案例一：茶饮新品上市',
    modeKey: 'case1_tea_launch',
    summary:
      '向一个已经有竞品的市场推新品。四轮之后进入归因诊断：把最关键的一轮拿出来，说清那轮的流失原因、你改了什么、结果变没变。教练会指出你把哪个归因读成了哪个。',
    coreContent: [
      '这是第一次把「诊断」单独拎出来的一课。前两次课只看结果，这一次要看自己读结果的方式对不对。',
      '这一课最常见的错：把「没认知到」当成「价格太高」。',
      '两者的处方完全相反——前者该加投放，后者该降价。读错一次，后面三轮都会改错方向。',
      '诊断教练不纠正答案，只做一件事：指出学生把哪个归因读成了哪个，并要求他回到那一轮的方案里找证据。',
      '课堂节奏：四轮方案占一半时间，诊断占另一半。诊断慢，是这一课设计上的需要。',
      '收尾要回答：如果换一群人（年龄、收入结构变了），你原来那套归因方法还够用吗。',
    ].join('\n'),
    theoryRefs: ['STP 理论', '定位理论', '渠道冲突与治理', '品类创新理论'],
    caseRefs: ['元气森林：气泡水赛道的差异化切入', '三顿半：超即溶咖啡的品类开创与返航计划'],
    abilities: [
      { name: '区分认知、主张与渠道三类流失', weight: 0.4 },
      { name: '用上一轮的事实检验自己的诊断', weight: 0.35 },
      { name: '承认证据不足而不是硬给结论', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'case_debrief', objectiveKeys: ['case1_attribution', 'case1_segment_positioning'], focus: '在决策点先自己做选择，再对照真实结果，看归因差在哪一步。' },
      { mediumKey: 'reading', objectiveKeys: ['case1_sample_validity'], focus: '读完能判断一条结论是「一个人说的」还是「一群人说的」。' },
      { mediumKey: 'quiz', objectiveKeys: ['case1_attribution', 'case1_transfer'], focus: '把「没认知到」和「价格太高」这两个归因分清楚。' },
    ],
  },
  {
    id: LESSON_ID(4),
    seq: 4,
    title: '理论对话：把困惑变成一个可回答的问题',
    modeKey: 'theory_seminar',
    summary:
      '带着一个真实困惑进来，和一条理论对话三轮：先把问题说清楚，再被追问证据，最后压成一句你自己能用的判断，并说清它在什么条件下失效。',
    coreContent: [
      '这一课放在第三次课之后，是有意的：学生已经撞过墙，才知道自己缺的是哪一步。',
      '在此之前讲理论，他只会背名词；在此之后讲理论，他是在找一个能解释自己失败的东西。',
      '教师的任务不是讲，是追问。三条规矩：',
      '一、学生说「我不懂定价」，要逼成「我在第几轮、因为什么、少算了哪一步」。',
      '二、允许说不知道，但必须说清不知道的是哪一步。',
      '三、最后那句判断必须带边界——它在什么条件下会失效。没有边界的判断不是判断，是口号。',
      '这一课不设标准答案。评价学生的依据只有一个：他的表述里哪一步还缺证据。',
    ].join('\n'),
    theoryRefs: ['消费者决策五阶段模型', '心理账户', '期望确认理论'],
    caseRefs: ['泡泡玛特：情绪价值与盲盒机制的争议平衡'],
    abilities: [
      { name: '把模糊困惑翻译成可回答的问题', weight: 0.4 },
      { name: '指出自己的判断缺哪一步证据', weight: 0.35 },
      { name: '给判断写清失效条件', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'annotation', objectiveKeys: ['seminar_frame'], focus: '读完能把一个模糊困惑改写成理论能处理的问题。' },
      { mediumKey: 'concept_graph', objectiveKeys: ['seminar_evidence'], focus: '看清自己那句话缺的是哪一步证据。' },
      { mediumKey: 'podcast_script', objectiveKeys: ['seminar_boundary'], focus: '听完能说出一条判断在什么条件下会失效。' },
    ],
  },
  {
    id: LESSON_ID(5),
    seq: 5,
    title: '案例二：便利店自有品牌与样本代表性',
    modeKey: 'case2_convenience_brand',
    summary:
      '同一套方案，240 人的小样本：上班族与送礼型占多数，学生省钱党只占四分之一。渠道是三元的，铺错渠道的人根本不会遇见你。这一课还要学一件事——样本不具代表性时，结论能不能用。',
    coreContent: [
      '这一课与第三次课是同一个引擎、同一套主张与渠道，只有市场结构与人群不同。',
      '把它单独排一次课，是因为它要教的东西不是「换了个市场」，而是「样本代表性」本身。',
      '三个要点：',
      '一、240 人的样本里，价格敏感型只占四分之一。你在这批人身上验证过的价格结论，',
      '    换到 600 人、价格敏感型近半的市场上，不成立——这不是运气，是结构。',
      '二、渠道是三元的（便利店 / 外卖 / 商超）。铺错渠道的人根本不会遇见你，',
      '    这类流失在数据上和「不想要」长得一模一样，只能靠归因区分。',
      '三、效度问题必须说出来。样本的偏离度是可算的，教师要带学生看这个数，',
      '    并问：偏离到这个程度，你的结论还能不能拿去别的市场用。',
      '这一课允许学生质疑数据本身。质疑数据，是这一课要练的能力，不是跑题。',
    ].join('\n'),
    theoryRefs: ['渠道冲突与治理', '全渠道零售', '品牌延伸理论', '长尾理论'],
    caseRefs: ['名创优品：十元店的全球化品牌升级'],
    abilities: [
      { name: '判断结论能不能跨市场迁移', weight: 0.4 },
      { name: '识别样本结构对结论的约束', weight: 0.35 },
      { name: '区分渠道不可达与需求不存在', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'theory_analysis', objectiveKeys: ['case2_small_sample', 'case2_interval'], focus: '拿自己的结论对照：240 人的样本能代表谁、代表不了谁。' },
      { mediumKey: 'reading', objectiveKeys: ['case2_small_sample'], focus: '读完能说出样本结构为什么会改变结论。' },
      { mediumKey: 'quiz', objectiveKeys: ['case2_interval', 'case2_transfer'], focus: '能把「这就是全部」改口成「这只说明这批人」。' },
    ],
  },
  {
    id: LESSON_ID(6),
    seq: 6,
    title: '涨价决策：成本压力下的价格重设',
    modeKey: 'case3_price_hike',
    summary:
      '单位成本被压到 82 元，不涨价就是微利，降价直接亏损。这一课要判断的是「涨多少」：涨到 125 最好，涨到 150 又掉回去。难点不在于敢不敢涨，而在于涨到哪一步就该停。',
    coreContent: [
      '这堂课的市场刻度是算出来的，不是随手填的：成本 45 时最优解就是「不涨价」，',
      '文案说「毛利率被压到 55%」而引擎算出定价 100 最赚钱——文案与引擎对着干，',
      '是这门课最坏的一种失败，它不报错，只是把课教反。',
      '所以成本取 82：它同时满足两条——不涨价只是微利、降价即亏损（必须涨价），',
      '同时涨到 125 最好、涨到 150 又掉回 5364（涨多少有取舍）。',
      '学生最容易犯的错不是「涨太多」，是「不敢涨」。基准价仍取 100，就是为了让这个错先发生。',
      '课堂重点：把「该不该涨」和「涨到多少」拆成两个判断。前者是算术，后者才是营销。',
      '复盘时要回到锚定：涨价消息本身会改变顾客的参照点，涨价幅度和说法是一回事。',
    ].join('\n'),
    theoryRefs: ['动态定价', '锚定效应定价', '损失厌恶与前景理论', '心理定价'],
    caseRefs: ['花西子：东方美学定价与文化叙事'],
    abilities: [
      { name: '把「该不该」与「多少」拆成两个判断', weight: 0.4 },
      { name: '在成本压力下找到涨价的最优幅度', weight: 0.35 },
      { name: '考虑涨价说法对参照点的影响', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'theory_analysis', objectiveKeys: ['case3_elasticity'], focus: '把「涨多少会开始赶走本来会买的人」拆成可以自己算的一步。' },
      { mediumKey: 'plain_language', objectiveKeys: ['case3_info_loss'], focus: '读完能说清只有「买 / 不买」的数据丢掉了什么。' },
      { mediumKey: 'quiz', objectiveKeys: ['case3_elasticity', 'case3_transfer'], focus: '把「该不该涨」和「涨到多少」当成两个判断分开答。' },
    ],
  },
  {
    id: LESSON_ID(7),
    seq: 7,
    title: '方案评审：让四个立场同时审你的方案',
    modeKey: 'case_review',
    summary:
      '把方案写成能算账的形式：价格、单位成本、渠道扣点、预算拆分、预计新增客户。财务、消费者、竞品、渠道四位评审同时审，他们的意见会打架——打架的地方就是你要自己判断的地方。',
    coreContent: [
      '前六次课都是学生和数字人之间的事。这一次换成四个会互相冲突的立场。',
      '先把方案写成能被算账的形式，这一步本身就在筛掉没想清楚的方案：',
      '写不出渠道扣点，说明你不知道货是怎么到顾客手里的。',
      '四位评审的职权权重与五个评分维度全部公开，学生能自己按表复算总分。',
      '课堂重点不是总分，是三条改进的顺序。',
      '教师要让学生注意评审之间打架的地方：财务要压预算、渠道要加投入、',
      '消费者要更低的价格、竞品盯着你的差异化。四条都对，学生必须自己排序。',
      '这一课不给标准方案。评分可复算，但排序没有唯一解。',
    ].join('\n'),
    theoryRefs: ['商业模式画布', '4C 理论', '顾客终身价值（CLV）', 'SWOT 分析'],
    caseRefs: ['完美日记：KOL 金字塔投放的得与失'],
    abilities: [
      { name: '把方案写成可被核算的形式', weight: 0.35 },
      { name: '在冲突的立场之间排改进顺序', weight: 0.4 },
      { name: '按公开权重复算评分', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'theory_analysis', objectiveKeys: ['review_account'], focus: '拿一份方案自己算一遍账：哪几项算不回来，就是没想清楚的地方。' },
      { mediumKey: 'cheat_sheet', objectiveKeys: ['review_priority'], focus: '把四条评审意见排成改进顺序时，先看权重再动手。' },
      { mediumKey: 'reading', objectiveKeys: ['review_stance'], focus: '读完能说出同一个方案为什么会在四个立场里得到四句不同的话。' },
    ],
  },
  {
    id: LESSON_ID(8),
    seq: 8,
    title: '品牌与复购：从一次成交到长期资产',
    modeKey: 'campaign_lab',
    summary:
      '同样是营销方案实验，这一次的账要算得更长：投放买来的是一次成交，还是一个会复购的人。判断标准从「这一轮卖了多少」换成「这笔预算多久能收回来」。',
    coreContent: [
      '这一次课与第二次课用同一个模式、同一批人，但绑定的理论与案例完全不同——',
      '同一模式换内容就是另一堂课，这是课次这一层存在的意义。',
      '要练的判断：把每一笔投放换算成获客成本，再和顾客终身价值放在一起看。',
      '三个要点：',
      '一、便宜买来的顾客如果不复购，获客成本再低也是亏的。',
      '二、品牌资产的投入当期看不到转化，但它压低了以后每一轮的获客成本。',
      '三、私域的意义不是「多一个渠道」，是把已经付过一次钱的人再找回来。',
      '复盘要回答：这一轮你投的钱，是在买这一次的销量，还是在买下一次更便宜的销量。',
    ].join('\n'),
    theoryRefs: ['品牌资产模型（Aaker）', '顾客终身价值（CLV）', '私域流量运营', '关系营销'],
    caseRefs: ['完美日记：KOL 金字塔投放的得与失', '蔚来汽车：从卖车到经营用户企业'],
    abilities: [
      { name: '把投放换算成获客成本与回收期', weight: 0.4 },
      { name: '区分当期销量与长期资产', weight: 0.35 },
      { name: '判断一笔预算买的是哪一层的增长', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'plain_language', objectiveKeys: ['campaign_transfer'], focus: '读完能说出「买一次成交」和「买一个会复购的人」差在哪。' },
      { mediumKey: 'concept_graph', objectiveKeys: ['campaign_hypothesis'], focus: '看清获客成本、复购、回收期这几个概念是怎么连起来的。' },
      { mediumKey: 'case_library', objectiveKeys: ['campaign_segment', 'campaign_channel_fit'], focus: '拿两个真实品牌对照：它们把钱花在了哪一层增长上。' },
    ],
  },
]

// ===========================================================================
// 课程二 · 数字营销与品牌增长（专题，四次课）
//
// 主线课讲「营销是什么」，这一门讲「线上环境里它变成了什么」。
// 四次课仍然全部落在可结算的判断上，不做综述。
// ===========================================================================

const DIGITAL_GROWTH: LessonSeed[] = [
  {
    id: LESSON_ID(11),
    seq: 1,
    title: '流量与转化：把预算花在能收回来的人群上',
    modeKey: 'campaign_lab',
    summary:
      '同样是分配预算，这一次要分清「买量」和「经营」。数字人各自做三向选择，你从他们的去向里判断：哪一部分人值得继续追加，哪一部分人再投也是浪费。',
    coreContent: [
      '这一课要练的判断只有一句：预算应该追着已经跑通的人群走，而不是追着便宜走。',
      '便宜的流量往往对应「本来就不买」的人。结算会告诉你，你花钱买到的是销量还是认知。',
      '三个要点：',
      '一、认知度是累计的，前几轮看着没转化的那部分预算，可能正在为后面几轮铺路。',
      '二、把「都不买」和「买竞品」分开看：前者是品类问题，后者才是你的问题。',
      '三、追加预算之前先问一句：这一轮多投的钱，是多卖了，还是只是把同一批人买贵了。',
      '教师不要在第一轮就点破「先跑通再放大」，让学生先做一次均匀分配，看看结果。',
    ].join('\n'),
    theoryRefs: ['AARRR 海盗指标', 'RTB 程序化广告', 'SEO/SEM 搜索营销', '数据驱动营销（CDP）'],
    caseRefs: ['完美日记：KOL 金字塔投放的得与失'],
    abilities: [
      { name: '判断哪部分人群值得追加预算', weight: 0.4 },
      { name: '区分买量与经营', weight: 0.35 },
      { name: '用归因而非转化率做决策', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'cheat_sheet', objectiveKeys: ['campaign_channel_fit'], focus: '追预算前先查一遍：这笔钱买的是销量还是认知。' },
      { mediumKey: 'podcast_script', objectiveKeys: ['campaign_hypothesis'], focus: '听完能说清「先跑通再放大」是怎么来的。' },
      { mediumKey: 'quiz', objectiveKeys: ['campaign_segment'], focus: '判断哪一部分人群值得继续追加、哪一部分再投也是浪费。' },
    ],
  },
  {
    id: LESSON_ID(12),
    seq: 2,
    title: '案例二：渠道结构决定增长上限',
    modeKey: 'case2_convenience_brand',
    summary:
      '240 人的便利店常客，渠道是三元的。这一课只看一件事：铺错渠道的人根本不会遇见你，而这类流失在数据上和「不想要」长得一模一样——你怎么把它分辨出来。',
    coreContent: [
      '把这一课放进数字营销专题，是因为线上渠道和线下渠道的差别，',
      '在这里被压缩成了一个可以直接观察的数字：人去了哪里。',
      '三个要点：',
      '一、渠道不可达造成的流失，不能靠降价或改主张解决。',
      '二、小样本的结构会改变结论：这里的四分之一价格敏感型，不能代表大众市场。',
      '三、全渠道不是「每个渠道都铺」，是在有限的预算里选能遇见目标人群的那几个。',
      '课堂上要求学生对比第二次课的经验：同样的人换了渠道结构，判断要改哪一条。',
    ].join('\n'),
    theoryRefs: ['全渠道零售', 'O2O 闭环', '渠道冲突与治理', '长尾理论'],
    caseRefs: ['名创优品：十元店的全球化品牌升级'],
    abilities: [
      { name: '分辨渠道不可达与需求不存在', weight: 0.45 },
      { name: '在有限预算下选择渠道组合', weight: 0.3 },
      { name: '评估样本结构对结论的限制', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'reading', objectiveKeys: ['case2_interval'], focus: '读完能用区间而不是一个数来描述结果。' },
      { mediumKey: 'theory_analysis', objectiveKeys: ['case2_small_sample'], focus: '拿自己的结论对照：240 人的样本代表得了谁。' },
      { mediumKey: 'quiz', objectiveKeys: ['case2_transfer'], focus: '换一个样本规模，能判断原来的结论还能不能说出口。' },
    ],
  },
  {
    id: LESSON_ID(13),
    seq: 3,
    title: '案例一：新品上市的四轮归因',
    modeKey: 'case1_tea_launch',
    summary:
      '四轮方案加一次诊断。这一次把重点放在「读错归因」这件事上：把「没认知到」当成「价格太高」，后面三轮都会改错方向。教练只指出你把哪个读成了哪个，不替你改方案。',
    coreContent: [
      '这一课在专题里承担的是「方法」这一层：不是学会一个案例，是学会一套归因顺序。',
      '归因顺序必须是：先看人去了哪里，再看为什么，最后才决定下一个动作。',
      '三个要点：',
      '一、转化率是结果，不是原因。停在转化率上，就永远不知道该动哪一个变量。',
      '二、诊断要能回到上一轮的方案里找证据，说不出证据的诊断只是猜测。',
      '三、改了之后结果没变，可能是方向对但幅度不够，也可能是诊断本来就错——',
      '    这两种情况必须分清，否则下一轮还会再错一次。',
      '收尾的迁移问题换成：换一个品类（不是换人群），你这套归因顺序还成立吗。',
    ].join('\n'),
    theoryRefs: ['STP 理论', '定位理论', '整合营销传播（IMC）', 'AIDA 模型'],
    caseRefs: ['元气森林：气泡水赛道的差异化切入'],
    abilities: [
      { name: '按固定顺序做流失归因', weight: 0.45 },
      { name: '用证据支撑诊断', weight: 0.3 },
      { name: '区分诊断错与幅度不够', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'theory_analysis', objectiveKeys: ['case1_attribution'], focus: '把「人去了哪里」和「为什么」拆成两步，不急着下结论。' },
      { mediumKey: 'concept_graph', objectiveKeys: ['case1_attribution', 'case1_segment_positioning'], focus: '能画出转化率背后的几个变量，并标出哪一个是自己能改的。' },
      { mediumKey: 'quiz', objectiveKeys: ['case1_sample_validity', 'case1_transfer'], focus: '换一个品类，能判断自己这套归因顺序还成不成立。' },
    ],
  },
  {
    id: LESSON_ID(14),
    seq: 4,
    title: '理论对话：品牌资产到底在解决什么问题',
    modeKey: 'theory_seminar',
    summary:
      '三次实验之后，学生手上已经有一堆「投放—转化」的经验。这一课带一条品牌理论进来追问：你花的那些看不见效果的钱，究竟在买什么，它在什么条件下会失效。',
    coreContent: [
      '这一课放在专题的最后，是因为它要回答前面三次实验留下的问题：',
      '为什么有些预算当期没有转化，后面几轮却越来越便宜。',
      '对话的规矩与主线课相同：不讲理论，只追问；允许不知道，但要说清不知道哪一步。',
      '三个必须被追问到的点：',
      '一、品牌资产不是「知名度」，是它能不能降低后面每一轮的获客成本。',
      '二、资产是累计的，所以它有投入期——当期看不到转化不等于没效果。',
      '三、它的失效条件：品类变化太快、或者渠道权力过大时，资产会贬值。',
      '最后要学生写下一句带边界的判断，并说清这套判断在什么情况下不能用在别处。',
    ].join('\n'),
    theoryRefs: ['品牌资产模型（Aaker）', '品牌叙事', 'KOL 影响者营销', '平台经济与网络效应'],
    caseRefs: ['东方甄选：知识直播的转型突围', '花西子：东方美学定价与文化叙事'],
    abilities: [
      { name: '把品牌投入解释成可检验的假设', weight: 0.4 },
      { name: '说清一条判断的失效条件', weight: 0.35 },
      { name: '用自己跑过的数据支撑论证', weight: 0.25 },
    ],
    studyMedia: [
      { mediumKey: 'reading', objectiveKeys: ['seminar_frame'], focus: '读完能说出品牌资产问的到底是什么问题。' },
      { mediumKey: 'theory_analysis', objectiveKeys: ['seminar_evidence'], focus: '拿自己跑过的投放数据，找出哪一条能当证据、哪一条只是感觉。' },
      { mediumKey: 'quiz', objectiveKeys: ['seminar_boundary'], focus: '能说清这条判断在什么条件下会失效。' },
    ],
  },
]

export const COURSE_SEEDS: CourseSeed[] = [
  {
    id: '33333333-3333-4333-8333-333333333333',
    name: '市场营销学',
    term: '2026-2027-1',
    description:
      '主线课：从定价决策开始，到方案评审结束。八次课覆盖带结算的虚拟教学实验、理论对话与方案评审，全部判断都可被检验。',
    // 沿用历史班级 id：示范班的班级码 MKT2026 已经发出去过，换 id 等于作废它
    classId: '22222222-2222-4222-8222-222222222222',
    classCode: 'MKT2026',
    lessons: MARKETING_CORE,
  },
  {
    id: '33333333-3333-4333-8333-333333333334',
    name: '数字营销与品牌增长',
    term: '2026-2027-1',
    description:
      '专题课：四次课全部围绕「一笔预算买的是当期销量还是长期资产」展开，全部落在可结算的判断上。',
    classId: '22222222-2222-4222-8222-222222222223',
    classCode: 'DMG2026',
    lessons: DIGITAL_GROWTH,
  },
]
