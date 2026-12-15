// ---------------------------------------------------------------------------
// 把演示内容装配成表单可用的一键预设
//
// 演示数据写在 src/content/demo-presets.ts（纯数据，不依赖数据库），
// 这里负责把它和库里的真实记录对上：理论、案例按名称查出 id，
// 查不到就把这一条标成「未装配」——演示的人会看到明确提示，
// 而不是点下去什么都没发生。
//
// 为什么按名称而不是写死 id：种子重灌会重新生成 uuid，写死 id 的演示数据
// 会在某次重灌后全部失效，而名称是稳定的。
// ---------------------------------------------------------------------------

import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import type { DemoPreset } from '@/app/_components/quick-fill'
import {
  CAMPAIGN_DEMOS,
  CASE_DEMOS,
  EXPERIMENT_DEMOS,
  SEMINAR_DEMOS,
  WORKSHOP_DEMOS,
  type CampaignDemo,
  type CaseDemo,
  type ExperimentDemo,
  type SeminarDemo,
} from '@/content/demo-presets'

/** 定价实验：一键填满情境与学号，并直接开始 */
export async function buildExperimentDemos(): Promise<DemoPreset[]> {
  return EXPERIMENT_DEMOS.map((demo: ExperimentDemo) => ({
    key: demo.key,
    title: demo.title,
    summary: `已填好「${demo.title}」：${demo.tension}`,
    coachNote: demo.coachNote,
    // 开局只是建会话，没有不可逆后果，所以填完直接提交——这才叫一键演示。
    autoSubmit: true,
    fields: {
      // 模式也一起预选：插件里若有多个模式，不指定就会落到第一个，
      // 而演示要的就是「点了就进对的那门课」。
      mode: demo.modeKey ?? 'pricing_lab',
      studentId: demo.studentId,
      studentName: demo.studentName,
      problem: demo.problem,
      basePrice: demo.basePrice,
      baseDemand: demo.baseDemand,
      unitCost: demo.unitCost,
      budget: demo.budget,
    },
  }))
}

/**
 * 营销方案实验：一键填满情境并直接开始。
 *
 * 为什么要单独一组预设：这个模式的情境参数与定价实验不同——
 * 它有竞品定价，而且第一轮方案本身就要有立场（低价铺便利店 vs 高价走外卖），
 * 否则学生看到的第一个结果会是一堆「渠道买不到」，演示讲不出东西。
 */
export async function buildCampaignDemos(): Promise<DemoPreset[]> {
  return CAMPAIGN_DEMOS.map((demo) => ({
    key: demo.key,
    title: demo.title,
    summary: `已填好「${demo.title}」：${demo.tension}`,
    coachNote: demo.coachNote,
    autoSubmit: true,
    fields: {
      mode: 'campaign_lab',
      studentId: demo.studentId,
      studentName: demo.studentName,
      problem: demo.problem,
      basePrice: demo.basePrice,
      baseDemand: demo.baseDemand,
      unitCost: demo.unitCost,
      budget: demo.budget,
    },
  }))
}

/** 理论对话课：按理论名查 id，查不到就标未装配 */
export async function buildSeminarDemos(): Promise<DemoPreset[]> {
  const db = await getDb()
  const theories = await db
    .select({ id: schema.theories.id, name: schema.theories.name })
    .from(schema.theories)
    .where(eq(schema.theories.status, 'active'))

  return SEMINAR_DEMOS.map((demo: SeminarDemo): DemoPreset => {
    const theory = theories.find((item) => item.name === demo.theoryName)
    if (!theory) {
      return {
        key: demo.key,
        title: demo.title,
        unavailable: `演示内容未装配：知识库里没有「${demo.theoryName}」。执行一次 npm run db:seed 后重试。`,
        fields: {},
      }
    }
    return {
      key: demo.key,
      title: demo.title,
      summary: `已填好「${demo.title}」，关联理论「${demo.theoryName}」。`,
      coachNote: demo.coachNote,
      fields: {
        studentId: demo.studentId,
        studentName: demo.studentName,
        problem: demo.problem,
        theoryId: theory.id,
      },
    }
  })
}

/** 方案评审课：案例名可为空（表示自己写情境），非空时按名查 id */
export async function buildCaseDemos(): Promise<DemoPreset[]> {
  const db = await getDb()
  const cases = await db
    .select({ id: schema.cases.id, name: schema.cases.name })
    .from(schema.cases)
    .where(eq(schema.cases.status, 'active'))

  return CASE_DEMOS.map((demo: CaseDemo): DemoPreset => {
    let caseId = ''
    if (demo.caseName) {
      const found = cases.find((item) => item.name === demo.caseName)
      if (!found) {
        return {
          key: demo.key,
          title: demo.title,
          unavailable: `演示内容未装配：案例库里没有「${demo.caseName}」。执行一次 npm run db:seed 后重试。`,
          fields: {},
        }
      }
      caseId = found.id
    }
    return {
      key: demo.key,
      title: demo.title,
      summary: `已填好「${demo.title}」：${demo.tension}`,
      coachNote: demo.coachNote,
      fields: {
        caseId,
        brand: demo.brand,
        audience: demo.audience,
        positioning: demo.positioning,
        price: demo.price,
        unitCost: demo.unitCost,
        channelCut: demo.channelCut,
        budget: demo.budget,
        content: demo.content,
        ads: demo.ads,
        channel: demo.channel,
        targetCustomers: demo.targetCustomers,
        expectedRepeat: demo.expectedRepeat,
        risks: demo.risks,
        studentId: demo.studentId,
        studentName: demo.studentName,
      },
    }
  })
}

/** 介质工坊：资料按名查 id，查不到就标未装配 */
export async function buildWorkshopDemos(): Promise<DemoPreset[]> {
  const db = await getDb()
  const [theories, cases] = await Promise.all([
    db.select({ id: schema.theories.id, name: schema.theories.name }).from(schema.theories).where(eq(schema.theories.status, 'active')),
    db.select({ id: schema.cases.id, name: schema.cases.name }).from(schema.cases).where(eq(schema.cases.status, 'active')),
  ])

  // 一次性把介质、风格、生成器都查出来，避免每个预设各查一遍
  const [media, styles, generators] = await Promise.all([
    db.select({ key: schema.mediumDefs.key, generator: schema.mediumDefs.generator_agent_key }).from(schema.mediumDefs).where(eq(schema.mediumDefs.status, 'active')),
    db.select({ key: schema.styles.key }).from(schema.styles).where(eq(schema.styles.status, 'active')),
    db.select({ key: schema.agents.key, version: schema.agents.version })
      .from(schema.agents)
      .where(and(eq(schema.agents.status, 'active'), eq(schema.agents.kind, 'generator'))),
  ])

  return WORKSHOP_DEMOS.map((demo): DemoPreset => {
    const pool = demo.sourceKind === 'theory' ? theories : cases
    const source = pool.find((item) => item.name === demo.sourceName)
    const medium = media.find((item) => item.key === demo.mediumKey)
    const style = styles.find((item) => item.key === demo.styleKey)
    const generator = generators.find((item) => item.key === medium?.generator)

    if (!source) {
      return {
        key: demo.key,
        title: demo.title,
        unavailable: `演示内容未装配：知识库里没有${demo.sourceKind === 'theory' ? '理论' : '案例'}「${demo.sourceName}」。`,
        fields: {},
      }
    }
    if (!medium || !style || !generator) {
      return {
        key: demo.key,
        title: demo.title,
        unavailable: `演示内容未装配：缺少介质 ${demo.mediumKey}、风格 ${demo.styleKey} 或对应生成器。执行一次 npm run db:seed 后重试。`,
        fields: {},
      }
    }

    return {
      key: demo.key,
      title: demo.title,
      summary: `已填好「${demo.title}」。${demo.expect}`,
      fields: {
        source: `${demo.sourceKind}:${source.id}`,
        medium: demo.mediumKey,
        style: demo.styleKey,
        agent: `${generator.key}:${generator.version}`,
      },
    }
  })
}
