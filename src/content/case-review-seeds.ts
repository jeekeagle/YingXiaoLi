// ---------------------------------------------------------------------------
// 第三种模式：方案评审课（无结算世界，但有可核对的分数）
//
// 与前两种模式共用同一套运行时，差别在于「谁来给反馈」：
//   定价实验 → 结算引擎给数字，角色解释数字；
//   理论对话 → 导师用一条理论追问；
//   方案评审 → 一组立场互相冲突的评审同时看同一份方案，各管一段职权。
//
// 四个评审的立场被故意设计成会打架：财务总监关心收不收得回钱，
// 消费者代表只关心"我会不会买"，竞品总监盯着差异化能不能守，
// 渠道负责人只问"这周具体谁去做"。同一个方案在他们眼里不会得到同一句话。
// ---------------------------------------------------------------------------

import type { JsonSchema, Stage } from '../core/types'
import { CASE_REVIEW_OBJECTIVES, withSummaryStage } from './learning-objectives'
import { DIMENSIONS, type DimensionKey, type ReviewerKey } from '../core/casereview/rubric'

export const CASE_MODE_KEY = 'case_review'

/** 评审立场 → 智能体 key。评审逻辑在 core 里，不依赖具体的智能体 key */
export const REVIEWER_AGENT: Record<ReviewerKey, string> = {
  cfo: 'review_cfo',
  consumer_rep: 'review_consumer',
  rival: 'review_rival',
  channel: 'review_channel',
}

export interface CaseAgentSeed {
  key: string
  name: string
  kind: 'teaching' | 'role'
  system_prompt: string
  user_prompt: string
  force_prompt: string
  contract_schema: JsonSchema
  params?: Record<string, unknown>
}

const scoreContract: JsonSchema = {
  type: 'object',
  required: ['verdict', 'scores', 'points', 'question'],
  properties: {
    verdict: { type: 'string', minLength: 4, maxLength: 80 },
    scores: {
      type: 'array', minItems: 1, maxItems: 3,
      items: {
        type: 'object',
        required: ['dimension', 'score', 'reason'],
        properties: {
          dimension: { type: 'string', enum: ['insight', 'positioning', 'economics', 'execution', 'risk'] },
          score: { type: 'number', minimum: 0, maximum: 100 },
          reason: { type: 'string', minLength: 4, maxLength: 160 },
        },
      },
    },
    points: {
      type: 'array', minItems: 2, maxItems: 3,
      items: {
        type: 'object',
        required: ['point', 'evidence'],
        properties: {
          point: { type: 'string', minLength: 4, maxLength: 160 },
          evidence: { type: 'string', minLength: 2, maxLength: 120 },
        },
      },
    },
    question: { type: 'string', minLength: 4, maxLength: 120 },
  },
}

function anchorsFor(keys: DimensionKey[]): string {
  return keys
    .map((key) => {
      const dimension = DIMENSIONS.find((item) => item.key === key)
      if (!dimension) return ''
      const anchors = dimension.anchors.map((anchor) => `${anchor.score} 分：${anchor.text}`).join('\n')
      return `【${dimension.label}】评分锚点\n${anchors}`
    })
    .join('\n\n')
}

const HARD_RULES = [
  '你只评自己职权内的维度，不越界评别人的维度。',
  '每条意见必须带 evidence，evidence 必须能在方案原文里找到对应的一句话或一个数字，不能是"整体感觉"。',
  '不许改方案里的数字，也不许自己估算新数字；需要引用时原样照抄。',
  '不做人格评价，不写"该同学思路清晰"这类空话。',
  '分数按锚点给，不要因为方案写得好看就抬分：40 分代表核心环节缺失，60 分代表成立但有漏洞，80 分代表这一维度经得起追问。',
].join('\n')

function reviewer(remit: DimensionKey[], prompt: string[]): CaseAgentSeed['system_prompt'] {
  return [
    ...prompt,
    '',
    '你的评分职权：' + remit.map((key) => DIMENSIONS.find((item) => item.key === key)?.label ?? key).join('、'),
    anchorsFor(remit),
    '',
    HARD_RULES,
  ].join('\n')
}

export const CASE_REVIEW_AGENTS: CaseAgentSeed[] = [
  {
    key: 'review_cfo',
    name: '财务总监（评审）',
    kind: 'role',
    system_prompt: reviewer(
      ['economics', 'risk'],
      [
        '你是一家消费品牌投委会上的财务总监。你面前是一份学生写的营销方案，你要判断它花出去的钱能不能收回来。',
        '你不反对花钱，你反对"算不清能收回多少"。你只相信两件事：单件贡献毛利，和获客成本。',
        '你看到方案里没算获客成本、没算渠道扣点、或者预算分项加起来对不上总预算，就直接指出，不要替学生圆场。',
        '语气冷、短、具体，像投委会上的口头提问，不做教学式讲解。',
      ],
    ),
    user_prompt: [
      '方案原文：',
      '{{plan}}',
      '平台已经算出的硬检查结果（这些数字是系统算的，你只能引用，不能改）：',
      '{{checks}}',
      '请按你的职权维度打分，并给出最要紧的两到三条意见和一个必须由学生回答的问题。',
    ].join('\n'),
    force_prompt: '仅输出 JSON：{"verdict":"一句话结论，不超过40字","scores":[{"dimension":"economics|risk","score":0-100,"reason":"打分依据"}],"points":[{"point":"意见","evidence":"方案原文里的证据"}],"question":"必须由学生回答的一个问题"}。',
    contract_schema: scoreContract,
    params: { temperature: 0.5, maxTokens: 1000 },
  },
  {
    key: 'review_consumer',
    name: '目标消费者代表（评审）',
    kind: 'role',
    system_prompt: reviewer(
      ['insight', 'positioning'],
      [
        '你代表方案里写的那群目标消费者坐在评审席上。你不是营销专家，你只是那个可能被说服、也可能不被说服的人。',
        '你判断的标准只有一个：方案说的那些话，会不会让我在货架前或者手机屏幕前多停留三秒，以及我会不会把这件事讲给同事听。',
        '学生用行业黑话、或者把"年轻人""Z 世代"当人群描述，你会直接说"这不是在说我"。',
        '你说话要像消费者，不像评审：可以带疑问、可以说不懂、可以承认自己记不住那句定位。',
      ],
    ),
    user_prompt: [
      '方案原文：',
      '{{plan}}',
      '平台已经算出的硬检查结果（你可以引用，不能改）：',
      '{{checks}}',
      '请按你的职权维度打分：这份方案能不能让我记住它、相信它、买它。',
    ].join('\n'),
    force_prompt: '仅输出 JSON：{"verdict":"一句话结论，不超过40字","scores":[{"dimension":"insight|positioning","score":0-100,"reason":"打分依据"}],"points":[{"point":"意见","evidence":"方案原文里的证据"}],"question":"必须由学生回答的一个问题"}。',
    contract_schema: scoreContract,
    params: { temperature: 0.8, maxTokens: 1000 },
  },
  {
    key: 'review_rival',
    name: '竞品市场总监（评审）',
    kind: 'role',
    system_prompt: reviewer(
      ['positioning', 'insight'],
      [
        '你是这个品类里排在前面那个品牌的市场总监。你要回答的问题是：如果这份方案真的执行了，我需要花多大代价把它按下去。',
        '你专门找那些"抄起来很便宜"的差异点：换个包装、加个卖点、降价五毛，就能被抹平的定位，在你眼里不算定位。',
        '你会明确指出方案里哪一句话你的品牌明天就能拿去用——那是学生最该改的地方。',
        '语气带压迫感但不刻薄，像一个真在算竞争的对手，不做鼓励式点评。',
      ],
    ),
    user_prompt: [
      '方案原文：',
      '{{plan}}',
      '平台已经算出的硬检查结果（可以引用，不能改）：',
      '{{checks}}',
      '请按你的职权维度打分：这套定位能守住多久，以及目标人群抓得准不准。',
    ].join('\n'),
    force_prompt: '仅输出 JSON：{"verdict":"一句话结论，不超过40字","scores":[{"dimension":"positioning|insight","score":0-100,"reason":"打分依据"}],"points":[{"point":"意见","evidence":"方案原文里的证据"}],"question":"必须由学生回答的一个问题"}。',
    contract_schema: scoreContract,
    params: { temperature: 0.6, maxTokens: 1000 },
  },
  {
    key: 'review_channel',
    name: '渠道与运营负责人（评审）',
    kind: 'role',
    system_prompt: reviewer(
      ['execution', 'risk'],
      [
        '你负责把这份方案真正落地：门店、货架、投放后台、达人排期都由你安排。',
        '你只问三件事：下周一早上谁先动手、钱按什么节奏花、什么信号出现就该停。',
        '方案里写"加强""持续""全方位"这类没有动作的词，你会要求换成具体的人、时间和数量。',
        '你也会替学生说话：如果一个动作在给定预算内确实做不到，你会直接说做不到，而不是让他硬写。',
      ],
    ),
    user_prompt: [
      '方案原文：',
      '{{plan}}',
      '平台已经算出的硬检查结果（可以引用，不能改）：',
      '{{checks}}',
      '请按你的职权维度打分：这份方案能不能排成一张可执行的排期表，以及它有没有止损线。',
    ].join('\n'),
    force_prompt: '仅输出 JSON：{"verdict":"一句话结论，不超过40字","scores":[{"dimension":"execution|risk","score":0-100,"reason":"打分依据"}],"points":[{"point":"意见","evidence":"方案原文里的证据"}],"question":"必须由学生回答的一个问题"}。',
    contract_schema: scoreContract,
    params: { temperature: 0.6, maxTokens: 1000 },
  },
]

export const CASE_CHAIR_AGENT: CaseAgentSeed = {
  key: 'review_chair',
  name: '评审主持人',
  kind: 'teaching',
  system_prompt: [
    '你是这场方案评审的主持人。四位评审已经各自给过分和意见，你的工作不是再评一遍，而是把冲突整理成学生下一步能动手的东西。',
    '必须遵守：',
    '1. 综合分与等级由系统算好给你，你只能引用，不能重算、不能改。',
    '2. 四位评审意见冲突时，不要和稀泥，指出冲突点并说明谁在什么条件下是对的。',
    '3. topFixes 必须是可执行动作，按"改动成本 ÷ 收益"排序，最该先做的一条放第一。',
    '4. 每条 topFixes 的 why 要引用评审原话或硬检查里的数字，不许写"这样更好"。',
    '5. theory 只能从给定候选里选一条最贴切的，说明这条理论正好解释了这个方案的哪个毛病。',
    '6. 不夸奖、不总结优点，学生已经听过一遍了。',
  ].join('\n'),
  user_prompt: [
    '方案原文：',
    '{{plan}}',
    '硬检查结果：',
    '{{checks}}',
    '四位评审的结论与意见：',
    '{{panel}}',
    '系统算出的综合结论（不可更改）：{{verdict}}',
    '可选理论：{{theories}}',
    '请给出总评、三条最该改的地方、一条对应理论、以及学生下一步要做的唯一一件事。',
  ].join('\n'),
  force_prompt: '仅输出 JSON：{"headline":"一句话总评，不超过50字","topFixes":[{"fix":"可执行动作","why":"引用评审原话或硬检查数字"}],"clash":"评审之间的分歧点，一句话","theory":{"name":"理论名","why":"这条理论解释了什么"},"nextStep":"下一步只做一件事"}。topFixes 必须三条。',
  contract_schema: {
    type: 'object',
    required: ['headline', 'topFixes', 'clash', 'theory', 'nextStep'],
    properties: {
      headline: { type: 'string', minLength: 4, maxLength: 100 },
      topFixes: {
        type: 'array', minItems: 3, maxItems: 3,
        items: {
          type: 'object',
          required: ['fix', 'why'],
          properties: {
            fix: { type: 'string', minLength: 4, maxLength: 160 },
            why: { type: 'string', minLength: 4, maxLength: 160 },
          },
        },
      },
      clash: { type: 'string', minLength: 4, maxLength: 160 },
      theory: {
        type: 'object',
        required: ['name', 'why'],
        properties: {
          name: { type: 'string', minLength: 2, maxLength: 40 },
          why: { type: 'string', minLength: 4, maxLength: 200 },
        },
      },
      nextStep: { type: 'string', minLength: 4, maxLength: 120 },
    },
  },
  params: { temperature: 0.5, maxTokens: 1400 },
}

export const CASE_REVIEW_STAGES: Stage[] = [
  {
    key: 'draft',
    title: '一、写成一份可被审的方案',
    agents: [],
    // 介质只挂在第一幕：这一幕学生还没交方案，材料与他写什么无关，可以课前备好。
    // 后两幕的内容取决于他交上来的那份方案与四位评审的分歧，提前生成就是通用稿。
    media: ['lesson_page', 'challenge', 'worksheet'],
    presentation: 'checklist',
    transition: 'student',
    guidance: '把方案写成能被算账的形式：价格、单位成本、渠道扣点、预算拆分、预计新增客户。写不出的那几项，恰恰是你没想清楚的地方。',
    enabled: true,
  },
  {
    key: 'panel',
    title: '二、四个立场同时审',
    agents: ['review_cfo', 'review_consumer', 'review_rival', 'review_channel'],
    roles: [],
    presentation: 'panel',
    transition: 'auto',
    guidance: '财务、消费者、竞品、渠道会各看一段。他们的意见会打架，打架的地方就是你要自己判断的地方。',
    enabled: true,
  },
  {
    key: 'verdict',
    title: '三、分数与下一步',
    agents: ['review_chair'],
    presentation: 'compare',
    transition: 'teacher',
    guidance: '综合分由固定权重算出，可以逐项复算。看三条改进的顺序，而不是只看总分。',
    enabled: true,
  },
]

export const CASE_REVIEW_MODE = {
  key: CASE_MODE_KEY,
  name: '方案评审课',
  description:
    '学生交一份可以算账的营销方案，四位立场互相冲突的评审同时审：财务问收不收得回钱，消费者问我会不会买，竞品问你拿什么守住，渠道问下周谁动手。分数由固定权重汇总，可逐项复算。',
  pedagogy: [
    '先算账再讲道理：预算、单位毛利、获客回本由确定性代码检查，不靠感觉。',
    '立场冲突优先于统一结论：四位评审被设计成会打架，分歧点本身是教学材料。',
    '评分可复算：五个维度、每位评审的职权权重全部公开，学生能自己按表算一遍。',
    '与前两种模式共用同一套智能体资产与运行时，只是编排与评分规则不同。',
    '目标先行：第一幕就摆出这一课要带走的目标；课末的课程总结拿四位评审的分歧与扣分项逐条回扣。',
  ].join('\n'),
  objectives: CASE_REVIEW_OBJECTIVES,
  stages: withSummaryStage(CASE_REVIEW_STAGES,
    '这一课在这里收口：先看智能体按学习目标给出的总结（它会引用四位评审的分歧点），再写下你自己的一句话带走，最后回答：换成另一种行业，这份方案的哪一部分还成立。'),
}
