import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateBrief } from '../src/core/medium/brief'
import { runAgent } from '../src/core/runtime/agent-runner'
import { agentsOfMode, describeVersions, mergeVersions } from '../src/core/runtime/session-agents'
import { invokeText } from '../src/core/runtime/text-router'
import type { ResolvedAgent, Stage } from '../src/core/types'

test('简报拒绝无法满足展示契约的产物', async () => {
  await assert.rejects(() => generateBrief({ ...agent, contractSchema: null, userPrompt: '{{source}}' }, '资料', '研讨', async () => ({content: '<html>无效产物</html>', endpointName: 'test', endpointAttempts: 1, durationMs: 0})), /本次不保存/)
})

const agent: ResolvedAgent = {
  key: 'coach', name: '教练', kind: 'teaching', version: 1, source: 'db',
  systemPrompt: '你是教练', userPrompt: '分析 {{decision}}', forcePrompt: '只输出 JSON',
  contractVersion: 1, params: {}, contractSchema: { type: 'object', required: ['feedback'], properties: { feedback: { type: 'string' } } },
}

test('三段提示词组装，格式不合规后修复一次', async () => {
  let count = 0
  const result = await runAgent(agent, { decision: '调整定价' }, async (messages) => {
    assert.match(messages[0].content, /只输出 JSON/)
    assert.equal(messages[1].content, '分析 调整定价')
    count++
    if (count === 2) assert.match(messages[2].content, /feedback/)
    return { content: count === 1 ? '{}' : '{"feedback":"比较不同人群的反应"}', endpointName: 'test', endpointAttempts: 1, durationMs: 0 }
  })
  assert.equal(result.result, 'retried')
  assert.equal(result.calls.length, 2)
  assert.deepEqual(result.data, { feedback: '比较不同人群的反应' })
})

test('文本回退链按优先级切换，不调用禁用或未配密钥端点', async () => {
  const endpoints = ['first', 'second', 'disabled', 'no-key'].map((name, i) => ({
    name, baseUrl: `https://${name}.example.test/v1`, model: 'test', secretRef: name,
    enabled: name !== 'disabled', priority: i,
  }))
  const seen: string[] = []
  const result = await invokeText(endpoints.reverse(), [], {}, {
    secret: (key) => key === 'no-key' ? undefined : 'test-secret',
    fetch: async (input) => {
      const url = new URL(String(input))
      seen.push(url.hostname)
      assert.equal(url.pathname, '/v1/chat/completions')
      return seen.length === 1 ? new Response('', { status: 503 }) : Response.json({ choices: [{ message: { content: 'ok' } }] })
    },
  })
  assert.deepEqual(seen, ['first.example.test', 'second.example.test'])
  assert.equal(result.endpointAttempts, 2)
  assert.equal(result.endpointName, 'second')
})

// --- 会话级智能体版本锁定：纯函数部分 ---------------------------------------

const stages: Stage[] = [
  { key: 'brief', title: '简报', agents: ['coach', 'crowd_sim'] },
  { key: 'settle', title: '结算', agents: ['coach', 'judge'], roles: ['cfo'] },
  { key: 'closed', title: '关闭阶段', agents: ['ghost'], enabled: false },
]

test('模式涉及的智能体取启用阶段的并集，去重且有序', () => {
  assert.deepEqual(agentsOfMode(stages), ['coach', 'crowd_sim', 'judge'])
})

test('模式没有阶段时返回空表', () => {
  assert.deepEqual(agentsOfMode(null), [])
  assert.deepEqual(agentsOfMode([]), [])
})

test('版本表合并时新版本覆盖旧版本，未涉及的键保留', () => {
  assert.deepEqual(mergeVersions({ coach: 1, judge: 2 }, { judge: 3, crowd_sim: 1 }), {
    coach: 1, judge: 3, crowd_sim: 1,
  })
  assert.deepEqual(mergeVersions(null, { coach: 4 }), { coach: 4 })
})

test('版本表读成界面列表时按 key 排序', () => {
  assert.deepEqual(describeVersions({ judge: 2, coach: 3 }), [
    { key: 'coach', version: 3 },
    { key: 'judge', version: 2 },
  ])
  assert.deepEqual(describeVersions(null), [])
})
