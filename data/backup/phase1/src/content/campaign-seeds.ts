// ---------------------------------------------------------------------------
// 营销方案实验 · 模式的全部可配置资产
//
// 与定价实验共用同一套人群（600 人的气泡茶饮市场）与同一批利益相关方，
// 但教学目标不同：
//   定价实验  问「价格定多少能卖得动」    —— 优化一个变量
//   营销方案  问「这份方案哪里对、哪里错」 —— 诊断一整套组合
//
// 共用人群是刻意的：学生做完定价实验再来做营销方案实验时，
// 面对的是同一批人、同一批竞品，只是这次要决定的不是一个价格，
// 而是「对谁说、说什么、在哪卖、定多贵」这一整套。
// 这正是真实营销工作的形状——单变量最优解在组合面前往往不成立。
//
// 全部可配置：换掉这些资产，同一个引擎就能变成另一门课。
// ---------------------------------------------------------------------------

import type { AgentSeed } from './experiment-seeds'
import type { Role, Stage, WorldConfig } from '../core/types'
import { CAMPAIGN_OBJECTIVES, withSummaryStage } from './learning-objectives'

// ===========================================================================
// 智能体
// ===========================================================================

/**
 * 营销方案模式特有的人群发声者。
 *
 * 与定价实验的 crowd_voice 的关键区别只有一条：**必须引用结算给出的流失原因**。
 * 定价实验里模型说「太贵了」只是不够准；在这里它会直接误导——
 * 结算说 248 人卡在渠道买不到，模型却让他抱怨价格，学生就会去降价，
 * 而降价对这些人一点用都没有。诊断和原声不一致，教学就废了。
 *
 * 做法是把归因写进成员标签一起交给模型（见 campaign-round.ts），
 * 这里再用提示词钉死：不许说他没被告知的原因。
 */
export const CAMPAIGN_AGENTS: AgentSeed[] = [
  {
    key: 'campaign_voice',
    name: '方案人群发声者',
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
]

// ===========================================================================
// 角色
//
// 利益相关方与定价实验共用（同一批竞品、同一个渠道商），
// 只补两个理论体：它们解释的正是这个模式独有的现象——
// 「为什么投了钱还是卖不动」「为什么便宜的方案反而亏」。
// ===========================================================================

export const CAMPAIGN_ROLES: Role[] = [
  {
    key: 'segment_theory',
    name: '市场细分理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: 'STP 理论',
    persona: { stance: '把每一次流失都当成「选错了人」或「说错了话」的证据' },
    trigger: { when: 'always' },
  },
  {
    key: 'positioning_theory',
    name: '定位理论体',
    kind: 'theory',
    agentKey: 'theory_tutor',
    theoryName: '定位理论',
    persona: { stance: '关心价值主张是否在目标人群心里占据了一个清晰的位置' },
    trigger: { when: 'always' },
  },
]

// ===========================================================================
// 模式
// ===========================================================================

export const CAMPAIGN_MODE_KEY = 'campaign_lab'

export const CAMPAIGN_WORLD: WorldConfig = {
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

export const CAMPAIGN_STAGES: Stage[] = [
  {
    key: 'brief',
    title: '一、情境与约束',
    agents: ['lesson_brief'],
    media: ['lesson_brief', 'lesson_page'],
    presentation: 'panel',
    transition: 'student',
    guidance:
      '先读情境：你要向一个已经存在竞品的市场推一个新品，每一轮都要交出一整套方案——对谁说、说什么、在哪卖、定多贵。',
    enabled: true,
  },
  {
    key: 'decide',
    title: '二、四轮方案',
    // campaign_voice 是这个模式专用的发声者：它必须引用流失归因（见上方说明）
    agents: ['campaign_voice', 'theory_tutor'],
    roles: ['rival_pm', 'channel_partner', 'segment_theory', 'positioning_theory'],
    crowds: ['mass_market'],
    presentation: 'workbench',
    transition: 'student',
    guidance:
      '每一轮定五个变量：定价、主力渠道、价值主张、投放、服务质量。提交后数字人各自做选择，然后看「没买的人去了哪里」，据此改下一轮。',
    enabled: true,
  },
  {
    key: 'review',
    title: '三、复盘与迁移',
    agents: ['theory_tutor'],
    presentation: 'workbench',
    transition: 'teacher',
    guidance:
      '把四轮的方案序列放在一起看：哪一轮的诊断读对了、哪一轮照着错误的诊断改了方案，改错了什么。',
    enabled: true,
  },
]

export const CAMPAIGN_MODE = {
  key: CAMPAIGN_MODE_KEY,
  name: '营销方案实验',
  description:
    '向一个有竞品、有分层人群的气泡茶饮市场推出新品：每轮交出一整套营销方案，600 个数字人各自做出选择，你从他们的去向里读出方案哪里对、哪里错，再据此调整。',
  pedagogy: [
    '先出方案、再看反应、最后改方案：数字人的选择由确定性结算产生，不是模型编的。',
    '每个数字人做的是三向选择——买你、买竞品、还是干脆不买。不区分这三者，学生就无法分辨「该追加预算的人」和「该换渠道的人」。',
    '流失归因是核心：不说「转化率 31%」，而说「248 人渠道买不到、141 人主张不对路」——只有后者能指导下一个动作。',
    '数值不由模型生成：选择、归因、利润全部来自确定性结算，同 seed 同方案必然同结果，课堂上可复现、可对账。',
    '模型只做两件事：让抽样消费者开口说话，以及在事后把理论送上门。',
    '目标先行：第一幕就摆出这一课要带走的三层目标，课末的课程总结要拿真实归因记录逐条回扣。',
  ].join('\n'),
  objectives: CAMPAIGN_OBJECTIVES,
  stages: withSummaryStage(CAMPAIGN_STAGES),
  world: CAMPAIGN_WORLD,
  eventStrategy: { enabled: true, intensity: 'mild' as const, triggers: ['conversion_low', 'profit_negative', 'price_gap'] },
}
