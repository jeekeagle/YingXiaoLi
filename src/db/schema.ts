// ---------------------------------------------------------------------------
// 营小理 · 数据模型
//
// 设计原则：一切皆资产，资产皆可配置、版本化、可派生。
// 四类核心资产：智能体（Agent）· 介质（Medium）· 角色与人群（Role/Crowd）
//              · 模型能力（ModelCapability）
// 一类编排：模式（Mode）= 用前三类资产装配出的教学方法。
// ---------------------------------------------------------------------------

import {
  pgTable, varchar, text, integer, boolean, timestamp, jsonb, index, uniqueIndex,
} from 'drizzle-orm/pg-core'

const id = () => varchar('id', { length: 36 }).primaryKey()
const now = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull()

// ===========================================================================
// 租户（多校 SaaS）
// ===========================================================================
//
// 为什么用「平台租户占位 ID」而不是可空 tenant_id：
//   PostgreSQL 的唯一索引把 NULL 视为互不相等，tenant_id 若可空，
//   (tenant_id, key) 唯一约束对「平台内置资产」形同虚设——内置资产可以被重复灌入，
//   而且每次查询都要额外处理 IS NULL 分支。
//   改成非空 + 固定占位值后，唯一约束真的生效，查询也只需要一个作用域条件。
//
// 语义：
//   tenant_id = PLATFORM_TENANT_ID  → 平台内置资产（所有学校可见，本校不可改）
//   tenant_id = 某学校 id           → 该校自有资产（仅本校可见）
// ===========================================================================

export const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000'

const tenantId = () => varchar('tenant_id', { length: 36 }).notNull().default(PLATFORM_TENANT_ID)

// ===========================================================================
// 一、智能体（Agent）— 三段提示词物理分离
// ===========================================================================
//
//   system_prompt  人格、职责、方法论      —— 改它 = 改变这个智能体是谁
//   user_prompt    上下文模板（含 {{变量}}）—— 改它 = 改变它看到什么输入
//   force_prompt   输出格式契约            —— 改它 = 改变返回数据的协议
//
// 分离理由：格式契约是平台级协议（前端渲染依赖它），必须与教师自定义的人格解耦。
// ===========================================================================

export const agents = pgTable(
  'agents',
  {
    id: id(),
    tenant_id: tenantId(),
    /** 稳定标识（同 key 多版本共存） */
    key: varchar('key', { length: 128 }).notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    /**
     * 类别：
     *   platform  平台内核智能体（契约改造、质量校验等）
     *   teaching  教学智能体（教练、评审、导演）
     *   role      角色智能体（客户、渠道商、竞品）
     *   crowd     人群成员智能体
     *   generator 介质生成器智能体
     */
    kind: varchar('kind', { length: 32 }).notNull().default('teaching'),
    description: text('description'),

    // —— 三段提示词 ——
    /** 系统提示词：人格 / 职责 / 方法论 / 边界 */
    system_prompt: text('system_prompt').notNull().default(''),
    /** 用户提示词模板：本次调用的上下文，含 {{变量}} 占位 */
    user_prompt: text('user_prompt').notNull().default(''),
    /** 强制提示词：输出格式契约（JSON schema 等），平台管理员维护 */
    force_prompt: text('force_prompt').notNull().default(''),
    /** 强制提示词对应的校验 schema（JSON Schema）；空 = 纯文本产出不校验 */
    contract_schema: jsonb('contract_schema'),
    /** 契约版本号，平台升级契约时递增 */
    contract_version: integer('contract_version').notNull().default(1),

    // —— 运行参数 ——
    /** { temperature, maxTokens, thinking?, capability? } */
    params: jsonb('params'),

    // —— 版本与派生 ——
    /** preset 系统预置 / subject 学科预置 / teacher 教师创建 / student 学生生成 */
    source: varchar('source', { length: 32 }).notNull().default('preset'),
    /** 派生来源（同 key 的基础版 id），保留可追溯性 */
    base_agent_id: varchar('base_agent_id', { length: 36 }),
    version: integer('version').notNull().default(1),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    author: varchar('author', { length: 128 }),

    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('agents_tenant_key_version_idx').on(t.tenant_id, t.key, t.version),
    index('agents_key_status_idx').on(t.key, t.status),
    index('agents_kind_idx').on(t.kind),
    index('agents_tenant_idx').on(t.tenant_id),
  ],
)

// ===========================================================================
// 二、知识库（Knowledge）— 营销理论 + 真实案例
// ===========================================================================

export const theories = pgTable(
  'theories',
  {
    id: id(),
    tenant_id: tenantId(),
    /** 理论名称（同校唯一；跨校可同名） */
    name: varchar('name', { length: 128 }).notNull(),
    /** 领域：消费者行为 / 定价 / 渠道 / 品牌战略 / 数字营销 / 综合 */
    domain: varchar('domain', { length: 64 }).notNull().default('综合'),
    /** 这个理论回答什么问题（理论即服务的入口） */
    core_question: text('core_question'),
    /** 分析框架 [{ step, name, guide }] */
    framework: jsonb('framework'),
    /** 关键概念 [{ name, definition }] */
    key_concepts: jsonb('key_concepts'),
    /** 常见误用 / 盲区 [string] */
    pitfalls: jsonb('pitfalls'),
    /** 适用情境与不适用边界 [string] */
    applicable: jsonb('applicable'),
    source: varchar('source', { length: 32 }).notNull().default('preset'),
    usage_count: integer('usage_count').notNull().default(0),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('theories_tenant_name_idx').on(t.tenant_id, t.name),
    index('theories_domain_idx').on(t.domain),
    index('theories_status_idx').on(t.status),
    index('theories_tenant_idx').on(t.tenant_id),
  ],
)

export const cases = pgTable(
  'cases',
  {
    id: id(),
    tenant_id: tenantId(),
    name: varchar('name', { length: 128 }).notNull(),
    company: varchar('company', { length: 128 }),
    industry: varchar('industry', { length: 64 }),
    /** basic / intermediate / advanced */
    level: varchar('level', { length: 16 }).notNull().default('basic'),
    /** 案例情境：真实商业问题的来龙去脉 */
    situation: text('situation'),
    /** 决策点 [{ question, options?, tension }] */
    decision_points: jsonb('decision_points'),
    /** 真实结果与事后复盘（教学时可先隐藏） */
    outcome: text('outcome'),
    /** 可用理论视角 [理论名称] */
    theory_refs: jsonb('theory_refs'),
    source: varchar('source', { length: 32 }).notNull().default('preset'),
    usage_count: integer('usage_count').notNull().default(0),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('cases_tenant_name_idx').on(t.tenant_id, t.name),
    index('cases_level_idx').on(t.level),
    index('cases_status_idx').on(t.status),
    index('cases_tenant_idx').on(t.tenant_id),
  ],
)

// ===========================================================================
// 三、风格（Style）— 介质视觉风格模板
// ===========================================================================

export const styles = pgTable(
  'styles',
  {
    id: id(),
    tenant_id: tenantId(),
    key: varchar('key', { length: 128 }).notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    description: text('description'),
    /** 视觉要素摘要（供生成链路快速理解，不读模板全文） */
    palette: jsonb('palette'),   // { primary, background, text, accent }
    fonts: jsonb('fonts'),       // { heading, body, mono }
    layout: jsonb('layout'),     // { keywords: string[] }
    /** 设计规范正文（注入 HTML 容器契约，替换默认设计规范段） */
    design_spec: text('design_spec'),
    /** 是否为全局默认风格 */
    is_default: boolean('is_default').notNull().default(false),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('styles_tenant_key_idx').on(t.tenant_id, t.key),
    index('styles_tenant_idx').on(t.tenant_id),
  ],
)

// ===========================================================================
// 四、介质（Medium）— 知识的可交互载体
// ===========================================================================
//
// 介质定义（medium_defs）只声明「是什么」与「引用谁」，
// 产物（medium_instances）记录「哪一版、用哪个智能体版本、哪种风格生成」。
// ===========================================================================

export const mediumDefs = pgTable(
  'medium_defs',
  {
    id: id(),
    tenant_id: tenantId(),
    key: varchar('key', { length: 64 }).notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    description: text('description'),
    /** 这种介质在营销课上训练什么判断 */
    teaching_focus: text('teaching_focus'),
    /** 容器类型：html 单文件直出 / json 结构化 + 前端渲染器 / audio 音频脚本 */
    container: varchar('container', { length: 16 }).notNull().default('html'),
    /** 引用生成器智能体（key），解耦的核心：介质不再写死智能体 */
    generator_agent_key: varchar('generator_agent_key', { length: 128 }),
    /** 生成参数表单定义 [{ key, label, kind, options?, default, min?, max?, hint? }] */
    params: jsonb('params'),
    /** HTML 介质的容器契约 { intent, requirements: string[] } */
    html_contract: jsonb('html_contract'),
    /**
     * 课堂用法 { minutes, teacherAction, studentAction, evidence, caveat? }
     *
     * 为什么把「课堂上怎么用」写进资产而不是文档：
     * 介质数量不是价值，「课堂上能不能落地」才是。回答不了
     * 「老师这几分钟做什么、学生产出了什么证据」的介质不该被当成主力介质。
     */
    classroom: jsonb('classroom'),
    /** 默认风格 key（空 = 全局默认） */
    default_style_key: varchar('default_style_key', { length: 128 }),
    /** 多版本并存 [{ version, label, desc, generatorAgentKey?, params?, pipeline? }] */
    versions: jsonb('versions'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('medium_defs_tenant_key_idx').on(t.tenant_id, t.key),
    index('medium_defs_tenant_idx').on(t.tenant_id),
  ],
)

export const mediumInstances = pgTable(
  'medium_instances',
  {
    id: id(),
    tenant_id: tenantId(),
    /** 所属主题 / 课程单元 */
    topic_id: varchar('topic_id', { length: 36 }).notNull(),
    medium_key: varchar('medium_key', { length: 64 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    /** 产物内容：HTML 字符串 或 结构化 JSON */
    content: jsonb('content'),
    /** 生成溯源：用了哪个智能体的哪个版本、哪种风格、什么参数 */
    generator_agent_key: varchar('generator_agent_key', { length: 128 }),
    generator_agent_version: integer('generator_agent_version'),
    style_key: varchar('style_key', { length: 128 }),
    params: jsonb('params'),
    version: integer('version').notNull().default(1),
    /** pending / generating / generated / failed */
    status: varchar('status', { length: 32 }).notNull().default('pending'),
    error: text('error'),
    /** 生成者（本校师生）；平台内置介质此列为空 */
    created_by: varchar('created_by', { length: 36 }),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('medium_instances_topic_idx').on(t.topic_id),
    index('medium_instances_key_idx').on(t.medium_key),
    index('medium_instances_status_idx').on(t.status),
    index('medium_instances_tenant_idx').on(t.tenant_id),
  ],
)

// ===========================================================================
// 五、角色（Role）与人群（Crowd）
// ===========================================================================
//
// 角色 = 智能体 + 人格 + 可见状态 + 触发条件
// 人群 = N 个画像 + 分层抽样 + 确定性聚合
// ===========================================================================

export const roles = pgTable(
  'roles',
  {
    id: id(),
    tenant_id: tenantId(),
    key: varchar('key', { length: 128 }).notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    /** stakeholder 利益相关方 / crowd 人群成员 / theory 理论体 / pedagogy 教学者 */
    kind: varchar('kind', { length: 32 }).notNull().default('stakeholder'),
    /** 引用智能体 key（人格与说话方式在智能体的 system_prompt 中） */
    agent_key: varchar('agent_key', { length: 128 }).notNull(),
    /** { stance, traits: string[], speakingStyle } */
    persona: jsonb('persona'),
    /** 它能看见哪些状态字段（信息不对称是真实感的来源） */
    visible_state: jsonb('visible_state'),
    /** 策略向量 { aggression, riskAppetite, ... }，驱动行为一致性 */
    strategy_vector: jsonb('strategy_vector'),
    /** 触发条件 { when: 'always'|'on_event'|'on_decision'|'on_state', condition? } */
    trigger: jsonb('trigger'),
    /** 关联理论（kind='theory' 时）：理论体角色把理论变成可对话对象 */
    theory_name: varchar('theory_name', { length: 128 }),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('roles_tenant_key_idx').on(t.tenant_id, t.key),
    index('roles_kind_idx').on(t.kind),
    index('roles_tenant_idx').on(t.tenant_id),
  ],
)

export const crowds = pgTable(
  'crowds',
  {
    id: id(),
    tenant_id: tenantId(),
    key: varchar('key', { length: 128 }).notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    description: text('description'),
    /** 人群规模 N */
    size: integer('size').notNull().default(100),
    /**
     * 成员画像 [{ id, label, priceSensitivity, brandLoyalty, channelPref,
     *            conformity, income, ... }]
     * 数值参数驱动确定性结算，label/traits 驱动话语生成
     */
    members: jsonb('members'),
    /** 抽样策略 { speakPerRound: K, strategy: 'stratified'|'random'|'outlier' } */
    sampling: jsonb('sampling'),
    /**
     * 聚合规则（确定性函数描述）——数值来自函数，不是 LLM：
     * { conversion: 'formula', wordOfMouth: 'formula', ... }
     */
    aggregation: jsonb('aggregation'),
    /** 人群成员智能体 key */
    agent_key: varchar('agent_key', { length: 128 }),
    /**
     * 人群画像：维度空间 + 目标边际分布 + 相关约束 + 交叉配额。
     * 成员是这份画像的一次采样结果，偏离校验靠它做基准——
     * 因此它必须和 members 一起持久化，否则「这 600 人代不代表市场」无法复算。
     */
    profile: jsonb('profile'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('crowds_tenant_key_idx').on(t.tenant_id, t.key),
    index('crowds_tenant_idx').on(t.tenant_id),
  ],
)

// ===========================================================================
// 六、模型能力（ModelCapability）— 统一配置，回退链
// ===========================================================================
//
// 四种能力（llm / tts / asr / image）共用同一结构与同一套回退链逻辑。
// 新增模态（如文生视频）= 加一条 capability 记录，不改代码。
// ===========================================================================

export const modelCapabilities = pgTable(
  'model_capabilities',
  {
    id: id(),
    /** llm / tts / asr / image / video … */
    capability: varchar('capability', { length: 32 }).notNull(),
    /**
     * 端点列表（按 priority 升序尝试）：
     * [{ name, baseUrl, model, apiKey, enabled, priority, extra? }]
     */
    endpoints: jsonb('endpoints').notNull(),
    /** 链末兜底：platform_sdk 平台 SDK / mock 确定性模拟 / none 不兜底 */
    fallback: varchar('fallback', { length: 32 }).notNull().default('platform_sdk'),
    /** 全局运行参数 { temperature, maxTokens, concurrency? } */
    params: jsonb('params'),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('model_capabilities_key_idx').on(t.capability)],
)

// ===========================================================================
// 六之二、课程（Course）— 教学组织的一级单位
// ===========================================================================
//
// 组织形式的顺序是「先有课程，才有班级」，不是反过来。
//
//   课程（这门课，一学期） → 主题课（第 1 次…第 8 次，每次一个模式） → 模式（教学法）
//                                       ↑ 备课就发生在这里
//   班级（这一届学生）——挂在课程下，上的就是这门课的那 8 次
//
// 为什么课程必须独立成表，而不是继续用 classes.course_name 这个字符串：
//
//   字符串不能挂东西。一门课 8 次课要各自选一个模式、各自备课、各自出签到码，
//   这些都必须挂在「第 N 次课」这条记录上；而它得有地方存。
//   过去 8 次课的编排只存在于教师的教案里，系统里只有「一个班布置了哪些模式」，
//   于是「这门课讲到第几次了」这件事系统答不出来。
//
// 课程不带学习目标，目标挂在模式上（modes.objectives）。一门课 = 8 次课 =
// 8 组目标，课程页把它们汇总展示即可；再在课程上写一份目标，就会出现两套口径。
// ===========================================================================

export const courses = pgTable(
  'courses',
  {
    id: id(),
    tenant_id: tenantId(),
    name: varchar('name', { length: 128 }).notNull(),
    /** 学期，如 2026-2027-1。班级也有 term，课程这一份是「开课学期」 */
    term: varchar('term', { length: 32 }),
    description: text('description'),
    /** 任课教师（user id）。教师只看自己开的课，校管与课程负责人看全校 */
    owner_id: varchar('owner_id', { length: 36 }).notNull(),
    /** active / archived */
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('courses_tenant_idx').on(t.tenant_id),
    index('courses_owner_idx').on(t.owner_id),
  ],
)

// ===========================================================================
// 七、主题课（Topic）— 课程里的「第 N 次课」
// ===========================================================================
//
// 这张表的前身是「主题素材」（标题 + 种子内容），除了给介质一个 topic_id 之外
// 没有任何界面，也没有进入任何一条工作线。现在它升级为「主题课」：
// 一次课 = 一门课程里的一个序位，绑定一个教学模式。
//
//   备课的对象是它（不再是「班 + 模式」）
//   签到码指向它（学生扫进来进的就是这一次课）
//   会话挂在它上面（sessions.topic_id），于是「这节课的备好的材料」能被读到
//
// 学习目标不在这里写：它由 mode_key 指向的模式声明（modes.objectives）。
// 一次课的目标就是它那个模式的目标——写两份就一定会不同步。
//
// status：
//   draft  还在排，学生看不到（课程详情里可编辑）
//   ready  可上：教师教室与学生的课次列表都会列出它，也能为它发签到码
// ===========================================================================

export const topics = pgTable(
  'topics',
  {
    id: id(),
    tenant_id: tenantId(),
    /** 归属课程。null = 平台内置的素材占位条目（DEFAULT_TOPIC_ID），不挂在任何课下 */
    course_id: varchar('course_id', { length: 36 }),
    /** 第几次课（1 起）。同一门课内唯一，教师排课的先后顺序就靠它 */
    seq: integer('seq'),
    /** 这次课用哪个教学模式（modes.key，含租户内自有模式） */
    mode_key: varchar('mode_key', { length: 128 }),
    title: varchar('title', { length: 255 }).notNull(),
    summary: text('summary'),
    /** 所有介质的种子内容（Markdown） */
    core_content: text('core_content'),
    /** 关联理论名称 [string] */
    theory_refs: jsonb('theory_refs'),
    /** 关联案例名称 [string] */
    case_refs: jsonb('case_refs'),
    /** 目标能力 [{ name, weight }] */
    target_abilities: jsonb('target_abilities'),
    /**
     * 这次课的学习介质清单 [{ mediumKey, objectiveKeys[], focus?, intent? }]
     *
     * 为什么单独一列而不是塞进模式：模式是「怎么教」，课次是「这次课要学生带走什么」。
     * 同一个模式上两次课，第 3 次讲边际成本、第 7 次讲渠道冲突，
     * 要配的学习介质必然不同——挂在模式上，十二个课次会拿到同一份清单。
     *
     * 为什么不在 stages[].media 里加一类标记：那一列是「课堂上哪一幕供给什么」，
     * 由运行时按阶段调度，判据是阶段带不带人群；这一列是「课后与课前学生自己读什么」，
     * 不进阶段、不等结算、全部可以课前备好。两类介质的生命周期不同，
     * 混在一列里迟早出现「给一份课后阅读挂了某个阶段的 key」这种无法解释的行。
     *
     * objectiveKeys 指向 modes.objectives 里的 key：一份学习介质要能回答
     * 「它服务于哪条教学目标」，否则生成器拿到的只是「生成一份概念图」，
     * 备出来的材料与这次课的目标无关。
     */
    study_media: jsonb('study_media'),
    /**
     * 这次课的教学设计文档（jsonb）。教师备课时写的一份完整教学文档：
     * 教学目标 / 教学过程（按环节）/ 需要同学们做的事 / 教师思考。
     *
     * 为什么不放进 modes：模式是「这类课怎么教」的模板，教学设计是
     * 「这一次课怎么上」的具体稿子——同一个模式上两次课，目标可以加一条、
     * 环节可以删一幕、学生任务可以换。挂在模式上，十二个课次会拿到同一份稿子。
     *
     * 为什么单独一列而不是复用 summary / core_content：
     * 那两列是给智能体读的输入（这次课解决什么、讲什么内容），
     * 这一列是给教师看的文档（怎么写目标、怎么排环节、学生要交什么），
     * 两者的读者、结构与生命周期都不同。结构见 LessonDesign。
     */
    design: jsonb('design'),
    /**
     * 教学设计的外部输入（jsonb）：教师上传的附加资料（教材 / 上课本节选等）。
     * 结构与 LessonDesign 并列，单独一列而不是塞进 design——design 是教师认可的
     * 最终文档，这里是「起草时读过什么」的原始资料，二者生命周期不同：
     * 换一份资料重新起草，不该把已保存的教学设计也一起冲掉。
     * 结构见 DesignInputs。
     */
    design_inputs: jsonb('design_inputs'),
    status: varchar('status', { length: 32 }).notNull().default('draft'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('topics_status_idx').on(t.status),
    index('topics_tenant_idx').on(t.tenant_id),
    index('topics_course_idx').on(t.course_id),
  ],
)

// ===========================================================================
// 八、模式（Mode）— 用资产装配出的教学方法
// ===========================================================================
//
// 平台不绑定任何一种教学方法。模式 = 一份编排配置。
// 虚拟教学实验只是其中一种（带 world 的那种）。
// ===========================================================================

export const modes = pgTable(
  'modes',
  {
    id: id(),
    tenant_id: tenantId(),
    key: varchar('key', { length: 128 }).notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    description: text('description'),
    /** 教学法说明（为什么这样设计、训练什么判断） */
    pedagogy: text('pedagogy'),
    /**
     * 学习目标：[{ key, statement, level: theory|method|transfer, evidence, stages[] }]
     *
     * 单独一列而不是塞进 stages：目标是课级声明，一幕可以被两条目标共用，
     * 一条目标也跨多幕被练到，把它挂在某一幕上会立刻失真。
     */
    objectives: jsonb('objectives'),
    /**
     * 阶段编排：
     * [{ key, title, agents: string[], media: string[], roles: string[],
     *    crowds: string[], presentation, transition, guidance?, enabled }]
     */
    stages: jsonb('stages').notNull(),
    /**
     * 世界配置（仅带状态的模式需要，如虚拟教学实验）：
     * { engine, variables: [{ key, label, unit, init }], seed?, rounds? }
     * 空 = 纯对话型模式（理论对话课等）
     */
    world: jsonb('world'),
    /**
     * 模式自带的市场刻度（基准价 / 成本 / 预算 / 竞品定价…）。
     *
     * 刻度决定这堂课有没有张力，教师排课时就该定下来。
     * 没有这一列时，刻度只来自学生手填的开局表单——教师排的课好不好，
     * 取决于学生填了什么。
     */
    scenario: jsonb('scenario'),
    /** 事件策略 { enabled, intensity, triggers? } */
    event_strategy: jsonb('event_strategy'),
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('modes_tenant_key_idx').on(t.tenant_id, t.key),
    index('modes_tenant_idx').on(t.tenant_id),
  ],
)

// ===========================================================================
// 九、会话（Session）— 学生的模式运行实例
// ===========================================================================

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    tenant_id: tenantId(),
    /** 归属班级：学生必须属于某个班级才能开局，成绩按班出 */
    class_id: varchar('class_id', { length: 36 }),
    /** 归属名册条目（学生不建账号，身份就是名册上的一行） */
    enrollment_id: varchar('enrollment_id', { length: 36 }),
    mode_id: varchar('mode_id', { length: 36 }).notNull(),
    topic_id: varchar('topic_id', { length: 36 }),
    student_id: varchar('student_id', { length: 128 }).notNull(),
    student_name: varchar('student_name', { length: 64 }),
    /** 学生提出的真实商业问题（问题驱动原则的起点） */
    problem: text('problem'),
    /** 场景定制参数（行业 / 产品 / 预算等） */
    scenario: jsonb('scenario'),
    /** 世界状态（虚拟实验专用）：{ round, variables: {...}, history: [] } */
    world_state: jsonb('world_state'),
    /** 复现种子：同 seed + 同决策序列 = 同结果 */
    seed: integer('seed').notNull().default(1),
    current_stage: integer('current_stage').notNull().default(0),
    /**
     * 复盘产物：{ generatedAt, profile（能力画像）, review（点评）, source }
     * 落库而不是每次现算——点评要调模型，重复生成既费钱又会给出不同说法，
     * 学生会以为「我上一轮看的是错的」。
     */
    review: jsonb('review'),
    /**
     * 课程总结产物：{ generatedAt, content, source, facts, notes }
     *
     * 与 review 分开存：review 讲「你这一局做得怎么样」（评价），
     * 课程总结讲「这一课你带走了什么」（教学目标）。前者是个人成绩，
     * 后者是这节课要在学生身上留下的东西，生成时机与口径都不一样。
     */
    summary: jsonb('summary'),
    /**
     * 会话级智能体版本锁定：{ [agentKey]: version }
     * 会话开始后只认这张表，教师中途改提示词派生的新版本不会影响进行中的一局。
     */
    agent_versions: jsonb('agent_versions'),
    /**
     * 阶段介质缓存：{ "阶段key:介质key": mediumInstanceId }
     *
     * 阶段声明的 media 由 stage-supply 供给一次并记在这里，之后读缓存。
     * 不缓存的话，学生每刷新一次页面就重新生成一次——同一份简报会出现两个版本，
     * 而且每次都要等模型。
     */
    media_map: jsonb('media_map'),
    /** active / completed / abandoned */
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('sessions_mode_idx').on(t.mode_id),
    index('sessions_student_idx').on(t.student_id),
    index('sessions_status_idx').on(t.status),
    index('sessions_tenant_idx').on(t.tenant_id),
    index('sessions_class_idx').on(t.class_id),
    index('sessions_enrollment_idx').on(t.enrollment_id),
  ],
)

export const messages = pgTable(
  'messages',
  {
    id: id(),
    session_id: varchar('session_id', { length: 36 }).notNull(),
    stage_key: varchar('stage_key', { length: 64 }),
    /** student / agent / system */
    role: varchar('role', { length: 16 }).notNull(),
    /** 发言者标识（智能体 key / 角色 key / 'crowd'） */
    speaker: varchar('speaker', { length: 128 }),
    content: text('content').notNull(),
    /**
     * 消息种类：
     *   chat        普通对话
     *   decide      学生决策
     *   settle      结算结果
     *   event       市场突变事件
     *   theory      理论浮现
     *   profile     能力画像
     *   attribution 流失归因（营销方案模式）
     *   validity    人群代表性校验
     *   case_review 方案评审结果
     *   coach       教练对学生判断的回应
     */
    kind: varchar('kind', { length: 32 }).notNull().default('chat'),
    /** 结构化载荷（决策值 / 结算数值 / 事件元数据 / 画像） */
    payload: jsonb('payload'),
    /** 关联介质产物 id */
    media_ids: jsonb('media_ids'),
    created_at: now(),
  },
  (t) => [
    index('messages_session_idx').on(t.session_id),
    index('messages_session_kind_idx').on(t.session_id, t.kind),
  ],
)

// ===========================================================================
// 十、生成任务队列（GenerationTask）
// ===========================================================================
//
// 介质生成是长耗时任务，必须持久化：刷新可恢复、失败自动退避重试、
// running 认领超时自动回 pending（worker 崩溃自愈）。
// ===========================================================================

export const generationTasks = pgTable(
  'generation_tasks',
  {
    id: id(),
    batch_id: varchar('batch_id', { length: 36 }).notNull(),
    topic_id: varchar('topic_id', { length: 36 }).notNull(),
    medium_key: varchar('medium_key', { length: 64 }).notNull(),
    /** generate 生成介质 / audio 音频合成 */
    kind: varchar('kind', { length: 32 }).notNull().default('generate'),
    /** bundle 一键生成 / single 单介质 / delegation 委托 */
    origin: varchar('origin', { length: 32 }).notNull().default('single'),
    order_index: integer('order_index').notNull().default(0),
    params: jsonb('params'),
    /** pending / running / done / failed / cancelled */
    status: varchar('status', { length: 32 }).notNull().default('pending'),
    attempt: integer('attempt').notNull().default(0),
    max_attempts: integer('max_attempts').notNull().default(3),
    next_run_at: timestamp('next_run_at', { withTimezone: true }),
    claimed_at: timestamp('claimed_at', { withTimezone: true }),
    result_medium_id: varchar('result_medium_id', { length: 36 }),
    error: text('error'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('generation_tasks_batch_idx').on(t.batch_id),
    index('generation_tasks_status_idx').on(t.status, t.next_run_at),
  ],
)

// ===========================================================================
// 十一、系统配置（SystemConfig）— 键值 JSON
// ===========================================================================

export const systemConfigs = pgTable(
  'system_configs',
  {
    id: id(),
    tenant_id: tenantId(),
    key: varchar('key', { length: 128 }).notNull(),
    value: jsonb('value').notNull(),
    description: text('description'),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // 平台默认（PLATFORM_TENANT_ID）与各校覆盖共存同一张表，读取时本校优先
    uniqueIndex('system_configs_tenant_key_idx').on(t.tenant_id, t.key),
  ],
)

// ===========================================================================
// 十二、调用审计（InvocationLog）— 质量监控
// ===========================================================================
//
// 记录每次模型调用的端点、耗时、契约校验结果、重试与降级次数。
// 契约失败率是平台质量指标，不是日志细节。
// ===========================================================================

export const invocationLogs = pgTable(
  'invocation_logs',
  {
    id: id(),
    /** 归属租户：按校统计用量、算配额靠它 */
    tenant_id: tenantId(),
    /** 归属会话（介质生成、系统级调用可为空）；排查「这一局用了谁的哪个版本」靠它 */
    session_id: varchar('session_id', { length: 36 }),
    agent_key: varchar('agent_key', { length: 128 }),
    agent_version: integer('agent_version'),
    capability: varchar('capability', { length: 32 }).notNull().default('llm'),
    /** 实际命中的端点名（含 failover 后的） */
    endpoint_name: varchar('endpoint_name', { length: 128 }),
    /** 端点尝试次数（>1 说明发生了 failover） */
    endpoint_attempts: integer('endpoint_attempts').notNull().default(1),
    /** 契约校验：ok / retried / degraded / skipped */
    contract_result: varchar('contract_result', { length: 32 }),
    duration_ms: integer('duration_ms'),
    ok: boolean('ok').notNull().default(true),
    error: text('error'),
    created_at: now(),
  },
  (t) => [
    index('invocation_logs_agent_idx').on(t.agent_key),
    index('invocation_logs_created_idx').on(t.created_at),
    index('invocation_logs_session_idx').on(t.session_id),
    index('invocation_logs_tenant_created_idx').on(t.tenant_id, t.created_at),
  ],
)

// ===========================================================================
// 十三、租户（Tenant）— 学校 / 平台运营方
// ===========================================================================
//
// 平台租户（id = PLATFORM_TENANT_ID）是所有内置资产的归属方。
// 学校租户之间数据严格隔离：资产、班级、会话、用量全部带 tenant_id。
// ===========================================================================

export const tenants = pgTable(
  'tenants',
  {
    id: id(),
    /** 短标识，用于登录页与链接（如 ouc） */
    slug: varchar('slug', { length: 64 }).notNull(),
    name: varchar('name', { length: 128 }).notNull(),
    /** platform 平台运营方 / school 学校 */
    kind: varchar('kind', { length: 16 }).notNull().default('school'),
    /** free / standard / trial；只作标识，不做计费 */
    plan: varchar('plan', { length: 32 }).notNull().default('standard'),
    /** 学校简介（展示在成员邀请页） */
    intro: text('intro'),
    /** 配额上限 { monthlyCalls, monthlyMedia, maxClasses, maxTeachers } */
    quota: jsonb('quota'),
    /** active / suspended */
    status: varchar('status', { length: 32 }).notNull().default('active'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('tenants_slug_idx').on(t.slug),
    index('tenants_kind_idx').on(t.kind),
  ],
)

// ===========================================================================
// 十四、用户（User）— 教师与管理员账号
// ===========================================================================
//
// 学生不在此表：学生是名册上的一行（enrollments），不设密码。
// 一个用户可属于多所学校（跨校兼课），角色在 memberships 上按校声明。
// ===========================================================================

export const users = pgTable(
  'users',
  {
    id: id(),
    /** 登录名，统一小写；用邮箱作为主登录标识 */
    email: varchar('email', { length: 160 }).notNull(),
    phone: varchar('phone', { length: 32 }),
    name: varchar('name', { length: 64 }).notNull(),
    /** scrypt 哈希，格式 scrypt$N$r$p$salt$hash；禁止明文 */
    password_hash: text('password_hash').notNull(),
    /** 平台超级管理员：可跨校管理，但默认不读课堂内容 */
    is_platform_admin: boolean('is_platform_admin').notNull().default(false),
    /** active / invited / disabled */
    status: varchar('status', { length: 32 }).notNull().default('active'),
    last_login_at: timestamp('last_login_at', { withTimezone: true }),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('users_email_idx').on(t.email)],
)

// ===========================================================================
// 十五、成员关系（Membership）— 用户在某校的角色
// ===========================================================================
//
// 角色是「在某校是什么身份」，不是用户的全局属性：
// 同一位老师可以在 A 校当课程负责人、在 B 校只当普通教师。
// ===========================================================================

export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    tenant_id: tenantId(),
    user_id: varchar('user_id', { length: 36 }).notNull(),
    /** tenant_admin / course_lead / teacher / assistant */
    role: varchar('role', { length: 32 }).notNull().default('teacher'),
    /** active / invited / disabled */
    status: varchar('status', { length: 32 }).notNull().default('active'),
    /** 邀请人（谁把这个成员加进来的，便于追责） */
    invited_by: varchar('invited_by', { length: 36 }),
    department: varchar('department', { length: 128 }),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('memberships_tenant_user_idx').on(t.tenant_id, t.user_id),
    index('memberships_user_idx').on(t.user_id),
    index('memberships_tenant_role_idx').on(t.tenant_id, t.role),
  ],
)

// ===========================================================================
// 十六、班级（Class）— 一个班，上的是一门课程
// ===========================================================================
//
// 不做院系层级：教师真正关心的是「我教哪几个班」，不是「我隶属哪个系」。
// 班级码（code）就是学生的入场券，教师建班后发给学生。
//
// 「先有课程，才有班级」在这张表上体现为一列 course_id：
// 班级不再自己写一个 course_name 字符串，也不再有「布置了哪些模式」的清单——
// 上哪几节课由它的课程决定（courses.lessons = topics.course_id 指过来的那些）。
//
// 改之前 classes 上有两列：course_name（字符串，只是给人看的一句）与
// assignments（[{ modeKey, open }]，教师逐门布置）。这两列现在都不需要了：
//   · course_name → 课程是实体了，名称从 courses.name 读，不再抄一份
//   · assignments → 课程里的 8 次课就是这门班要上的课，逐门「布置」
//                   这一步消失了，剩下的事是「这次课排到 ready 没有」
// 两列已从 schema 移除（迁移见 scripts/db-push.ts 的 LEGACY_DROPS）。
// ===========================================================================

export const classes = pgTable(
  'classes',
  {
    id: id(),
    tenant_id: tenantId(),
    name: varchar('name', { length: 128 }).notNull(),
    /** 学期，如 2026-2027-1 */
    term: varchar('term', { length: 32 }),
    /** 这个班上哪门课。建班时必需：没有课程就没有课可上 */
    course_id: varchar('course_id', { length: 36 }),
    /** 班级邀请码：学生凭此进入，可重置 */
    code: varchar('code', { length: 16 }).notNull(),
    /** 班主任/任课教师（user id） */
    owner_id: varchar('owner_id', { length: 36 }).notNull(),
    /** 助教（user id 数组） */
    assistant_ids: jsonb('assistant_ids'),
    /** open / archived */
    status: varchar('status', { length: 32 }).notNull().default('open'),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('classes_code_idx').on(t.code),
    index('classes_tenant_idx').on(t.tenant_id),
    index('classes_owner_idx').on(t.owner_id),
    index('classes_course_idx').on(t.course_id),
  ],
)

// ===========================================================================
// 十七、名册（Enrollment）— 学生身份
// ===========================================================================
//
// 学生不建账号：学号 + 姓名就是身份，入班即入名册。
// 边界必须写清楚：这不是安全机制，知道学号和班级码就能看到对应记录。
// 因此只用于「找回自己的实验与成绩」，不做任何权限判定。
// ===========================================================================

export const enrollments = pgTable(
  'enrollments',
  {
    id: id(),
    tenant_id: tenantId(),
    class_id: varchar('class_id', { length: 36 }).notNull(),
    student_no: varchar('student_no', { length: 64 }).notNull(),
    student_name: varchar('student_name', { length: 64 }).notNull(),
    /**
     * active   在册，可直接开课
     * pending  学生自己申请加入，等教师批准
     * removed  已移出
     * guest    扫码临时入场：身份由系统分配，等教师认领（见 class_checkins）
     */
    status: varchar('status', { length: 32 }).notNull().default('active'),
    joined_at: now(),
  },
  (t) => [
    uniqueIndex('enrollments_class_student_idx').on(t.class_id, t.student_no),
    index('enrollments_tenant_idx').on(t.tenant_id),
    index('enrollments_student_idx').on(t.student_no),
    index('enrollments_class_status_idx').on(t.class_id, t.status),
  ],
)

// ===========================================================================
// 十七之二、课堂签到（Checkin）— 扫码免填入场的凭据
// ===========================================================================
//
// 为什么需要这张表，而不是直接把二维码指向 /join?code=XXX：
//
//   课堂上有两个时间压力是同一个数字撑不住的：
//   ① 入场必须秒级完成。让 60 个人在手机上输学号再输姓名，一个班要耗掉十分钟，
//      而这十分钟本来该用来做第一个决策。
//   ② 成绩必须归属到人。完全免填意味着系统不知道谁是谁，
//      课后必须有一个环节把「访客 07」和「陈同学」对上号。
//
//   所以签到表承担两件事：
//   · 发放凭据：教师开课时为某个模式生成一张签到码，二维码里就是这个码；
//   · 记录认领：学生扫码后拿到一条 guest 名册记录，
//     教师在名册里把它并入某个真实学生（或就地转正）。
//
// 状态机（checkin.status）：
//   open      教师已发布，学生可扫
//   closed    教师下课关了，扫了也不进
// 认领状态在名册上（enrollments.status = guest → active），不重复存一份。

export const checkins = pgTable(
  'checkins',
  {
    id: id(),
    tenant_id: tenantId(),
    class_id: varchar('class_id', { length: 36 }).notNull(),
    /** 这次签到对应课程里的第几次课（topics.id）。make-up 码指向某一次课 */
    topic_id: varchar('topic_id', { length: 36 }),
    /** 本堂课要开的模式；由它指向的主题课决定，冗余记一份便于查历史 */
    mode_key: varchar('mode_key', { length: 128 }).notNull(),
    /** 签到码：短、便于口头念与手输；同班同时刻唯一 */
    code: varchar('code', { length: 16 }).notNull(),
    /** 本堂课的标题，扫码页上显示，学生确认自己没走错班 */
    title: varchar('title', { length: 160 }).notNull(),
    /** open / closed */
    status: varchar('status', { length: 32 }).notNull().default('open'),
    /** 发码的教师 */
    created_by: varchar('created_by', { length: 36 }),
    /** 下课时间：超过它签到码自动失效，避免昨天的码今天还能进 */
    expires_at: timestamp('expires_at', { withTimezone: true }),
    closed_at: timestamp('closed_at', { withTimezone: true }),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('checkins_code_idx').on(t.code),
    index('checkins_class_idx').on(t.class_id),
    index('checkins_tenant_idx').on(t.tenant_id),
    index('checkins_topic_idx').on(t.topic_id),
  ],
)

// ===========================================================================
// 十七之三、备课包（LessonPrep）— 教师为「一次主题课」预先备好的介质
// ===========================================================================
//
// 为什么需要这张表，而不是把介质直接挂到模式或班级上：
//
//   介质生成是慢的。一份 14000 token 的教学页实测要 200 秒以上。
//   学生进入第一个阶段时现场生成，60 个学生同时进，就是 60 次并发的 200 秒——
//   端点排队、课堂卡在第一幕，而这 200 秒本来该用来读题和做第一个决策。
//
//   备课把这段时间挪到课前：教师点一下，介质在后台生成好；学生进阶段时
//   直接读到成品，零等待。
//
// ── 备课挂在「主题课」上，不挂在班上 ──
//
// 改之前是「班 + 模式」：同一个模式教三个班就备三遍。那是旧模型下的必然，
// 因为系统里根本没有「第几次课」这条记录，教师能指的只有班和模式。
//
// 有了「课程 → 8 次主题课」之后，备课的对象就是那一次课本身：
// 平行班上的是同一节课的同一份材料，备一次就该三个班都能用。
// 所以这张表的主键从 (class_id, mode_key, stage_key, medium_key)
// 改成 (topic_id, stage_key, medium_key)——旧的两列已移除。
//
// 若要为某个班单独调材料，那是「这次课的材料再改一版」，
// 而不是再造一份平行班专属的备课包（否则备 3 个班 24 次课，就是 72 号要维护）。
//
// 关键判据：什么能备、什么不能备。
//
//   阶段进入时本局还没有任何结算 → 资料与课前完全一样 → 可以备，学生读成品
//   阶段进入时本局已经有结算   → 资料取决于学生自己做了什么 → 只能现场生成
//
//   三个案例的 brief 幕与 decide 幕第一眼都落在前一档，diagnose / review 落在后一档。
//   所以备课省掉的是「开场那 200 秒」，而诊断书、复盘仍然贴着学生自己的结果。
//   不区分这两档、让所有介质都备好，诊断书就会变成一份与学生无关的通用稿——
//   那正是「数字人群回复」这门课要消灭的东西。
//
// 一行 = 一份介质的一个状态。重新生成是同一行重置成 generating，不堆版本：
// 教师备课时反复调参，堆版本会让「学生到底看哪一份」变成一个需要解释的问题。

export const lessonPreps = pgTable(
  'lesson_preps',
  {
    id: id(),
    tenant_id: tenantId(),
    /** 为哪一次主题课备的（topics.id）。备课的归属就是这一列 */
    topic_id: varchar('topic_id', { length: 36 }).notNull(),
    /**
     * 这份材料属于哪一类：classroom 课堂介质 / study 学习介质。
     *
     * 为什么要这一列：两类介质的来源、时机、资料包都不同——
     *   classroom 由模式的阶段声明（stages[].media），资料含本局事实，
     *             第一个带人群的阶段之后的那几份只能课堂上现场生成；
     *   study     由课次的学习介质清单声明（topics.study_media），
     *             资料只有教学目标与理论案例，不含任何会话事实，全部可课前备。
     * 不分这一列，同一张表里就会同时出现「按阶段认人」和「按目标认人」两套读法，
     * 而它们的唯一键、排序、分母都不一样。
     */
    scope: varchar('scope', { length: 16 }).notNull().default('classroom'),
    /**
     * 挂在哪个阶段；与 sessions.media_map 的 key 前缀同一套命名。
     *
     * 学习介质不挂阶段，这一列固定存 STUDY_STAGE_KEY（'study'）。
     * 唯一键里有 scope，所以它不会和某个真的叫 study 的课堂阶段撞在一起。
     */
    stage_key: varchar('stage_key', { length: 64 }).notNull(),
    medium_key: varchar('medium_key', { length: 64 }).notNull(),
    /** 生成好的成品：medium_instances.id */
    medium_instance_id: varchar('medium_instance_id', { length: 36 }),
    /** pending / generating / generated / failed */
    status: varchar('status', { length: 32 }).notNull().default('pending'),
    error: text('error'),
    /**
     * 教师写给生成器的教学意图。
     *
     * 这是备课与「批量预生成」最本质的区别：批量预生成只有资产，没有意图；
     * 备课里教师知道这次课要重点讲什么、哪个坑学生上次踩过。
     * 这段话直接进生成器的用户提示词，是教师对这份材料的唯一控制点。
     */
    intent: text('intent'),
    /** 这份材料的生成参数：{ styleKey, agentKey, sourceRef? } */
    params: jsonb('params'),
    created_by: varchar('created_by', { length: 36 }),
    created_at: now(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // 一次主题课的一类介质的一个槽位，一份只有一行：重新生成是覆盖，不是追加。
    // scope 进唯一键，是因为学习介质的 stage_key 恒为 'study'——
    // 不带 scope 时，它会和一个真的叫 study 的课堂阶段共用同一个键，
    // 两份材料互相覆盖，而界面上都显示正常。
    //
    // 索引名不能沿用旧的 lesson_preps_topic_slot_idx：旧定义是
    // (topic_id, stage_key, medium_key)，不改名重建时 CREATE INDEX IF NOT EXISTS
    // 会把它当成「已存在」而留下旧定义——那会让学习介质的备课记录静默丢失。
    // 旧名在 db-push 的 LEGACY_UNIQUE_INDEXES 里删除。
    uniqueIndex('lesson_preps_topic_scope_slot_idx').on(t.topic_id, t.scope, t.stage_key, t.medium_key),
    index('lesson_preps_topic_idx').on(t.topic_id),
    index('lesson_preps_tenant_idx').on(t.tenant_id),
  ],
)

// ===========================================================================
// 十八、登录会话（UserSession）
// ===========================================================================
//
// 只存 token 的哈希：数据库泄露不等于会话被盗。
// 与学生的「学号 cookie」是两回事——那个不是安全机制，这里的是。
// ===========================================================================

export const userSessions = pgTable(
  'user_sessions',
  {
    id: id(),
    user_id: varchar('user_id', { length: 36 }).notNull(),
    /** sha256(token)，原始 token 只在 cookie 里 */
    token_hash: varchar('token_hash', { length: 64 }).notNull(),
    expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
    ip: varchar('ip', { length: 64 }),
    user_agent: varchar('user_agent', { length: 255 }),
    created_at: now(),
  },
  (t) => [
    uniqueIndex('user_sessions_token_idx').on(t.token_hash),
    index('user_sessions_user_idx').on(t.user_id),
    index('user_sessions_expires_idx').on(t.expires_at),
  ],
)

// ===========================================================================
// 十九、管理操作审计（AdminAuditLog）
// ===========================================================================
//
// 与 invocation_logs 分工明确：那张表记「模型调用」，这张表记「人做了什么」。
// 全国平台必须能回答：谁把谁的角色改了、谁发布了内置资产、谁删了班级。
// ===========================================================================

export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: id(),
    tenant_id: tenantId(),
    /** 操作者（user id）；系统任务可为空 */
    user_id: varchar('user_id', { length: 36 }),
    actor_name: varchar('actor_name', { length: 64 }),
    /** membership.invite / membership.role_change / class.create / asset.publish … */
    action: varchar('action', { length: 64 }).notNull(),
    target_type: varchar('target_type', { length: 64 }),
    target_id: varchar('target_id', { length: 64 }),
    /** 变更详情 { before?, after?, note? } */
    detail: jsonb('detail'),
    created_at: now(),
  },
  (t) => [
    index('admin_audit_tenant_created_idx').on(t.tenant_id, t.created_at),
    index('admin_audit_action_idx').on(t.action),
  ],
)
