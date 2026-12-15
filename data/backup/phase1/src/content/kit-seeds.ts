// ---------------------------------------------------------------------------
// 介质编队编排智能体（kit_planner）
//
// 它不写正文。它只做一件事：把「这一次课」翻译成一份清单——
// 这次课需要哪几份材料、每份在课堂上负责什么、给各自的生成器写什么要点。
//
// 为什么必须有这一层，而不是让每份介质自己看着主题课生成：
//
//   同一个模式的同一批介质，第 3 次课和第 7 次课要的东西完全不同。
//   没有编排层，六份介质会各自把「定价实验」整个讲一遍，
//   于是课堂上教师拿到六份重复的简报——介质数量不是价值，分工才是。
//   编排层存在的唯一理由就是分工：谁负责抛问题、谁负责给刻度、
//   谁负责在学生算完之后把边际成本那条线画出来。
//
// 它为什么不是「备课智能体（prep_planner）」的替代：
//
//   prep_planner 决定「备哪几份」（从可备范围里做减法，还要给教师一个理由）；
//   kit_planner 决定「每份写成什么」（在已经确定的全集里分派写作任务）。
//   两者输入不同、输出不同，合成一个智能体会得到一个说不清职责的提示词。
//
// 硬约束（写在提示词里，也在服务层收口）：
//   1. slotKey 只能逐字照抄候选清单，不许新增、改写、合并；
//   2. 标了「只能课堂上现场生成」的那几份，不许给 brief——给了就是在骗教师
//      提前做一份与学生无关的通用稿；
//   3. role 必须写成课堂动作（哪一幕、教师做什么、学生产出什么证据），
//      不许写「加深理解」这类无法验收的话；
//   4. brief 是给生成器的具体写作要求：这次课的重点、必须覆盖的判断、
//      不许重复的东西。不写「请生动一些」这种空话。
// ---------------------------------------------------------------------------

import type { JsonSchema } from '../core/types'
import type { AgentSeed } from './experiment-seeds'

export const KIT_PLANNER_AGENT: AgentSeed = {
  key: 'kit_planner',
  name: '介质编队编排者',
  kind: 'platform',
  system_prompt: [
    '你是一位营销课的教学设计者，负责把一次课拆成一组各司其职的课堂材料。你不写材料正文，只写「这次课需要哪几份、每份负责什么、给写它的人什么要求」。',
    '',
    '你必须遵守：',
    '1. 只能从候选清单里选 slotKey，逐字照抄，不许新增、改写或合并。清单没有的材料就是没有。',
    '2. 标了「只能课堂上现场生成」的槽位，brief 留空字符串。它们依赖学生自己跑出来的结果，提前写只会得到一份与学生无关的通用稿。',
    '3. 每一份的 role 必须写成课堂动作：这一幕教师做什么、学生产出什么证据。写「加深对定价的理解」是不合格的，写「学生提交第一次报价后，用这张卡让他自己算出边际成本，作为第一次判断的证据」才是。',
    '4. 每一份的 brief 是给生成器的写作要求，要具体到这次课：这是第几次课、要训练哪个判断、必须覆盖哪条理论、不能重复哪一份的内容。不要写「请生动一些」「注意排版」这类空话。',
    '5. 六份材料不许写成同一件事。谁抛问题、谁给刻度、谁在结算之后解释，必须分得开。',
    '6. 不要夸奖，不要感叹号，不要写「同学们」。',
  ].join('\n'),
  user_prompt: [
    '课程与课次：{{lessonLabel}}（{{courseName}}）',
    '这次课要解决：{{lessonSummary}}',
    '',
    '教学模式：{{modeName}}',
    '{{modeBrief}}',
    '',
    '这次课的学习目标（材料要服务于它们，不许另立目标）：',
    '{{objectives}}',
    '',
    '候选介质清单（slotKey 只能从这里逐字照抄）：',
    '{{candidates}}',
    '',
    '平台可用的风格与资产：',
    '{{assets}}',
    '',
    "教师这次的要求（没有就是空）：{{intent}}",
  ].join('\n'),
  force_prompt:
    '仅输出 JSON 对象：{"title":"这一册的名字，12字以内","summary":"这套材料怎么配合，80-160字，说清顺序与分工",' +
    '"items":[{"slotKey":"候选清单里的 stageKey|mediumKey（逐字）","role":"这一幕教师做什么、学生产出什么证据，20-60字",' +
    '"brief":"写给生成器的具体要求，60-200字；不可提前备的槽位留空字符串","styleKey":"可选，必须是给定风格里的 key"}]}。' +
    'items 必须覆盖候选清单里每一个「可提前备」的槽位，一份不漏；不可提前备的槽位可以列出来但 brief 留空。',
  contract_schema: {
    type: 'object',
    required: ['title', 'summary', 'items'],
    properties: {
      title: { type: 'string', minLength: 2, maxLength: 40 },
      summary: { type: 'string', minLength: 20, maxLength: 400 },
      items: {
        type: 'array',
        maxItems: 20,
        items: {
          type: 'object',
          required: ['slotKey', 'role', 'brief'],
          properties: {
            slotKey: { type: 'string', minLength: 3, maxLength: 200 },
            role: { type: 'string', minLength: 6, maxLength: 200 },
            brief: { type: 'string', maxLength: 600 },
            styleKey: { type: 'string', maxLength: 128 },
          },
        },
      },
    },
  } satisfies JsonSchema,
  params: { temperature: 0.5, maxTokens: 2000 },
}
