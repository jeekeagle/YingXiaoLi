// ---------------------------------------------------------------------------
// 资料包：把「这一局到此刻为止发生了什么」写成生成器能读的 JSON
//
// 这个函数被两处调用，而它们必须产出完全一致的结果：
//
//   1. 运行时供给（stage-supply.startStageSupply）——学生踏入阶段时现场生成
//   2. 备课包（lesson-prep.startPrep）——教师课前预生成，传入 round = 0 的空状态
//
// 所以它单独成一个模块，而不是留在 stage-supply 里。如果两处各写一份，
// 迟早会出现「备的材料和现场生成的对不上」：学生看到一份讲 600 人市场的材料，
// 另一份讲 240 人，而他上的是同一堂课。
//
// 为什么不是 course-brief 而是 session-brief：资料的主体是「会话」，
// 不是「课程」。课程给的是背景（行业、产品、基准价），会话给的是事实
// （你上一轮投了多少、谁没买）。介质与结算绑定的那条链路就架在这里。
//
// ── 为什么还要一份 lesson（课次）资料 ──
//
// 只给会话事实有一个致命的后果：同一个模式上两次课，材料会长得一模一样。
// 「定价决策实验」第 3 次课讲边际成本、第 7 次课讲渠道冲突，两次课的
// 模式、市场、人群完全相同，于是备出来的简报是同一份——
// 教师在课程页上写的摘要、勾的理论与案例，生成器一个字都没读到。
//
// 那不是「材料不够丰富」，那是课程这一层白建了：topics 表的
// summary / theory_refs / case_refs / core_content 四列存着教师排课的全部
// 内容，却没有任何一条链路把它们送到生成器面前。
//
// 所以 lesson 是可选入参：有就拼进资料包，没有（学生从模式列表直接进来）
// 资料包退化成原来那一支，不会因此报错。
// ---------------------------------------------------------------------------

import type { Stage, WorldState } from '../types'
import type { SessionScenario } from '../experiment/scenario'

/** 这次课绑定的理论 / 案例条目：按名称从知识库里查出来的原文 */
export interface LessonAssetRef {
  name: string
  /** 理论：它回答什么问题 / 案例：哪家公司、什么处境 */
  gist: string
  /** 关键要点（框架步骤名 / 决策点问题），给生成器当骨架用 */
  points: string[]
}

export interface LessonContext {
  /** 这次课的第几次 + 标题，例如「第 3 次课 · 定价与渠道」 */
  label: string
  courseName?: string | null
  summary?: string | null
  /** 教师为这次课写的核心内容（Markdown） */
  coreContent?: string | null
  /** 这次课点名要用的理论（查库后的原文摘要） */
  theories?: LessonAssetRef[]
  /** 这次课点名要用的案例（查库后的原文摘要） */
  cases?: LessonAssetRef[]
  /** 这次课要练的能力 [{ name, weight }] */
  abilities?: { name: string; weight: number }[]
}

export function buildSessionBrief(input: {
  modeName: string
  modeDescription?: string | null
  pedagogy?: string | null
  scenario: SessionScenario
  state: WorldState
  totalRounds: number
  stage: Stage
  crowdSize: number
  strataLabels: Record<string, string>
  /** 这次课的内容：课次摘要、绑定的理论与案例。没传就不拼这一段 */
  lesson?: LessonContext | null
}): Record<string, unknown> {
  const { scenario, state } = input
  const last = state.history[state.history.length - 1]

  const base = {
    kind: '本堂课的事实',
    课程: input.modeName,
    课程说明: input.modeDescription ?? '',
    教学法: input.pedagogy ?? '',
    阶段: input.stage.title,
    阶段任务: input.stage.guidance ?? '',
    市场: {
      行业: scenario.industry ?? '',
      产品: scenario.product ?? '',
      基准价: scenario.basePrice,
      单位成本: scenario.unitCost,
      每轮预算: scenario.budget,
      人群规模: input.crowdSize,
    },
    进度: {
      已完成轮次: state.round,
      总轮次: input.totalRounds,
    },
  }

  // 课次内容：只有教师真的填了才拼进来。空着还硬拼一段「本次课内容：无」，
  // 生成器会认真地把「无」当成教学内容写进材料里。
  const lesson = lessonBlock(input.lesson)

  if (!last) {
    return {
      ...base,
      ...lesson,
      当前状况: '学生还没有提交任何方案。这是他进入实验的第一眼。',
      任务: '把市场的基本结构与本阶段要做的判断讲清楚，不要剧透后面几轮会出现什么结果。',
    }
  }

  const decision = last.decision as Record<string, unknown>
  const after = last.after as Record<string, number>

  return {
    ...base,
    ...lesson,
    上一轮方案: decision,
    上一轮结算: {
      转化率: after.conversionRate ?? 0,
      销量: after.units ?? 0,
      收入: after.revenue ?? 0,
      利润: after.profit ?? 0,
      买我占比: after.meShare ?? after.conversionRate ?? 0,
      买竞品占比: after.rivalShare ?? 0,
      都不买占比: after.exitShare ?? 0,
      认知度: after.awareness ?? 0,
    },
    当前状况: `学生已完成 ${state.round} 轮，第 ${state.round + 1} 轮尚未提交。`,
    任务: '把上一轮的结果翻译成「下一步该动什么」。不许替学生做决定，只把因果讲清楚。',
  }
}

/**
 * 课次资料块。每一段都判空后才拼：教师只填了摘要就只给摘要，
 * 不为了「结构完整」补一串空字段。
 *
 * 字段名用中文直白写法，与上面那些字段同一个理由：
 * 生成器读的是整包 JSON，字段名写清楚比藏在嵌套结构里更可能被真的采纳。
 *
 * 导出给学习介质资料包（study-media）复用：两类介质的课次内容必须
 * 一字不差地相同。各自拼一遍，迟早出现「课堂材料说这条理论叫 A、
 * 课后阅读说它叫 B」，而学生读的是同一节课的两份材料。
 */
export function lessonBlock(lesson?: LessonContext | null): Record<string, unknown> {
  if (!lesson) return {}
  const block: Record<string, unknown> = { 本次课: lesson.label }
  if (lesson.courseName) block['所属课程'] = lesson.courseName
  if (lesson.summary?.trim()) block['本次课摘要'] = lesson.summary.trim()
  if (lesson.coreContent?.trim()) block['本次课核心内容'] = lesson.coreContent.trim()

  const theories = (lesson.theories ?? []).filter((item) => item.name && item.gist)
  if (theories.length) {
    block['本次课指定理论'] = theories.map((item) => ({
      名称: item.name,
      核心问题: item.gist,
      框架要点: item.points,
    }))
    block['理论使用要求'] =
      '本次课只围绕上面这几条理论展开。要用学生自己会遇到的那个判断来讲，' +
      '不要把理论讲成名词解释；材料里出现「理论」二字时，指的必须是上面这几条之一。'
  }

  const cases = (lesson.cases ?? []).filter((item) => item.name && item.gist)
  if (cases.length) {
    block['本次课指定案例'] = cases.map((item) => ({
      名称: item.name,
      处境: item.gist,
      决策点: item.points,
    }))
    block['案例使用要求'] =
      '案例只作参照与对照：学生要拿自己的决策去和它比，而不是复述它的结局。' +
      '不要把案例结局当成标准答案写进材料。'
  }

  const abilities = (lesson.abilities ?? []).filter((item) => item.name?.trim())
  if (abilities.length) {
    block['本次课要练的能力'] = abilities
      .map((item) => `${item.name}（权重 ${item.weight}）`)
      .join('、')
  }
  return block
}
