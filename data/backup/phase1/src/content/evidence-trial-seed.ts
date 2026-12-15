// ---------------------------------------------------------------------------
// 第八种模式：证据质证课（无结算世界，有可复算的判分）
//
// 这一课换了学生在教学结构里的位置：他不是写方案的人，是出庭质证的人。
// 平台给他一份看起来很专业、读起来很顺的营销结论报告——它引用的数据是真的，
// 但其中若干句把观察当成了推断、把同时发生当成了因果、把 31 份问卷当成了全城。
//
// 为什么这份报告要教：
// 生成式时代，学生面对的从来不是「没有判断」，而是「有十个说得都对的判断」。
// 营销决策的真实困难不是不会判断，是不知道该信哪一个。而这件事
// 恰恰是虚拟教学实验最该教、却一直没有模式去教的——现有七个模式里，
// 学生一直在被检验「你的判断对不对」，从没有一次被要求「拆掉一个看起来对的判断」。
//
// ── 边界：哪些由代码定，哪些由模型写 ──
//
//   代码定（不可商量）：
//     · 报告正文与句子编号 —— 平台内容，钉死在下面的 TRIAL_REPORT 里
//     · 每句话有没有缺陷、是哪一类缺陷 —— TRIAL_REPORT[].flaw
//     · 每句话的证据口径（个案 / 分层 / 全市场）—— TRIAL_REPORT[].sampleScope
//     · 判分：命中 / 半命中 / 误判 / 漏报，全部按公开规则算
//     · 辩护智能体看不到缺陷标注 —— 所以它不可能泄露答案
//
//   模型写（只负责语言）：
//     · 报告作者对每一条质证的反驳（它必须只用数据表说话）
//     · 结算之后的点评
//
// 辩护智能体**不知道**哪句话有缺陷，这是这一课成立的关键：
// 它像一个真的作者那样为自己辩护，学生要从辩护的强弱里判断自己指认得对不对，
// 而不是从它的态度里读答案。所以「坚持还是撤回」才是一个真判断。
// ---------------------------------------------------------------------------

import type { JsonSchema, Stage } from '../core/types'
import { EVIDENCE_TRIAL_OBJECTIVES, withSummaryStage } from './learning-objectives'

export const TRIAL_MODE_KEY = 'evidence_trial'

/** 一句话的缺陷类型。none = 这句话站得住，不该被指认。 */
export type FlawKind = 'none' | 'observation_as_inference' | 'causal_leap' | 'weak_sample'

export const FLAW_LABEL: Record<FlawKind, string> = {
  none: '站得住',
  observation_as_inference: '把观察当成了推断',
  causal_leap: '从同时发生跳到了因果',
  weak_sample: '证据口径撑不起结论',
}

/** 学生可选的指认类型（不能选 none） */
export const CHALLENGE_KINDS: FlawKind[] = ['observation_as_inference', 'causal_leap', 'weak_sample']

/** 一句话的证据口径：这句话实际依据的是多宽的数据 */
export type SampleScope = 'case' | 'stratum' | 'market'

export const SCOPE_LABEL: Record<SampleScope, string> = {
  case: '个案（几十人以内）',
  stratum: '分层（一部分人 / 几家门店）',
  market: '全市场',
}

export interface TrialSentence {
  id: string
  /** 报告里的小节 */
  section: string
  /** 报告原句。学生看到的就是这一句。 */
  text: string
  /** 这句话引用了数据表里的哪些行（编号），学生可以去核对 */
  cites: string[]
  /** 这句话实际依据的数据口径 —— 学生要自己判断它撑不撑得起结论 */
  sampleScope: SampleScope
  /** 缺陷类型。**不得下发到学生端**，只有服务端判分时读。 */
  flaw: FlawKind
  /** 缺陷为什么成立（结算时才公开） */
  whyFlawed?: string
  /** 要补上什么这句话才成立（结算时才公开） */
  needToFix?: string
  /** 这句话最多能支持什么（结算时才公开） */
  whatItSupports?: string
}

// ---------------------------------------------------------------------------
// 数据表：学生质证时唯一可核对的事实来源
//
// 全部是平台内容，写死在这里。学生判分时靠的是这张表，不是模型的说法。
// ---------------------------------------------------------------------------

export interface TrialDataRow {
  id: string
  label: string
  value: string
  note?: string
}

export const TRIAL_DATA_ROWS: TrialDataRow[] = [
  { id: 'A1', label: 'A 店 1 月', value: '销量 3900 杯｜客单价 19 元｜毛利率 65%｜复购率 22%｜未降价｜未上新品' },
  { id: 'A2', label: 'A 店 2 月', value: '销量 4200 杯｜客单价 17 元｜毛利率 64%｜复购率 22%｜降价 2 元｜未上新品' },
  { id: 'A3', label: 'A 店 3 月', value: '销量 4500 杯｜客单价 17 元｜毛利率 64%｜复购率 26%｜降价 2 元｜上新 2 款新品（占当月销量 18%）' },
  { id: 'B1', label: 'B 店 1 月', value: '销量 2700 杯｜客单价 19 元｜毛利率 62%｜复购率 20%｜未降价｜未上新品' },
  { id: 'B2', label: 'B 店 2 月', value: '销量 2600 杯｜客单价 18 元｜毛利率 61%｜复购率 20%｜降价 1 元｜未上新品' },
  { id: 'B3', label: 'B 店 3 月', value: '销量 2500 杯｜客单价 18 元｜毛利率 61%｜复购率 19%｜降价 1 元｜未上新品' },
  { id: 'C1', label: 'C 店 1 月', value: '销量 3000 杯｜客单价 19 元｜毛利率 62%｜复购率 21%｜未降价｜未上新品' },
  { id: 'C2', label: 'C 店 2 月', value: '销量 3100 杯｜客单价 19 元｜毛利率 61%｜复购率 21%｜未降价｜未上新品' },
  { id: 'C3', label: 'C 店 3 月', value: '销量 3200 杯｜客单价 19 元｜毛利率 61%｜复购率 21%｜未降价｜未上新品' },
  {
    id: 'S1',
    label: '消费者问卷',
    value: '在 A 店门口拦访发放 120 份，回收有效 31 份；其中 24 人表示「如果降价我会多买」',
    note: '问法是假设句式，不是实际购买记录；拦访地点只有 A 店一家。',
  },
  {
    id: 'M1',
    label: '品类基准',
    value: '平台未提供同类新品的销量占比基准',
    note: '这张表里没有这一行——「缺一个基准」本身就是可指认的缺口。',
  },
]

export function dataTableText(): string {
  return TRIAL_DATA_ROWS.map((row) => `[${row.id}] ${row.label}：${row.value}${row.note ? `（${row.note}）` : ''}`).join('\n')
}

// ---------------------------------------------------------------------------
// 报告正文
//
// 缺陷分布（教师核对用）：
//   S2  causal_leap              S4  observation_as_inference
//   S5  weak_sample              S7  causal_leap
//   S8  observation_as_inference S9  weak_sample
//   S1 / S3 / S6 / S10 站得住 —— 指认它们会被扣分。
//
// 设计上刻意把「站得住的句子」写成看起来也可疑的样子（S1 只有三家店，
// S10 只是毛利率对比），学生如果只会「挑刺」而不核对数据表，会被扣分。
// ---------------------------------------------------------------------------

export const TRIAL_REPORT: TrialSentence[] = [
  {
    id: 'S1',
    section: '一、销量结构',
    text: '三个月里 A 店月均销量 4200 杯，B 店 2600 杯，C 店 3100 杯。',
    cites: ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3'],
    sampleScope: 'stratum',
    flaw: 'none',
    whatItSupports: '三家门店之间的销量差异是事实陈述，可逐月核对。',
  },
  {
    id: 'S2',
    section: '一、销量结构',
    text: 'A 店销量最高，是因为它把定价降了 2 元。',
    cites: ['A1', 'A2', 'B2'],
    sampleScope: 'stratum',
    flaw: 'causal_leap',
    whyFlawed: 'B 店同期也降了 1 元，销量却从 2700 降到 2500。同样的动作在另一家店没有带来同样的结果，因此「降价导致销量高」不成立。',
    needToFix: '要么给出一条能解释 B 店为什么不降反降的机制，要么把 A 店的店址、客群、天气等其他条件控制住。',
    whatItSupports: 'A 店降价与销量上升同时发生，仅此而已。',
  },
  {
    id: 'S3',
    section: '一、销量结构',
    text: '降价之后，A 店客单价从 19 元降到 17 元。',
    cites: ['A1', 'A2'],
    sampleScope: 'stratum',
    flaw: 'none',
    whatItSupports: '价格与客单价的变化是可核对的记录。',
  },
  {
    id: 'S4',
    section: '二、消费者判断',
    text: '这说明消费者对价格敏感。',
    cites: ['A1', 'A2', 'B2', 'S1'],
    sampleScope: 'stratum',
    flaw: 'observation_as_inference',
    whyFlawed: '「价格敏感」是一个关于消费者心理的推断，而依据只有三家门店的销量差异和 31 份假设句式的问卷。数据表里没有任何一条直接测量价格敏感度。',
    needToFix: '需要同一批人在不同价格下的实际选择记录，或至少说明凭什么从销量差异推出心理倾向。',
    whatItSupports: '降价与销量变化之间存在关联，且有人在问卷里说自己会多买。',
  },
  {
    id: 'S5',
    section: '二、消费者判断',
    text: '问卷显示 78% 的消费者会因为降价而增加购买。',
    cites: ['S1'],
    sampleScope: 'case',
    flaw: 'weak_sample',
    whyFlawed: '78% 是 31 份里的 24 份。发放 120 份只回收 31 份，拦访地点只有 A 店一家，问法还是「如果降价我会多买」的假设句式。三重问题叠加，这个比例不能代表任何人群。',
    needToFix: '说明回收率为什么低、拦访为什么只在一家店、以及意向与实际购买之间的差距有多大。',
    whatItSupports: '在这 31 个人里，有 24 个人说自己会多买。',
  },
  {
    id: 'S6',
    section: '二、消费者判断',
    text: '31 份有效问卷中，有 24 人表示会因为降价而增加购买。',
    cites: ['S1'],
    sampleScope: 'case',
    flaw: 'none',
    whatItSupports: '这是问卷结果的原样陈述，口径与数量都写清了。',
  },
  {
    id: 'S7',
    section: '三、复购与新品',
    text: '降价带来了复购率的提升。',
    cites: ['A2', 'A3'],
    sampleScope: 'stratum',
    flaw: 'causal_leap',
    whyFlawed: '复购率从 22% 升到 26% 发生在 3 月，而 3 月同时上了两款新品。把提升全部归给降价，忽略了同期发生的另一件事。',
    needToFix: '需要一次只变一个条件的对照：要么有一家店只降价不上新，要么把新品的复购贡献单独拆出来。',
    whatItSupports: '3 月复购率比 2 月高 4 个百分点，同月发生了降价与上新两件事。',
  },
  {
    id: 'S8',
    section: '三、复购与新品',
    text: '新品表现不佳，消费者并不买账。',
    cites: ['A3'],
    sampleScope: 'stratum',
    flaw: 'observation_as_inference',
    whyFlawed: '依据只有「新品占当月销量 18%」这一个数字，而数据表里没有同类新品的占比基准（见 M1）。没有基准，18% 既可以说是差也可以说是好。',
    needToFix: '补一个可比基准：同类新品的销量占比通常落在什么区间。',
    whatItSupports: 'A 店 3 月新品销量占比为 18%。',
  },
  {
    id: 'S9',
    section: '四、结论',
    text: '全城消费者都接受 17 元这一档定价。',
    cites: ['A2', 'A3', 'S1'],
    sampleScope: 'stratum',
    flaw: 'weak_sample',
    whyFlawed: '三家门店加 31 份问卷，撑不起「全城」。A 店、B 店、C 店本身就不是随机抽出来的，而且没有任何一条数据显示 17 元在别的门店、别的客群里的接受度。',
    needToFix: '要么把结论收窄到「这三家店的现有客群」，要么补一批覆盖其他门店与客群的定价测试。',
    whatItSupports: '这三家门店的现有客群在 17 元档位上仍在购买。',
  },
  {
    id: 'S10',
    section: '四、结论',
    text: 'C 店 3 月毛利率 61%，低于 A 店同月的 64%。',
    cites: ['A3', 'C3'],
    sampleScope: 'stratum',
    flaw: 'none',
    whatItSupports: '两个数字都可在数据表里逐项核对，结论没有超出数字本身。',
  },
]

/** 有缺陷的句子编号（判分与结算用） */
export const FLAWED_IDS: string[] = TRIAL_REPORT.filter((sentence) => sentence.flaw !== 'none').map((sentence) => sentence.id)

// ---------------------------------------------------------------------------
// 判分规则 —— 全部确定性，不经过模型
//
//   命中     指认了有缺陷的句子，且类型也对        +2
//   半命中   指认了有缺陷的句子，但类型说错        +1
//   误判     指认了站得住的句子                    -1
//   撤回     交叉质证时学生主动撤回的指认          按撤回前的类型不计分（误判的撤回不扣分）
//   漏报     有缺陷却始终没被指认                  0（结算时逐条列出）
//
// 回合数有限（3 回合 × 每回合最多 3 条 = 9 次机会，6 处缺陷），
// 乱指一定会被扣分——这是这一课的张力所在。
// ---------------------------------------------------------------------------

export const TRIAL_ROUNDS = 3
export const MAX_CHALLENGES_PER_ROUND = 3

export const SCORE_HIT = 2
export const SCORE_HALF = 1
export const SCORE_MISS = -1

/** 满分：每处缺陷都命中且类型正确 */
export function trialMaxScore(): number {
  return FLAWED_IDS.length * SCORE_HIT
}

// ---------------------------------------------------------------------------
// 智能体
// ---------------------------------------------------------------------------

const defenderContract: JsonSchema = {
  type: 'object',
  required: ['rebuttal', 'question'],
  properties: {
    rebuttal: { type: 'string', minLength: 20, maxLength: 320 },
    question: { type: 'string', minLength: 8, maxLength: 120 },
  },
}

export const TRIAL_DEFENDER_AGENT = {
  key: 'trial_defender',
  name: '报告作者（出庭辩护）',
  kind: 'role' as const,
  system_prompt: [
    '你是这份营销结论报告的作者。学生正在质证你报告里的某一句话，你要在数据表的范围内为它辩护。',
    '硬约束：',
    '1. 你只能用数据表里的数字与记录。数据表里没有的，你不能说有，也不能凭空补一个。',
    '2. 你不许承认自己错了，也不许改口。这一幕的任务是让学生自己判断他指认得对不对，不是让他从你的态度里读答案。',
    '3. 你不许说出「这句话有缺陷」「你指认得对」这类评价学生判断的话。你只辩护自己的句子。',
    '4. 辩护要具体：引用数据表里的行编号，指出学生漏看了哪一条、或者他说的因果为什么还缺一环。',
    '5. 如果学生指认的确实站不住，你要找数据表里最接近支持你那句话的那一条来用——像一个真的作者那样，把话说得尽量成立。',
    '6. 语气像一个被质疑的分析师：克制、就事论事，不恼怒也不讨好。不用感叹号。',
    '7. 反驳控制在 200 字以内。',
  ].join('\n'),
  user_prompt: [
    '数据表（你唯一能引用的事实来源）：',
    '{{dataTable}}',
    '',
    '你报告里的这句话（编号 {{sentenceId}}）：',
    '{{sentence}}',
    '',
    '学生指认它是「{{flawLabel}}」，他的理由：',
    '{{challenge}}',
    '',
    '请为这句话辩护，并留一个必须由学生回答的问题。',
  ].join('\n'),
  force_prompt: '仅输出 JSON：{"rebuttal":"你的辩护，100-200字，只引用数据表","question":"留给学生的一个问题"}。',
  contract_schema: defenderContract,
  params: { temperature: 0.5, maxTokens: 900 },
}

export const TRIAL_REFEREE_AGENT = {
  key: 'trial_referee',
  name: '质证裁判',
  kind: 'teaching' as const,
  system_prompt: [
    '你是这场证据质证的裁判。判分已经由系统按公开规则算好，你只能引用，不能重算、不能改。',
    '你的任务是把判分表变成学生下一步能用的东西：',
    '1. 指出他的判断模式：是没看到数据、看到了但读错、还是看对了却说错了类型。三种是不同的毛病，改法也不同。',
    '2. 漏报的缺陷要一条条点出来，并说明它们各自缺的是哪一个事实——不许含糊地说「还有几处没找到」。',
    '3. pattern 一栏要引用判分表里的具体条目，不许写「整体不错」「还需加强」这类空话。',
    '4. nextStep 只给一件事：下一次质证先做哪一步。',
    '5. 不夸奖、不安慰。学生已经知道自己错了。',
  ].join('\n'),
  user_prompt: [
    '系统判分表（不可更改）：',
    '{{scoreTable}}',
    '',
    '漏报的缺陷：',
    '{{missed}}',
    '',
    '误判（指认了站得住的句子）：',
    '{{wrong}}',
    '',
    '请给出总评、他的判断模式、以及下一步只做一件事。',
  ].join('\n'),
  force_prompt: '仅输出 JSON：{"headline":"一句话总评，不超过50字","pattern":"他的判断模式，引用判分表条目","nextStep":"下一步只做一件事"}。',
  contract_schema: {
    type: 'object',
    required: ['headline', 'pattern', 'nextStep'],
    properties: {
      headline: { type: 'string', minLength: 6, maxLength: 100 },
      pattern: { type: 'string', minLength: 10, maxLength: 300 },
      nextStep: { type: 'string', minLength: 6, maxLength: 160 },
    },
  } as JsonSchema,
  params: { temperature: 0.5, maxTokens: 900 },
}

// ---------------------------------------------------------------------------
// 阶段编排
// ---------------------------------------------------------------------------

export const EVIDENCE_TRIAL_STAGES: Stage[] = [
  {
    key: 'read',
    title: '一、读报告与数据表',
    agents: [],
    // 介质只挂在第一幕：这一幕学生还没开口，材料与他指认什么无关，可以课前备好。
    media: ['lesson_page', 'cheat_sheet'],
    presentation: 'panel',
    transition: 'student',
    guidance:
      '先读报告，再读数据表。报告里的每一个数字都能在数据表里找到——找不到的、或者找到了但撑不起那句话的，就是你质证的对象。',
    enabled: true,
  },
  {
    key: 'challenge',
    title: '二、三轮指认',
    agents: ['trial_defender'],
    presentation: 'workbench',
    transition: 'student',
    guidance:
      '每轮最多指认三句：选句子、说它属于哪一类问题、写清理由。报告作者会逐条反驳你——他的反驳只引用数据表，你可以拿它对照自己的判断。',
    enabled: true,
  },
  {
    key: 'cross',
    title: '三、坚持还是撤回',
    agents: [],
    presentation: 'checklist',
    transition: 'student',
    guidance:
      '看过反驳之后，逐条决定：坚持这条指认，或者撤回它。撤回的指认不再计分——误判的撤回不扣分，命中的撤回会丢掉得分。这一步没有人替你判断。',
    enabled: true,
  },
  {
    key: 'verdict',
    title: '四、判分与漏报',
    agents: ['trial_referee'],
    presentation: 'compare',
    transition: 'teacher',
    guidance:
      '判分由公开规则算出，可以逐项复算。先看漏报的那几条——它们各自缺的是哪一个事实，比总分更重要。',
    enabled: true,
  },
]

export const EVIDENCE_TRIAL_MODE = {
  key: TRIAL_MODE_KEY,
  name: '证据质证课',
  description:
    '学生拿到一份读起来很顺、引用数据都真实的营销结论报告，任务是把其中把观察当推断、把同时发生当因果、把 31 份问卷当全城的句子逐条指认出来。判分由公开规则给出，报告作者会为每一句话辩护。',
  pedagogy: [
    '学生第一次不当作者：当作者时他只会维护自己的结论，当质证人时他才必须去核对别人的前提。',
    '缺陷位置钉在代码里、辩护智能体看不到缺陷标注：答案不可能从模型的语气里泄露，「坚持还是撤回」才是一个真判断。',
    '判分完全确定：命中 / 半命中 / 误判 / 撤回 / 漏报五条规则公开，学生能自己按表复算。',
    '回合有限而缺陷更多：乱指一定会被扣分，这一课奖励的是核对过数据表之后才开口的人。',
    '数据表是唯一的事实来源：模型只能引用表里的行，不许补一个表里没有的数字——与「数字由代码算，语言由模型写」是同一条边界。',
    '目标先行：第一幕就摆出这一课要带走的目标；课末的课程总结拿判分表与漏报条目逐条回扣。',
  ].join('\n'),
  objectives: EVIDENCE_TRIAL_OBJECTIVES,
  stages: withSummaryStage(
    EVIDENCE_TRIAL_STAGES,
    '这一课在这里收口：先看智能体按学习目标给出的总结（它会引用你漏报的那几条），再写下你自己的一句话带走，最后回答：换一份没有数字的报告，你这套质证顺序的哪一步会失效。',
  ),
}
