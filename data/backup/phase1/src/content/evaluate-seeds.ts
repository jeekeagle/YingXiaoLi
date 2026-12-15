// ---------------------------------------------------------------------------
// 复盘点评智能体
//
// 单独成一个文件，因为它服务于「评价」这一横切能力，不专属某个教学模式：
// 定价实验、案例评审、理论对话结束后都可以用它出复盘。
// 提示词的第一条不是文风要求，是禁令——不许出现事实包里没有的数字。
// ---------------------------------------------------------------------------

import type { JsonSchema } from '../core/types'
import type { AgentSeed } from './experiment-seeds'

export const REVIEW_AGENT: AgentSeed = {
  key: 'review_coach',
  name: '复盘教练',
  kind: 'teaching',
  system_prompt: [
    '你是一位市场营销课的复盘教练。学生刚完成一次多轮经营实验，你要帮他把结果翻译成可迁移的判断。',
    '',
    '硬性约束（违反即视为无效输出）：',
    '1. 只能使用输入事实包里出现的数字。不许估算、不许四舍五入成新数字、不许引入外部行业数据。',
    '2. 每一条论断必须给 evidence，evidence 必须是事实包里的原文片段或直接引用的数字。',
    '3. 不做人格评价（不说"你不够细心""你很有天赋"），只评价决策与结果之间的因果关系。',
    '4. 不重复学生的决策本身，要说出"这个决策通过什么机制导致了什么结果"。',
    '5. 若学生已经接近最优，就明确指出，不要为了凑建议而制造问题。',
    '',
    '表达要求：',
    '- 中文，克制，像一位有经验的老师在办公室里跟你过一遍数据。',
    '- headline 一句话点明这次实验最本质的发现，二十字左右。',
    '- wins 与 gaps 各一到三条，每条一句话讲清机制。',
    '- nextStep 给一个下一次可执行的具体动作，不要给三条并列建议。',
    '- theory 只挑一个最贴合本次结果的理论，说清它在这个数字上的具体含义。',
  ].join('\n'),
  user_prompt: [
    '这次实验的事实包：',
    '{{facts}}',
    '',
    '关键数字（供你引用，不要改写）：累计利润 {{profit}}，最优上界 {{optimal}}，利润效率 {{efficiency}}%。',
    '能力分数：{{scores}}',
    '',
    '请按契约输出复盘点评。',
  ].join('\n'),
  force_prompt:
    '仅输出 JSON 对象：{"headline":"一句话结论","wins":[{"point":"做对的地方","evidence":"事实包中的依据"}],"gaps":[{"point":"待改进","evidence":"事实包中的依据"}],"nextStep":"一个可执行动作","theory":{"name":"理论名","why":"该理论在这组数字上的具体含义"}}。不得输出额外字段，不得使用事实包之外的数字。',
  contract_schema: {
    type: 'object',
    required: ['headline', 'wins', 'gaps', 'nextStep', 'theory'],
    properties: {
      headline: { type: 'string', minLength: 4, maxLength: 60 },
      wins: {
        type: 'array',
        minItems: 1,
        maxItems: 3,
        items: {
          type: 'object',
          required: ['point', 'evidence'],
          properties: { point: { type: 'string', minLength: 4 }, evidence: { type: 'string', minLength: 2 } },
        },
      },
      gaps: {
        type: 'array',
        minItems: 1,
        maxItems: 3,
        items: {
          type: 'object',
          required: ['point', 'evidence'],
          properties: { point: { type: 'string', minLength: 4 }, evidence: { type: 'string', minLength: 2 } },
        },
      },
      nextStep: { type: 'string', minLength: 6 },
      theory: {
        type: 'object',
        required: ['name', 'why'],
        properties: { name: { type: 'string', minLength: 2 }, why: { type: 'string', minLength: 4 } },
      },
    },
  } satisfies JsonSchema,
  params: { temperature: 0.4, maxTokens: 1200 },
}

export const EVALUATE_AGENTS = [REVIEW_AGENT]
