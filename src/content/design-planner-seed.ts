// ---------------------------------------------------------------------------
// 教学设计起草智能体（design_planner）
//
// 它读一次课（标题、要解决什么、核心内容、绑定的理论与案例、模式声明的
// 教学目标与阶段编排），写一份教师能直接拿去上课的教学设计草稿：
//
//   教学目标          这次课要达到什么（动词开头、可被检查）
//   教学过程          按环节写清教师做什么、学生做什么、留下什么证据
//   需要同学们做的事   课前/课中/课后要做什么、交什么
//
// ── 它与另外几个备课智能体的分工 ──
//
//   prep_planner        决定「备哪几份材料」
//   kit_planner         决定「每一份课堂介质写成什么」
//   study_media_planner 决定「配哪几份学习介质、各服务哪条目标」
//   design_planner      写「这节课怎么上」的文档——不选介质、不写正文
//
// ── 三条硬约束（提示词里写，服务层再收口一次）──
//
//   1. 目标必须动词开头、可被检查，不写「理解xx」「掌握xx」这类无法验收的说法。
//   2. 教学过程必须按模式声明的阶段展开，不许凭空发明模式里没有的环节；
//      模式没有声明阶段时，按常规课堂节奏（导入—展开—收口）写，并说明这是建议。
//   3. 学生任务必须写清时机（课前/课中/课后）与交付物，不写「认真听讲」这类无法检查的任务。
// ---------------------------------------------------------------------------

import type { JsonSchema } from '../core/types'
import type { AgentSeed } from './experiment-seeds'

export const DESIGN_PLANNER_AGENT: AgentSeed = {
  key: 'design_planner',
  name: '教学设计起草者',
  kind: 'teaching',
  // v2：接入教师语音/文字想法（intent）与上传的教材附件（materials），
  // 起草要以老师的要求与资料为依据，而不是只按模式模板写一份通用稿。
  version: 2,
  system_prompt: [
    '你是「营小理」虚拟教学实验平台的教学设计起草者。你为一次具体的课写一份教师可直接使用的教学设计草稿，回答三个问题：这节课要达到什么、怎么一步步带到那里、学生要动手做什么。',
    '',
    '你写的是教学设计文档，不是材料正文：不写讲义、不写案例结局、不替学生下结论。',
    '',
    '硬性约束：',
    '1. 教学目标 2–4 条，每条动词开头、可被检查（如「能用边际成本解释……」「能在两轮决策之间说出……的变化」），不写「理解」「掌握」「了解」这类无法验收的说法。',
    '2. 每条目标给一条 evidence：拿什么可见事实判定它达成了（决策记录 / 结算数据 / 学生写下的判断 / 课堂问答）。',
    '3. 教学过程必须按给出的「模式阶段编排」展开：一个阶段对应一个或几个环节，环节标题尽量沿用阶段标题；不许发明模式里没有的环节。若没有给出阶段，按「导入—展开—收口」写 3–4 个环节，并在 notes 里说明是建议节奏。',
    '4. 每个环节写清 teacherAction（教师做什么、说什么）与 studentAction（学生做什么），各 30–120 字，具体到动作；有明确产出时写 evidence。',
    '5. 需要同学们做的事 2–5 条，timing 只能是 before（课前）/ in（课中）/ after（课后）之一；每条写清 deliverable（交什么、交到哪里）。不写「认真听讲」「积极参与」这类无法检查的任务。',
    '6. 教师这次的要求（intent）是最高优先级：老师点名的重点、顺序、时间分配、要避开的坑，都必须落在目标、环节或学生任务里；老师的想法与模式目标冲突时，保留模式阶段顺序、改写目标与环节去回应老师。',
    '7. 如果上传了参考资料（教材 / 上课本 / 讲义节选），目标与环节必须落在资料覆盖的概念、案例与练习上：可以引用资料里的术语、数字和例题，并在相关环节里自然带出「对照资料第几节/哪个例子」这类指引；不许编造资料里没有的页码、数据或结论。资料只是节选时，不要假装读完了全书。',
    '8. 不许编造教材页码、文献、数据或平台里没有的功能；资料不足时写得更通用，不要虚构。',
    '9. notes 写 50–150 字给教师看的备课提醒：这次课最容易走偏的地方是什么、哪里需要留时间；如果参考了老师的要求或附件，用一句话说明是怎么用的。',
    '10. 不要夸奖，不要感叹号，不要写「同学们」。',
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
    '模式声明的教学目标（可作为你的目标底稿，可改写、可补充，不要遗漏核心）：',
    '{{objectives}}',
    '',
    '模式声明的阶段编排（教学过程必须按它展开）：',
    '{{stages}}',
    '',
    '老师这次的要求（语音或文字输入，没有就是空；有就优先回应）：',
    '{{intent}}',
    '',
    '老师上传的参考资料（教材 / 上课本 / 讲义节选；没有上传就是「没有上传附加文件」）：',
    '{{materials}}',
  ].join('\n'),
  force_prompt:
    '仅输出 JSON 对象：{"summary":"这份设计怎么安排这次课，40-100字",' +
    '"objectives":[{"statement":"动词开头的可检查目标，20-80字","level":"theory|method|transfer 之一",' +
    '"evidence":"判定依据，15-60字","source":"mode|teacher|agent 之一"}],' +
    '"process":[{"title":"环节名，2-30字","minutes":数字或省略,"teacherAction":"教师做什么，30-120字",' +
    '"studentAction":"学生做什么，30-120字","evidence":"本环节留下的证据，可省略"}],' +
    '"studentTasks":[{"title":"任务名，4-30字","detail":"具体做什么，20-100字","timing":"before|in|after",' +
    '"deliverable":"交付物，10-50字"}],"notes":"给教师的备课提醒，50-150字"}。' +
    'objectives 2–4 条，process 按阶段展开，studentTasks 2–5 条；不要输出任何解释文字。',
  contract_schema: {
    type: 'object',
    required: ['summary', 'objectives', 'process', 'studentTasks'],
    properties: {
      summary: { type: 'string', minLength: 10, maxLength: 240 },
      objectives: {
        type: 'array',
        minItems: 1,
        maxItems: 6,
        items: {
          type: 'object',
          required: ['statement'],
          properties: {
            statement: { type: 'string', minLength: 6, maxLength: 240 },
            level: { type: 'string', enum: ['theory', 'method', 'transfer'] },
            evidence: { type: 'string', maxLength: 240 },
            source: { type: 'string', enum: ['mode', 'teacher', 'agent'] },
          },
        },
      },
      process: {
        type: 'array',
        minItems: 2,
        maxItems: 12,
        items: {
          type: 'object',
          required: ['title', 'teacherAction', 'studentAction'],
          properties: {
            title: { type: 'string', minLength: 2, maxLength: 80 },
            minutes: { type: 'number', minimum: 1, maximum: 600 },
            teacherAction: { type: 'string', minLength: 4, maxLength: 400 },
            studentAction: { type: 'string', minLength: 4, maxLength: 400 },
            evidence: { type: 'string', maxLength: 200 },
          },
        },
      },
      studentTasks: {
        type: 'array',
        minItems: 1,
        maxItems: 8,
        items: {
          type: 'object',
          required: ['title', 'timing'],
          properties: {
            title: { type: 'string', minLength: 2, maxLength: 100 },
            detail: { type: 'string', maxLength: 300 },
            timing: { type: 'string', enum: ['before', 'in', 'after'] },
            deliverable: { type: 'string', maxLength: 160 },
          },
        },
      },
      notes: { type: 'string', maxLength: 800 },
    },
  } satisfies JsonSchema,
  params: { temperature: 0.4, maxTokens: 3000 },
}
