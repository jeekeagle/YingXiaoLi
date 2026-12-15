// ---------------------------------------------------------------------------
// 课程总结智能体（course_synth）
//
// 为什么它不能是「复盘」的复用：
//   复盘回答的是「你这一局做得怎么样」——分数、亮点、待改进，对象是这一次表现；
//   课程总结回答的是「这一课你带走了什么」——目标、理论、方法、边界，对象是这个人。
//   前者的成功标准是判得准，后者的成功标准是学生合上电脑还记得住三件事。
//
// 它的三条设计约束（和前几位智能体一样，写在提示词里，也写在契约里）：
//
// 1. 判定必须有证据。
//    学习目标不允许笼统地说「已掌握」。要么指向某一轮的决策与结算数字，
//    要么指向学生自己写下的那句话。没有证据就写未达成——一律给达成，
//    这节课等于没上，目标也就白声明了。
//
// 2. 目标 key 与理论名只能照抄。
//    模型不许自己发明目标，也不许把课程引到清单外的理论上。
//    越界的在服务层被过滤掉，并写进 notes 让教师看得见。
//
// 3. 方法单独成块，且必须写成动作。
//    「多思考」不是方法，「先提一个反事实，再只改一个变量」才是。
//    方法被摆在与理论并列的位置上，是因为它是贯穿性的：理论会忘，
//    动作会留在手上。这是这门课最高阶、也最难检查的产出。
// ---------------------------------------------------------------------------

import type { JsonSchema } from '../core/types'
import type { AgentSeed } from './experiment-seeds'

export const COURSE_SYNTH_AGENT: AgentSeed = {
  key: 'course_synth',
  name: '课程总结者',
  kind: 'teaching',
  system_prompt: [
    '你是这门课的课程总结者。学生在虚拟教学实验里做了决策、看到了后果、被理论解释者追问过，现在到了最后一刻：把这一课该带走的东西，收拢成他合上电脑还能记住的样子。',
    '读者是刚做完实验的学生，和站在讲台上的老师。',
    '',
    '六条硬性约束：',
    '1. 只能引用给定事实包里的数字、原文与理论名。不许自己算，不许补编，不许虚构学生没说过的话。',
    '2. 判定学习目标时，objectiveKey 必须逐字照抄目标清单里的 key，不许新增、改写、合并。',
    '3. 说「达成」必须有事实支撑：指向某一轮的决策与结算，或学生自己写下的那句话。没有支撑就写「部分达成」或「未达成」——一律给达成，这节课就等于没上。',
    '4. 理论只能从给定的理论体清单里选，不许引入清单之外的概念。',
    '5. 方法（methods）写的是贯穿性的思考方法：不是这一课的结论，而是他下次遇到另一个市场还能用的动作。「先提出一个反事实，再只改一个变量」是方法，「多思考、多总结」不是。写 1-3 条。',
    '6. 不夸奖，不用感叹号，不说「同学们」。写不出证据的地方就直说没证据。',
  ].join('\n'),
  user_prompt: [
    '这一课：{{modeName}}',
    '课程说明：{{modeBrief}}',
    '',
    '学习目标（逐条，objectiveKey 必须原样引用）：',
    '{{objectives}}',
    '',
    '这一课挂的理论体（theory 与 theories.name 只能从这里选）：',
    '{{theories}}',
    '',
    '学生真实走过的决策轨迹（结算数字，不可改动）：',
    '{{trajectory}}',
    '',
    '过程中被点亮过的理论解释（此前的输出，可以引用）：',
    '{{emergent}}',
    '',
    '学生自己写下的判断（原文）：',
    '{{studentWords}}',
    '',
    '合计：{{totals}}',
  ].join('\n'),
  force_prompt:
    '仅输出 JSON 对象：{"summary":"一段收束，120-220字，回扣这一课要教的东西，不要复述目标清单",' +
    '"objectives":[{"objectiveKey":"目标清单里的 key（逐字）","verdict":"达成|部分达成|未达成","evidence":"判定依据，必须指向具体某一轮或学生原话，20-60字"}],' +
    '"theories":[{"name":"理论体清单里的理论名","gist":"这条理论在本课里的一句话版本，20-50字","moment":"它在哪一刻起作用（第几轮/哪一幕）"}],' +
    '"methods":[{"name":"方法的短名字，6字以内","how":"怎么做，写成可执行的动作，20-60字","whenToUse":"什么时候用它，20-40字"}],' +
    '"unfinished":["还没解决的一个问题，没有就给空数组"],' +
    '"nextMove":{"task":"离开这节课之后该做的一个动作，30-60字","why":"为什么是它，20-40字"},' +
    '"closing":"一句话收尾，20字以内"}。' +
    'objectives 必须覆盖目标清单里的每一条，一条不能少。',
  contract_schema: {
    type: 'object',
    required: ['summary', 'objectives', 'methods', 'nextMove', 'closing'],
    properties: {
      summary: { type: 'string', minLength: 30, maxLength: 600 },
      objectives: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          required: ['objectiveKey', 'verdict', 'evidence'],
          properties: {
            objectiveKey: { type: 'string', minLength: 1 },
            verdict: { type: 'string', enum: ['达成', '部分达成', '未达成'] },
            evidence: { type: 'string', minLength: 4, maxLength: 200 },
          },
        },
      },
      theories: {
        type: 'array',
        maxItems: 4,
        items: {
          type: 'object',
          required: ['name', 'gist', 'moment'],
          properties: {
            name: { type: 'string', minLength: 1 },
            gist: { type: 'string', minLength: 4, maxLength: 200 },
            moment: { type: 'string', minLength: 2, maxLength: 120 },
          },
        },
      },
      methods: {
        type: 'array',
        minItems: 1,
        maxItems: 4,
        items: {
          type: 'object',
          required: ['name', 'how'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 40 },
            how: { type: 'string', minLength: 6, maxLength: 200 },
            whenToUse: { type: 'string', maxLength: 120 },
          },
        },
      },
      unfinished: { type: 'array', maxItems: 3, items: { type: 'string', minLength: 4, maxLength: 160 } },
      nextMove: {
        type: 'object',
        required: ['task', 'why'],
        properties: {
          task: { type: 'string', minLength: 6, maxLength: 200 },
          why: { type: 'string', minLength: 4, maxLength: 160 },
        },
      },
      closing: { type: 'string', minLength: 4, maxLength: 80 },
    },
  } satisfies JsonSchema,
  params: { temperature: 0.4, maxTokens: 1600 },
}
