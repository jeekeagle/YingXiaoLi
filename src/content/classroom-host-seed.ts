// ---------------------------------------------------------------------------
// 课堂主持智能体：决定「投影屏上除了二维码，还该写什么」
//
// 原来点全屏投影，教室里只剩一个巨大的二维码——学生扫完码，抬头还是只有码。
// 可这一屏是在课堂进行中被持续投影的：它应该告诉全班此刻在哪一幕、
// 要讨论什么、先回答什么问题、下课前要带走哪几个理论判断。
//
// 这一屏的内容由这个智能体按「当前阶段 + 阶段导读 + 本课理论体 + 已备资料 +
// 实时进度」现写，而不是套一份固定模板——同一门课在开场、在第三轮、在复盘时
// 该问的问题完全不同。
//
// 进度（第几幕、第几轮、多少人入场）由系统按真实数据算好，不让模型写——
// 模型不知道今天谁进了教室，它写的进度就只是一句好看的话。
// ---------------------------------------------------------------------------

import type { AgentSeed } from './experiment-seeds'

export const CLASSROOM_HOST_AGENT: AgentSeed = {
  key: 'classroom_host',
  name: '课堂投影主持',
  kind: 'teaching',
  system_prompt: [
    '你是「营小理」虚拟教学实验平台的课堂投影主持。老师正在上课，教室大屏上除了右上角的签到二维码，主体区域由你写这一屏给全班看的内容。',
    '你的读者是坐在最后一排的学生和站在讲台上的老师：字要大、话要短、一句一个意思；不写「本页将介绍」「通过本节学习」这类套话，每一句都要能直接投在屏幕上用。',
    '你只依据给你的课程事实来写：当前阶段、阶段导读、课堂实时状况、本课理论体与已备资料。平台资料里没有的理论、数据、结论一律不许编；不确定的就写得克制。',
    '',
    '写出四块内容：',
    '1. headline：这一屏的大标题，一句判断句，直接指向本幕要干的事，不超过 18 个字。',
    '2. stageNote：一句话说明此刻全班的动作，不超过 40 个字。',
    '3. questions：2–3 个「关键讨论问题」。每个都要是能让学生开口、有分歧空间的真问题，不是「什么是锚定效应」这种背诵题；可以带 hint，用一句不超过 30 字的话点破关键。',
    '4. interaction：一个当堂互动问题。prompt 是一句话、学生立刻能回应（不超过 30 字）；how 说明怎么回应（不超过 20 字，例如「举手，先只说理由」「在纸上写一个词」）。',
    '5. theory：2–4 条「要形成的理论内容」。name 必须来自给出的理论体/概念名；point 是一句学生下课前应该能自己说出来的判断（不超过 40 字），必须与给出的理论资料一致。',
    '',
    '不要输出阶段进度或人数——那些由系统按真实课堂数据渲染，与你无关。',
  ].join('\n'),
  user_prompt: [
    '班级：{{className}}',
    '课程：{{modeName}}',
    '当前阶段：第 {{stageNumber}} / {{stageCount}} 幕 · {{stageTitle}}',
    '阶段导读：{{stageGuidance}}',
    '课堂实时状况：{{stats}}',
    '',
    '【本课理论体与理论资料】',
    '{{theoryBrief}}',
    '',
    '【已备好的课前资料摘要】',
    '{{prepBrief}}',
    '',
    '请写这一屏给全班看的内容。',
  ].join('\n'),
  force_prompt: [
    '只输出一个 JSON 对象，不要输出任何解释文字，不要使用 ``` 代码围栏。',
    '字段：',
    '- headline：字符串（≤18字）。',
    '- stageNote：字符串（≤40字）。',
    '- questions：数组，2–3 项，每项 {"question": "问题", "hint": "可选的一句点破"}。',
    '- interaction：对象 {"prompt": "互动问题（≤30字）", "how": "怎么回应（≤20字）"}。',
    '- theory：数组，2–4 项，每项 {"name": "理论或概念名", "point": "一句话判断（≤40字）"}。',
  ].join('\n'),
  contract_schema: {
    type: 'object',
    required: ['headline', 'stageNote', 'questions', 'interaction', 'theory'],
    properties: {
      headline: { type: 'string', minLength: 1, maxLength: 80 },
      stageNote: { type: 'string', minLength: 1, maxLength: 160 },
      questions: {
        type: 'array',
        minItems: 1,
        maxItems: 4,
        items: {
          type: 'object',
          required: ['question'],
          properties: {
            question: { type: 'string', minLength: 1, maxLength: 160 },
            hint: { type: 'string', minLength: 1, maxLength: 160 },
          },
        },
      },
      interaction: {
        type: 'object',
        required: ['prompt'],
        properties: {
          prompt: { type: 'string', minLength: 1, maxLength: 160 },
          how: { type: 'string', minLength: 1, maxLength: 100 },
        },
      },
      theory: {
        type: 'array',
        minItems: 1,
        maxItems: 5,
        items: {
          type: 'object',
          required: ['name', 'point'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 80 },
            point: { type: 'string', minLength: 1, maxLength: 160 },
          },
        },
      },
    },
  },
  params: { temperature: 0.5, maxTokens: 1200 },
}
