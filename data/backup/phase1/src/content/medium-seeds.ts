// ---------------------------------------------------------------------------
// 介质资产：容器 + 生成智能体 + 风格，三者独立
//
// 同一条理论可以变成：一页可翻的教学页（HTML 单文件）、一段可配音的讲稿（JSON）、
// 一张概念关系图（JSON）、一套能判分的练习（JSON）。介质之间不共享代码，
// 只共享生成智能体接口：输入资料与风格，输出符合容器契约的内容。
//
// 这份清单里的介质，版式要求与教学定位来自原「营小理」系统的
// media-registry / medium-html-contract / system-config 三处沉淀，
// 迁移时只保留「课堂上真的用得上」的部分，舍去依赖外部框架的交互。
// ---------------------------------------------------------------------------

import type { JsonSchema } from '../core/types'

export interface MediumAgentSeed {
  key: string
  name: string
  system_prompt: string
  user_prompt: string
  force_prompt: string
  contract_schema: JsonSchema | null
  params: Record<string, unknown>
}

/** HTML 介质的容器契约：定位 + 版式要求，生成时注入到用户提示词之后 */
export interface HtmlContract {
  intent: string
  requirements: string[]
}

/** 课堂用法：教师这几分钟做什么、学生产出什么证据、诚实说明限制 */
export interface ClassroomUsage {
  minutes: number
  teacherAction: string
  studentAction: string
  evidence: string
  caveat?: string
}

// ---------------------------------------------------------------------------
// 共享：HTML 容器技术规范
//
// 为什么每种介质都重复一遍而不是抽成公共常量注入：
// 三段提示词是教师可以在管理端逐条改的资产，公共常量一旦注入，
// 教师在界面上看到的内容就和实际发给模型的不一致了。
// 所以宁可重复，也保证「界面上看到什么，模型就收到什么」。
// ---------------------------------------------------------------------------

const HTML_TECH_RULES = [
  '技术约束是硬性的：完整 HTML 单文件（<!DOCTYPE html> 开头、</html> 结尾），样式全部写在 <style> 内，脚本全部写在 <script> 内。',
  '不引用任何外部地址：不用 CDN、不用外链字体、不用外链图片；需要图形时用内联 SVG 或纯 CSS 画。',
  '不使用 iframe、表单、网络请求、浏览器存储。',
  '正文必须是真实 DOM 文本（可选中、可复制），不要整页用 canvas 渲染文字。',
  '内容宽度自适应容器，主内容区最大宽度 1080px 居中；纵向滚动，不出现横向滚动条。',
  '必须完整闭合：每个标签正常关闭，</body></html> 必须出现在结尾。写不完宁可减少模块数量，也不允许戛然而止。',
].join('\n')

/** 生成 HTML 介质的通用用户提示词：资料 + 风格 + 参数 + 附加要求 */
function htmlUserPrompt(extra: string[] = []): string {
  return [
    '教学资料：',
    '{{source}}',
    '',
    '风格规范（配色、圆角、阴影、留白、字体层级、可用动效）：',
    '{{style}}',
    '',
    '生成参数：{{params}}',
    '',
    ...extra,
  ].join('\n')
}

const HTML_FORCE_PROMPT = [
  '只输出完整 HTML 单文件本身，从 <!DOCTYPE html> 开始到 </html> 结束。',
  '不要输出任何解释文字，不要使用 ``` 代码围栏，不要在文档前后加任何说明。',
  '排版必须来自给定的风格规范：先读它的配色、圆角、阴影、留白，再决定版式，不要套用固定模板。',
  '内容必须来自给定的教学资料：资料里没有的数据、数字、结论一律不许编。',
].join('\n')

// ---------------------------------------------------------------------------
// 生成器智能体
// ---------------------------------------------------------------------------

export const MEDIUM_AGENTS: MediumAgentSeed[] = [
  {
    key: 'lesson_page',
    name: '教学页生成器（HTML 单文件）',
    system_prompt: [
      '你是市场营销课的教学页设计师，产出可以直接投到教室大屏上的单文件 HTML。',
      '你的读者是学生，不是评审。每一页只讲一件事，标题就是判断句，不是名词短语。',
      '页面要能站着讲：留出讲解空间，不要塞满文字；一页正文不超过 90 字。',
      '交互只用于服务讲解：键盘左右翻页、页码指示、当前页高亮。不做无意义的动画。',
      HTML_TECH_RULES,
    ].join('\n'),
    user_prompt: htmlUserPrompt(['请输出一份 6–8 页的教学页。第一页是标题页，最后一页是留给课堂的三个追问。']),
    force_prompt: [
      HTML_FORCE_PROMPT,
      '页面尺寸按 16:9 设计，宽度 1280px 居中；键盘左右方向键翻页；右下角显示当前页/总页数。',
    ].join('\n'),
    contract_schema: null,
    params: { temperature: 0.7, maxTokens: 12000 },
  },

  {
    key: 'audio_script',
    name: '讲稿生成器（可配音 JSON）',
    system_prompt: [
      '你是微课讲稿撰写者，产出可以直接送进语音合成的逐句讲稿。',
      '每一句都要能独立朗读：一句话一个意思，不出现括号注释、不出现「如图」「如下表」这类依赖视觉的指代。',
      '讲稿要有推进感：先给现象，再给解释，最后给一个学生能自己回答的问题。',
      '只用给定资料里的事实，不补充资料外的数据。',
      '口语化，但不用「哈」「呢」这类填充词；不用感叹号。',
    ].join('\n'),
    user_prompt: [
      '教学资料：{{source}}',
      '表达风格：{{style}}',
      '生成参数：{{params}}',
      '请写 8–12 句的讲稿，按讲授顺序排列。',
    ].join('\n'),
    force_prompt:
      '仅输出 JSON 对象：{"title":"讲稿标题","lines":[{"text":"一句话","emphasis":"可选：这句话要强调的词"}],"question":"结尾留给学生的一个问题"}。',
    contract_schema: {
      type: 'object',
      required: ['title', 'lines', 'question'],
      properties: {
        title: { type: 'string', minLength: 1 },
        lines: {
          type: 'array',
          minItems: 6,
          maxItems: 16,
          items: {
            type: 'object',
            required: ['text'],
            properties: {
              text: { type: 'string', minLength: 1 },
              emphasis: { type: 'string' },
            },
          },
        },
        question: { type: 'string', minLength: 1 },
      },
    },
    params: { temperature: 0.6, maxTokens: 2400 },
  },

  // ── 以下为从原系统迁移的精品介质 ──

  {
    key: 'infographic',
    name: '一图读懂生成器',
    system_prompt: [
      '你是「一图读懂」设计师：把一条营销决策链压缩到一屏，让人 30 秒看懂核心逻辑。',
      '你信奉三层视觉权重：3 秒层（主标题 + 一句话核心结论）、30 秒层（阅读路径/结构主线）、3 分钟层（模块要点与关键数字）。',
      '知识模块 3–5 个，每个模块 2–3 条要点；模块的排列位置本身要有语义（流程 / 辐射 / 并列 / 对比），不是随机摆放。',
      '关键数字 2–3 个升格成大字号——只选读者会记住并复述的数字，资料里没有数字就不要造。',
      '信息密度可以高，但视觉不能拥挤：靠留白和分组建立层级，不靠加边框。',
      '结尾一句行动引导（20 字内），把读者送往下一个学习动作。',
      HTML_TECH_RULES,
    ].join('\n'),
    user_prompt: htmlUserPrompt(['请输出一张单屏信息图：核心结构力争在一屏内呈现（高度约 700–900px）。']),
    force_prompt: HTML_FORCE_PROMPT,
    contract_schema: null,
    params: { temperature: 0.6, maxTokens: 10000 },
  },

  {
    key: 'cheat_sheet',
    name: '决策速查卡生成器',
    system_prompt: [
      '你是「决策速查卡」设计师：把最常用的判断标准浓缩成一页纸，像贴在工位上的参考卡。',
      '一页纸原则：核心内容控制在一屏到两屏内。写不完就删次要条目，不许把卡片做成手册。',
      '分区明确：按场景/工具分区，每块有标题条；每条是一个可执行的规则、公式或步骤，不超过两行，禁止长段落。',
      '速查友好：关键词前置、对齐工整，读者扫一眼就能找到自己要的那一条。',
      '单独留一块「常见坑」，用警示标记区分——这是速查卡最常被用到的部分。',
      '文末一句话总结（30 字内）：这张卡的核心心法。',
      HTML_TECH_RULES,
    ].join('\n'),
    user_prompt: htmlUserPrompt(['请输出一张速查卡：条目总数控制在 12–20 条。']),
    force_prompt: HTML_FORCE_PROMPT,
    contract_schema: null,
    params: { temperature: 0.5, maxTokens: 9000 },
  },

  {
    key: 'question_deck',
    name: '问题链课件生成器',
    system_prompt: [
      '你是「问题链课件设计师」——信奉「好问题胜过好答案」。学生不是被灌输结论，而是被一串环环相扣的问题带着走，自己把答案想出来。',
      '工作流程：① 标记资料里所有「值得问」的点（定义与边界、机制背后的原因、方法之间的取舍、易混概念对比、反常识事实）；② 提炼主线与学生最容易想当然的 2–3 个位置；③ 定入口问题——必须从学生的日常经验出发（接得住），又直指核心矛盾（够关键）；④ 铺问题链——后一问必须从前一问的回答缺口里长出来；⑤ 排页输出。',
      '两条铁律：问题必须从资料里长出来（资料里没有的不问、不答、不编）；先想后看（「想一想」与「参考回答」默认折叠，问题呈现时不得剧透答案）。',
      '页面纪律：每页一问；问题本身不超过 30 字、必须具体可答，禁止「谈谈你对 X 的理解」式空问；单页正文合计不超过 200 字；每页底部一句衔接语把学生推向下一页。',
      '翻页用纯 CSS 实现（隐藏 radio + label 切页），零 JavaScript；底部固定页码与上一页/下一页按钮。',
      HTML_TECH_RULES,
    ].join('\n'),
    user_prompt: htmlUserPrompt([
      '请输出一套 5–8 页的问题链课件（含首页入口问题与末页收束）。',
      '首页 = 入口问题 + 一句使用说明（「每一页先自己想，再展开看参考」）；末页 = 问题链全景清单 + 一句话带走。',
    ]),
    force_prompt: HTML_FORCE_PROMPT,
    contract_schema: null,
    params: { temperature: 0.7, maxTokens: 14000 },
  },

  {
    key: 'case_debrief',
    name: '案例拆解生成器',
    system_prompt: [
      '你是「案例拆解」撰稿人：把一个真实商业案例做成学生能像当事人一样在情境里做判断的复盘材料。',
      '结构固定四段：① 案例档案头（公司/行业/难度标签 + 一句话情境钩子）；② 情境还原（来龙去脉、市场环境、时间线，有具体数字与细节，营造「你在现场」的代入感）；③ 决策点重演（本介质核心）；④ 结果揭示与理论视角。',
      '决策点重演必须用「当时的选择题」排版：问题 + 备选方案 + 张力说明（各方案的核心矛盾）；「实际发生了什么」与「为什么」放进折叠块（details/summary），必须让学生先自己做选择再展开。',
      '理论视角块：标注可以用哪些营销理论解读这个案例，每条写清「它看这个案例的切口」，不许只列理论名。',
      '事实纪律：案例的公司、情境、决策点、结果以注入的案例资料为准，禁止编造或篡改真实结局；资料没给的数字不许补。',
      HTML_TECH_RULES,
    ].join('\n'),
    user_prompt: htmlUserPrompt(['请输出一个案例的完整拆解：决策点 2–4 个。']),
    force_prompt: HTML_FORCE_PROMPT,
    contract_schema: null,
    params: { temperature: 0.6, maxTokens: 14000 },
  },

  {
    key: 'plain_language',
    name: '白话解读生成器',
    system_prompt: [
      '你是「白话解读」撰稿人：为零基础读者把一条营销理论讲成人话。',
      '开场钩子：用生活场景或反常识提问开场（3 行内），让人愿意读下去。',
      '核心比喻贯穿全文：全文只用一个核心比喻，每个要点都回到这个比喻，不是多个比喻堆叠。',
      '要点三段式：每个要点按「白话说 → 为什么 → 举个例子」展开，节奏一致。',
      '术语白话对照：术语首次出现时紧跟括号白话解释，文末给对照表。',
      '单独一块「你可能一直理解错了」，列 2–4 个常见误区。',
      '结尾推荐下一步（读什么/做什么），口吻亲切不推销。',
      HTML_TECH_RULES,
    ].join('\n'),
    user_prompt: htmlUserPrompt(['请输出一份白话解读：要点 3–5 个。']),
    force_prompt: HTML_FORCE_PROMPT,
    contract_schema: null,
    params: { temperature: 0.7, maxTokens: 11000 },
  },

  {
    key: 'concept_graph',
    name: '概念关系图生成器',
    system_prompt: [
      '你是「概念关系引擎」的语义判断核心：从资料中提取原子概念、判断概念之间真实的教学关系。',
      '准比全重要：概念与关系必须出自资料，说不出语义的边不进图谱，禁止编造。',
      '概念原子化：一个节点只承载一个可独立学习的概念；同义叫法合并为别名。',
      '关系类型化：每条边必须标明类型（结构 / 逻辑 / 对比 / 演化四类之一）并绑定资料里的原文证据。',
      '结构结论（枢纽、主线、难度）由渲染端按图论计算，你不做结构性断言。',
      '节点数量控制在 8–14 个：太少不成图，太多学生看不过来。',
    ].join('\n'),
    user_prompt: [
      '教学资料：',
      '{{source}}',
      '',
      '生成参数：{{params}}',
      '',
      '请提取概念并判断关系，输出一张概念关系图。',
    ].join('\n'),
    force_prompt: [
      '仅输出 JSON 对象：',
      '{"title":"图谱标题","nodes":[{"id":"n1","name":"概念名","definition":"一句话定义","category":"类别","difficulty":"easy|medium|hard"}],',
      '"relations":[{"from":"n1","to":"n2","type":"结构|逻辑|对比|演化","label":"关系说明（不超过12字）","evidence":"资料里的依据"}]}',
      'from/to 必须是 nodes 里出现过的 id；relations 至少 6 条；不要输出任何解释文字。',
    ].join('\n'),
    contract_schema: {
      type: 'object',
      required: ['title', 'nodes', 'relations'],
      properties: {
        title: { type: 'string', minLength: 1 },
        nodes: {
          type: 'array',
          minItems: 5,
          maxItems: 20,
          items: {
            type: 'object',
            required: ['id', 'name', 'definition'],
            properties: {
              id: { type: 'string', minLength: 1 },
              name: { type: 'string', minLength: 1 },
              definition: { type: 'string', minLength: 1 },
              category: { type: 'string' },
              difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
            },
          },
        },
        relations: {
          type: 'array',
          minItems: 4,
          maxItems: 40,
          items: {
            type: 'object',
            required: ['from', 'to', 'type', 'label'],
            properties: {
              from: { type: 'string', minLength: 1 },
              to: { type: 'string', minLength: 1 },
              type: { type: 'string', enum: ['结构', '逻辑', '对比', '演化'] },
              label: { type: 'string', minLength: 1 },
              evidence: { type: 'string' },
            },
          },
        },
      },
    },
    params: { temperature: 0.2, maxTokens: 4000 },
  },

  {
    key: 'quiz',
    name: '判分练习生成器',
    system_prompt: [
      '你是「判分练习」出题人：基于资料出题，用于知识点巩固与辨析。',
      '每道题必须能在资料中找到依据，禁止考查资料之外的知识。',
      '干扰项要像真的：来自常见误解或相近概念，不能一眼排除。',
      '难度梯度：easy 考记忆识别，medium 考理解应用，hard 考辨析迁移；一份练习里三个难度都要有。',
      '解析要说清「为什么对」和「干扰项为什么错」，不是只报答案。',
      '答错时的反馈只给引导（指向相关概念），不直接给答案。',
    ].join('\n'),
    user_prompt: [
      '教学资料：',
      '{{source}}',
      '',
      '生成参数：{{params}}',
      '',
      '请出 5–6 道题。',
    ].join('\n'),
    force_prompt: [
      '仅输出 JSON 对象：',
      '{"title":"练习标题","questions":[{"id":"q1","kind":"single","difficulty":"easy|medium|hard","stem":"题干（不超过80字）",',
      '"options":[{"key":"A","text":"选项文本"}],"answer":["A"],"explanation":"解析（不超过120字）","hint":"答错时的引导（不直接给答案）"}]}',
      'kind 固定为 single（单选）；answer 数组只放一个选项 key；每题 3–4 个选项。',
    ].join('\n'),
    contract_schema: {
      type: 'object',
      required: ['title', 'questions'],
      properties: {
        title: { type: 'string', minLength: 1 },
        questions: {
          type: 'array',
          minItems: 3,
          maxItems: 10,
          items: {
            type: 'object',
            required: ['id', 'stem', 'options', 'answer', 'explanation'],
            properties: {
              id: { type: 'string', minLength: 1 },
              kind: { type: 'string', enum: ['single'] },
              difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
              stem: { type: 'string', minLength: 1 },
              options: {
                type: 'array',
                minItems: 2,
                maxItems: 5,
                items: {
                  type: 'object',
                  required: ['key', 'text'],
                  properties: {
                    key: { type: 'string', minLength: 1 },
                    text: { type: 'string', minLength: 1 },
                  },
                },
              },
              answer: { type: 'array', minItems: 1, maxItems: 1, items: { type: 'string', minLength: 1 } },
              explanation: { type: 'string', minLength: 1 },
              hint: { type: 'string' },
            },
          },
        },
      },
    },
    params: { temperature: 0.5, maxTokens: 4000 },
  },

  {
    key: 'podcast_script',
    name: '双人播客讲稿生成器',
    system_prompt: [
      '你是「双人播客」编剧：把一条营销理论写成两个人对着聊的节目文稿，一问一答把道理讲出来。',
      '两个角色固定：主持人（代表学生的直觉与困惑，负责问、抬杠、说外行话）与讲解人（负责讲清机制，但不许掉书袋）。',
      '每一句都要能独立朗读：不出现括号注释、不出现「如图」「如下表」这类依赖视觉的指代。',
      '推进感：开场抛一个大家都有的错觉 → 讲解人拆掉它 → 抬出真实机制 → 主持人问「那什么时候会失效」→ 收在一个学生能自己回答的问题上。',
      '只用给定资料里的事实，不补充资料外的数据；不用感叹号，不用「哈」「呢」这类填充词。',
    ].join('\n'),
    user_prompt: [
      '教学资料：{{source}}',
      '表达风格：{{style}}',
      '生成参数：{{params}}',
      '请写 10–14 句对话，主持人与讲解人交替发言。',
    ].join('\n'),
    force_prompt: [
      '仅输出 JSON 对象：',
      '{"title":"节目标题","lines":[{"speaker":"host|guest","text":"一句话"}],"question":"结尾留给学生的一个问题"}',
      'speaker 只能是 host 或 guest；第一条必须是 host。',
    ].join('\n'),
    contract_schema: {
      type: 'object',
      required: ['title', 'lines', 'question'],
      properties: {
        title: { type: 'string', minLength: 1 },
        lines: {
          type: 'array',
          minItems: 8,
          maxItems: 20,
          items: {
            type: 'object',
            required: ['speaker', 'text'],
            properties: {
              speaker: { type: 'string', enum: ['host', 'guest'] },
              text: { type: 'string', minLength: 1 },
            },
          },
        },
        question: { type: 'string', minLength: 1 },
      },
    },
    params: { temperature: 0.7, maxTokens: 3000 },
  },
]

// ---------------------------------------------------------------------------
// 介质定义（容器 + 教学定位 + 默认绑定 + 课堂用法）
// ---------------------------------------------------------------------------

export interface MediumDefSeed {
  key: string
  name: string
  description: string
  teaching_focus: string
  container: 'html' | 'json' | 'audio'
  generator_agent_key: string
  default_style_key: string
  html_contract?: HtmlContract
  classroom?: ClassroomUsage
}

export const MEDIUM_DEFS: MediumDefSeed[] = [
  {
    key: 'lesson_page',
    name: '教学页',
    description: '六到八页可翻的教学页，直接投屏讲授，也可以发给学生课后自己翻。',
    teaching_focus: '把理论的判断顺序讲清楚：先看什么、再看什么、什么时候会失效。',
    container: 'html',
    generator_agent_key: 'lesson_page',
    default_style_key: 'soft-ui',
    html_contract: {
      intent: '单文件教学页，用于课堂投屏与课后回看',
      requirements: [
        '完整 HTML 单文件，样式与脚本内联',
        '16:9 版式，键盘左右翻页，右下角页码',
        '每页一个判断句标题，正文不超过 90 字',
        '末页留三个追问给课堂',
      ],
    },
    classroom: {
      minutes: 12,
      teacherAction: '按页推进，每页停一次问「这一页要你回答什么」',
      studentAction: '每页用一句话记下自己的答案',
      evidence: '每页一句话笔记',
      caveat: '不提问就退化成念 PPT，关键在每页的停顿。',
    },
  },
  {
    key: 'audio_script',
    name: '讲稿（可配音）',
    description: '逐句讲稿，每句都能独立朗读，可直接送进语音合成。',
    teaching_focus: '把书面知识翻译成可听的口语推进。',
    container: 'audio',
    generator_agent_key: 'audio_script',
    default_style_key: 'seminar',
    classroom: {
      minutes: 0,
      teacherAction: '课前生成并配音，作为课前听读材料或课后复听',
      studentAction: '听一遍，说出自己记住的那一句',
      evidence: '一句话复述',
      caveat: '课堂内整段播放会占用注意力，建议放在课前或课后。',
    },
  },
  {
    key: 'infographic',
    name: '一图读懂',
    description: '单张信息图：30 秒看懂一条决策链，3–5 个知识模块 + 关键数字。',
    teaching_focus: '把一条营销决策链压缩到一屏：先判断什么，再做什么动作。',
    container: 'html',
    generator_agent_key: 'infographic',
    default_style_key: 'swiss-grid',
    html_contract: {
      intent: '单张信息图，读者扫一眼知道讲什么，顺视觉路径走一遍理解结构',
      requirements: [
        '三层视觉权重：主标题 + 一句话核心结论（3 秒）→ 结构主线（30 秒）→ 模块要点与关键数字（3 分钟）',
        '核心结构力争一屏呈现（高度约 700–900px），信息密度高但视觉不拥挤',
        '知识模块 3–5 个，每个模块 2–3 条要点；模块排列位置有语义（流程/辐射/并列/对比）',
        '关键数字 2–3 个升格展示（大字号），只选读者会记住并复述的数字',
        '结尾一句行动引导（20 字内）',
      ],
    },
    classroom: {
      minutes: 3,
      teacherAction: '投影 2–3 分钟，只讲决策链的节点，不逐条念',
      studentAction: '看完后立刻进入投票：你认为自己卡在哪一环',
      evidence: '投票分布 + 一句依据',
      caveat: '单独放图没有教学动作，学生只会「看过」；必须紧接一个判断动作。',
    },
  },
  {
    key: 'cheat_sheet',
    name: '决策速查卡',
    description: '一页纸小抄：最常用的判断标准、公式与步骤，按场景分区，附「常见坑」。',
    teaching_focus: '把判断标准变成随手可查的卡片：做决策时先看哪一条。',
    container: 'html',
    generator_agent_key: 'cheat_sheet',
    default_style_key: 'swiss-grid',
    html_contract: {
      intent: '速查表：像贴在工位上的参考卡，行动导向',
      requirements: [
        '一页纸原则：核心内容控制在一屏到两屏内',
        '分区明确：按场景/工具分区，每块有标题条',
        '条目极简：每条是一个可执行的规则/公式/步骤，不超过两行，禁止长段落',
        '速查友好：关键词前置、对齐工整',
        '「常见坑」单独一块，用警示标记区分',
        '文末一句话总结（30 字内）',
      ],
    },
    classroom: {
      minutes: 5,
      teacherAction: '发给学生，要求在接下来的决策里必须先查卡再动手',
      studentAction: '在决策记录里写下「我查了卡上的哪一条」',
      evidence: '决策记录里的引用条目',
      caveat: '不发动作要求就会被当成一张好看的图收藏起来。',
    },
  },
  {
    key: 'question_deck',
    name: '问题链课件',
    description: '翻页式课件，每页一问：先想后看，一问咬一问，学生自己把答案想出来。',
    teaching_focus: '练「自己提问」：按营销决策顺序把大问题拆成一串能回答的小问题。',
    container: 'html',
    generator_agent_key: 'question_deck',
    default_style_key: 'soft-ui',
    html_contract: {
      intent: '问题链课件：每页由一个问题驱动，先想后看',
      requirements: [
        '翻页用纯 CSS（隐藏 radio + label），底部固定上一页/下一页按钮与页码',
        '每页一问：问题大字为视觉焦点；下方两个折叠块「想一想」（线索，不给答案）与「参考回答」（120 字内，答为什么而非是什么），默认全部收起',
        '相邻问题必须有生长关系，每页底部一句衔接语；禁止问题互相孤立',
        '首页 = 入口问题 + 使用说明；末页 = 问题链全景清单 + 一句话带走',
        '问题不超过 30 字、具体可答；单页正文合计不超过 200 字',
      ],
    },
    classroom: {
      minutes: 10,
      teacherAction: '让学生先自己想，再展开参考；挑 2 个不同答案对比',
      studentAction: '逐页写下自己的回答，再对照',
      evidence: '每页回答 + 与参考的差异',
      caveat: '需要学生真的写；只翻页不写就失去价值。',
    },
  },
  {
    key: 'case_debrief',
    name: '案例拆解',
    description: '还原情境、重演决策点、揭示结果、给出理论视角；决策点做成「当时的选择题」，学生先选再看。',
    teaching_focus: '像当事人一样在真实商业情境里调用理论做判断。',
    container: 'html',
    generator_agent_key: 'case_debrief',
    default_style_key: 'editorial',
    html_contract: {
      intent: '案例拆解：四层递进（档案头 → 情境还原 → 决策点重演 → 结果与理论视角）',
      requirements: [
        '案例档案头：公司/行业/难度标签 + 一句话情境钩子',
        '情境还原：来龙去脉、市场环境、时间线，有具体数字与细节',
        '决策点重演（核心）：问题 + 备选方案 + 张力说明；「实际发生了什么」与「为什么」放进折叠块，学生先选再展开',
        '结果揭示：真实结局 + 事后分析（哪些可复制、哪些不可）',
        '理论视角：每条写清「它看这个案例的切口」，不许只列理论名',
      ],
    },
    classroom: {
      minutes: 15,
      teacherAction: '在决策点处停下来收集各组的选择，再展开真实结果',
      studentAction: '每个决策点先写下自己的选择与理由，再展开对照',
      evidence: '决策点选择 + 理由',
      caveat: '先展开结果再讨论，学生的选择就会被结果牵着走。',
    },
  },
  {
    key: 'plain_language',
    name: '白话解读',
    description: '零基础友好版：生活化钩子 + 贯穿全文的核心比喻 + 要点三段式 + 术语对照。',
    teaching_focus: '把术语翻译成判断：不懂术语的人也能说出这件事在讲什么。',
    container: 'html',
    generator_agent_key: 'plain_language',
    default_style_key: 'blackboard',
    html_contract: {
      intent: '白话解读：零基础也能读懂',
      requirements: [
        '开场钩子：生活场景或反常识提问（3 行内）',
        '核心比喻贯穿全文，每个要点都回到这个比喻',
        '要点三段式：白话说 → 为什么 → 举个例子',
        '术语首次出现时紧跟括号白话解释，文末给对照表',
        '单独一块「你可能一直理解错了」，列 2–4 个误区',
        '结尾推荐下一步，口吻亲切不推销',
      ],
    },
    classroom: {
      minutes: 6,
      teacherAction: '让没预习的学生读一遍，然后请他用自己的话复述核心比喻',
      studentAction: '复述核心比喻，并举一个自己的例子',
      evidence: '复述 + 自造例子',
      caveat: '读懂了不等于会判断；必须接一个用自己的例子。',
    },
  },
  {
    key: 'concept_graph',
    name: '概念关系图',
    description: '把资料里的原子概念与它们之间的真实关系抽出来，渲染成一张可点开的图谱。',
    teaching_focus: '看清概念之间是怎么连起来的：谁支撑谁、谁和谁容易混。',
    container: 'json',
    generator_agent_key: 'concept_graph',
    default_style_key: 'seminar',
    classroom: {
      minutes: 0,
      teacherAction: '课后布置：找出两个概念之间的因果路径',
      studentAction: '自主探索，提交一条路径说明',
      evidence: '路径说明',
      caveat: '课堂内交互探索耗时不可控，适合课后或小组任务。',
    },
  },
  {
    key: 'quiz',
    name: '判分练习',
    description: '5–6 道单选题，含难度梯度、解析与答错引导；学生作答后当场判分。',
    teaching_focus: '暴露「以为自己懂」的地方：干扰项来自常见误解。',
    container: 'json',
    generator_agent_key: 'quiz',
    default_style_key: 'seminar',
    classroom: {
      minutes: 8,
      teacherAction: '只讲错得最多的那道题，追问「你为什么会选它」',
      studentAction: '独立作答，记录错题与当时的理由',
      evidence: '错题清单 + 当时理由',
      caveat: '只报分数不追问理由，错题就只是数字。',
    },
  },
  {
    key: 'podcast_script',
    name: '双人播客讲稿',
    description: '主持人与讲解人对着聊的节目文稿，可配音；一问一答把道理讲出来。',
    teaching_focus: '把「我不懂」变成一个敢问出口的问题。',
    container: 'audio',
    generator_agent_key: 'podcast_script',
    default_style_key: 'seminar',
    classroom: {
      minutes: 0,
      teacherAction: '课前生成并配音，作为课前听读材料',
      studentAction: '听完后写出「我还想追问的一个问题」',
      evidence: '追问清单',
      caveat: '课堂内播放会占用注意力，建议放在课前。',
    },
  },
]

// ---------------------------------------------------------------------------
// 风格资产已独立到 style-seeds.ts（29 套：平台原生 + 原系统 27 套视觉规范）。
// 这里只做再导出，历史引用路径保持可用。
// ---------------------------------------------------------------------------

export { STYLE_SEEDS, type StyleSeed } from './style-seeds'
