import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { eq, sql } from 'drizzle-orm'
import { getDb, closeDb } from '../src/db/client'
import { agents, styles, theories, cases, mediumDefs, topics, roles, crowds, modes } from '../src/db/schema'
import {
  PLATFORM_TENANT_ID, tenants, users, memberships, courses, classes, enrollments,
  lessonPreps, mediumInstances,
} from '../src/db/schema'
import { hashPassword, generateInitialPassword, checkPasswordStrength } from '../src/core/auth/password'
import { THEORY_SEEDS, CASE_SEEDS } from '../src/content/marketing-seeds'
import {
  EXPERIMENT_AGENTS, EXPERIMENT_ROLES, EXPERIMENT_STRATA, EXPERIMENT_CROWD_SIZE,
  EXPERIMENT_CROWD_PROFILE, PRICING_MODE,
} from '../src/content/experiment-seeds'
import { CAMPAIGN_AGENTS, CAMPAIGN_ROLES, CAMPAIGN_MODE } from '../src/content/campaign-seeds'
import {
  CASE1_AGENTS, CASE1_ROLES, CASE1_MODE,
  CASE2_AGENTS, CASE2_ROLES, CASE2_MODE, CASE2_CROWD_PROFILE, CASE2_CROWD_SIZE, CASE2_STRATA,
  CASE3_AGENTS, CASE3_ROLES, CASE3_MODE,
} from '../src/content/case-seeds'
import { generateCrowdFromProfile } from '../src/core/crowd/sampling'
import { reportValidityForMembers } from '../src/core/crowd/validity'
import { MEDIUM_AGENTS, MEDIUM_DEFS } from '../src/content/medium-seeds'
import { STYLE_SEEDS } from '../src/content/style-seeds'
import { LEGACY_MEDIUM_AGENTS, LEGACY_MEDIUM_DEFS } from '../src/content/medium-legacy-seeds'
import { SEMINAR_AGENT, SEMINAR_MODE } from '../src/content/seminar-seeds'
import { CASE_REVIEW_AGENTS, CASE_CHAIR_AGENT, CASE_REVIEW_MODE } from '../src/content/case-review-seeds'
import { EVALUATE_AGENTS } from '../src/content/evaluate-seeds'
import { PREP_PLANNER_AGENT } from '../src/content/prep-planner-seed'
import { CLASSROOM_HOST_AGENT } from '../src/content/classroom-host-seed'
import { COURSE_SYNTH_AGENT } from '../src/content/course-synth-seed'
import { KIT_PLANNER_AGENT } from '../src/content/kit-seeds'
import { STUDY_MEDIA_PLANNER_AGENT } from '../src/content/study-media-seed'
import { COURSE_SEEDS } from '../src/content/course-seeds'
import {
  TRIAL_DEFENDER_AGENT, TRIAL_REFEREE_AGENT, EVIDENCE_TRIAL_MODE,
} from '../src/content/evidence-trial-seed'
import { BETTING_AGENTS, BETTING_MODE } from '../src/content/belief-betting-seed'
import { COUNTERFACTUAL_AGENTS, COUNTERFACTUAL_MODE } from '../src/content/counterfactual-seed'

// ---------------------------------------------------------------------------
// 内置课程已备好的材料（由 `npm run prep:export` 从数据库导出）
//
// 为什么种子要灌它：部署上线的库是全新的，只有课程与课次、没有材料。
// 而备课要调语言模型，24 份串行备完要一小时出头——线上要么让教师等一小时，
// 要么让学生上课时现场等 200 秒。所以成品必须跟着包走。
//
// 文件不存在时正常跳过：刚克隆仓库、还没备过课的库本来就该是空的，
// 缺文件不该让整个种子失败。
// ---------------------------------------------------------------------------
interface BuiltinPrepInstance {
  id: string
  mediumKey: string
  title: string
  content: unknown
  generatorAgentKey: string | null
  generatorAgentVersion: number | null
  styleKey: string | null
  params: unknown
}

interface BuiltinPrepRow {
  topicId: string
  /** 旧版导出文件没有这一列，按课堂介质处理 */
  scope?: 'classroom' | 'study'
  stageKey: string
  mediumKey: string
  intent: string | null
  params: unknown
  instance: BuiltinPrepInstance
}

function loadBuiltinPreps(): BuiltinPrepRow[] {
  const file = path.join(process.cwd(), 'src', 'content', 'generated', 'builtin-preps.json')
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { preps?: BuiltinPrepRow[] }
    return parsed.preps ?? []
  } catch {
    return []
  }
}

async function main() {
  const db = await getDb()
  const credentials: { label: string; email: string; password: string }[] = []
  /** 演示账号与随机密码的那些不同：它是固定的、公开的，终端里始终打出来。
   *  显式标类型：它在事务闭包里赋值，TS 会把「闭包外仍是 null」收窄成 never。 */
  let demoCredential: { email: string; password: string } | null = null as { email: string; password: string } | null
  const builtinPreps = loadBuiltinPreps()
  /** 实际灌进库的备课条数：导出文件在、但课次不在库里时会少，结尾要报出来 */
  let seededPreps = 0
  try {
    await db.transaction(async (tx) => {
      // ── 平台租户：所有内置资产的归属方 ──
      await tx.insert(tenants).values({
        id: PLATFORM_TENANT_ID, slug: 'platform', name: '营小理平台', kind: 'platform',
        plan: 'standard', intro: '开放的市场营销教学平台。平台方负责内置资产与各校开通。',
        quota: { monthlyCalls: 0, monthlyMedia: 0, maxClasses: 0, maxTeachers: 0 },
      }).onConflictDoNothing({ target: tenants.id })

      // ── 首个平台管理员：没有它就没人能开通第一所学校 ──
      const adminEmail = (process.env.YXL_ADMIN_EMAIL || 'admin@yingxiaoli.cn').trim().toLowerCase()
      const adminPassword = process.env.YXL_ADMIN_PASSWORD || generateInitialPassword()
      const [existingAdmin] = await tx.select({ id: users.id }).from(users).limit(1)
      if (!existingAdmin) {
        const weak = checkPasswordStrength(adminPassword)
        if (weak) throw new Error(`YXL_ADMIN_PASSWORD 不满足要求：${weak}`)
        await tx.insert(users).values({
          id: randomUUID(), email: adminEmail, name: '平台管理员',
          password_hash: await hashPassword(adminPassword), is_platform_admin: true, status: 'active',
        })
        credentials.push({ label: '平台管理员', email: adminEmail, password: adminPassword })
      }

      // ── 示范学校：让「建校 → 邀教师 → 建班 → 学生进入」整条链路开箱可走 ──
      if (process.env.YXL_SEED_DEMO !== '0') {
        const schoolId = '11111111-1111-4111-8111-111111111111'
        // 学校已存在时也要把名字改过来：只 onConflictDoNothing 的话，
        // 改了种子里这一行，库里还是旧名字——「改了没用」比「不能改」更难查。
        await tx.insert(tenants).values({
          id: schoolId, slug: 'ouc', name: '中国海洋大学管理学院', kind: 'school', plan: 'standard',
          intro: '示范学校：用于演示一所学校从开通到开课的全过程。',
          quota: { monthlyCalls: 5000, monthlyMedia: 200, maxClasses: 30, maxTeachers: 20 },
        }).onConflictDoUpdate({
          target: tenants.id,
          set: { slug: 'ouc', name: '中国海洋大学管理学院', updated_at: new Date() },
        })

        const teacherEmail = (process.env.YXL_TEACHER_EMAIL || 'teacher@ouc.edu.cn').trim().toLowerCase()
        const teacherPassword = process.env.YXL_TEACHER_PASSWORD || generateInitialPassword()
        const [existingTeacher] = await tx.select({ id: users.id }).from(users)
          .where(eq(users.email, teacherEmail)).limit(1)
        let teacherId = existingTeacher?.id
        if (!teacherId) {
          teacherId = randomUUID()
          await tx.insert(users).values({
            id: teacherId, email: teacherEmail, name: '林老师',
            password_hash: await hashPassword(teacherPassword), status: 'active',
          })
          credentials.push({ label: '示范学校管理员', email: teacherEmail, password: teacherPassword })
        }
        await tx.insert(memberships).values({
          id: randomUUID(), tenant_id: schoolId, user_id: teacherId, role: 'tenant_admin', status: 'active',
        }).onConflictDoNothing({ target: [memberships.tenant_id, memberships.user_id] })

        // ── 先有课程，才有班级 ──
        //
        // 改之前这里直接建班，班里只留一个 course_name 字符串：于是「这门课讲到
        // 第几次了」系统答不出来，备课、发码、看成绩全都只能退到「班 + 模式」。
        // 现在先建一门课、排它那几次课，班再挂上去——整条链路才有序位可落。
        //
        // 课程内容本身在 src/content/course-seeds.ts：这个文件只负责「怎么写进库」。
        // 两次课用同一个模式是刻意的（同一模式换内容就是另一堂课），
        // 差别全在课次绑定的理论、案例与核心内容上。
        for (const course of COURSE_SEEDS) {
          await tx.insert(courses).values({
            id: course.id, tenant_id: schoolId, name: course.name, term: course.term,
            description: course.description, owner_id: teacherId, status: 'active',
          }).onConflictDoUpdate({
            target: courses.id,
            set: {
              name: course.name,
              term: course.term,
              description: course.description,
              owner_id: teacherId,
              status: 'active',
              updated_at: new Date(),
            },
          })

          // 课次：按内容覆盖，不是 onConflictDoNothing。
          // 用 DoNothing 的话，改完 course-seeds.ts 再跑种子，库里还是旧标题与旧摘要——
          // 「改了没用」比「不能改」更难查。
          await tx.insert(topics).values(course.lessons.map((lesson) => ({
            id: lesson.id, tenant_id: schoolId, course_id: course.id, seq: lesson.seq,
            title: lesson.title, summary: lesson.summary, core_content: lesson.coreContent,
            theory_refs: lesson.theoryRefs, case_refs: lesson.caseRefs,
            target_abilities: lesson.abilities,
            study_media: lesson.studyMedia,
            mode_key: lesson.modeKey, status: 'ready',
          }))).onConflictDoUpdate({
            target: topics.id,
            // 用 excluded 而不是写死常量：一次插多行，每行的标题与摘要都不同，
            // 写死常量会把所有课次都改成同一个标题。
            set: {
              course_id: sql`excluded.course_id`,
              seq: sql`excluded.seq`,
              title: sql`excluded.title`,
              summary: sql`excluded.summary`,
              core_content: sql`excluded.core_content`,
              theory_refs: sql`excluded.theory_refs`,
              case_refs: sql`excluded.case_refs`,
              target_abilities: sql`excluded.target_abilities`,
              study_media: sql`excluded.study_media`,
              mode_key: sql`excluded.mode_key`,
              status: 'ready',
              updated_at: new Date(),
            },
          })

          const classId = course.classId
          await tx.insert(classes).values({
            id: classId, tenant_id: schoolId,
            name: `${course.name} 2026 级 1 班`, term: course.term,
            course_id: course.id, code: course.classCode, owner_id: teacherId, status: 'open',
          }).onConflictDoUpdate({
            // 库是旧的、班已经在时也要把 course_id 补上：那一列是后来才加的，
            // 老行是 NULL，而 NULL 的班在系统里等于「不上任何课」，四步都走不下去。
            target: classes.id,
            set: {
              name: `${course.name} 2026 级 1 班`,
              course_id: course.id,
              term: course.term,
              code: course.classCode,
              updated_at: new Date(),
            },
          })

          // 名册只给主线课：示范班要有学生能演示「学生扫码进来」。
          // 专题课只建班不建名册——它不是演示入口，塞几个假学生进去只会让人误以为有课在上。
          if (course.id === '33333333-3333-4333-8333-333333333333') {
            await tx.insert(enrollments).values([
              { student_no: 'demo01', student_name: '陈同学' },
              { student_no: 'demo02', student_name: '周同学' },
              { student_no: 'demo03', student_name: '吴同学' },
            ].map((student) => ({
              id: randomUUID(), tenant_id: schoolId, class_id: classId,
              student_no: student.student_no, student_name: student.student_name, status: 'active',
            }))).onConflictDoNothing({ target: [enrollments.class_id, enrollments.student_no] })
          }
        }

        // ── 演示账号：密码固定，专门给现场演示用 ──
        //
        // 为什么需要它：上面的 admin / teacher 密码是随机的（安全考虑），
        // 于是演示的人自己也进不去——开场第一步就要查密码，这在现场是不能接受的。
        // 这里单独建一个密码固定的账号，且只在开启了演示环境时创建。
        //
        // 安全边界：
        //   · 默认密码走 YXL_DEMO_PASSWORD，没设就用公开的 demo 口令——
        //     它是公开的，所以这个账号只授予「示范学校的校管」，
        //     不能碰平台设置、模型能力、其他学校。
        //   · YXL_DEMO_ACCOUNT=0 时完全不建，生产环境应设它。
        if (process.env.YXL_DEMO_ACCOUNT !== '0') {
          const demoEmail = (process.env.YXL_DEMO_EMAIL || 'demo@ouc.edu.cn').trim().toLowerCase()
          const demoPassword = process.env.YXL_DEMO_PASSWORD || 'Ouc@2026demo'
          const weakDemo = checkPasswordStrength(demoPassword)
          if (weakDemo) throw new Error(`YXL_DEMO_PASSWORD 不满足要求：${weakDemo}`)
          const [existingDemo] = await tx.select({ id: users.id }).from(users)
            .where(eq(users.email, demoEmail)).limit(1)
          let demoId = existingDemo?.id
          if (!demoId) {
            demoId = randomUUID()
            await tx.insert(users).values({
              id: demoId, email: demoEmail, name: '演示教师',
              password_hash: await hashPassword(demoPassword), status: 'active',
            })
          } else {
            // 已存在就把密码重置回演示口令：改了演示账号的密码会让现场演示直接失效，
            // 而它本来就是个公开口令的账号，重置没有安全损失。
            await tx.update(users).set({
              password_hash: await hashPassword(demoPassword),
              name: '演示教师',
            }).where(eq(users.id, demoId))
          }
          await tx.insert(memberships).values({
            id: randomUUID(), tenant_id: schoolId, user_id: demoId, role: 'tenant_admin', status: 'active',
          }).onConflictDoNothing({ target: [memberships.tenant_id, memberships.user_id] })
          demoCredential = { email: demoEmail, password: demoPassword }
        }
      }

      await tx.insert(topics).values({ id: '00000000-0000-4000-8000-000000000001', title: '市场营销 · 通用备课', status: 'draft' }).onConflictDoNothing({ target: topics.id })
      await tx.insert(theories).values(THEORY_SEEDS.map((theory) => ({ ...theory, id: randomUUID() }))).onConflictDoNothing({ target: [theories.tenant_id, theories.name] })
      await tx.insert(cases).values(CASE_SEEDS.map((item) => ({ ...item, id: randomUUID() }))).onConflictDoNothing({ target: [cases.tenant_id, cases.name] })
      await tx.insert(agents).values({
        id: randomUUID(), key: 'lesson_brief', name: '教学简报生成器', kind: 'generator',
        system_prompt: '你是市场营销教学设计师。以资料为依据设计简报，不虚构事实，不替学生回答课堂任务。',
        user_prompt: '资料：{{source}}\n介质：{{medium}}\n表达风格：{{style}}',
        force_prompt: '仅输出 JSON 对象，包含非空字符串 title（标题）、summary（情境与关键观察）、task（学生应完成的任务）。',
        contract_schema: { type: 'object', required: ['title', 'summary', 'task'], properties: {
          title: { type: 'string', minLength: 1 }, summary: { type: 'string', minLength: 1 }, task: { type: 'string', minLength: 1 },
        } },
      }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      await tx.insert(mediumDefs).values({ id: randomUUID(), key: 'lesson_brief', name: '教学简报', description: '把资料压成一份可直接印发的课堂简报：情境、关键观察与学生任务。', teaching_focus: '把「这条理论用在这个案例上要看什么」写成学生能照着做的任务。', container: 'json', generator_agent_key: 'lesson_brief', default_style_key: 'seminar', classroom: { minutes: 4, teacherAction: '课前印发，课上只讲任务那一段', studentAction: '读完写出自己认为最难判断的一步', evidence: '最难判断的一步', caveat: '只发不收就等于没发；必须收一句反馈。' } }).onConflictDoUpdate({ target: [mediumDefs.tenant_id, mediumDefs.key], set: { description: '把资料压成一份可直接印发的课堂简报：情境、关键观察与学生任务。', teaching_focus: '把「这条理论用在这个案例上要看什么」写成学生能照着做的任务。', classroom: { minutes: 4, teacherAction: '课前印发，课上只讲任务那一段', studentAction: '读完写出自己认为最难判断的一步', evidence: '最难判断的一步', caveat: '只发不收就等于没发；必须收一句反馈。' }, updated_at: new Date() }       })
      await tx.insert(agents).values({
        id: randomUUID(), key: 'theory_dialogue', name: '营销理论对话导师', kind: 'teaching',
        system_prompt: '以给定营销理论为依据，帮助学生理解适用前提和边界。引用已给出的证据，不编造市场数据，不替学生做决定。',
        user_prompt: '教学理论：{{theory}}\n学生问题：{{question}}',
        force_prompt: '只输出一个 JSON 对象。answer 为解释，followUp 为留给学生的追问，两者均须为非空字符串。',
        contract_schema: { type: 'object', required: ['answer', 'followUp'], properties: {
          answer: { type: 'string', minLength: 1 }, followUp: { type: 'string', minLength: 1 },
        } },
      }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })

      // ── 备课智能体：读得懂平台全部资产（介质 / 模式 / 理论体 / 人群 / 风格），
      //    按老师的一句想法出备课方案。只出方案不改库，确认后才 startPrep。──
      await tx.insert(agents).values({
        id: randomUUID(), key: PREP_PLANNER_AGENT.key, name: PREP_PLANNER_AGENT.name, kind: PREP_PLANNER_AGENT.kind,
        system_prompt: PREP_PLANNER_AGENT.system_prompt, user_prompt: PREP_PLANNER_AGENT.user_prompt,
        force_prompt: PREP_PLANNER_AGENT.force_prompt, contract_schema: PREP_PLANNER_AGENT.contract_schema,
        params: PREP_PLANNER_AGENT.params ?? {},
      }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })

      // ── 课堂投影主持：写投影屏上除二维码以外的那一屏内容
      //    （大标题 / 关键讨论问题 / 当堂互动 / 要形成的理论内容）──
      await tx.insert(agents).values({
        id: randomUUID(), key: CLASSROOM_HOST_AGENT.key, name: CLASSROOM_HOST_AGENT.name, kind: CLASSROOM_HOST_AGENT.kind,
        system_prompt: CLASSROOM_HOST_AGENT.system_prompt, user_prompt: CLASSROOM_HOST_AGENT.user_prompt,
        force_prompt: CLASSROOM_HOST_AGENT.force_prompt, contract_schema: CLASSROOM_HOST_AGENT.contract_schema,
        params: CLASSROOM_HOST_AGENT.params ?? {},
      }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })

      // ── 介质编队编排者：读「这一次课」，决定这一册每一份负责讲什么、
      //    给各自的生成器写什么要点。它不写正文，正文由各介质自己的生成器写。
      //    和备课智能体（prep_planner）分开：那个决定「备哪几份」，这个决定「每份写成什么」。──
      await tx.insert(agents).values({
        id: randomUUID(), key: KIT_PLANNER_AGENT.key, name: KIT_PLANNER_AGENT.name, kind: KIT_PLANNER_AGENT.kind,
        system_prompt: KIT_PLANNER_AGENT.system_prompt, user_prompt: KIT_PLANNER_AGENT.user_prompt,
        force_prompt: KIT_PLANNER_AGENT.force_prompt, contract_schema: KIT_PLANNER_AGENT.contract_schema,
        params: KIT_PLANNER_AGENT.params ?? {},
      }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })

      // ── 学习介质推荐者：读「这一次课的教学目标」，决定这次课配哪几份学习介质、
      //    每份服务哪一条目标。和 kit_planner 分开：kit_planner 管课堂介质（按阶段调度），
      //    这个只管课前课后自学的材料（全部可提前备好）。──
      await tx.insert(agents).values({
        id: randomUUID(), key: STUDY_MEDIA_PLANNER_AGENT.key, name: STUDY_MEDIA_PLANNER_AGENT.name, kind: STUDY_MEDIA_PLANNER_AGENT.kind,
        system_prompt: STUDY_MEDIA_PLANNER_AGENT.system_prompt, user_prompt: STUDY_MEDIA_PLANNER_AGENT.user_prompt,
        force_prompt: STUDY_MEDIA_PLANNER_AGENT.force_prompt, contract_schema: STUDY_MEDIA_PLANNER_AGENT.contract_schema,
        params: STUDY_MEDIA_PLANNER_AGENT.params ?? {},
      }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })

      // ── 课程总结者：每堂课最后一幕（课程总结）由它收口
      //    它逐条判定学习目标、把理论压成一句话、把方法拎出来单列 ──
      await tx.insert(agents).values({
        id: randomUUID(), key: COURSE_SYNTH_AGENT.key, name: COURSE_SYNTH_AGENT.name, kind: COURSE_SYNTH_AGENT.kind,
        system_prompt: COURSE_SYNTH_AGENT.system_prompt, user_prompt: COURSE_SYNTH_AGENT.user_prompt,
        force_prompt: COURSE_SYNTH_AGENT.force_prompt, contract_schema: COURSE_SYNTH_AGENT.contract_schema,
        params: COURSE_SYNTH_AGENT.params ?? {},
      }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })

      // ── 风格：视觉规范。
      //    设计规范本身是平台资产的一部分（管理端只读，没有教师编辑入口），
      //    所以种子会就地更新内置风格的规范文本——改进规范后存量库要跟上。
      //    但「默认风格」标记不动：那是使用者的选择，种子不该替人改。 ──
      for (const style of STYLE_SEEDS) {
        await tx.insert(styles).values({
          id: randomUUID(), key: style.key, name: style.name, description: style.description,
          palette: style.palette, design_spec: style.design_spec, is_default: Boolean(style.is_default),
        }).onConflictDoUpdate({
          target: [styles.tenant_id, styles.key],
          set: { name: style.name, description: style.description, palette: style.palette, design_spec: style.design_spec, updated_at: new Date() },
        })
      }

      // ── 介质资产：多容器 + 各自生成器 ──
      // 平台原生 10 种 + 从原系统迁移的 9 种精品，共 19 套「生成器 + 介质定义」。
      const allMediumAgents = [...MEDIUM_AGENTS, ...LEGACY_MEDIUM_AGENTS]
      const allMediumDefs = [...MEDIUM_DEFS, ...LEGACY_MEDIUM_DEFS]
      // 生成器提示词是教师可以在管理端改的，种子只补空缺（onConflictDoNothing），
      // 不覆盖已存在的版本——否则每次 seed 都会把教师的调参洗掉。
      for (const agent of allMediumAgents) {
        await tx.insert(agents).values({
          id: randomUUID(), key: agent.key, name: agent.name, kind: 'generator',
          system_prompt: agent.system_prompt, user_prompt: agent.user_prompt, force_prompt: agent.force_prompt,
          contract_schema: agent.contract_schema, params: agent.params,
        }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      }
      // 介质定义的「说明 / 教学定位 / 容器契约 / 课堂用法」是平台内置资产，种子就地更新；
      // 「生成器绑定 / 默认风格」是教师在管理端可以改的选择，种子只补空缺，不覆盖。
      for (const def of allMediumDefs) {
        await tx.insert(mediumDefs).values({
          id: randomUUID(), key: def.key, name: def.name, description: def.description,
          teaching_focus: def.teaching_focus, container: def.container,
          generator_agent_key: def.generator_agent_key, default_style_key: def.default_style_key,
          html_contract: def.html_contract ?? null, classroom: def.classroom ?? null,
        }).onConflictDoUpdate({
          target: [mediumDefs.tenant_id, mediumDefs.key],
          set: {
            name: def.name, description: def.description, teaching_focus: def.teaching_focus,
            container: def.container, html_contract: def.html_contract ?? null,
            classroom: def.classroom ?? null, updated_at: new Date(),
          },
        })
      }

      // ── 第二种模式：理论对话课（纯对话型编排，无结算世界）──
      await tx.insert(agents).values({
        id: randomUUID(), key: SEMINAR_AGENT.key, name: SEMINAR_AGENT.name, kind: SEMINAR_AGENT.kind,
        system_prompt: SEMINAR_AGENT.system_prompt, user_prompt: SEMINAR_AGENT.user_prompt,
        force_prompt: SEMINAR_AGENT.force_prompt, contract_schema: SEMINAR_AGENT.contract_schema,
        params: SEMINAR_AGENT.params,
      }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      await tx.insert(modes).values({
        id: randomUUID(), key: SEMINAR_MODE.key, name: SEMINAR_MODE.name, description: SEMINAR_MODE.description,
        pedagogy: SEMINAR_MODE.pedagogy, stages: SEMINAR_MODE.stages, world: null, event_strategy: null,
        objectives: SEMINAR_MODE.objectives,
      }).onConflictDoUpdate({
        // 模式是资产：改完 stages / objectives 再跑种子，库里必须跟上。
        // 用 DoNothing 时「改了没用」——比「不能改」更难查。
        target: [modes.tenant_id, modes.key],
        set: {
          stages: SEMINAR_MODE.stages,
          objectives: SEMINAR_MODE.objectives,
          updated_at: new Date(),
        },
      })

      // ── 第三种模式：方案评审课（无结算世界，但有可复算的分数）──
      for (const agent of [...CASE_REVIEW_AGENTS, CASE_CHAIR_AGENT]) {
        await tx.insert(agents).values({
          id: randomUUID(), key: agent.key, name: agent.name, kind: agent.kind,
          system_prompt: agent.system_prompt, user_prompt: agent.user_prompt, force_prompt: agent.force_prompt,
          contract_schema: agent.contract_schema, params: agent.params ?? {},
        }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      }
      await tx.insert(modes).values({
        id: randomUUID(), key: CASE_REVIEW_MODE.key, name: CASE_REVIEW_MODE.name, description: CASE_REVIEW_MODE.description,
        pedagogy: CASE_REVIEW_MODE.pedagogy, stages: CASE_REVIEW_MODE.stages, world: null, event_strategy: null,
        objectives: CASE_REVIEW_MODE.objectives,
      }).onConflictDoUpdate({
        target: [modes.tenant_id, modes.key],
        set: {
          stages: CASE_REVIEW_MODE.stages,
          objectives: CASE_REVIEW_MODE.objectives,
          updated_at: new Date(),
        },
      })

      // ── 虚拟教学实验：资产（智能体 / 角色 / 人群 / 模式）──
      for (const agent of EVALUATE_AGENTS) {
        await tx.insert(agents).values({
          id: randomUUID(), key: agent.key, name: agent.name, kind: agent.kind,
          system_prompt: agent.system_prompt, user_prompt: agent.user_prompt, force_prompt: agent.force_prompt,
          contract_schema: agent.contract_schema, params: agent.params ?? {},
        }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      }

      for (const agent of EXPERIMENT_AGENTS) {
        await tx.insert(agents).values({
          id: randomUUID(), key: agent.key, name: agent.name, kind: agent.kind,
          system_prompt: agent.system_prompt, user_prompt: agent.user_prompt, force_prompt: agent.force_prompt,
          contract_schema: agent.contract_schema, params: agent.params ?? {},
        }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      }

      for (const role of EXPERIMENT_ROLES) {
        await tx.insert(roles).values({
          id: randomUUID(), key: role.key, name: role.name, kind: role.kind, agent_key: role.agentKey,
          persona: role.persona ?? {}, visible_state: role.visibleState ?? [], strategy_vector: role.strategyVector ?? {},
          trigger: role.trigger ?? { when: 'always' }, theory_name: role.theoryName ?? null,
        }).onConflictDoNothing({ target: [roles.tenant_id, roles.key] })
      }

      const crowdSeed = 'mass_market:1'
      const generated = generateCrowdFromProfile(EXPERIMENT_CROWD_PROFILE, EXPERIMENT_CROWD_SIZE, crowdSeed)
      const members = generated.members
      console.log(
        `人群生成：${members.length} 人｜名额 ${generated.allocation.map((item) => `${item.label} ${item.size}`).join(' / ')}｜修补 相关性 ${generated.repairs.association} 次、配额 ${generated.repairs.quota} 次`,
      )
      const validity = reportValidityForMembers(members, EXPERIMENT_CROWD_PROFILE)
      console.log(`代表性：平均偏离 ${validity.meanTvd}（${validity.status}）｜${validity.summary}`)

      await tx.insert(crowds).values({
        id: randomUUID(), key: 'mass_market', name: '气泡茶饮大众市场',
        description: '一个真实感优先的分层市场：价格敏感型占近半，品质尝鲜型居中，品牌忠诚型是小盘但高价值。',
        size: members.length, members,
        sampling: { speakPerRound: 6, strategy: 'stratified' },
        aggregation: { conversion: 'pricing-propensity', labels: Object.fromEntries(EXPERIMENT_STRATA.map((item) => [item.key, item.label])) },
        agent_key: 'crowd_voice',
        profile: EXPERIMENT_CROWD_PROFILE,
      }).onConflictDoUpdate({
        target: [crowds.tenant_id, crowds.key],
        // 人群是平台内置的演示资产：画像改了，成员必须跟着重算，
        // 否则「代表性校验」会拿旧成员对不上新分布，学生看到的是假报警。
        set: {
          size: members.length,
          members,
          profile: EXPERIMENT_CROWD_PROFILE,
          updated_at: new Date(),
        },
      })

      await tx.insert(modes).values({
        id: randomUUID(), key: PRICING_MODE.key, name: PRICING_MODE.name, description: PRICING_MODE.description,
        pedagogy: PRICING_MODE.pedagogy, stages: PRICING_MODE.stages, world: PRICING_MODE.world,
        event_strategy: PRICING_MODE.eventStrategy,
        objectives: PRICING_MODE.objectives,
      }).onConflictDoUpdate({
        target: [modes.tenant_id, modes.key],
        set: {
          stages: PRICING_MODE.stages,
          objectives: PRICING_MODE.objectives,
          updated_at: new Date(),
        },
      })

      // ── 营销方案实验：共用人群与利益相关方，只补自己的发声者、理论体与模式 ──
      for (const agent of CAMPAIGN_AGENTS) {
        await tx.insert(agents).values({
          id: randomUUID(), key: agent.key, name: agent.name, kind: agent.kind,
          system_prompt: agent.system_prompt, user_prompt: agent.user_prompt, force_prompt: agent.force_prompt,
          contract_schema: agent.contract_schema, params: agent.params ?? {},
        }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      }

      for (const role of CAMPAIGN_ROLES) {
        await tx.insert(roles).values({
          id: randomUUID(), key: role.key, name: role.name, kind: role.kind, agent_key: role.agentKey,
          persona: role.persona ?? {}, visible_state: role.visibleState ?? [], strategy_vector: role.strategyVector ?? {},
          trigger: role.trigger ?? { when: 'always' }, theory_name: role.theoryName ?? null,
        }).onConflictDoNothing({ target: [roles.tenant_id, roles.key] })
      }

      await tx.insert(modes).values({
        id: randomUUID(), key: CAMPAIGN_MODE.key, name: CAMPAIGN_MODE.name, description: CAMPAIGN_MODE.description,
        pedagogy: CAMPAIGN_MODE.pedagogy, stages: CAMPAIGN_MODE.stages, world: CAMPAIGN_MODE.world,
        event_strategy: CAMPAIGN_MODE.eventStrategy,
        objectives: CAMPAIGN_MODE.objectives,
      }).onConflictDoUpdate({
        target: [modes.tenant_id, modes.key],
        set: {
          stages: CAMPAIGN_MODE.stages,
          objectives: CAMPAIGN_MODE.objectives,
          updated_at: new Date(),
        },
      })

      // ── 三堂完整案例课 ──
      //
      // 案例一与案例三共用 mass_market 人群（同一个引擎、同一批人，差别只在决策维度与编排）；
      // 案例二有自己的 240 人人群——这是「换资产就是换课」最直接的证明：
      // 同一个结算引擎，换人群画像、换角色、换阶段编排，零代码改动就是另一门课。
      for (const agent of [...CASE1_AGENTS, ...CASE2_AGENTS, ...CASE3_AGENTS]) {
        await tx.insert(agents).values({
          id: randomUUID(), key: agent.key, name: agent.name, kind: agent.kind,
          system_prompt: agent.system_prompt, user_prompt: agent.user_prompt, force_prompt: agent.force_prompt,
          contract_schema: agent.contract_schema, params: agent.params ?? {},
        }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      }

      for (const role of [...CASE1_ROLES, ...CASE2_ROLES, ...CASE3_ROLES]) {
        await tx.insert(roles).values({
          id: randomUUID(), key: role.key, name: role.name, kind: role.kind, agent_key: role.agentKey,
          persona: role.persona ?? {}, visible_state: role.visibleState ?? [], strategy_vector: role.strategyVector ?? {},
          trigger: role.trigger ?? { when: 'always' }, theory_name: role.theoryName ?? null,
        }).onConflictDoNothing({ target: [roles.tenant_id, roles.key] })
      }

      // 案例二的人群：240 人的便利店常客。
      // 与 mass_market 的差别是结构性的——价格敏感型只占四分之一，渠道是三元的（便利店/外卖/商超）。
      const case2Seed = 'convenience_regulars:1'
      const case2 = generateCrowdFromProfile(CASE2_CROWD_PROFILE, CASE2_CROWD_SIZE, case2Seed)
      const case2Validity = reportValidityForMembers(case2.members, CASE2_CROWD_PROFILE)
      console.log(
        `案例二人群：${case2.members.length} 人｜名额 ${case2.allocation.map((item) => `${item.label} ${item.size}`).join(' / ')}`,
      )
      console.log(`案例二代表性：平均偏离 ${case2Validity.meanTvd}（${case2Validity.status}）｜${case2Validity.summary}`)

      await tx.insert(crowds).values({
        id: randomUUID(), key: 'convenience_regulars', name: '便利店自有品牌目标客群',
        description: '240 人的小样本：上班族与送礼型占多数，学生省钱党只占四分之一。渠道是三元的（便利店/外卖/商超），铺错渠道的人根本不会遇见你。',
        size: case2.members.length, members: case2.members,
        sampling: { speakPerRound: 6, strategy: 'stratified' },
        aggregation: { conversion: 'campaign-choice', labels: Object.fromEntries(CASE2_STRATA.map((item) => [item.key, item.label])) },
        // 发声者跟着人群走：换人群就换说话方式，不需要改代码
        agent_key: 'case2_voice',
        profile: CASE2_CROWD_PROFILE,
      }).onConflictDoUpdate({
        target: [crowds.tenant_id, crowds.key],
        set: {
          description: '240 人的小样本：上班族与送礼型占多数，学生省钱党只占四分之一。渠道是三元的（便利店/外卖/商超），铺错渠道的人根本不会遇见你。',
          size: case2.members.length, members: case2.members, profile: CASE2_CROWD_PROFILE, updated_at: new Date(),
        },
      })

      for (const mode of [CASE1_MODE, CASE2_MODE, CASE3_MODE]) {
        // 按内容覆盖而不是 onConflictDoNothing：模式是资产，资产改了就要能重灌。
        // 用 DoNothing 时，改完 case-seeds.ts 再跑种子，库里还是旧编排——
        // 「改了没用」比「不能改」更难查。
        await tx.insert(modes).values({
          id: randomUUID(), key: mode.key, name: mode.name, description: mode.description,
          pedagogy: mode.pedagogy, stages: mode.stages, world: mode.world,
          scenario: (mode as { scenario?: unknown }).scenario ?? null,
          event_strategy: mode.eventStrategy,
          objectives: (mode as { objectives?: unknown }).objectives ?? null,
        }).onConflictDoUpdate({
          target: [modes.tenant_id, modes.key],
          set: {
            name: mode.name,
            description: mode.description,
            pedagogy: mode.pedagogy,
            stages: mode.stages,
            world: mode.world,
            scenario: (mode as { scenario?: unknown }).scenario ?? null,
            event_strategy: mode.eventStrategy,
            objectives: (mode as { objectives?: unknown }).objectives ?? null,
            updated_at: new Date(),
          },
        })
      }

      // ── 三个新模式：证据质证课 / 判断下注课 / 反事实拆解课 ──
      //
      // 三者都是「换一种教学关系」而不是「换一个市场」：
      //   质证课   学生不当作者，当出庭质证的人，判分由公开规则算
      //   下注课   先下注再决策，偏差由系统记成序列（复用营销方案引擎）
      //   反事实   同一个决策在两个世界里各结算一次，差值由代码算
      // 模式按内容覆盖而不是 DoNothing：改了种子要能重灌，否则「改了没用」。
      for (const agent of [TRIAL_DEFENDER_AGENT, TRIAL_REFEREE_AGENT, ...BETTING_AGENTS, ...COUNTERFACTUAL_AGENTS]) {
        await tx.insert(agents).values({
          id: randomUUID(), key: agent.key, name: agent.name, kind: agent.kind,
          system_prompt: agent.system_prompt, user_prompt: agent.user_prompt, force_prompt: agent.force_prompt,
          contract_schema: agent.contract_schema, params: agent.params ?? {},
        }).onConflictDoNothing({ target: [agents.tenant_id, agents.key, agents.version] })
      }

      for (const mode of [
        { ...EVIDENCE_TRIAL_MODE, world: null as unknown, eventStrategy: null as unknown },
        { ...BETTING_MODE, eventStrategy: BETTING_MODE.eventStrategy },
        { ...COUNTERFACTUAL_MODE, world: null as unknown, eventStrategy: null as unknown },
      ]) {
        await tx.insert(modes).values({
          id: randomUUID(), key: mode.key, name: mode.name, description: mode.description,
          pedagogy: mode.pedagogy, stages: mode.stages, world: mode.world,
          event_strategy: mode.eventStrategy,
          objectives: mode.objectives,
        }).onConflictDoUpdate({
          target: [modes.tenant_id, modes.key],
          set: {
            name: mode.name,
            description: mode.description,
            pedagogy: mode.pedagogy,
            stages: mode.stages,
            world: mode.world,
            event_strategy: mode.eventStrategy,
            objectives: mode.objectives,
            updated_at: new Date(),
          },
        })
      }

      // ── 内置课程已备好的材料 ──
      //
      // 必须放在课程与课次之后：备课记录外键指向课次，课次不在库里就灌不进去。
      // 成品 id 用导出文件里那个，而不是重新生成：材料册与介质库的链接是按 id 寻址的，
      // 重灌一次换一批 id，收藏过的链接就全断了。
      if (builtinPreps.length) {
        const schoolTenantId = '11111111-1111-4111-8111-111111111111'
        const existingTopics = await tx.select({ id: topics.id }).from(topics)
        const topicIds = new Set(existingTopics.map((row) => row.id))

        for (const row of builtinPreps) {
          // 导出文件里的课次若不在库中（改了 course-seeds 删掉某次课），跳过而不是报错：
          // 少灌一份材料不该让整个种子失败，但结尾会把实际条数打出来。
          if (!topicIds.has(row.topicId)) continue

          await tx.insert(mediumInstances).values({
            id: row.instance.id,
            tenant_id: schoolTenantId,
            topic_id: row.topicId,
            medium_key: row.instance.mediumKey,
            title: row.instance.title,
            content: row.instance.content,
            generator_agent_key: row.instance.generatorAgentKey,
            generator_agent_version: row.instance.generatorAgentVersion,
            style_key: row.instance.styleKey,
            params: row.instance.params,
            version: 1,
            status: 'generated',
          }).onConflictDoUpdate({
            target: mediumInstances.id,
            set: {
              topic_id: sql`excluded.topic_id`,
              medium_key: sql`excluded.medium_key`,
              title: sql`excluded.title`,
              content: sql`excluded.content`,
              generator_agent_key: sql`excluded.generator_agent_key`,
              generator_agent_version: sql`excluded.generator_agent_version`,
              style_key: sql`excluded.style_key`,
              params: sql`excluded.params`,
              status: 'generated',
              updated_at: new Date(),
            },
          })

          await tx.insert(lessonPreps).values({
            id: randomUUID(),
            tenant_id: schoolTenantId,
            topic_id: row.topicId,
            scope: row.scope ?? 'classroom',
            stage_key: row.stageKey,
            medium_key: row.mediumKey,
            medium_instance_id: row.instance.id,
            status: 'generated',
            intent: row.intent,
            params: row.params,
          }).onConflictDoUpdate({
            // 唯一索引是（课次 + 介质类别 + 阶段 + 介质）：重灌时按这个键覆盖，而不是按 id。
            // 按 id 覆盖的话，导出文件里换了一批成品 id，库里就会多出一条指向新成品的旧记录，
            // 同一槽位两条备课——材料册会显示两份，其中一份点进去是空的。
            // 类别必须进键：学习介质的 stage_key 恒为 'study'，不带类别会和课堂阶段撞槽。
            target: [lessonPreps.topic_id, lessonPreps.scope, lessonPreps.stage_key, lessonPreps.medium_key],
            set: {
              medium_instance_id: sql`excluded.medium_instance_id`,
              status: 'generated',
              error: null,
              intent: sql`excluded.intent`,
              params: sql`excluded.params`,
              updated_at: new Date(),
            },
          })
          seededPreps += 1
        }
      }
    })
    console.log(`知识种子：${THEORY_SEEDS.length} 条理论、${CASE_SEEDS.length} 条案例；同时初始化备课主题、智能体、介质、风格，介质生成器（教学页 / 讲稿）、以及定价决策实验与营销方案实验两个模式的全部资产（智能体人格、角色、${EXPERIMENT_CROWD_SIZE} 人分层人群、模式编排）。重复执行不覆盖现有记录。`)
    if (builtinPreps.length) {
      // 少了要吵：导出文件里有 24 份、库里只灌进 20 份，多半是 course-seeds 删了课次，
      // 而线上的教师只会看到「这次课少了一册」，查不到是种子漏的。
      const gap = builtinPreps.length - seededPreps
      console.log(gap
        ? `内置课程备课：灌入 ${seededPreps} / ${builtinPreps.length} 份（${gap} 份的课次不在库中，已跳过——检查 course-seeds.ts 是否删了课次）`
        : `内置课程备课：灌入 ${seededPreps} 份已备材料（材料册开箱可用，无需现场生成）。`)
    } else {
      console.log('内置课程备课：未找到 src/content/generated/builtin-preps.json，本次只建课程与课次，材料需在备课台生成。')
    }
    if (credentials.length) {
      console.log('\n── 首次生成的管理员账号（请记录，密码只在这里出现一次）──')
      for (const item of credentials) {
        console.log(`  ${item.label}\n    邮箱：${item.email}\n    密码：${item.password}`)
      }
      console.log('  可用 YXL_ADMIN_EMAIL / YXL_ADMIN_PASSWORD 等环境变量指定，避免每次随机。')
    } else {
      console.log('\n已有管理员账号，未改动其密码。')
    }
    if (demoCredential) {
      console.log(`\n── 演示账号（口令固定，登录页有「一键演示登录」按钮）──`)
      console.log(`  邮箱：${demoCredential.email}\n  密码：${demoCredential.password}`)
      console.log('  它只属于示范学校，碰不到平台设置与模型能力。设 YXL_DEMO_ACCOUNT=0 可不创建。')
    }
  } finally {
    await closeDb()
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
