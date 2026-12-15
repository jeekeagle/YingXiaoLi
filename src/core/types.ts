// ---------------------------------------------------------------------------
// 核心类型定义（服务端 / 客户端同构）
// ---------------------------------------------------------------------------

// ===========================================================================
// 智能体
// ===========================================================================

export type AgentKind = 'platform' | 'teaching' | 'role' | 'crowd' | 'generator'

export interface AgentParams {
  temperature?: number
  maxTokens?: number
  /** 是否启用思考模式；false = 透传 enable_thinking=false（结构化快任务降延迟） */
  thinking?: boolean
  /** 走哪个模型能力，默认 llm */
  capability?: ModelCapabilityKey
}

/** 智能体的生效配置（三段提示词 + 参数 + 契约） */
export interface ResolvedAgent {
  key: string
  name: string
  kind: AgentKind
  version: number
  systemPrompt: string
  userPrompt: string
  forcePrompt: string
  contractSchema: JsonSchema | null
  contractVersion: number
  params: AgentParams
  /** 提示词来源：db 数据库配置 / builtin 内置兜底 */
  source: 'db' | 'builtin'
}

// ===========================================================================
// 契约校验
// ===========================================================================

/** 轻量 JSON Schema（只支持平台实际用到的关键字，避免引入完整校验库） */
export interface JsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'boolean'
  required?: string[]
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
  enum?: (string | number)[]
  /** number 的取值范围 */
  minimum?: number
  maximum?: number
  /** string 长度约束 */
  minLength?: number
  maxLength?: number
  /** array 长度约束 */
  minItems?: number
  maxItems?: number
}


// ===========================================================================
// 模型能力
// ===========================================================================

export type ModelCapabilityKey = 'llm' | 'tts' | 'asr' | 'image' | 'video'
export type FallbackKind = 'platform_sdk' | 'mock' | 'none'

export interface ModelEndpoint {
  name: string
  baseUrl: string
  model: string
  apiKey: string
  enabled: boolean
  /** 数字越小越先尝试 */
  priority: number
  /** 能力特定参数（如 TTS 的音色、ASR 的语言） */
  extra?: Record<string, unknown>
}

export interface ModelCapabilityConfig {
  capability: ModelCapabilityKey
  endpoints: ModelEndpoint[]
  fallback: FallbackKind
  params?: { temperature?: number; maxTokens?: number; concurrency?: number }
}

// ===========================================================================
// 知识库
// ===========================================================================

export interface TheoryFrameworkStep { step: number; name: string; guide: string }
export interface TheoryConcept { name: string; definition: string }

export interface Theory {
  id?: string
  name: string
  domain: string
  core_question?: string
  framework?: TheoryFrameworkStep[]
  key_concepts?: TheoryConcept[]
  pitfalls?: string[]
  applicable?: string[]
}

export interface CaseDecisionPoint {
  question: string
  options?: string[]
  tension?: string
}


// ===========================================================================
// 介质
// ===========================================================================

export type MediumContainer = 'html' | 'json' | 'audio'

export interface MediumParamDef {
  key: string
  label: string
  kind: 'number' | 'select' | 'style_select' | 'textarea'
  options?: string[]
  default: number | string
  min?: number
  max?: number
  hint?: string
  placeholder?: string
}

export interface MediumHtmlContract {
  intent: string
  requirements: string[]
}

export interface MediumVersionDef {
  version: string
  label: string
  desc?: string
  generatorAgentKey?: string
  params?: MediumParamDef[]
  pipeline?: 'skill'
}


// ===========================================================================
// 角色与人群
// ===========================================================================

export type RoleKind = 'stakeholder' | 'crowd' | 'theory' | 'pedagogy'

export interface RolePersona {
  stance?: string
  traits?: string[]
  speakingStyle?: string
}

export interface RoleTrigger {
  when: 'always' | 'on_event' | 'on_decision' | 'on_state'
  condition?: string
}

export interface Role {
  key: string
  name: string
  kind: RoleKind
  agentKey: string
  persona?: RolePersona
  visibleState?: string[]
  strategyVector?: Record<string, number>
  trigger?: RoleTrigger
  theoryName?: string
}

/** 人群成员画像：数值参数驱动确定性结算，标签驱动话语生成 */
export interface CrowdMember {
  id: string
  label: string
  /** 0-1 画像维度 */
  priceSensitivity: number
  brandLoyalty: number
  channelPref: number
  conformity: number
  income: number
  /** 给 LLM 看的性格描述 */
  traits?: string
  /** 所属分层（抽样用） */
  stratum?: string
  /**
   * 分类维度取值：维度 key → 取值 key。
   * 连续量（价格敏感度等）负责结算，分类量负责「这个人是谁」——
   * 前者进入定价函数，后者进入提示词与偏离校验，两者不混用。
   */
  dimensions?: Record<string, string>
}

export interface CrowdSampling {
  /** 每轮真正调用 LLM 的人数 K（其余走确定性函数） */
  speakPerRound: number
  strategy: 'stratified' | 'random' | 'outlier'
}

export interface Crowd {
  key: string
  name: string
  description?: string
  size: number
  members: CrowdMember[]
  sampling: CrowdSampling
  /** 聚合规则说明（实际计算在引擎中） */
  aggregation?: Record<string, string>
  agentKey?: string
}

// ===========================================================================
// 模式
// ===========================================================================

export type StagePresentation = 'chat' | 'panel' | 'compare' | 'checklist' | 'workbench'
export type StageTransition = 'auto' | 'student' | 'teacher'

export interface Stage {
  key: string
  title: string
  /** 本阶段启用的智能体 key */
  agents: string[]
  /** 本阶段调度的介质 key */
  media?: string[]
  /** 本阶段启用的角色 key */
  roles?: string[]
  /** 本阶段启用的人群 key */
  crowds?: string[]
  presentation?: StagePresentation
  transition?: StageTransition
  guidance?: string
  enabled?: boolean
}

export interface WorldVariable {
  key: string
  label: string
  unit?: string
  init: number
  min?: number
  max?: number
}

export interface WorldConfig {
  engine: string
  variables: WorldVariable[]
  rounds?: number
}

// ===========================================================================
// 学习目标
// ===========================================================================

/**
 * 目标层级。
 *
 *   theory    说清一条理论：这个现象叫什么、为什么会这样
 *   method    会做一个思考动作：先假设再决策、先反事实再改变量这一类
 *   transfer  能换场景判断：换一批人、换一套成本，原来的结论还成不成立
 *
 * 之所以要分层：theory 是最容易在课堂上被拿到的，method 才是贯穿性的、
 * 学生离开这门课还在用的东西，transfer 是它能不能迁移的检验。
 * 三层的判定难度递增，课程总结必须分别说清，不许笼统地说「都掌握了」。
 */
export type ObjectiveLevel = 'theory' | 'method' | 'transfer'

/**
 * 一条学习目标。
 *
 * 为什么它是模式的一等字段：过去「这堂课要教什么」只写在教师的备课文档里，
 * 学生在界面上看不到、系统也不校验——于是虚拟实验很容易退化成
 * 「调参数把利润调高」，而不是「用一条理论解释自己刚才做了什么」。
 *
 * 目标声明进模式之后，同一个数组在三处被用上：
 *   实验过程中 —— 每一幕告诉学生「这一幕在追哪几条」，思考有了方向；
 *   课程总结   —— 智能体逐条判定达成情况，判定必须指向可核对的事实；
 *   教师视角   —— 这节课的目标有没有被这堂课真的练到，一眼可见。
 */
export interface LearningObjective {
  key: string
  /** 学完这一课，学生应该能做出的事：动词开头、可被检查，不写「理解xx」这类无法验证的说法 */
  statement: string
  level: ObjectiveLevel
  /** 判定依据：只能指向平台已记录的事实（决策序列 / 结算 / 教练问答 / 理论涌现） */
  evidence: string
  /** 在哪几幕练到：阶段 key。课程总结要据此说出「这条目标在哪里练过」 */
  stages: string[]
}

export interface Mode {
  key: string
  name: string
  description?: string
  pedagogy?: string
  /**
   * 这一课的学习目标。空 = 这节课没声明目标，界面不显示目标栏、
   * 课程总结退化为「这一课要教什么」的结构版（不编达成情况）。
   */
  objectives?: LearningObjective[]
  stages: Stage[]
  /** 带状态的模式（虚拟教学实验）专用；空 = 纯对话型模式 */
  world?: WorldConfig
  /**
   * 模式自带的市场刻度。
   *
   * 为什么需要它：刻度决定这堂课有没有张力。同一套资产，基准价 100、成本 45
   * 与成本 82 是两门完全不同的课——前者「不涨价最赚钱」，后者「不涨价就亏」。
   * 过去刻度只来自开局表单（学生手填），于是教师排好一节课之后，
   * 课好不好完全取决于学生填了什么：填错了，这堂课就是空的。
   *
   * 有了它，刻度跟着模式走：教师排课时就定好这堂课在什么张力上，
   * 学生的表单只作为覆盖（教师演示时可以改参数）。字段与 SessionScenario 同名，
   * 合并规则见 createSession。
   */
  scenario?: {
    basePrice?: number
    baseDemand?: number
    unitCost?: number
    budget?: number
    competitorStrength?: number
    rivalPrice?: number
    industry?: string
    product?: string
  }
  eventStrategy?: {
    enabled: boolean
    intensity?: 'mild' | 'intense'
    triggers?: string[]
  }
}

// ===========================================================================
// 教学设计（一次课的完整教学文档）
// ===========================================================================

/** 设计项来自哪里：模式模板 / 教师手写 / 智能体起草 */
export type DesignSource = 'mode' | 'teacher' | 'agent'

export interface DesignObjective {
  id: string
  /** 学完这一课学生能做出的事：动词开头、可检查 */
  statement: string
  /** 对应 LearningObjective.level；教师手写的可留空 */
  level?: ObjectiveLevel | null
  /** 判定依据：拿什么事实说明这条目标达成了 */
  evidence?: string | null
  source: DesignSource
}

export interface DesignProcessStep {
  id: string
  /** 环节名，如「情境导入」「实验决策」「复盘」 */
  title: string
  /** 预计用时（分钟）；不填为 null */
  minutes?: number | null
  /** 教师在这一环节做什么、说什么 */
  teacherAction: string
  /** 学生在这一环节做什么 */
  studentAction: string
  /** 这一环节结束时留下什么可见证据（产出 / 回答 / 决策记录） */
  evidence?: string | null
}

export type StudentTaskTiming = 'before' | 'in' | 'after'

export interface DesignStudentTask {
  id: string
  title: string
  /** 具体要做的事，写清步骤或判断点 */
  detail?: string | null
  /** 什么时候做：课前 / 课中 / 课后 */
  timing: StudentTaskTiming
  /** 交付物：交什么、交到哪里 */
  deliverable?: string | null
}

/**
 * 一次课的教学设计文档（topics.design）。
 *
 * 三段是教师在备课会上真正要回答的问题：这节课要达到什么（目标）、
 * 怎么一步步带到那里（过程）、学生要动手做什么（任务）。教师思考一栏
 * 留给「为什么这么设计、上一次课踩过什么坑」，不进入学生可见的任何页面。
 */
export interface LessonDesign {
  objectives: DesignObjective[]
  process: DesignProcessStep[]
  studentTasks: DesignStudentTask[]
  /** 教师备课思考（不发给学生） */
  notes?: string | null
  /** 最近一次由谁起草：记录来源便于教师分辨「哪些是模型写的」 */
  generatedBy?: {
    agentKey: string
    version: number
    source: 'agent' | 'rule'
    at: string
  } | null
  updatedAt: string
  updatedBy?: string | null
}

/** 教学设计附件：教师上传的教材 / 上课本 / 讲义等资料，提取正文后随课次保存 */
export type DesignAttachmentKind = 'pdf' | 'docx' | 'txt' | 'image' | 'other'

export interface DesignAttachment {
  id: string
  /** 原始文件名 */
  name: string
  kind: DesignAttachmentKind
  /** 原始文件大小（字节） */
  bytes: number
  /** 提取到的正文字数 */
  chars: number
  /** 提取出来的正文（过长时截断）；图片等读不出文字的为空串 */
  text: string
  /** 读不出文字或截断时的说明，直接展示给教师 */
  note?: string | null
  addedAt: string
}

/** 教学设计的外部输入（topics.design_inputs）：目前只有附件列表 */
export interface DesignInputs {
  attachments: DesignAttachment[]
}

// ===========================================================================
// 会话与世界状态
// ===========================================================================

export interface WorldState {
  round: number
  variables: Record<string, number>
  /** 每轮结算历史 [{ round, decision, variables, delta }] */
  history: RoundRecord[]
}

export interface RoundRecord {
  round: number
  decision: Record<string, number | string>
  before: Record<string, number>
  after: Record<string, number>
  /** 各变量变化量 */
  delta: Record<string, number>
  /** 本轮触发的事件 */
  event?: MarketEvent
}

export type MarketEventKind =
  | 'competitor'   // 竞品动作
  | 'consumer'     // 消费者变化
  | 'resource'     // 资源约束
  | 'regulation'   // 外部规则
  | 'opportunity'  // 机会窗口

export interface MarketEvent {
  kind: MarketEventKind
  title: string
  detail: string
  /** 因果来源：为什么这件事会发生（事件涌现的关键） */
  cause?: string
  /** 影响的变量与方向 */
  impacts?: { variable: string; direction: 'up' | 'down'; magnitude?: number }[]
}

/**
 * 落库的消息种类。
 *
 * 前六种是最初设计的；后四种是后来加的能力，运行时一直在写，
 * 类型里却没跟上——界面上全靠 `message.kind === 'xxx'` 的字符串比较，
 * 少写一种就静默落进「其他」分支，看起来像没生成。
 *
 *   attribution  营销方案模式的流失归因（没买的人去了哪里）
 *   validity     人群代表性校验
 *   case_review  方案评审课的评审结果
 *   coach        教练对学生的判断的回应（payload 里有学生的原文）
 *   summary      课程总结里学生自己写下的「一句话带走」与迁移判断
 */

// ===========================================================================
// 通用
// ===========================================================================

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** 调用元信息（不含正文，用于落库与排查） */
export type CallMeta = Omit<InvokeResult, 'content'>

export interface InvokeResult {
  content: string
  /** 实际命中的端点 */
  endpointName: string
  /** 端点尝试次数（>1 说明发生了 failover） */
  endpointAttempts: number
  durationMs: number
}
