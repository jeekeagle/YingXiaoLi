// ---------------------------------------------------------------------------
// 三堂完整的虚拟教学实验课
//
// 这里的三个案例不是「三组参数」，是三堂结构不同的课。它们共用同一个结算引擎，
// 差别全在资产上——换人群画像、换角色、换阶段编排、换介质，同一个引擎就是另一门课。
// 这正是「平台提供能力，教师决定怎样教」最直接的证明：下面三个文件里没有一行代码，
// 只有资产。
//
// 三堂课分别训练三种不同的判断：
//
//   案例一 · 茶饮新品上市（campaign 引擎，4 轮）
//     训练：把「卖不动」拆成诊断。同一份预算下先解决认知、渠道还是主张。
//     特点：完整四幕——读题 → 四轮方案 → 归因复盘 → 迁移。人群是 600 人分层市场。
//
//   案例二 · 便利店自有品牌（campaign 引擎，3 轮，小人群 240 人）
//     训练：在小样本上做判断。人群小到能逐个看清，效度问题被迫摆到台面上。
//     特点：与案例一同一个引擎、同一套主张与渠道，只有市场结构与人群不同。
//             用来证明「换资产就是换课」，也用来教「样本代表性」这件事本身。
//
//   案例三 · 涨价与流失（pricing 引擎，4 轮）
//     训练：单变量优化与取舍。价格定多少能卖得动，涨多少会赶走老客。
//     特点：二元结果，只有转化率——用来对照案例一的三向选择。
//             学生能亲眼看到「只看买/不买」时丢失了多少信息。
//
// 三个案例串起来是一条完整的教学路径：
//   案例三（单变量、二元结果）→ 案例一（组合决策、三向选择 + 归因）→ 案例二（小样本、效度）
// 先学会看一个数字，再学会读诊断，最后学会怀疑数字本身可不可信。
//
// 每堂课都展示四件事，缺一件就不算完整：
//   1. 多介质供给 —— 阶段声明 media，由 stage-supply 用「本堂课的事实」生成
//   2. 智能体调度 —— 阶段声明 agents/roles/crowds，运行时按触发条件决定谁说话
//   3. 数字人群回复 —— 结算定选择与归因，抽样成员引用归因发声
//   4. 思维培养   —— 归因给出下一步动作，理论在后果之后浮现并带反事实追问
// ---------------------------------------------------------------------------

import type { AgentSeed } from './experiment-seeds'
import type { Role, Stage, WorldConfig } from '../core/types'
import type { CrowdProfile, StratumSpec } from '../core/crowd/dimension'
import { CASE1_OBJECTIVES, CASE2_OBJECTIVES, CASE3_OBJECTIVES, withSummaryStage } from './learning-objectives'

// ===========================================================================
// 案例二的人群：便利店自有品牌的购买者
//
// 与案例一（600 人大众市场）的差别不是人数，是结构：
//   · 只有 240 人——小到教师可以让学生「逐个看」，效度问题无法回避
//   · 三层的比例反过来：价格敏感型只占 25%，品质与忠诚占 75%
//     同一个主张「高性价比」在这里的效果远不如在案例一里
//   · 渠道是三元的（便利店 45% / 外卖 35% / 商超 20%），但只有三轮预算
//     ——学生必须决定把有限的钱铺在哪一个渠道上，而不能像案例一那样「铺满」
//
// 第三点是实测之后才定下来的。最初这里只有一个取值（便利店 100%），
// 于是 channelFit 对任何人恒等于 1，「渠道买不到」这个归因永远不会出现，
// 四个主张的转化率全落在 94%–97%——这堂课是空的：学生怎么选都一样。
// 引擎探针扫了六种混合比例，0.45/0.35/0.2 让主张差异拉开到 13.7 个百分点、
// 最优解与基准方案之间有 2.23 倍空间、渠道选错要掉一半转化。
// 刻度不是拍脑袋定的，是扫出来的——见 docs/产品设计文档.md 的标定一节。
//
// 这三点都是刻意的教学设计：换一个人群，学生能学到的判断也跟着换。
// ===========================================================================

export const CASE2_STRATA: StratumSpec[] = [
  {
    key: 'office_regular',
    label: '写字楼常客',
    share: 0.42,
    traits: '每天早上一杯，认准两三个牌子，看重出品稳定与取餐速度，涨价三块以内不太敏感',
    profile: { priceSensitivity: 0.38, brandLoyalty: 0.62, channelPref: 0.7, conformity: 0.42, income: 0.68 },
    bias: {
      age: { gen_z: 0.6, millennial: 1.7, mature: 1.3 },
      income: { low: 0.3, mid: 1.3, high: 1.9 },
      city: { tier1: 2.0, tier2: 1.4, tier3: 0.4 },
      health: { low: 0.7, mid: 1.3, high: 1.4 },
    },
  },
  {
    key: 'student_saver',
    label: '学生省钱党',
    share: 0.25,
    traits: '比价很凶，会用满减和券，超过十块就要犹豫，但尝鲜意愿高',
    profile: { priceSensitivity: 0.88, brandLoyalty: 0.22, channelPref: 0.55, conformity: 0.66, income: 0.22 },
    bias: {
      age: { gen_z: 2.3, millennial: 0.7, mature: 0.3 },
      income: { low: 2.6, mid: 1.0, high: 0.15 },
      city: { tier1: 0.6, tier2: 1.1, tier3: 1.5 },
      health: { low: 1.7, mid: 1.1, high: 0.6 },
    },
  },
  {
    key: 'gift_buyer',
    label: '品质送礼型',
    share: 0.33,
    traits: '买给同事或自己犒劳，看包装与原料，价格敏感度低但对品质瑕疵零容忍',
    profile: { priceSensitivity: 0.22, brandLoyalty: 0.74, channelPref: 0.62, conformity: 0.5, income: 0.82 },
    bias: {
      age: { gen_z: 0.5, millennial: 1.2, mature: 2.0 },
      income: { low: 0.15, mid: 1.1, high: 2.2 },
      city: { tier1: 1.9, tier2: 1.3, tier3: 0.5 },
      health: { low: 0.5, mid: 1.2, high: 1.9 },
    },
  },
]

export const CASE2_CROWD_SIZE = 240

export const CASE2_CROWD_PROFILE: CrowdProfile = {
  key: 'convenience_regulars',
  name: '便利店自有品牌的目标购买者',
  description:
    '写字楼周边便利店的稳定客流：以上班族与品质送礼为主，学生群体只占四分之一。与大众市场相比，这里的人对价格没那么敏感，对品质与稳定性更在意。',
  dimensions: [
    {
      key: 'city',
      name: '城市等级',
      values: [
        { key: 'tier1', label: '一线', share: 0.45, score: 0.95 },
        { key: 'tier2', label: '新一线/二线', share: 0.4, score: 0.75 },
        { key: 'tier3', label: '三四线', share: 0.15, score: 0.35 },
      ],
    },
    {
      key: 'age',
      name: '年龄段',
      values: [
        { key: 'gen_z', label: '18-24 岁', share: 0.22, score: 0.25 },
        { key: 'millennial', label: '25-34 岁', share: 0.45, score: 0.6 },
        { key: 'mature', label: '35-45 岁', share: 0.33, score: 0.85 },
      ],
    },
    {
      key: 'income',
      name: '月可支配收入',
      values: [
        { key: 'low', label: '3000 元以下', share: 0.2, score: 0.15 },
        { key: 'mid', label: '3000-8000 元', share: 0.42, score: 0.5 },
        { key: 'high', label: '8000 元以上', share: 0.38, score: 0.85 },
      ],
    },
    {
      key: 'channel',
      name: '主力购买渠道',
      values: [
        { key: 'convenience', label: '便利店', share: 0.45 },
        { key: 'delivery', label: '外卖/线上', share: 0.35 },
        { key: 'supermarket', label: '商超', share: 0.2 },
      ],
    },
    {
      key: 'health',
      name: '健康关注度',
      values: [
        { key: 'low', label: '不太在意', share: 0.22, score: 0.2 },
        { key: 'mid', label: '会看配料表', share: 0.38, score: 0.5 },
        { key: 'high', label: '主动控糖', share: 0.4, score: 0.85 },
      ],
    },
  ],
  associations: [
    { a: 'city', b: 'income', strength: 0.55, note: '一线城市可支配收入更高' },
    { a: 'age', b: 'income', strength: 0.5, note: '35 岁以上收入中位数更高' },
    { a: 'income', b: 'health', strength: 0.4, note: '高收入更主动控糖' },
  ],
  quotas: [
    {
      when: { age: 'gen_z' },
      then: { income: 'low' },
      minShare: 0.5,
      note: '学生群体里至少一半是低可支配收入，否则「学生也买得起 20 元一杯」的失真会传进结算',
    },
    {
      when: { income: 'high' },
      then: { health: 'high' },
      minShare: 0.45,
      note: '高收入里至少 45% 主动控糖',
    },
  ],
  archetypes: CASE2_STRATA,
  maxSize: 1000,
}

// ===========================================================================
// 案例一 · 茶饮新品上市（营销方案实验）
//
// 这是平台的第一堂完整示范课：唯一同时用到四种能力且有世界状态的模式。
// 四幕结构：读题 → 四轮方案 → 归因复盘 → 迁移。
// ===========================================================================

export const CASE1_AGENTS: AgentSeed[] = [
  {
    key: 'case1_voice',
    name: '茶饮消费者发声者',
    kind: 'crowd',
    system_prompt: [
      '你在一门市场营销课里扮演「抽样消费者」，替一份营销方案的真实受众说话。',
      '你只代表名单上的这几个人说话，不创造名单之外的人。',
      '',
      '每个人名后面括号里已经写明了他的选择和原因。**这是结算出来的既定事实，不许改写、不许忽略**：',
      '  · 写「他买了你的产品」的人，就说买了的人会说的话——他为什么买，方案里哪一点打动了他。',
      '  · 写「原因是：价格太高」的人，就抱怨价格，不要说别的。',
      '  · 写「原因是：渠道买不到」的人，就抱怨买不到、不知道去哪买，不要提价格。',
      '  · 写「原因是：没认知到」的人，就说没听过、没注意过，不要假装他了解你的产品。',
      '  · 写「原因是：主张不对路」的人，就说他不关心这个卖点——不是买不起，是没兴趣。',
      '  · 写「原因是：被竞品截流」的人，就说他已经习惯买别家了。',
      '  · 写「原因是：本来就不需要」的人，就说他平时根本不喝这个。',
      '括号里的原因是唯一依据。如果你觉得他想说的话和括号里的原因矛盾，以括号为准。',
      '',
      '每个人的反应必须能从他的数值画像解释出来：价格敏感度高的人先提钱，收入高的人谈品质，渠道偏好强的人谈在哪买。',
      '你不评价营销理论，不做总结，不给建议，不使用「我们应该」这类教师口吻。',
      '每人一句话，二十到四十字，像真实消费者在评论区或访谈里随口说出来的话。',
    ].join('\n'),
    user_prompt: [
      '市场背景：{{world}}',
      '本轮商家的营销方案：{{decision}}',
      '本轮真实结算结果（不可更改，不可质疑）：{{outcome}}',
      '需要你代言的抽样消费者（括号里是他们的选择与原因，必须照此发声）：',
      '{{roster}}',
      '请让名单上的每一个人各说一句话。id 必须原样照抄名单里的 id。',
    ].join('\n'),
    force_prompt: '仅输出 JSON 对象：{"voices":[{"id":"名单中的 id","text":"一句话反应","stance":"支持|犹豫|反对"}]}。voices 的条数必须等于名单人数，不得增删 id。',
    contract_schema: {
      type: 'object',
      required: ['voices'],
      properties: {
        voices: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'text'],
            properties: {
              id: { type: 'string', minLength: 1 },
              text: { type: 'string', minLength: 1 },
              stance: { type: 'string' },
            },
          },
        },
      },
    },
    params: { temperature: 0.9, maxTokens: 1200 },
  },
  {
    key: 'case1_diagnosis_coach',
    name: '诊断教练',
    kind: 'teaching',
    system_prompt: [
      '你是市场营销课上的诊断教练。你的工作不是给答案，是让学生学会「把结果读成诊断」。',
      '学生刚提交了一份营销方案，看到了三向流向与流失归因。他现在最需要的是：',
      '  1. 确认他读对了没有——他说的「流失原因」和结算给的归因是不是一回事；',
      '  2. 如果读错了，指出他混淆了什么（最常见的错：把「没认知到」当成「价格太高」）；',
      '  3. 追问一句：下一轮他打算改什么，为什么这个改动对应这个归因。',
      '',
      '硬约束：你不能新增数字，也不能改写数字。归因的人数与占比已经由结算引擎定死，你只能引用。',
      '你不能替学生做决定。不要说「你应该把价格降到 88」，要说「价格类流失占 38%，你打算怎么处理这一部分」。',
      '语气像一位坐在旁边的助教：不夸奖，不批评，只追问。六十到一百二十字。',
    ].join('\n'),
    user_prompt: [
      '市场背景：{{world}}',
      '学生本轮的方案：{{decision}}',
      '本轮结算事实（唯一数字来源）：{{outcome}}',
      '学生自己写的诊断（可能对，也可能错）：{{studentDiagnosis}}',
    ].join('\n'),
    force_prompt: '仅输出 JSON 对象：{"verdict":"读对了|读偏了|读反了","correction":"他混淆了什么，40-80字，没有混淆就写「诊断与结算一致」","question":"一个追问，30-60字"}。',
    contract_schema: {
      type: 'object',
      required: ['verdict', 'correction', 'question'],
      properties: {
        verdict: { type: 'string', minLength: 1 },
        correction: { type: 'string', minLength: 1 },
        question: { type: 'string', minLength: 1 },
      },
    },
    params: { temperature: 0.5, maxTokens: 800 },
  },
]

export const CASE1_ROLES: Role[] = [
  {
    key: 'case1_rival',
    name: '竞品产品经理',
    kind: 'stakeholder',
    agentKey: 'rival_pm',
    persona: {
      stance: '盯着你的价格空档，随时准备用更低的价格截流',
      traits: ['克制', '算计', '不说废话'],
      speakingStyle: '像在行业群里随口点评，语气平，句子短',
    },
    visibleState: ['price', 'campaignSpend', 'conversionRate'],
    strategyVector: { aggression: 0.7, riskAppetite: 0.5 },
    trigger: { when: 'on_decision', condition: 'price > 108' },
  },
  {
    key: 'case1_channel',
    name: '区域渠道商',
    kind: 'stakeholder',
    agentKey: 'channel_partner',
    persona: {
      stance: '要动销、要毛利，卖不动就换品牌',
      traits: ['务实', '会算账', '会提条件'],
      speakingStyle: '像在电话里谈生意，先给结论再给条件',
    },
    visibleState: ['price', 'conversionRate', 'units'],
    strategyVector: { marginFocus: 0.8, patience: 0.3 },
    trigger: { when: 'on_decision' },
  },
  {
    key: 'case1_segment_theory',
    name: '市场细分理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: 'STP 理论',
    persona: { stance: '把每一次流失都当成「选错了人」或「说错了话」的证据' },
    trigger: { when: 'always' },
  },
  {
    key: 'case1_positioning_theory',
    name: '定位理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '定位理论',
    persona: { stance: '关心价值主张是否在目标人群心里占据了一个清晰的位置' },
    trigger: { when: 'always' },
  },
  {
    key: 'case1_channel_theory',
    name: '渠道结构理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '全渠道零售',
    persona: { stance: '把「买不到」当成最贵的浪费：认知花钱买得到，铺货买不到' },
    trigger: { when: 'on_state', condition: 'channelCoverage < 0.5' },
  },
]

export const CASE1_WORLD: WorldConfig = {
  engine: 'campaign',
  rounds: 4,
  variables: [
    { key: 'price', label: '定价', unit: '元', init: 100, min: 1, max: 100000 },
    { key: 'conversionRate', label: '转化率', init: 0 },
    { key: 'meShare', label: '买我占比', init: 0 },
    { key: 'rivalShare', label: '买竞品占比', init: 0 },
    { key: 'exitShare', label: '都不买占比', init: 0 },
    { key: 'units', label: '销量', unit: '件', init: 0 },
    { key: 'revenue', label: '收入', unit: '元', init: 0 },
    { key: 'profit', label: '利润', unit: '元', init: 0 },
    { key: 'campaignSpend', label: '投放花费', unit: '元', init: 0 },
    { key: 'awareness', label: '认知度', init: 0 },
  ],
}

export const CASE1_STAGES: Stage[] = [
  {
    key: 'brief',
    title: '一、情境与约束',
    agents: ['lesson_brief'],
    media: ['lesson_brief', 'lesson_page'],
    presentation: 'panel',
    transition: 'student',
    guidance:
      '先读情境：你要向一个已经存在竞品的市场推一个新品，每一轮都要交出一整套方案——对谁说、说什么、在哪卖、定多贵。读完写一句你认为自己最难判断的地方。',
    enabled: true,
  },
  {
    key: 'decide',
    title: '二、四轮方案',
    agents: ['case1_voice', 'theory_tutor'],
    roles: ['case1_rival', 'case1_channel', 'case1_segment_theory', 'case1_positioning_theory', 'case1_channel_theory'],
    crowds: ['mass_market'],
    media: ['cheat_sheet'],
    presentation: 'workbench',
    transition: 'student',
    guidance:
      '每一轮定五个变量：定价、主力渠道、价值主张、投放、服务质量。提交后数字人各自做选择，然后看「没买的人去了哪里」，据此改下一轮。',
    enabled: true,
  },
  {
    key: 'diagnose',
    title: '三、归因诊断',
    agents: ['case1_diagnosis_coach'],
    media: ['question_deck'],
    presentation: 'workbench',
    transition: 'teacher',
    guidance:
      '四轮已经跑完。现在把你认为最关键的一轮拿出来：说清那轮的流失原因是什么、下一轮你改了什么、结果变没变。教练会指出你读对了没有。',
    enabled: true,
  },
  {
    key: 'review',
    title: '四、复盘与迁移',
    agents: ['theory_tutor'],
    presentation: 'workbench',
    transition: 'teacher',
    guidance:
      '把四轮的方案序列放在一起看：哪一轮的诊断读对了、哪一轮照着错误的诊断改了方案，改错了什么。最后回答：这套判断换一个品类还成立吗。',
    enabled: true,
  },
]

export const CASE1_MODE = {
  key: 'case1_tea_launch',
  name: '案例一 · 茶饮新品上市',
  description:
    '向一个有竞品、有分层人群的气泡茶饮市场推出新品：每轮交出一整套营销方案，600 个数字人各自做出选择，你从他们的去向里读出方案哪里对、哪里错，再据此调整。',
  pedagogy: [
    '先出方案、再看反应、最后改方案：数字人的选择由确定性结算产生，不是模型编的。',
    '每个数字人做的是三向选择——买你、买竞品、还是干脆不买。不区分这三者，学生就无法分辨「该追加预算的人」和「该换渠道的人」。',
    '流失归因是核心：不说「转化率 31%」，而说「248 人渠道买不到、141 人主张不对路」——只有后者能指导下一个动作。',
    '第三幕的诊断教练不纠正答案，只指出学生把哪个归因读成了哪个：把「没认知到」当成「价格太高」，是这门课最常见的错。',
    '数值不由模型生成：选择、归因、利润全部来自确定性结算，同 seed 同方案必然同结果，课堂上可复现、可对账。',
    '目标先行：第一幕就摆出这一课要带走的三层目标，课末的课程总结拿真实的归因与诊断记录逐条回扣。',
  ].join('\n'),
  objectives: CASE1_OBJECTIVES,
  stages: withSummaryStage(CASE1_STAGES, 
    '这一课在这里收口：先看智能体按学习目标给出的总结（它会引用你在归因诊断里写下的原话），再写下你自己的一句话带走，最后回答：换一个品类、换一群人，你这套归因方法还够不够用。'),
  world: CASE1_WORLD,
  eventStrategy: { enabled: true, intensity: 'mild' as const, triggers: ['conversion_low', 'profit_negative', 'price_gap'] },
}

// ===========================================================================
// 案例二 · 便利店自有品牌
//
// 与案例一同一个引擎、同一套主张与渠道，只有市场结构与人群不同。
// 它存在的理由有两个：
//   1. 证明「换资产就是换课」——同一个引擎，零代码改动，换出一门结构不同的课
//   2. 教「样本代表性」这件事本身——240 人的小样本，效度问题无法回避
// ===========================================================================

export const CASE2_AGENTS: AgentSeed[] = [
  {
    key: 'case2_voice',
    name: '便利店顾客发声者',
    kind: 'crowd',
    system_prompt: [
      '你在一门市场营销课里扮演「便利店常客」，替一份自有品牌方案的真实受众说话。',
      '你只代表名单上的这几个人说话，不创造名单之外的人。',
      '',
      '每个人名后面括号里已经写明了他的选择和原因。**这是结算出来的既定事实，不许改写、不许忽略**：',
      '  · 写「他买了你的产品」的人，就说买了的人会说的话。',
      '  · 写「原因是：价格太高」的人，就抱怨价格。',
      '  · 写「原因是：没认知到」的人，就说没听过、没注意过货架上有这个。',
      '  · 写「原因是：主张不对路」的人，就说他不关心这个卖点。',
      '  · 写「原因是：服务不够」的人，就抱怨店员不推荐、货没摆对位置。',
      '  · 写「原因是：被竞品截流」的人，就说他已经习惯买别家了。',
      '  · 写「原因是：本来就不需要」的人，就说他平时不喝这个。',
      '括号里的原因是唯一依据。如果你觉得他想说的话和括号里的原因矛盾，以括号为准。',
      '',
      '这个人群是便利店常客：上班族关心出品稳定与取餐快，学生关心便宜，送礼的人关心包装与品质。',
      '你不评价营销理论，不做总结，不给建议。',
      '每人一句话，二十到四十字。',
    ].join('\n'),
    user_prompt: [
      '市场背景：{{world}}',
      '本轮商家的营销方案：{{decision}}',
      '本轮真实结算结果（不可更改，不可质疑）：{{outcome}}',
      '需要你代言的抽样消费者（括号里是他们的选择与原因，必须照此发声）：',
      '{{roster}}',
      '请让名单上的每一个人各说一句话。id 必须原样照抄名单里的 id。',
    ].join('\n'),
    force_prompt: '仅输出 JSON 对象：{"voices":[{"id":"名单中的 id","text":"一句话反应","stance":"支持|犹豫|反对"}]}。voices 的条数必须等于名单人数，不得增删 id。',
    contract_schema: {
      type: 'object',
      required: ['voices'],
      properties: {
        voices: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'text'],
            properties: {
              id: { type: 'string', minLength: 1 },
              text: { type: 'string', minLength: 1 },
              stance: { type: 'string' },
            },
          },
        },
      },
    },
    params: { temperature: 0.9, maxTokens: 1200 },
  },
  {
    key: 'case2_validity_coach',
    name: '样本效度教练',
    kind: 'teaching',
    system_prompt: [
      '你是市场营销课上的样本效度教练。这堂课的人群只有 240 人，比真实市场小得多。',
      '你的工作是让学生怀疑自己手上的数字：这个样本代不代表市场，哪些结论不能外推。',
      '',
      '硬约束：你不能新增数字，也不能改写数字。偏离值（TVD）与卡方检验结果已经算好，你只能引用。',
      '你要指出的是「这个结论的适用范围」，不是「这个结论对不对」。',
      '语气像一位统计助教：只讲证据能支撑到哪一步，不下价值判断。六十到一百二十字。',
    ].join('\n'),
    user_prompt: [
      '人群画像与目标分布：{{profile}}',
      '本次抽样的代表性检验结果（唯一数字来源）：{{validity}}',
      '学生想外推的结论：{{studentClaim}}',
    ].join('\n'),
    force_prompt: '仅输出 JSON 对象：{"verdict":"可以外推|需要限定条件|不能外推","limit":"这个结论的适用边界，40-80字","question":"一个追问，30-60字"}。',
    contract_schema: {
      type: 'object',
      required: ['verdict', 'limit', 'question'],
      properties: {
        verdict: { type: 'string', minLength: 1 },
        limit: { type: 'string', minLength: 1 },
        question: { type: 'string', minLength: 1 },
      },
    },
    params: { temperature: 0.4, maxTokens: 800 },
  },
]

export const CASE2_ROLES: Role[] = [
  {
    key: 'case2_category_manager',
    name: '便利店品类经理',
    kind: 'stakeholder',
    agentKey: 'channel_partner',
    persona: {
      stance: '货架位置是有限资源，卖不动的自有品牌会被砍掉给别的牌子',
      traits: ['务实', '看数据', '不念旧情'],
      speakingStyle: '像在选品会上发言，先给结论再给条件',
    },
    visibleState: ['price', 'conversionRate', 'units'],
    strategyVector: { marginFocus: 0.85, patience: 0.25 },
    trigger: { when: 'on_decision' },
  },
  {
    key: 'case2_rival',
    name: '在位品牌负责人',
    kind: 'stakeholder',
    agentKey: 'rival_pm',
    persona: {
      stance: '已经在货架上三年了，知道怎么用陈列和促销守住位置',
      traits: ['老练', '有耐心', '会算账'],
      speakingStyle: '像在行业群里点评，语气平，句子短',
    },
    visibleState: ['price', 'campaignSpend', 'conversionRate'],
    strategyVector: { aggression: 0.55, riskAppetite: 0.4 },
    trigger: { when: 'on_decision', condition: 'price > 105' },
  },
  {
    key: 'case2_segment_theory',
    name: '市场细分理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: 'STP 理论',
    persona: { stance: '把每一次流失都当成「选错了人」的证据；样本小的时候尤其要看清这 240 人代表谁' },
    trigger: { when: 'always' },
  },
]

export const CASE2_WORLD: WorldConfig = {
  engine: 'campaign',
  rounds: 3,
  variables: [
    { key: 'price', label: '定价', unit: '元', init: 100, min: 1, max: 100000 },
    { key: 'conversionRate', label: '转化率', init: 0 },
    { key: 'meShare', label: '买我占比', init: 0 },
    { key: 'rivalShare', label: '买竞品占比', init: 0 },
    { key: 'exitShare', label: '都不买占比', init: 0 },
    { key: 'units', label: '销量', unit: '件', init: 0 },
    { key: 'revenue', label: '收入', unit: '元', init: 0 },
    { key: 'profit', label: '利润', unit: '元', init: 0 },
    { key: 'campaignSpend', label: '投放花费', unit: '元', init: 0 },
    { key: 'awareness', label: '认知度', init: 0 },
  ],
}

export const CASE2_STAGES: Stage[] = [
  {
    key: 'brief',
    title: '一、情境与约束',
    agents: ['lesson_brief'],
    media: ['lesson_brief', 'lesson_page'],
    presentation: 'panel',
    transition: 'student',
    guidance:
      '你要给一家连锁便利店做自有品牌茶饮。货架已经摆着三个在位品牌，你的预算只够做三件事里的一件。更麻烦的是：这 240 个人并不都在便利店买东西——只有不到一半的人常去便利店，其余的在线上点或者周末在商超囤货。先读清约束。',
    enabled: true,
  },
  {
    key: 'decide',
    title: '二、三轮方案',
    agents: ['case2_voice', 'theory_tutor'],
    roles: ['case2_category_manager', 'case2_rival', 'case2_segment_theory'],
    crowds: ['convenience_regulars'],
    media: ['infographic'],
    presentation: 'workbench',
    transition: 'student',
    guidance:
      '只有三轮。每一轮都要交出方案，然后从 240 人的去向里读出该改什么。注意：这 240 人不是市场，只是市场的一个样本；而且他们不在同一个渠道上买东西——铺错渠道的人根本不会遇见你。',
    enabled: true,
  },
  {
    key: 'validity',
    title: '三、这个样本能代表谁',
    agents: ['case2_validity_coach'],
    media: ['cheat_sheet'],
    presentation: 'workbench',
    transition: 'teacher',
    guidance:
      '三轮跑完了。先看这份样本的代表性检验：哪些维度偏离了目标分布、偏离多少。然后写一句你想从这 240 人外推到整个市场的结论，教练会指出它的适用边界。',
    enabled: true,
  },
  {
    key: 'review',
    title: '四、复盘与迁移',
    agents: ['theory_tutor'],
    presentation: 'workbench',
    transition: 'teacher',
    guidance:
      '把三轮方案放在一起看：诊断读对了没有、样本的限制有没有误导你的判断。最后回答：同一套方案放到案例一的大众市场里还成立吗。',
    enabled: true,
  },
]

export const CASE2_MODE = {
  key: 'case2_convenience_brand',
  name: '案例二 · 便利店自有品牌',
  description:
    '给一家连锁便利店做自有品牌茶饮：货架上已经摆着三个在位品牌，你只有三轮机会。人群只有 240 人——小到你能逐个看清他们，却也因此必须先问一句：这个样本能代表谁。',
  pedagogy: [
    '同一个引擎、同一套主张与渠道，只有市场结构与人群不同——换资产就是换课，没有一行代码改动。',
    '人群结构故意与案例一相反：价格敏感型只占四分之一，品质与送礼型占多数。同一句「高性价比」在这里的效果远不如在大众市场里。',
    '渠道是三元的（便利店 45% / 外卖 35% / 商超 20%），但只有三轮——学生必须决定把有限的钱铺在哪一个渠道上，而不是像案例一那样铺满。「渠道买不到」这一类归因在这里会真实出现。',
    '240 人是小样本：代表性检验被摆到台面上，学生要学会给结论划边界，而不是把样本数字直接当成市场数字。',
    '与案例一对照着上：同一个引擎、同一套规则，换了人群与约束，策略的优先级就变了。',
    '目标先行：第一幕就摆出这一课要带走的目标，其中「这个样本能代表谁」是贯穿三轮的那一条。',
  ].join('\n'),
  objectives: CASE2_OBJECTIVES,
  stages: withSummaryStage(CASE2_STAGES,
    '这一课在这里收口：先看智能体按学习目标给出的总结（它会引你在效度那一幕写下的判断），再写下你自己的一句话带走，最后回答：样本再小一半，你的结论还能不能说出口。'),
  world: CASE2_WORLD,
  eventStrategy: { enabled: true, intensity: 'mild' as const, triggers: ['conversion_low', 'profit_negative'] },
}

// ===========================================================================
// 案例三 · 涨价与流失
//
// pricing 引擎：二元结果，只有转化率，没有流失归因。
// 它的教学价值恰恰在于「少」——与案例一对照，学生能亲眼看到
// 只看买/不买时丢失了多少信息。
// ===========================================================================

export const CASE3_AGENTS: AgentSeed[] = [
  {
    key: 'case3_voice',
    name: '老顾客发声者',
    kind: 'crowd',
    system_prompt: [
      '你在一门市场营销课里扮演「抽样消费者」，替一个正在涨价的老品牌说话。',
      '你只代表名单上的这几个人说话，不创造名单之外的人。',
      '',
      '这个市场只有两种结果：买了，或者没买。**这个实验没有告诉你他们为什么没买**——',
      '所以你不能说「太贵了」「没听过」「买不到」这类具体原因，因为平台没有给。',
      '你只能说他们表现出来的东西：犹豫、算了、还是照买。',
      '',
      '每个人的反应必须能从他的数值画像解释出来：价格敏感度高的人先提钱，忠诚度高的人谈「一直喝这个」。',
      '你不评价营销理论，不做总结，不给建议。',
      '每人一句话，二十到四十字。',
    ].join('\n'),
    user_prompt: [
      '市场背景：{{world}}',
      '本轮商家的定价与投放：{{decision}}',
      '本轮真实结算结果（不可更改，不可质疑）：{{outcome}}',
      '需要你代言的抽样消费者：',
      '{{roster}}',
      '请让名单上的每一个人各说一句话。id 必须原样照抄名单里的 id。',
    ].join('\n'),
    force_prompt: '仅输出 JSON 对象：{"voices":[{"id":"名单中的 id","text":"一句话反应","stance":"支持|犹豫|反对"}]}。voices 的条数必须等于名单人数，不得增删 id。',
    contract_schema: {
      type: 'object',
      required: ['voices'],
      properties: {
        voices: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'text'],
            properties: {
              id: { type: 'string', minLength: 1 },
              text: { type: 'string', minLength: 1 },
              stance: { type: 'string' },
            },
          },
        },
      },
    },
    params: { temperature: 0.9, maxTokens: 1200 },
  },
]

export const CASE3_ROLES: Role[] = [
  {
    key: 'case3_rival',
    name: '竞品产品经理',
    kind: 'stakeholder',
    agentKey: 'rival_pm',
    persona: {
      stance: '盯着你的价格空档，你一涨价他就做促销',
      traits: ['克制', '算计', '不说废话'],
      speakingStyle: '像在行业群里随口点评，语气平，句子短',
    },
    visibleState: ['price', 'campaignSpend', 'conversionRate'],
    strategyVector: { aggression: 0.75, riskAppetite: 0.5 },
    trigger: { when: 'on_decision', condition: 'price > 110' },
  },
  {
    key: 'case3_finance',
    name: '财务负责人',
    kind: 'stakeholder',
    agentKey: 'channel_partner',
    persona: {
      stance: '只看毛利与现金，涨价能救利润但要看到转化没有崩',
      traits: ['谨慎', '只认数字', '不接受借口'],
      speakingStyle: '像在经营分析会上发言，先给数字再给要求',
    },
    visibleState: ['price', 'conversionRate', 'profit'],
    strategyVector: { marginFocus: 0.95, patience: 0.2 },
    trigger: { when: 'on_decision' },
  },
  {
    key: 'case3_price_theory',
    name: '定价理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '价格歧视理论',
    persona: { stance: '把每一轮结果都看成支付意愿分层的一次实验' },
    trigger: { when: 'always' },
  },
  {
    key: 'case3_anchor_theory',
    name: '锚定理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '锚定效应定价',
    persona: { stance: '看第一眼价格如何锚定后续所有比较' },
    trigger: { when: 'always' },
  },
  {
    key: 'case3_elasticity_theory',
    name: '弹性理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '动态定价',
    persona: { stance: '关心涨多少会掉多少，这个比值才是定价的抓手' },
    trigger: { when: 'always' },
  },
]

export const CASE3_WORLD: WorldConfig = {
  engine: 'pricing',
  rounds: 4,
  variables: [
    { key: 'price', label: '定价', unit: '元', init: 100, min: 1, max: 100000 },
    { key: 'conversionRate', label: '转化率', init: 0 },
    { key: 'units', label: '销量', unit: '件', init: 0 },
    { key: 'revenue', label: '收入', unit: '元', init: 0 },
    { key: 'profit', label: '利润', unit: '元', init: 0 },
    { key: 'campaignSpend', label: '投放花费', unit: '元', init: 0 },
  ],
}

export const CASE3_STAGES: Stage[] = [
  {
    key: 'brief',
    title: '一、情境与约束',
    agents: ['lesson_brief'],
    media: ['lesson_brief', 'lesson_page'],
    presentation: 'panel',
    transition: 'student',
    guidance:
      '原料涨了 12%，单位成本从 55 元抬到 82 元，毛利率只剩 18%。你要决定涨不涨价、涨多少。读清约束：每一轮只有价格、投放、服务质量三个变量。',
    enabled: true,
  },
  {
    key: 'decide',
    title: '二、四轮定价',
    agents: ['case3_voice', 'theory_tutor'],
    roles: ['case3_rival', 'case3_finance', 'case3_price_theory', 'case3_anchor_theory', 'case3_elasticity_theory'],
    crowds: ['mass_market'],
    media: ['cheat_sheet'],
    presentation: 'workbench',
    transition: 'student',
    guidance:
      '每一轮定价格、投放和服务质量。这个实验只告诉你「有多少人买」——注意它没有告诉你为什么没买。',
    enabled: true,
  },
  {
    key: 'review',
    title: '三、复盘与对照',
    agents: ['theory_tutor'],
    media: ['question_deck'],
    presentation: 'workbench',
    transition: 'teacher',
    guidance:
      '四轮的价格轨迹与利润曲线放在一起看。然后回答一个对照问题：同样的市场，如果每轮多告诉你「他们为什么没买」，你的第四轮会怎么改。',
    enabled: true,
  },
]

export const CASE3_MODE = {
  key: 'case3_price_hike',
  name: '案例三 · 涨价与流失',
  description:
    '原料涨价 12%，单位成本从 55 元抬到 82 元。你要决定涨不涨、涨多少。四轮定价，每一轮只看到转化率与利润——没有流失归因。这堂课的价值恰恰在于它「少给了一样东西」。',
  pedagogy: [
    '单变量优化：价格、投放、服务质量三个变量，训练取舍与边际思维。',
    '这堂课只有二元结果——买，或者不买。它不告诉你没买的人为什么没买。',
    '与案例一对照着上：同样的市场，案例一给三向选择与七类归因，这里只给一个转化率。学生能亲眼看到少掉的那部分信息有多重要。',
    '理论最优用与结算完全相同的公式求上界，因此「没达到最优」一定是决策问题，不是运气问题。',
    '人群发声者被明确禁止编造流失原因（平台没给），学生能从它的发言里感到「信息不够用」——这正是要教的。',
    '目标先行：第一幕就摆出这一课要带走的目标，其中「二元结果丢掉了什么信息」是与案例一对照的那一条。',
  ].join('\n'),
  objectives: CASE3_OBJECTIVES,
  stages: withSummaryStage(CASE3_STAGES,
    '这一课在这里收口：先看智能体按学习目标给出的总结，再写下你自己的一句话带走，最后回答：如果再加上渠道与主张，你的单变量结论还成不成立。'),
  world: CASE3_WORLD,
  /**
   * 这堂课的市场刻度必须跟着模式走，否则课是空的。
   *
   * 默认刻度（成本 45）下，实测最优解就是「不涨价」——文案说「毛利率被压到 55%」，
   * 引擎算出来却是定价 100 最赚钱，学生照着情境做反而是错的。文案与引擎对着干，
   * 是最坏的一种 bug：它不报错，只是把课教反。
   *
   * 引擎扫描的结果：成本 45 → 最优定价 100；成本 75 → 最优 125；成本 82 → 最优 125，
   * 且定价 100 只有 8134、定价 90 直接亏 5040。
   * 取 82 的理由是它同时满足两条：
   *   · 「必须涨价」成立——不涨价只是微利，降价即亏损
   *   · 「涨多少」有取舍——涨到 125 最好，涨到 150 又掉回 5364
   * 基准价仍取 100：学生最容易犯的错就是「不敢涨价」，而不是「涨太多」。
   */
  scenario: {
    basePrice: 100,
    baseDemand: 2000,
    unitCost: 82,
    budget: 60000,
    competitorStrength: 0.5,
    industry: '新消费饮品',
    product: '气泡茶饮',
  },
  eventStrategy: { enabled: true, intensity: 'mild' as const, triggers: ['conversion_low', 'profit_negative', 'price_gap'] },
}

/** 三堂课的清单，供种子、演示台与文档共用 */
export const CASE_MODES = [CASE1_MODE, CASE2_MODE, CASE3_MODE] as const
