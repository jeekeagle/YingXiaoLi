// ---------------------------------------------------------------------------
// 备课包的确定性测试（不依赖数据库与网络）
//
// 重点覆盖三件「算错了整门功能就白做」的事：
//
//   1. 可备判据：哪些阶段能提前备。判错了就会出现两种坏结果——
//      把课程内容备成通用稿（诊断书与学生自己的结果无关），或者
//      让教师花 200 秒生成一份学生永远走不到的材料。
//   2. 可备清单：教师能勾的东西只能来自这里，清单错了界面上就会列出不可备的槽位。
//   3. 资料包一致性：备课用的资料必须与运行时第一档阶段用的是同一份，
//      否则学生看到的市场规模和这门课的实际规模对不上。
// ---------------------------------------------------------------------------

import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPrepBrief, firstSettledIndex, isPreparable, preparableSlots } from '../src/core/medium/lesson-prep'
import { describeCandidates, normalizePlanOutput } from '../src/core/medium/prep-plan'
import { DEFAULT_SCENARIO } from '../src/core/experiment/scenario'
import type { Stage } from '../src/core/types'

const stage = (key: string, extra: Partial<Stage> = {}): Stage => ({
  key,
  title: `${key} 幕`,
  agents: [],
  ...extra,
})

/** 定价实验的阶段骨架：brief（无人群）→ decide（带人群）→ review */
const PRICING: Stage[] = [
  stage('brief', { media: ['lesson_brief'] }),
  stage('decide', { crowds: ['mass_market'] }),
  stage('review', { media: ['case_debrief'] }),
]

/** 案例评审骨架：四幕，两幕带介质，第一幕之前还有一幕对话 */
const CASE: Stage[] = [
  stage('probe'),
  stage('brief', { media: ['cheat_sheet'] }),
  stage('decide', { crowds: ['mass_market'], media: ['question_deck'] }),
  stage('diagnose', { media: ['infographic'] }),
]

// ── 可备判据 ──────────────────────────────────────────────────────────────

test('第一次结算之前可备，之后不可备', () => {
  assert.equal(isPreparable(PRICING, 'brief'), true)
  assert.equal(isPreparable(PRICING, 'decide'), false)
  assert.equal(isPreparable(PRICING, 'review'), false)
})

test('判据是「阶段带不带人群」，不是「阶段排第几」', () => {
  // probe 没有人群、也没有介质，但它仍在第一档，所以判据认它
  assert.equal(isPreparable(CASE, 'probe'), true)
  assert.equal(isPreparable(CASE, 'brief'), true)
  assert.equal(isPreparable(CASE, 'decide'), false)
  // 判断依据是它排在带人群的 decide 之后，而不是它自己没人群
  assert.equal(isPreparable(CASE, 'diagnose'), false)
})

test('第一幕就带人群时一个阶段都不可备', () => {
  const stages = [stage('decide', { crowds: ['mass_market'], media: ['lesson_brief'] }), stage('review')]
  assert.equal(firstSettledIndex(stages), 0)
  assert.equal(isPreparable(stages, 'decide'), false)
  assert.equal(isPreparable(stages, 'review'), false)
  assert.deepEqual(preparableSlots(stages), [])
})

test('全程不带人群的对话型模式，所有阶段都可备', () => {
  const stages = [stage('a', { media: ['lesson_brief'] }), stage('b', { media: ['question_deck'] })]
  assert.equal(firstSettledIndex(stages), stages.length)
  assert.equal(isPreparable(stages, 'a'), true)
  assert.equal(isPreparable(stages, 'b'), true)
})

test('停用的阶段不参与判据计算', () => {
  // decide 停用后，brief 之后的第一档变成 review 之前——但 review 没有人群，
  // 于是整门课都落在第一档之前
  const stages = [
    stage('brief', { media: ['lesson_brief'] }),
    stage('decide', { crowds: ['mass_market'], enabled: false }),
    stage('review', { media: ['case_debrief'] }),
  ]
  assert.equal(isPreparable(stages, 'brief'), true)
  assert.equal(isPreparable(stages, 'review'), true)
})

test('不存在的阶段不可备', () => {
  assert.equal(isPreparable(PRICING, 'nonexistent'), false)
})

// ── 可备清单 ──────────────────────────────────────────────────────────────

test('清单只列第一档里声明了介质的阶段', () => {
  const slots = preparableSlots(PRICING)
  assert.equal(slots.length, 1)
  assert.equal(slots[0].stageKey, 'brief')
  assert.deepEqual(slots[0].mediumKeys, ['lesson_brief'])
})

test('清单不含第二档的介质——备了也用不上', () => {
  const slots = preparableSlots(CASE)
  const stageKeys = slots.map((slot) => slot.stageKey)
  assert.deepEqual(stageKeys, ['brief'])
  // decide 的 question_deck 与 diagnose 的 infographic 都不该出现
  const allMedia = slots.flatMap((slot) => slot.mediumKeys)
  assert.equal(allMedia.includes('question_deck'), false)
  assert.equal(allMedia.includes('infographic'), false)
})

test('清单跳过没有声明介质的阶段', () => {
  const slots = preparableSlots(CASE)
  assert.equal(slots.some((slot) => slot.stageKey === 'probe'), false)
})

// ── 资料包 ──────────────────────────────────────────────────────────────

const briefOf = (stageRow: Stage, intent?: string) =>
  buildPrepBrief({
    modeName: '定价与渠道实验',
    modeDescription: '用三向效用选择看价格弹性',
    pedagogy: '体验式学习',
    scenario: DEFAULT_SCENARIO,
    stage: stageRow,
    crowdSize: 600,
    strataLabels: { price_sensitive: '价格敏感型' },
    totalRounds: 4,
    intent,
  })

test('备课资料包是「还没有提交任何方案」那一支', () => {
  const brief = briefOf(PRICING[0])
  assert.equal(brief.kind, '本堂课的事实')
  assert.equal(brief.阶段, 'brief 幕')
  // 空状态：不该出现上一轮方案或结算
  assert.equal('上一轮方案' in brief, false)
  assert.equal('上一轮结算' in brief, false)
  assert.match(String(brief.当前状况), /还没有提交任何方案/)
})

test('备课资料包带上市场刻度与人群规模', () => {
  const brief = briefOf(PRICING[0]) as { 市场: Record<string, number | string>; 进度: Record<string, number> }
  assert.equal(brief.市场.基准价, DEFAULT_SCENARIO.basePrice)
  assert.equal(brief.市场.单位成本, DEFAULT_SCENARIO.unitCost)
  assert.equal(brief.市场.人群规模, 600)
  // 课前还没跑，已完成轮次必须是 0
  assert.equal(brief.进度.已完成轮次, 0)
  assert.equal(brief.进度.总轮次, 4)
})

test('教师意图放在最外层且不覆盖原有字段', () => {
  const brief = briefOf(PRICING[0], '  重点讲渠道错配带来的流失  ') as Record<string, unknown>
  assert.equal(brief.教师意图, '重点讲渠道错配带来的流失')
  assert.match(String(brief.意图说明), /优先级高于/)
  // 原有资料不能因为加了意图就丢
  assert.equal(brief.阶段, 'brief 幕')
  assert.ok(brief.市场)
})

test('没有意图时不塞空字段', () => {
  const brief = briefOf(PRICING[0], '   ') as Record<string, unknown>
  assert.equal('教师意图' in brief, false)
  assert.equal('意图说明' in brief, false)
})

// ── 备课智能体的方案收口 ──────────────────────────────────────────────────

const PLAN_CANDIDATES = [
  {
    stageKey: 'brief',
    stageTitle: '一、情境与约束',
    mediumKey: 'lesson_brief',
    mediumName: '教学简报',
    container: 'json' as const,
    teachingFocus: '把理论用在这个案例上要看什么写成任务',
    classroom: { minutes: 4, teacherAction: '课前印发', studentAction: '写出最难判断的一步' },
    defaultStyleKey: 'seminar',
    status: 'empty' as const,
  },
  {
    stageKey: 'brief',
    stageTitle: '一、情境与约束',
    mediumKey: 'cheat_sheet',
    mediumName: '速查卡',
    container: 'html' as const,
    teachingFocus: '把判断要点压成一页',
    classroom: null,
    defaultStyleKey: 'swiss-grid',
    status: 'generated' as const,
  },
]

const PLAN_STYLES = [
  { key: 'seminar', name: '研讨导向', isDefault: true },
  { key: 'swiss-grid', name: '瑞士网格' },
]

test('方案收口：模型推荐的合法槽位与风格原样保留', () => {
  const { draft, notes } = normalizePlanOutput({
    raw: {
      slots: [{ slotKey: 'brief|lesson_brief', reason: '先把情境与任务讲清楚' }],
      intent: '重点讲渠道错配',
      styleKey: 'swiss-grid',
      summary: '备一份简报打底',
    },
    candidates: PLAN_CANDIDATES,
    styles: PLAN_STYLES,
  })
  assert.equal(notes.length, 0)
  assert.equal(draft.slots.length, 1)
  assert.equal(draft.slots[0].stageKey, 'brief')
  assert.equal(draft.slots[0].mediumKey, 'lesson_brief')
  assert.equal(draft.slots[0].reason, '先把情境与任务讲清楚')
  assert.equal(draft.intent, '重点讲渠道错配')
  assert.equal(draft.styleKey, 'swiss-grid')
  assert.equal(draft.summary, '备一份简报打底')
})

test('方案收口：越界槽位被拦下并写明，不让老师点到必然失败的按钮', () => {
  const { draft, notes } = normalizePlanOutput({
    raw: {
      // decide|question_deck 是「不可提前备」的槽位，decide|lesson_brief 甚至不在候选里
      slots: [
        { slotKey: 'decide|question_deck', reason: '不存在的槽位' },
        { slotKey: 'brief|lesson_brief', reason: '合法的那一份' },
      ],
      intent: '意图',
      styleKey: 'seminar',
      summary: '摘要',
    },
    candidates: PLAN_CANDIDATES,
    styles: PLAN_STYLES,
  })
  assert.equal(draft.slots.length, 1)
  assert.equal(draft.slots[0].mediumKey, 'lesson_brief')
  assert.equal(notes.some((note) => note.includes('不在可备范围')), true)
})

test('方案收口：模型一个可用槽位都没给出时，兜底只选未备的并说明', () => {
  const { draft, notes } = normalizePlanOutput({
    raw: { slots: [], intent: '意图', styleKey: 'seminar', summary: '摘要' },
    candidates: PLAN_CANDIDATES,
    styles: PLAN_STYLES,
  })
  // 已备好的 cheat_sheet 不进兜底：重做是老师的选择，不是默认行为
  assert.deepEqual(
    draft.slots.map((slot) => `${slot.stageKey}|${slot.mediumKey}`),
    ['brief|lesson_brief'],
  )
  assert.equal(notes.some((note) => note.includes('兜底')), true)
})

test('方案收口：不存在的风格改回默认风格并写明', () => {
  const { draft, notes } = normalizePlanOutput({
    raw: {
      slots: [{ slotKey: 'brief|lesson_brief', reason: '打底' }],
      intent: '意图',
      styleKey: 'no-such-style',
      summary: '摘要',
    },
    candidates: PLAN_CANDIDATES,
    styles: PLAN_STYLES,
  })
  assert.equal(draft.styleKey, 'seminar')
  assert.equal(notes.some((note) => note.includes('no-such-style')), true)
})

test('方案收口：降级时把「为什么是规则兜底」写进 notes', () => {
  const { draft, notes } = normalizePlanOutput({
    raw: null,
    candidates: PLAN_CANDIDATES,
    styles: PLAN_STYLES,
    degradedReason: '模型没有返回可用的方案结构',
  })
  assert.equal(draft.slots.length, 1)
  assert.equal(notes.some((note) => note.includes('模型没有返回可用的方案结构')), true)
})

test('候选清单把每种介质的教学定位、课堂用法与现状都交代清楚', () => {
  const text = describeCandidates(PLAN_CANDIDATES)
  assert.match(text, /slotKey: brief\|lesson_brief/)
  assert.match(text, /教学定位：把理论用在这个案例上要看什么写成任务/)
  assert.match(text, /课堂用法：4 分钟/)
  assert.match(text, /现状：未备/)
  assert.match(text, /现状：已备好/)
})
