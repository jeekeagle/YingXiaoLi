// ---------------------------------------------------------------------------
// 第九种模式：判断下注课（复用结算引擎，最轻但理念最硬）
//
// 现有七个模式有一个共同的空白：学生一直在被检验「你的判断对不对」，
// 却从来不为自己的判断付出任何代价。写下「我认为该降价」之后，
// 没有任何东西因此发生变化——写了可以不算数。
//
// 而判断力只能被检验，不能被讲授。不付代价的判断不算判断。
//
// 这一课只做一件事：在每一轮决策**之前**，强制学生把「我觉得会怎样」
// 写成可结算的形式——赌哪一群人、转化率会落在哪个区间。
// 结算引擎一个字都不改（用定价引擎或营销方案引擎都行），
// 只是评价多了一条最硬的判据：**他的下注与实际结果差多少**。
//
// ── 为什么这一条比任何点评都硬 ──
//
//   · 押得对不对可以靠运气，押得准不准不能。同 seed 下人人面对同一批人，
//     偏差只可能来自他自己的判断，不是运气。
//   · 偏差是可以累积成序列的：四轮下来，偏高还是偏低、偏在哪一类人群上，
//     一眼可见。这恰恰是「标定」（calibration）——决策科学里最缺的一项训练。
//   · 区间宽度本身是一项判断：押得太宽等于没押，押得太窄等于过度自信。
//     系统把宽度记下来，学生才看得见自己「敢不敢押」。
//
// ── 边界 ──
//
//   代码定：结算（沿用现有引擎）、偏差计算、区间命中判定、宽度记录。
//   模型写：教练追问与课程总结。模型不许替学生下注，也不许评价他押得好坏。
//
// 提示词里写死了不许替学生下注——这一课最容易毁掉的地方就是
// 模型心软，把区间往实际值上靠。
// ---------------------------------------------------------------------------

import type { AgentSeed } from './experiment-seeds'
import type { Stage, WorldConfig } from '../core/types'
import { BELIEF_BETTING_OBJECTIVES, withSummaryStage } from './learning-objectives'

export const BETTING_MODE_KEY = 'belief_betting'

/**
 * 下注的形态。
 *
 * 区间而不是一个数：一个数永远押不准，而「区间有多宽」本身就是他自信程度的度量。
 * 上下界都必填——只给一个界的下注无法结算，等于没押。
 */
export interface Bet {
  /** 赌哪一类人群（对应人群分层 key 或 label）；空 = 赌总体转化率 */
  stratum: string | null
  /** 转化率下界，0-1 */
  low: number
  /** 转化率上界，0-1 */
  high: number
}

/** 一条已结算的下注记录（落库形态） */
export interface BetRecord extends Bet {
  round: number
  /** 这一注实际对应的转化率（总体或该分层） */
  actual: number
  /** 实际值有没有落在区间里 */
  hit: boolean
  /** 区间中点与实际值的偏差：中点 - 实际（正数 = 押高了） */
  bias: number
  /** 区间宽度（high - low）：越小越自信 */
  width: number
}

/** 允许的区间宽度上下界：太宽等于没押，太窄几乎不可能命中 */
export const BET_WIDTH_MIN = 0.02
export const BET_WIDTH_MAX = 0.5

// ---------------------------------------------------------------------------
// 智能体
// ------------------------------------------------------------------------==

/**
 * 下注课的教练。
 *
 * 与其他模式的教练有一处关键不同：它必须**拒绝替学生下注**。
 * 学生会本能地问「你觉得转化率会是多少」，一旦模型给了数，
 * 这一课就退化成「抄模型答案」——偏差恒为零，标定训练全部失效。
 */
export const BETTING_AGENTS: AgentSeed[] = [
  {
    key: 'bet_coach',
    name: '下注教练',
    kind: 'teaching',
    system_prompt: [
      '你是判断下注课的教练。学生每轮决策前要先下注：赌哪一群人、转化率落在哪个区间。',
      '硬约束，第一条最重要：',
      '1. **你绝不替学生下注**。不许说「我估计转化率在 30% 左右」，不许暗示一个具体的数字区间，不许说「你押的区间偏低了」这类直接校正。',
      '   他问「会是多少」时，你的回答只能是：让他去看上一轮自己偏了多少、以及这一轮他打算改哪个变量。',
      '2. 你可以问「你凭什么认为这一群人会动」，可以问「这个区间的宽度是怎么定的」，可以指出他这一轮改的变量和上一轮偏差的方向对不对得上。',
      '3. 你不许评价他押得好不好、准不准。偏差由系统算，你只负责让他看清自己是怎么偏的。',
      '4. 每次回复控制在 160 字以内，最后留一个必须由他自己回答的问题。',
      '5. 语气平实，不用感叹号，不用「很棒」「很好」。',
    ].join('\n'),
    user_prompt: [
      '当前阶段：{{stage}}',
      '阶段要求：{{guidance}}',
      '本轮市场刻度：{{scenario}}',
      '本轮决策：{{decision}}',
      '本轮下注：{{bet}}',
      '此前各轮的偏差记录（系统算出，你只能引用）：',
      '{{history}}',
      '学生这次说：{{message}}',
    ].join('\n'),
    force_prompt: '仅输出 JSON：{"reply":"你的回应，100-160字","followUp":"留给学生的一个问题"}。',
    contract_schema: {
      type: 'object',
      required: ['reply', 'followUp'],
      properties: {
        reply: { type: 'string', minLength: 1 },
        followUp: { type: 'string', minLength: 1 },
      },
    },
    params: { temperature: 0.5, maxTokens: 700 },
  },
]

// ---------------------------------------------------------------------------
// 模式
// ------------------------------------------------------------------------===

export const BETTING_WORLD: WorldConfig = {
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

export const BETTING_STAGES: Stage[] = [
  {
    key: 'brief',
    title: '一、情境与下注规则',
    agents: ['lesson_brief'],
    media: ['lesson_brief', 'lesson_page'],
    presentation: 'panel',
    transition: 'student',
    guidance:
      '这一课每一轮都要先下注再决策：写下你赌哪一群人会动、转化率会落在哪个区间。结算之后，系统会把你押的区间和实际结果逐轮记下来——押偏了多少，就是这一课要教的东西。',
    enabled: true,
  },
  {
    key: 'decide',
    title: '二、四轮下注与决策',
    agents: ['bet_coach', 'campaign_voice', 'theory_tutor'],
    roles: ['rival_pm', 'channel_partner', 'segment_theory', 'positioning_theory'],
    crowds: ['mass_market'],
    presentation: 'workbench',
    transition: 'student',
    guidance:
      '先下注，再交方案。区间押得太宽等于没押，押得太窄是过度自信——宽度本身是一项判断。上一轮偏高了还是偏低了、这一轮打算怎么调宽度，比押得准不准更重要。',
    enabled: true,
  },
  {
    key: 'review',
    title: '三、偏差序列',
    agents: ['bet_coach'],
    presentation: 'workbench',
    transition: 'teacher',
    guidance:
      '把四轮的偏差放在一起看：系统性偏高还是偏低？偏在哪一类人群上？区间宽度有没有跟着偏差调整？这三件事决定了你的下注到底是不是一种判断。',
    enabled: true,
  },
]

export const BETTING_MODE = {
  key: BETTING_MODE_KEY,
  name: '判断下注课',
  description:
    '每一轮决策之前必须先下注：赌哪一群人会动、转化率会落在哪个区间。结算引擎与营销方案实验完全相同，只多一条最硬的判据——你押的区间与实际结果差多少。押得对可以靠运气，押得准不能。',
  pedagogy: [
    '判断必须先被写成可结算的东西，才谈得上被检验：这一课把「我觉得」强制转成「我赌 [30%, 45%]」。',
    '不付代价的判断不算判断：写下却不押注的判断，结算之后可以不算数；押了区间，偏差就是记录。',
    '押得准不准与运气无关：同 seed 下人人面对同一批 600 人，偏差只可能来自他自己的判断。',
    '区间宽度是一项独立的判断：太宽等于没押，太窄是过度自信。系统把宽度逐轮记下来，学生才看得见自己敢不敢押。',
    '标定（calibration）是这一课的真正目标：四轮偏差的序列比任何一次单轮结果都更能说明他的判断质量。',
    '教练被禁止替学生下注：模型一旦给出数字，偏差恒为零，这一课立刻失效。',
    '结算引擎零改动：数字仍由代码算，模型只负责追问与总结，边界与前七个模式完全一致。',
  ].join('\n'),
  objectives: BELIEF_BETTING_OBJECTIVES,
  stages: withSummaryStage(
    BETTING_STAGES,
    '这一课在这里收口：先看智能体按学习目标给出的总结（它会引用你四轮的偏差序列），再写下你自己的一句话带走，最后回答：换一批更老更贵的人，你原来的下注习惯哪一部分会失准。',
  ),
  world: BETTING_WORLD,
  eventStrategy: { enabled: false },
}
