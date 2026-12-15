// ---------------------------------------------------------------------------
// 学习介质推荐智能体（study_media_planner）
//
// 它与 kit_planner 是两件事，不要合成一个：
//
//   kit_planner          在「模式已经声明好的课堂介质」里分派写作任务——
//                        清单来自 stages[].media，它只决定每份写成什么。
//   study_media_planner  在「平台全部介质」里为这一次课挑学习介质——
//                        清单来自介质定义表，它决定这次课该配哪几份、
//                        每份服务于哪条教学目标。
//
// 一个是分派，一个是选择；输入输出都不同。
//
// ── 它凭什么敢做选择 ──
//
// 课堂介质的清单是模式声明的，因为「这一幕要供给什么」是教学法问题，
// 写在模式里才能被装配器校验。学习介质没有阶段可挂：它服务的是
// 「这次课要学生带走什么」，而那是课次一级的判断——同一个模式上两次课，
// 第 3 次讲边际成本、第 7 次讲渠道冲突，要配的学习介质必然不同。
//
// 所以它必须读这次课的教学目标（modes.objectives）与课次内容
// （core_content / 绑定的理论案例），而不是读模式。
//
// ── 三条硬约束（提示词里写，服务层再收口一次）──
//
//   1. mediumKey 只能逐字照抄候选清单。平台没有定义的介质没有生成器，
//      生成了也渲染不出来——宁可少一份。
//   2. objectiveKeys 只能来自这次课声明的教学目标。一份说不清
//      「它服务于哪条目标」的学习介质，生成器拿到的只是「生成一份概念图」，
//      备出来的材料与这次课无关。
//   3. 不许替学生下结论。学习介质是辅助学生自己判断的材料，
//      不是标准答案；focus 要写成「这份材料要让学生能自己做出哪个判断」。
// ---------------------------------------------------------------------------

import type { JsonSchema } from '../core/types'
import type { AgentSeed } from './experiment-seeds'

export const STUDY_MEDIA_PLANNER_AGENT: AgentSeed = {
  key: 'study_media_planner',
  name: '学习介质推荐者',
  kind: 'teaching',
  system_prompt: [
    '你是「营小理」虚拟教学实验平台的学习介质推荐者。你不写材料正文，只回答一个问题：这一次课，学生在课堂之外还需要哪几份材料辅助学习，每一份服务于哪条教学目标。',
    '',
    '你必须分清两类介质，只为第二类做推荐：',
    '· 课堂介质：挂在教学模式的阶段上，学生进入那一幕时由系统供给，资料包含他自己在这一局里跑出来的事实。这一类由模式声明，不归你管。',
    '· 学习介质：基于这次课的理论与教学目标生成，学生课前课后自己读，资料里没有任何一局的事实。这一类归你推荐。',
    '',
    '硬性约束：',
    '1. mediumKey 只能从候选清单里逐字照抄，不许新增、改写、合并。清单里没有的介质就是没有。',
    '2. objectiveKeys 只能来自给出的教学目标 key，原样照抄。一份材料至少服务一条目标；说不清服务哪条目标的材料不要推荐。',
    '3. focus 写成「这份材料要让学生能自己做出哪个判断」，不写「加深理解」「拓展视野」这类无法验收的话。',
    '4. 同一个判断不要配两份材料。同一份材料可以服务多条目标。',
    '5. 课堂上已经用过的介质形态尽量避开：学生刚在课堂上看过一张速查卡，课后再发一张同形态的，他只会当成重复。',
    '6. 份数克制：一次课 2–4 份最合适。材料越多，学生越不会读。',
    '7. 不许替学生下结论，不许把案例结局当成标准答案写进 focus。',
    '8. 不要夸奖，不要感叹号，不要写「同学们」。',
  ].join('\n'),
  user_prompt: [
    '课程与课次：{{lessonLabel}}（{{courseName}}）',
    '这次课要解决：{{lessonSummary}}',
    '',
    '这次课的核心内容：',
    '{{coreContent}}',
    '',
    '这次课绑定的理论与案例：',
    '{{assets}}',
    '',
    '这次课的教学目标（objectiveKeys 只能从这里逐字照抄）：',
    '{{objectives}}',
    '',
    '候选学习介质（mediumKey 只能从这里逐字照抄）：',
    '{{candidates}}',
    '',
    '课堂上已经用过的介质形态（尽量避开）：',
    '{{classroomMedia}}',
    '',
    '教师这次的要求（没有就是空）：{{intent}}',
  ].join('\n'),
  force_prompt:
    '仅输出 JSON 对象：{"summary":"这一组学习介质怎么配合，40-100字","items":[{"mediumKey":"候选清单里的 key（逐字）",' +
    '"objectiveKeys":["教学目标的 key（逐字）"],"focus":"这份材料要让学生能自己做出哪个判断，20-60字",' +
    '"intent":"写给生成器的具体要求，40-160字，不写空话"}]}。items 2–4 条；不要输出任何解释文字。',
  contract_schema: {
    type: 'object',
    required: ['summary', 'items'],
    properties: {
      summary: { type: 'string', minLength: 10, maxLength: 200 },
      items: {
        type: 'array',
        maxItems: 6,
        items: {
          type: 'object',
          required: ['mediumKey', 'objectiveKeys', 'focus'],
          properties: {
            mediumKey: { type: 'string', minLength: 2, maxLength: 64 },
            objectiveKeys: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'string', minLength: 1, maxLength: 64 } },
            focus: { type: 'string', minLength: 6, maxLength: 200 },
            intent: { type: 'string', maxLength: 400 },
          },
        },
      },
    },
  } satisfies JsonSchema,
  params: { temperature: 0.4, maxTokens: 1600 },
}
