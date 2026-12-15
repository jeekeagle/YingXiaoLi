// ---------------------------------------------------------------------------
// 课堂投影屏的确定性测试（不依赖数据库与网络）
//
// 覆盖两件「错了就会投在教室大屏上丢人」的事：
//   1. 进度状态：哪一幕算完成、哪一幕算当前。错一位，全班看到的就是错的幕。
//   2. 内容收口：大屏上字多一个字都乱——条数、空值、重复必须在这里拦住；
//      模型不可用时必须给出可读的兜底，并且带上一句「为什么是兜底」。
// ---------------------------------------------------------------------------

import test from 'node:test'
import assert from 'node:assert/strict'
import { buildProgress, normalizeBoardOutput } from '../src/core/classroom/board'
import type { Stage } from '../src/core/types'

const stage = (key: string, title: string): Stage => ({ key, title, agents: [] })

const STAGES = [stage('brief', '一、情境与约束'), stage('decide', '二、四轮方案'), stage('review', '三、复盘')]

test('进度状态：当前幕之前算完成，之后算未开始', () => {
  const progress = buildProgress(STAGES, 1)
  assert.deepEqual(
    progress.map((item) => `${item.key}:${item.state}`),
    ['brief:done', 'decide:current', 'review:todo'],
  )
})

test('进度状态：第一幕时没有已完成项', () => {
  const progress = buildProgress(STAGES, 0)
  assert.equal(progress[0].state, 'current')
  assert.equal(progress.filter((item) => item.state === 'done').length, 0)
})

test('内容收口：合法的模型输出原样保留（条数封顶）', () => {
  const { content, notes } = normalizeBoardOutput({
    raw: {
      headline: '先别急着定价格，先说清谁不买',
      stageNote: '每个人都写下自己第一轮的定价与理由。',
      questions: [
        { question: '同样是 12 元，为什么有人买有人不买？', hint: '看三类人群的价格敏感度' },
        { question: '你第一轮把流失归因给了什么？', hint: '别急着说价格' },
        { question: '第三条会被保留吗？' },
        { question: '第四条应该被截掉' },
      ],
      interaction: { prompt: '用一句话写下你此刻的判断', how: '写下来，等老师点名' },
      theory: [
        { name: '价格弹性', point: '不同人群对同一价格变化的反应强度不一样。' },
        { name: '锚定效应', point: '第一眼看到的价格会左右后面的判断。' },
      ],
    },
    stageTitle: '二、四轮方案',
    stageGuidance: '每一轮定五个变量…',
    theoryNames: [{ name: '价格理论体', theoryName: '价格弹性' }],
  })
  assert.equal(notes.length, 0)
  assert.equal(content.headline, '先别急着定价格，先说清谁不买')
  assert.equal(content.questions.length, 3)
  assert.equal(content.questions[0].hint, '看三类人群的价格敏感度')
  assert.equal(content.interaction.prompt, '用一句话写下你此刻的判断')
  assert.equal(content.theory.length, 2)
})

test('内容收口：模型不可用时降级为阶段导读，并写明原因', () => {
  const { content, notes } = normalizeBoardOutput({
    raw: null,
    stageTitle: '一、情境与约束',
    stageGuidance: '先读情境，写一句你认为最难判断的地方。',
    theoryNames: [{ name: '定位理论体', theoryName: '定位理论' }],
    degradedReason: '未配置可用的模型能力 llm',
  })
  assert.equal(content.headline, '一、情境与约束')
  assert.equal(content.stageNote, '先读情境，写一句你认为最难判断的地方。')
  assert.match(content.questions[0].question, /这一幕要回答：一、情境与约束/)
  assert.equal(content.interaction.prompt, '用一句话写下你此刻的判断。')
  assert.equal(content.theory[0].name, '定位理论')
  assert.equal(notes.some((note) => note.includes('未配置可用的模型能力 llm')), true)
})

test('内容收口：重复问题去重、空字段被拦住', () => {
  const { content } = normalizeBoardOutput({
    raw: {
      headline: '  ',
      stageNote: '',
      questions: [
        { question: '同一个问题' },
        { question: '同一个问题' },
        { question: '   ' },
        { question: '两个之中的第二个' },
      ],
      interaction: { prompt: '' },
    },
    stageTitle: '三、复盘',
    stageGuidance: '',
    theoryNames: [],
  })
  assert.equal(content.headline, '三、复盘')
  assert.equal(content.questions.length, 2)
  assert.equal(content.questions[0].question, '同一个问题')
  assert.equal(content.interaction.prompt, '用一句话写下你此刻的判断。')
  // 没有绑定理论体时宁可不显示理论块，也不编一条
  assert.equal(content.theory.length, 0)
})

test('内容收口：模型给了空问题列表时用阶段兜底并记一笔', () => {
  const { content, notes } = normalizeBoardOutput({
    raw: { headline: '有标题', stageNote: '有说明', questions: [], interaction: { prompt: '互动' }, theory: [] },
    stageTitle: '二、四轮方案',
    stageGuidance: '每一轮定五个变量',
    theoryNames: [],
  })
  assert.equal(content.questions.length, 1)
  assert.match(content.questions[0].question, /这一幕要回答：二、四轮方案/)
  assert.equal(notes.some((note) => note.includes('没有给出可用的讨论问题')), true)
})
