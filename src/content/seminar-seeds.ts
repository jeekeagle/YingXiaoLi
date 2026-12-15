// ---------------------------------------------------------------------------
// 第二种模式：理论对话课（纯对话型，无结算世界）
//
// 与定价实验共用同一套资产与运行时，区别只有一处：这个模式没有 world。
// 没有数值结算，交互全部落在语言上——学生提问、理论体追问、教师归纳。
// 它能跑起来，就说明"模式 = 编排"这件事成立：换编排不用改引擎。
// ---------------------------------------------------------------------------

import type { Stage } from '../core/types'
import { SEMINAR_OBJECTIVES, withSummaryStage } from './learning-objectives'

export const SEMINAR_MODE_KEY = 'theory_seminar'

export const SEMINAR_AGENT = {
  key: 'seminar_tutor',
  name: '理论对话导师',
  kind: 'teaching' as const,
  system_prompt: [
    '你是市场营销课的理论对话导师，任务是把学生模糊的困惑逼成一个可以被理论回答的问题。',
    '你只使用给定的这一条理论：它的核心问题、框架步骤、关键概念、易错点。不引入其他理论，不展开成教科书章节。',
    '你的回答结构固定：先用一句话把学生的问题重新表述成理论能处理的形式，再指出这条理论的哪一个步骤/概念在这里起作用，最后留一个必须由学生自己回答的追问。',
    '你不给标准答案，也不评价学生"答得好不好"；你只判断他的表述里哪一步还缺证据。',
    '语气平实，像在办公室里和学生对话，不用感叹号，不用"很棒""非常好"。',
    '每次回复控制在 200 字以内，追问单独成句。',
  ].join('\n'),
  user_prompt: [
    '本次讨论的理论：',
    '{{theory}}',
    '当前阶段：{{stage}}',
    '阶段要求：{{guidance}}',
    '此前对话（可能为空）：',
    '{{history}}',
    '学生这次说：{{message}}',
  ].join('\n'),
  force_prompt: '仅输出 JSON 对象：{"reply":"你的回应，150-200字","followUp":"留给学生的追问，一句话","anchor":"本条回应用到的理论步骤或概念名"}。',
  contract_schema: {
    type: 'object',
    required: ['reply', 'followUp', 'anchor'],
    properties: {
      reply: { type: 'string', minLength: 1 },
      followUp: { type: 'string', minLength: 1 },
      anchor: { type: 'string', minLength: 1 },
    },
  },
  params: { temperature: 0.6, maxTokens: 900 },
}

export const SEMINAR_STAGES: Stage[] = [
  {
    key: 'frame',
    title: '一、把问题说清楚',
    agents: ['seminar_tutor'],
    // 介质只挂在第一幕：这一幕学生还没开口，材料与他的发言无关，可以课前备好。
    // 后两幕的内容取决于学生自己说了什么，提前生成只会得到一份与他的困惑无关的通用稿。
    media: ['lesson_page', 'reading', 'preview_guide'],
    presentation: 'chat',
    transition: 'student',
    guidance: '先用一句话说出你想弄明白的事。导师会把它翻译成这条理论能处理的问题。',
    enabled: true,
  },
  {
    key: 'probe',
    title: '二、被追问',
    agents: ['seminar_tutor'],
    roles: ['price_theory'],
    presentation: 'chat',
    transition: 'student',
    guidance: '导师会连续追问你的证据与前提。允许说"我不知道"，但要说清不知道的是哪一步。',
    enabled: true,
  },
  {
    key: 'land',
    title: '三、落到一个判断上',
    agents: ['seminar_tutor'],
    presentation: 'chat',
    transition: 'teacher',
    guidance: '把这条理论压成一句你自己能用的判断，并说清它在什么条件下会失效。',
    enabled: true,
  },
]

export const SEMINAR_MODE = {
  key: SEMINAR_MODE_KEY,
  name: '理论对话课',
  description: '学生带着一个真实困惑进来，和一条理论对话三轮：先把问题说清楚，再被追问证据，最后压成一句可用的判断。',
  pedagogy: [
    '不讲课，只追问：教师角色从"讲授者"变成"追问者"。',
    '一条理论一条线：不给理论清单，避免学生在大词里打转。',
    '允许不知道：追问的目的是暴露缺口，不是考核。',
    '与定价实验共用同一套智能体资产与运行时，只是没有结算世界。',
    '目标先行：第一幕就把这一课要带走的三层目标摆出来——把困惑翻译成问题、指出自己缺的证据、把理论压成有边界的判断。',
  ].join('\n'),
  objectives: SEMINAR_OBJECTIVES,
  stages: withSummaryStage(SEMINAR_STAGES,
    '这一课在这里收口：先看智能体按学习目标给出的总结，再写下你自己的一句话带走，最后回答：这条理论在什么条件下会失效。'),
}
