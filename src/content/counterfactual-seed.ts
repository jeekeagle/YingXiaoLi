// ---------------------------------------------------------------------------
// 第十种模式：反事实拆解课（零新引擎，跑的是同一套结算）
//
// 三个案例课各自「少给一样东西」：案例二少给样本量、案例三少给中间选项、
// 案例一少给诊断的对象。这一课反过来——**多给一个世界**。
//
// 同一个决策，在两个世界里各结算一次：
//   真实世界  刻度按模式自带（单位成本 45、竞品价 95…）
//   改动世界  只改掉一个条件（单位成本 +8 元 / 竞品降价 5 元 / 预算砍一半 / 渠道换成另一条）
//
// 学生看到的是两条完整的曲线和它们的差。任务只有一个：
// **把差出来的这部分，归到自己判断里的某一条上**。
//
// ── 为什么这一步最难，也最该教 ──
//
//   差值是代码算的，人人都看得见；「这个差该记在哪一条判断上」却必须由他自己做。
//   而这正是因果推断里唯一能检验「他到底懂不懂这个变量」的一步——
//   说「成本高了所以差了」等于什么都没说，因为那只是把差值念了一遍。
//
//   这一课还逼他做一次拆分：差值里有多大是结构性的（条件本身决定的），
//   有多大是他自己决策造成的（同样的条件下他本可以换个决策）。
//   前者不是他的错，后者是——分不清这两者，学生就会把结构的惩罚当成自己的运气。
//
// ── 边界 ──
//
//   代码定：两个世界的结算（同 seed、同决策、同人群，只差一个条件）、差值、拆分。
//   模型写：追问与总结。不许替学生归因，也不许说「这个差主要是 X 造成的」。
//
// 「只改一个条件」由系统保证且写进结果里：学生要做的归因，
// 是「这条差值对应我判断里的哪一条」，而不是「找出系统改了什么」——
// 系统改了什么在第一幕就明说了。
// ---------------------------------------------------------------------------

import type { AgentSeed } from './experiment-seeds'
import type { Stage } from '../core/types'
import { COUNTERFACTUAL_OBJECTIVES, withSummaryStage } from './learning-objectives'

export const COUNTERFACTUAL_MODE_KEY = 'counterfactual_lab'

/** 可被改动的条件。每一项都是「改一个数」，不是「换一套市场」。 */
export interface ShiftDef {
  key: string
  label: string
  /** 改动说明，直接展示给学生（第一幕就明说） */
  describe: string
  /** 对 SessionScenario 的改动 */
  patch: Record<string, number>
}

export const SHIFTS: ShiftDef[] = [
  {
    key: 'cost_up',
    label: '单位成本上涨 8 元',
    describe: '真实世界单位成本 45 元；改动世界单位成本 53 元。其余一切不变。',
    patch: { unitCost: 53 },
  },
  {
    key: 'rival_cut',
    label: '竞品降价 5 元',
    describe: '真实世界竞品定价 95 元；改动世界竞品定价 90 元。其余一切不变。',
    patch: { rivalPrice: 90 },
  },
  {
    key: 'budget_half',
    label: '可用预算砍半',
    describe: '真实世界预算 60,000 元；改动世界预算 30,000 元。其余一切不变。',
    patch: { budget: 30000 },
  },
  {
    key: 'rival_strong',
    label: '竞品强度拉满',
    describe: '真实世界竞品强度 0.5；改动世界 0.9。其余一切不变。',
    patch: { competitorStrength: 0.9 },
  },
]

export function shiftOf(key: string): ShiftDef | null {
  return SHIFTS.find((item) => item.key === key) ?? null
}

// ---------------------------------------------------------------------------
// 智能体
// --------------------------------------------------------------------------

/**
 * 反事实课的追问者。
 *
 * 与其他模式最关键的不同：它**不许替学生归因**。
 * 差值已经摆在屏幕上，模型只要说一句「这个差主要是成本造成的」，
 * 这一课唯一要练的那一步就被它替掉了。
 */
export const COUNTERFACTUAL_AGENTS: AgentSeed[] = [
  {
    key: 'cf_probe',
    name: '反事实追问者',
    kind: 'teaching',
    system_prompt: [
      '你是反事实拆解课的追问者。学生面前摆着同一个决策在两个世界里结算出的两条曲线，和它们的差。',
      '硬约束，第一条最重要：',
      '1. **你绝不替学生归因**。不许说「这个差主要是 X 造成的」，不许说「你的判断错在 Y」，不许把差值翻译成一条结论。',
      '   差值是系统算的，他看得见；他要做的是把差值归到自己判断里的某一条上，这一步只能他自己走。',
      '2. 你可以问：这条差值对应你原来判断里的哪一句？结构性的是哪部分、你自己决策造成的是哪部分？换个条件你还会这么定吗？',
      '3. 他说「成本高了所以差了」时，你要追问：这是一句复述，不是一条判断——你原来哪一条判断在这两个世界里给出了不同的答案？',
      '4. 你不许评价他的归因对不对。归因由系统按变量与差值方向的对应关系判定。',
      '5. 每次回复控制在 160 字以内，最后留一个必须由他自己回答的问题。',
      '6. 语气平实，不用感叹号，不用「很棒」「很好」。',
    ].join('\n'),
    user_prompt: [
      '当前阶段：{{stage}}',
      '阶段要求：{{guidance}}',
      '被改动的条件：{{shift}}',
      '同一决策在两个世界里的结算结果（系统算出，你只能引用）：',
      '{{diff}}',
      '学生原来写下的判断：',
      '{{judgment}}',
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
// 阶段编排
// ------------------------------------------------------------------------===

export const COUNTERFACTUAL_STAGES: Stage[] = [
  {
    key: 'brief',
    title: '一、两个世界',
    agents: ['lesson_brief'],
    media: ['lesson_brief', 'lesson_page', 'preview_guide', 'board_plan'],
    presentation: 'panel',
    transition: 'student',
    guidance:
      '这一课给你的是同一个市场的两个版本：真实世界，以及只改掉一个条件的改动世界。改动哪一个条件，这里就明说了——你要做的不是猜系统改了什么，而是解释这条差值。',
    enabled: true,
  },
  {
    key: 'run',
    title: '二、同一个决策结算两次',
    agents: ['cf_probe'],
    roles: ['rival_pm', 'channel_partner', 'segment_theory', 'positioning_theory'],
    crowds: ['mass_market'],
    presentation: 'workbench',
    transition: 'student',
    guidance:
      '交一套方案，它会在两个世界里各结算一次。人群、种子、决策完全相同，只有那一个条件不同。',
    enabled: true,
  },
  {
    key: 'diff',
    title: '三、读差值',
    agents: ['cf_probe'],
    presentation: 'compare',
    transition: 'student',
    guidance:
      '两条曲线摆在一起。先确认一件事：两个世界之间只差那一个条件，这个差别是系统保证的，不是别的因素造成的。',
    enabled: true,
  },
  {
    key: 'attribute',
    title: '四、把差值归到一条判断上',
    agents: ['cf_probe'],
    presentation: 'workbench',
    transition: 'student',
    guidance:
      '写下这条差值对应你原来判断里的哪一条，并把它拆成两部分：多大是结构性的（条件本身决定的），多大是你自己决策造成的。分不清这两者，结构的惩罚就会被你当成运气。',
    enabled: true,
  },
]

export const COUNTERFACTUAL_MODE = {
  key: COUNTERFACTUAL_MODE_KEY,
  name: '反事实拆解课',
  description:
    '同一个决策在两个世界里各结算一次：一个世界是真实条件，另一个世界只改掉一个条件。学生看到两条完整的曲线和它们的差，任务是把这个差归到自己判断里的某一条上，并拆出结构性部分与决策性部分。',
  pedagogy: [
    '三个案例课各自少给一样东西，这一课反过来多给一个世界：差值是代码算的，归因必须由学生自己做。',
    '只改一个条件由系统保证并写进结果：学生要练的不是找差异，而是解释差异——这正是因果推断里唯一能检验他懂不懂这个变量的一步。',
    '把差值归到一条判断上，而不是复述差值：「成本高了所以差了」只是一句复述，不是一条判断。',
    '结构性惩罚与决策性失误必须分开：分不清这两者，学生会把结构的惩罚当成自己的运气。',
    '零新引擎：两个世界跑的是同一套确定性结算，同 seed、同人群、同决策，课堂上可复现、可对账。',
    '追问者被禁止替学生归因：模型只要说一句「这个差主要是 X」，这一课唯一要练的那一步就被替掉了。',
  ].join('\n'),
  objectives: COUNTERFACTUAL_OBJECTIVES,
  stages: withSummaryStage(
    COUNTERFACTUAL_STAGES,
    '这一课在这里收口：先看智能体按学习目标给出的总结（它会引用你写下的归因），再写下你自己的一句话带走，最后回答：把「单位成本上涨」换成「竞品降价」，你原来的结论哪一部分要推翻。',
  ),
}
