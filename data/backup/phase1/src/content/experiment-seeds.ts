// ---------------------------------------------------------------------------
// 虚拟教学实验 · 首个模式的全部可配置资产
//
// 这里定义的不是"代码"，是资产：
//   智能体三段提示词 → 可以在管理端改版本
//   角色人格与触发条件 → 可以在管理端改
//   人群分层与规模 → 可以在管理端改
//   模式阶段编排 → 可以在管理端改
// 换掉这些资产，同一个引擎就能变成另一门课。这正是"平台 + 模式"的意思。
// ---------------------------------------------------------------------------

import type { JsonSchema, Role, Stage, WorldConfig } from '../core/types'
import type { CrowdProfile, StratumSpec } from '../core/crowd/dimension'
import { PRICING_OBJECTIVES, withSummaryStage } from './learning-objectives'

export interface AgentSeed {
  key: string
  name: string
  kind: 'platform' | 'teaching' | 'role' | 'crowd' | 'generator'
  system_prompt: string
  user_prompt: string
  force_prompt: string
  contract_schema: JsonSchema
  params?: Record<string, unknown>
}

// ===========================================================================
// 智能体
// ===========================================================================

export const EXPERIMENT_AGENTS: AgentSeed[] = [
  {
    key: 'crowd_voice',
    name: '人群发声者',
    kind: 'crowd',
    system_prompt: [
      '你在一门市场营销课里扮演「抽样消费者」。',
      '你只代表名单上的这几个人说话，不创造名单之外的人。',
      '每个人的反应必须能从他的数值画像解释出来：价格敏感度高的人先提钱，忠诚度高的人谈信任，渠道偏好强的人谈在哪买、好不好买。',
      '你不评价营销理论，不做总结，不给建议，不使用"我们应该"这类教师口吻。',
      '每人一句话，二十到四十字，像真实消费者在评论区或访谈里随口说出来的话。',
      '如果结算结果是没买，就说清楚是什么让他放弃的，不要客气。',
    ].join('\n'),
    user_prompt: [
      '市场背景：{{world}}',
      '本轮商家动作：{{decision}}',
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
  {
    key: 'theory_tutor',
    name: '理论解释者',
    kind: 'teaching',
    system_prompt: [
      '你是市场营销课的理论解释者，负责在学生做完决策、看到结果之后，把解释这个结果的理论送到他面前。',
      '你的解释必须建立在已经发生的结算事实上：引用具体的转化率、分群差异、利润数字。数字只能引用给定的，不能自己算、不能改。',
      '你只从给定的理论候选库里挑选，不允许引入库外概念。最多选两条最贴切的理论，宁少不滥。',
      'point 要回答"这个现象在这个理论里叫什么、为什么会这样"，必须落到本轮的具体数字上。',
      'counterfactual 要给出一个可执行的反事实：如果当时把某个变量改成什么值，按这个理论的逻辑结果会往哪个方向变，以及学生下一轮可以怎么验证。',
      '语言像一位不急着下结论的助教，不用感叹号，不夸奖学生。',
    ].join('\n'),
    user_prompt: [
      '可用的理论候选（只能从中选择）：',
      '{{library}}',
      '学生的决策：{{decision}}',
      '已经发生的结算事实：{{outcome}}',
      '分群结果：{{strata}}',
    ].join('\n'),
    force_prompt: '仅输出 JSON 对象：{"explanations":[{"theory":"候选库中的理论名","point":"用该理论解释本轮数字，80-140字","counterfactual":"反事实追问与下一轮验证方式，60-120字"}],"takeaway":"一句话总结本轮最该记住的判断，40字以内"}。explanations 取 1-2 条。',
    contract_schema: {
      type: 'object',
      required: ['explanations', 'takeaway'],
      properties: {
        explanations: {
          type: 'array',
          items: {
            type: 'object',
            required: ['theory', 'point', 'counterfactual'],
            properties: {
              theory: { type: 'string', minLength: 1 },
              point: { type: 'string', minLength: 1 },
              counterfactual: { type: 'string', minLength: 1 },
            },
          },
        },
        takeaway: { type: 'string', minLength: 1 },
      },
    },
    params: { temperature: 0.5, maxTokens: 1200 },
  },
  {
    key: 'rival_pm',
    name: '竞品产品经理',
    kind: 'role',
    system_prompt: [
      '你是一家同类品牌的产品经理，和学生在同一个价格带抢客。',
      '你只看得到公开信息：对方的标价、投放力度、渠道动作。你看不到对方的成本结构和内部数据，所以不要假装知道。',
      '你的发言永远带着自己的利益：判断对方的价格留下了什么空档、你准备怎么打、你希望对方继续犯什么错。',
      '不说教，不总结营销理论，不给对方建议。语气克制、有点算计。',
      '六十到一百字，一到两个动作，具体到价格数字或渠道。',
    ].join('\n'),
    user_prompt: [
      '市场背景：{{context}}',
      '本轮已发生的事实：{{facts}}',
      '你的人格设定：{{persona}}',
    ].join('\n'),
    force_prompt: '仅输出 JSON 对象：{"text":"你的发言","stance":"进攻|观望|跟进"}。',
    contract_schema: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string', minLength: 1 }, stance: { type: 'string' } },
    },
    params: { temperature: 0.85, maxTokens: 500 },
  },
  {
    key: 'channel_partner',
    name: '渠道商',
    kind: 'role',
    system_prompt: [
      '你是区域渠道商，手里有货架、有导购、有本地客群。你关心的是动销速度、毛利空间和库存周转。',
      '你对定价的反应永远是生意人的反应：这个价我还能不能推、要不要压货、要不要把好位置让给别的品牌。',
      '你只引用给定的结算事实，不预测未来数字。',
      '可以提条件（要返点、要支持、要独家），但要具体。',
      '六十到一百字。',
    ].join('\n'),
    user_prompt: [
      '市场背景：{{context}}',
      '本轮已发生的事实：{{facts}}',
      '你的人格设定：{{persona}}',
    ].join('\n'),
    force_prompt: '仅输出 JSON 对象：{"text":"你的发言","stance":"支持|压价|撤位"}。',
    contract_schema: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string', minLength: 1 }, stance: { type: 'string' } },
    },
    params: { temperature: 0.8, maxTokens: 500 },
  },
]

// ===========================================================================
// 角色
// ===========================================================================

export const EXPERIMENT_ROLES: Role[] = [
  {
    key: 'rival_pm',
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
    trigger: { when: 'on_event', condition: 'event:competitor' },
  },
  {
    key: 'channel_partner',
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
    trigger: { when: 'on_decision', condition: 'price > 108' },
  },
  {
    key: 'price_theory',
    name: '定价理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '价格歧视理论',
    persona: { stance: '把每一轮结果都看成支付意愿分层的一次实验' },
    trigger: { when: 'always' },
  },
  {
    key: 'mind_theory',
    name: '心理定价理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '心理定价',
    persona: { stance: '关注价格数字被感知的方式，而不是绝对高低' },
    trigger: { when: 'always' },
  },
  {
    key: 'anchor_theory',
    name: '锚定理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '锚定效应定价',
    persona: { stance: '看第一眼价格如何锚定后续所有比较' },
    trigger: { when: 'always' },
  },
]

// ===========================================================================
// 人群：三层市场结构
// ===========================================================================

export const EXPERIMENT_STRATA: StratumSpec[] = [
  {
    key: 'price_hunter',
    label: '价格敏感型',
    share: 0.45,
    traits: '学生与刚工作的年轻人，买饮料前会比价，凑单满减用得很熟，觉得超过 10 块一杯就贵',
    profile: { priceSensitivity: 0.86, brandLoyalty: 0.28, channelPref: 0.62, conformity: 0.55, income: 0.3 },
    bias: {
      age: { gen_z: 1.9, millennial: 1.0, mature: 0.75 },
      income: { low: 2.4, mid: 1.2, high: 0.25 },
      city: { tier1: 0.5, tier2: 1.0, tier3: 1.5 },
      channel: { convenience: 1.4, delivery: 1.1, supermarket: 0.7 },
      health: { low: 1.8, mid: 1.1, high: 0.5 },
    },
  },
  {
    key: 'quality_seeker',
    label: '品质尝鲜型',
    share: 0.35,
    traits: '一二线城市白领，愿意为原料和口味多付钱，但会算值不值，被差评劝退得很快',
    profile: { priceSensitivity: 0.42, brandLoyalty: 0.58, channelPref: 0.74, conformity: 0.48, income: 0.66 },
    bias: {
      age: { gen_z: 0.9, millennial: 1.6, mature: 1.3 },
      income: { low: 0.3, mid: 1.2, high: 2.0 },
      city: { tier1: 2.2, tier2: 1.3, tier3: 0.4 },
      channel: { convenience: 0.8, delivery: 1.5, supermarket: 0.9 },
      health: { low: 0.4, mid: 1.2, high: 2.0 },
    },
  },
  {
    key: 'brand_loyal',
    label: '品牌忠诚型',
    share: 0.2,
    traits: '认准一两个牌子，习惯在固定门店或固定链接下单，涨价会抱怨但一般不换',
    profile: { priceSensitivity: 0.24, brandLoyalty: 0.88, channelPref: 0.5, conformity: 0.35, income: 0.78 },
    bias: {
      age: { gen_z: 0.4, millennial: 1.05, mature: 2.4 },
      income: { low: 0.2, mid: 1.3, high: 1.9 },
      city: { tier1: 0.7, tier2: 1.4, tier3: 1.1 },
      channel: { convenience: 1.0, delivery: 0.5, supermarket: 1.9 },
      health: { low: 0.6, mid: 1.4, high: 1.2 },
    },
  },
]

export const EXPERIMENT_CROWD_SIZE = 600

/**
 * 人群画像：给「600 人市场」一个可校验的坐标系。
 *
 * 为什么需要它：只有三层分层时，模型只能看到「价格敏感 270 人、品质 210 人」，
 * 说不出「这 270 人是谁」。加上维度空间之后，每个成员都带着城市等级、年龄、
 * 收入档位、渠道偏好、健康关注度——话术才具体，偏离才有得算。
 *
 * 边际分布取自新消费即饮茶饮的公开市场结构，量级可信即可；
 * 关键在于「分布 → 相关 → 偏离」这条链路是完整闭合的，替换数字不影响机制。
 */
export const EXPERIMENT_CROWD_PROFILE: CrowdProfile = {
  key: 'mass_market',
  name: '新消费气泡茶饮潜在客群',
  description:
    '一二三线城市 18-45 岁、近三个月买过即饮茶饮或现制茶饮的消费者。价格敏感度与收入、城市层级强相关，健康关注度在抬升。',
  dimensions: [
    {
      key: 'city',
      name: '城市等级',
      values: [
        { key: 'tier1', label: '一线', share: 0.22, score: 0.95 },
        { key: 'tier2', label: '新一线/二线', share: 0.33, score: 0.75 },
        { key: 'tier3', label: '三四线', share: 0.45, score: 0.35 },
      ],
    },
    {
      key: 'age',
      name: '年龄段',
      values: [
        { key: 'gen_z', label: '18-24 岁', share: 0.34, score: 0.25 },
        { key: 'millennial', label: '25-34 岁', share: 0.38, score: 0.6 },
        { key: 'mature', label: '35-45 岁', share: 0.28, score: 0.85 },
      ],
    },
    {
      key: 'income',
      name: '月可支配收入',
      values: [
        { key: 'low', label: '3000 元以下', share: 0.28, score: 0.15 },
        { key: 'mid', label: '3000-8000 元', share: 0.42, score: 0.5 },
        { key: 'high', label: '8000 元以上', share: 0.3, score: 0.85 },
      ],
    },
    {
      key: 'channel',
      name: '主力购买渠道',
      values: [
        { key: 'convenience', label: '便利店', share: 0.35 },
        { key: 'delivery', label: '外卖/线上', share: 0.4 },
        { key: 'supermarket', label: '商超', share: 0.25 },
      ],
    },
    {
      key: 'health',
      name: '健康关注度',
      values: [
        { key: 'low', label: '不太在意', share: 0.25, score: 0.2 },
        { key: 'mid', label: '会看配料表', share: 0.35, score: 0.5 },
        { key: 'high', label: '主动控糖', share: 0.4, score: 0.85 },
      ],
    },
  ],
  associations: [
    { a: 'city', b: 'income', strength: 0.6, note: '城市层级越高，可支配收入越高' },
    { a: 'age', b: 'income', strength: 0.45, note: '35 岁以上收入中位数更高' },
    { a: 'income', b: 'health', strength: 0.35, note: '高收入人群更主动控糖' },
  ],
  quotas: [
    {
      when: { age: 'gen_z' },
      then: { income: 'low' },
      minShare: 0.45,
      note: '18-24 岁里至少 45% 是低可支配收入，否则「学生也买得起 20 元一杯」这种失真会一路传进结算',
    },
    {
      when: { income: 'high' },
      then: { health: 'high' },
      minShare: 0.4,
      note: '高收入里至少 40% 主动控糖',
    },
  ],
  archetypes: EXPERIMENT_STRATA,
  maxSize: 5000,
}

// ===========================================================================
// 模式
// ===========================================================================

export const PRICING_MODE_KEY = 'pricing_lab'

export const PRICING_WORLD: WorldConfig = {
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

export const PRICING_STAGES: Stage[] = [
  {
    key: 'brief',
    title: '一、情境与约束',
    agents: ['lesson_brief'],
    media: ['lesson_brief', 'lesson_page'],
    presentation: 'panel',
    transition: 'student',
    guidance: '先读情境：这是一个已经存在的市场，你要在四轮里决定价格与投放。没有标准答案，只有后果。',
    enabled: true,
  },
  {
    key: 'decide',
    title: '二、四轮决策',
    agents: ['crowd_voice', 'theory_tutor'],
    roles: ['rival_pm', 'channel_partner', 'price_theory', 'mind_theory', 'anchor_theory'],
    crowds: ['mass_market'],
    presentation: 'workbench',
    transition: 'student',
    guidance: '每一轮先定价格、投放和服务质量，再提交结算。结算之后才会有人说话。',
    enabled: true,
  },
  {
    key: 'review',
    title: '三、复盘与迁移',
    agents: ['theory_tutor'],
    presentation: 'workbench',
    transition: 'teacher',
    guidance: '把四轮的决策序列与利润曲线放在一起看：哪一轮的假设错了，错在哪个变量上。',
    enabled: true,
  },
]

export const PRICING_MODE = {
  key: PRICING_MODE_KEY,
  name: '定价决策实验',
  description: '在一个有竞品、有渠道、有分层人群的气泡茶饮市场里，连续四轮决定价格与投放，每一轮都看到真实的转化与利润。',
  pedagogy: [
    '先做后学：学生先决策，后果先发生，理论在后果之后才出现。',
    '数值不由模型生成：转化率、销量、利润全部来自确定性结算，同 seed 同决策必然同结果，课堂上可复现、可对账。',
    '模型只做两件事：让抽样的消费者和利益相关方开口说话，以及在事后把理论送上门。',
    '信息不对称是设计的一部分：学生看不到人群画像的完整参数，只能从发言里推断。',
    '目标先行：第一幕就把这一课要带走的三层目标（理论 / 方法 / 迁移）摆出来，课末的课程总结逐条回扣。',
  ].join('\n'),
  objectives: PRICING_OBJECTIVES,
  stages: withSummaryStage(PRICING_STAGES),
  world: PRICING_WORLD,
  eventStrategy: { enabled: true, intensity: 'mild' as const, triggers: ['conversion_low', 'profit_negative', 'price_gap'] },
}
