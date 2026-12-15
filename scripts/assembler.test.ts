import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  emptyStage,
  moveStage,
  removeStage,
  summarize,
  toggleStage,
  updateStage,
  validateStages,
  validateWorld,
  type AssemblerCatalog,
} from '../src/core/modes/assembler'
import { modeEntryHref, modeNature } from '../src/core/modes/routes'
import type { Stage } from '../src/core/types'

const catalog: AssemblerCatalog = {
  agents: [
    { key: 'coach', name: '教练', kind: 'teaching' },
    { key: 'crowd_voice', name: '人群代言', kind: 'crowd' },
    { key: 'brief_writer', name: '简报生成', kind: 'generator' },
  ],
  roles: [{ key: 'rival', name: '竞品总监', agentKey: 'coach' }],
  crowds: [{ key: 'price_sensitive', name: '价格敏感人群', size: 200 }],
  media: [{ key: 'lesson_brief', name: '课堂简报', size: 0 } as unknown as { key: string; name: string }],
}

const good: Stage[] = [
  { key: 'brief', title: '情境', agents: ['coach'], presentation: 'chat', transition: 'student', enabled: true },
  { key: 'decide', title: '定价决策', agents: ['crowd_voice'], crowds: ['price_sensitive'], presentation: 'workbench', transition: 'teacher', enabled: true },
]

const errors = (stages: Stage[]) => validateStages(stages, catalog).filter((issue) => issue.level === 'error')

test('正常编排没有问题', () => {
  assert.deepEqual(validateStages(good, catalog), [])
  assert.deepEqual(validateWorld(good, true), [])
})

test('一个阶段都没有是硬错', () => {
  const issues = validateStages([], catalog)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].level, 'error')
})

test('重复的阶段标识会让运行时分不清在哪一步', () => {
  const stages: Stage[] = [...good, { key: 'brief', title: '重复', agents: ['coach'] }]
  assert.ok(errors(stages).some((issue) => /同一个标识/.test(issue.message)))
})

test('阶段标识不合法要拦下', () => {
  assert.ok(errors([{ key: '阶段一', title: '情境', agents: ['coach'] }]).some((issue) => /标识不合法/.test(issue.message)))
  assert.ok(errors([{ key: '1st', title: '情境', agents: ['coach'] }]).some((issue) => /标识不合法/.test(issue.message)))
})

test('没有标题的阶段学生看不懂自己在哪', () => {
  assert.ok(errors([{ key: 'a1', title: '  ', agents: ['coach'] }]).some((issue) => /没有标题/.test(issue.message)))
})

test('引用不存在的资产是硬错，四类都查', () => {
  const stages: Stage[] = [
    {
      key: 'a1',
      title: '情境',
      agents: ['nobody'],
      roles: ['nobody'],
      crowds: ['nobody'],
      media: ['nobody'],
    },
  ]
  const messages = errors(stages).map((issue) => issue.message).join('|')
  assert.match(messages, /不存在的智能体 nobody/)
  assert.match(messages, /不存在的角色 nobody/)
  assert.match(messages, /不存在的人群 nobody/)
  assert.match(messages, /不存在的介质 nobody/)
})

test('全部阶段停用等于模式点开走不动', () => {
  const stages = good.map((stage) => ({ ...stage, enabled: false }))
  assert.ok(errors(stages).some((issue) => /所有阶段都停用了/.test(issue.message)))
})

test('没有任何智能体/角色/人群的阶段只是提醒，不是硬错', () => {
  const stages: Stage[] = [{ key: 'a1', title: '过渡', agents: [], transition: 'teacher' }]
  const issues = validateStages(stages, catalog)
  assert.equal(issues.filter((issue) => issue.level === 'error').length, 0)
  assert.ok(issues.some((issue) => issue.level === 'warn' && /空阶段/.test(issue.message)))
})

test('没有人交还给教师时提醒课堂节奏可能收不住', () => {
  const stages: Stage[] = [{ key: 'a1', title: '情境', agents: ['coach'], transition: 'student' }]
  assert.ok(validateStages(stages, catalog).some((issue) => issue.level === 'warn' && /交给教师放行/.test(issue.message)))
})

test('带世界却没有人群阶段，结算无人可算', () => {
  const stages: Stage[] = [{ key: 'a1', title: '情境', agents: ['coach'], transition: 'teacher' }]
  const issues = validateWorld(stages, true)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].level, 'error')
  assert.deepEqual(validateWorld(stages, false), [])
})

test('停用的阶段不算数（人群挂在停用阶段上等于没挂）', () => {
  const stages: Stage[] = [
    { key: 'a1', title: '情境', agents: ['coach'], crowds: ['price_sensitive'], enabled: false },
  ]
  assert.equal(validateWorld(stages, true).length, 1)
})

test('阶段移动：越界不动，正常移动改顺序', () => {
  const moved = moveStage(good, 0, 1)
  assert.deepEqual(moved.map((stage) => stage.key), ['decide', 'brief'])
  assert.equal(moveStage(good, 0, 0), good)
  assert.equal(moveStage(good, 5, 1), good)
  assert.deepEqual(moveStage(good, 1, 9).map((stage) => stage.key), ['brief', 'decide'])
})

test('停用/启用、改字段、删除都不改原数组', () => {
  const toggled = toggleStage(good, 0)
  assert.equal(toggled[0].enabled, false)
  assert.equal(good[0].enabled, true)
  assert.equal(toggleStage(toggled, 0)[0].enabled, true)

  const patched = updateStage(good, 1, { title: '改过的标题' })
  assert.equal(patched[1].title, '改过的标题')
  assert.equal(good[1].title, '定价决策')

  assert.equal(removeStage(good, 0).length, 1)
  assert.equal(good.length, 2)
})

test('新阶段骨架自带合法标识，加进去先体检通过一次', () => {
  const stage = emptyStage(2)
  assert.equal(stage.key, 'stage_3')
  assert.equal(stage.enabled, true)
  const issues = validateStages([...good, { ...stage, transition: 'teacher' }], catalog).filter(
    (issue) => issue.stageKey === stage.key && issue.level === 'error',
  )
  assert.deepEqual(issues, [])
})

test('汇总统计按阶段与智能体去重', () => {
  const stats = summarize(good, validateStages(good, catalog))
  assert.equal(stats.stages, 2)
  assert.equal(stats.enabled, 2)
  assert.equal(stats.agents, 2)
  assert.equal(stats.errors, 0)
})

test('未登记路由的模式也有入口：对话型带上自身 key，带世界的走实验', () => {
  assert.equal(modeEntryHref({ key: 'pricing_lab', world: { engine: 'pricing' } }), '/experiment')
  assert.equal(modeEntryHref({ key: 'theory_seminar' }), '/seminar')
  assert.equal(modeEntryHref({ key: 'channel_lab' }), '/seminar?mode=channel_lab')
  assert.equal(modeEntryHref({ key: 'new_pricing_lab', world: { engine: 'pricing' } }), '/experiment')
})

test('模式性质徽章：带世界 / 无结算有评分 / 纯对话三档', () => {
  assert.equal(modeNature({ key: 'pricing_lab', world: { engine: 'pricing' } }).label, '带结算世界')
  assert.equal(modeNature({ key: 'case_review' }).label, '无结算 · 有评分')
  assert.equal(modeNature({ key: 'channel_lab' }).label, '纯对话')
})
