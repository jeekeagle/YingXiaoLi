// ---------------------------------------------------------------------------
// 课程总结的确定性测试（不依赖数据库与网络）
//
// 这里守的是三件「错了就会把课教反」的事：
//   1. 目标清单必须完整：模型漏判的目标要补「未判定」，不能从清单里消失。
//      目标一旦可以静默消失，课程总结就退化成一段好听的话。
//   2. 越界的必须拦住：清单外的目标、这一课没挂的理论，一律丢掉并记账。
//   3. 不许编结论：结构化兜底只摆判定依据，不能说「已达成」。
// ---------------------------------------------------------------------------

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  describeObjectives,
  describeTheories,
  describeTotals,
  describeTrajectory,
  fallbackSummary,
  normalizeSummaryOutput,
  resolveObjectives,
  type CourseSummaryFacts,
} from '../src/core/summary/course-summary'
import { PRICING_OBJECTIVES, withSummaryStage } from '../src/content/learning-objectives'
import type { RoundRecord, Stage } from '../src/core/types'

const OBJECTIVES = PRICING_OBJECTIVES
const THEORIES = ['价格歧视理论', '锚定效应定价']
const CTX = { objectives: OBJECTIVES, theoryNames: THEORIES, stageTitles: { decide: '二、四轮决策' } }

test('目标判定：模型漏掉的目标补「未判定」，清单顺序不变', () => {
  const { content, notes } = normalizeSummaryOutput(
    {
      summary: '这一课把定价从「猜」变成了「按支付意愿分层」。',
      objectives: [
        { objectiveKey: 'pricing_wtp_layers', verdict: '达成', evidence: '第 2 轮把价格从 118 降到 96，价格敏感型转化从 8% 升到 21%。' },
      ],
      methods: [{ name: '先反事实再改', how: '结算后先写「如果只改投放会怎样」，再决定下一轮动哪个变量。' }],
      nextMove: { task: '下次面对新品类，先写三句话说明谁在为什么付钱。', why: '这是定价的起点。' },
      closing: '价格跟着支付意愿走。',
    },
    CTX,
  )
  assert.equal(content.objectives.length, OBJECTIVES.length)
  assert.equal(content.objectives[0].verdict, '达成')
  assert.equal(content.objectives[1].verdict, '未判定')
  // 未判定的那条要带上目标自带的判定依据，学生才能自己核对
  assert.equal(content.objectives[1].evidence, OBJECTIVES[1].evidence)
  assert.equal(notes.some((note) => note.includes('没有拿到有效判定')), true)
})

test('目标判定：清单外的目标被丢掉并记账', () => {
  const { content, notes } = normalizeSummaryOutput(
    {
      summary: '总结',
      objectives: [
        { objectiveKey: 'pricing_not_declared', verdict: '达成', evidence: '编的' },
        { objectiveKey: 'pricing_wtp_layers', verdict: '部分达成', evidence: '第 1 轮定价 118，价格敏感型只转 8%。' },
      ],
      methods: [{ name: '方法', how: '具体怎么做，写成一个动作。' }],
      nextMove: { task: '下一步动作', why: '理由' },
      closing: '收尾',
    },
    CTX,
  )
  assert.equal(notes.some((note) => note.includes('pricing_not_declared')), true)
  assert.equal(content.objectives.some((item) => item.objectiveKey === 'pricing_not_declared'), false)
})

test('理论收口：这一课没挂的理论不许出现', () => {
  const { content, notes } = normalizeSummaryOutput(
    {
      summary: '总结',
      objectives: OBJECTIVES.map((objective) => ({
        objectiveKey: objective.key,
        verdict: '部分达成',
        evidence: '第 1 轮到第 4 轮的转化率变化说明了这件事。',
      })),
      theories: [
        { name: '锚定效应定价', gist: '第一个数字锚定后面所有比较。', moment: '第 1 轮报价' },
        { name: '长尾理论', gist: '课外概念，不该出现。', moment: '—' },
      ],
      methods: [{ name: '方法', how: '具体怎么做，写成一个动作。' }],
      nextMove: { task: '下一步动作', why: '理由' },
      closing: '收尾',
    },
    CTX,
  )
  assert.deepEqual(content.theories.map((item) => item.name), ['锚定效应定价'])
  assert.equal(notes.some((note) => note.includes('长尾理论')), true)
})

test('方法为空视为降级：方法是这一课最高阶的产出', () => {
  const { degraded, notes } = normalizeSummaryOutput(
    {
      summary: '一段总结',
      objectives: [],
      methods: [],
      nextMove: { task: '', why: '' },
      closing: '收尾',
    },
    CTX,
  )
  assert.equal(degraded, true)
  assert.equal(notes.some((note) => note.includes('方法')), true)
})

test('结构化兜底：不编达成结论，只摆判定依据', () => {
  const facts: CourseSummaryFacts = {
    modeName: '定价决策实验',
    modeBrief: '四轮定价',
    objectives: OBJECTIVES,
    theories: [{ name: '锚定效应定价', coreQuestion: '第一眼价格如何影响后续判断', concepts: [] }],
    trajectory: '第 1 轮｜决策：价格 118 元｜结算：转化率 8.0%',
    emergent: '（无）',
    studentWords: '（无）',
    totals: '共 1 轮',
    rounds: 1,
  }
  const content = fallbackSummary(facts)
  assert.equal(content.objectives.length, OBJECTIVES.length)
  assert.equal(content.objectives.every((item) => item.verdict === '未判定'), true)
  // 兜底里出现的「方法」只能来自目标声明，不能凭空写一条
  const methodTexts = content.methods.map((item) => item.how)
  for (const text of methodTexts) {
    assert.equal(OBJECTIVES.some((objective) => objective.statement === text), true)
  }
  assert.match(content.summary, /没能生成/)
})

test('轨迹与合计：决策与结算逐轮成行，数字不改写', () => {
  const history: RoundRecord[] = [
    {
      round: 1,
      decision: { price: 118, campaignSpend: 0, serviceQuality: 0.6 },
      before: {},
      after: { conversionRate: 0.08, units: 48, revenue: 5664, profit: -320 },
      delta: {},
    },
    {
      round: 2,
      decision: { price: 96, campaignSpend: 400 },
      before: {},
      after: { conversionRate: 0.213, units: 128, revenue: 12288, profit: 3102 },
      delta: {},
    },
  ]
  const text = describeTrajectory(history)
  assert.match(text, /第 1 轮｜决策：价格 118 元、投放 ¥0、服务质量 0\.60/)
  assert.match(text, /转化率 8\.0%/)
  assert.match(text, /利润 ¥-320/)

  const totals = describeTotals(history)
  assert.match(totals, /共 2 轮/)
  assert.match(totals, /累计利润 ¥2782/)
  assert.match(totals, /最好的一轮是第 2 轮/)
  assert.match(totals, /最差的一轮是第 1 轮/)
})

test('目标清单为空时明确说出来，不假装有目标', () => {
  assert.equal(describeObjectives([], {}), '（这一课没有声明学习目标。）')
  assert.equal(describeTheories([]), '（这一课没有挂理论体。）')
  assert.match(describeObjectives(OBJECTIVES, { decide: '二、四轮决策' }), /\[pricing_wtp_layers\]/)
  assert.match(describeObjectives(OBJECTIVES, { decide: '二、四轮决策' }), /二、四轮决策/)
})

test('resolveObjectives：库里为空时退回内容侧声明', () => {
  assert.equal(resolveObjectives({ key: 'pricing_lab', objectives: null }).length, PRICING_OBJECTIVES.length)
  assert.equal(resolveObjectives({ key: 'no_such_mode', objectives: null }).length, 0)
  // 库里声明了就用库里的（教师可改）
  const custom = resolveObjectives({
    key: 'pricing_lab',
    objectives: [{ key: 'own', statement: '自定义目标', level: 'method', evidence: '自定义依据', stages: ['decide'] }],
  })
  assert.deepEqual(custom.map((item) => item.key), ['own'])
})

test('课程总结这一幕：追加在末尾、不重复、编号接着走', () => {
  const stages: Stage[] = [
    { key: 'brief', title: '一、情境与约束', agents: [] },
    { key: 'decide', title: '二、四轮决策', agents: [] },
    { key: 'review', title: '三、复盘与迁移', agents: [] },
  ]
  const withSummary = withSummaryStage(stages)
  assert.equal(withSummary.length, 4)
  assert.equal(withSummary[3].key, 'summary')
  assert.equal(withSummary[3].title, '四、课程总结')
  assert.deepEqual(withSummary[3].agents, ['course_synth'])
  // 幂等：已经有这一幕就不再追加一次
  assert.equal(withSummaryStage(withSummary).length, 4)
  // 不改动原数组
  assert.equal(stages.length, 3)
})
