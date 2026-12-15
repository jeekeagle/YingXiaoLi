// ---------------------------------------------------------------------------
// 理论即服务（TaaS）
//
// 传统顺序是"先学理论 → 再进实验"。这里的顺序反过来：
// 学生先做了决策、看到了后果，平台再把解释这个后果的理论"送上门"。
// 理论的三个动作：
//   point          这个现象叫什么、为什么会这样
//   counterfactual 如果当时改成 X，结果会怎样（反事实追问）
// 理论候选来自模式配置，不由模型自由发散，保证教学中不会跑题。
// ---------------------------------------------------------------------------

import type { CallMeta, ChatMessage, InvokeResult, JsonSchema, ResolvedAgent } from '../types'
import { runAgent } from '../runtime/agent-runner'

export interface TheoryCandidate {
  name: string
  coreQuestion?: string | null
  concepts: { name: string; definition: string }[]
  pitfalls?: string[]
}

export interface TheoryEmergence {
  theory: string
  /** 用这个理论解释本轮发生了什么 */
  point: string
  /** 反事实追问：改什么会导致什么 */
  counterfactual: string
}

export interface TheoryServiceResult {
  explanations: TheoryEmergence[]
  takeaway: string
  calls: CallMeta[]
  degraded: boolean
}

export const theoryContract: JsonSchema = {
  type: 'object',
  required: ['explanations', 'takeaway'],
  properties: {
    explanations: {
      type: 'array',
      items: {
        type: 'object',
        required: ['theory', 'point', 'counterfactual'],
        properties: {
          theory: { type: 'string', minLength: 1 },
          point: { type: 'string', minLength: 1 },
          counterfactual: { type: 'string', minLength: 1 },
        },
      },
    },
    takeaway: { type: 'string', minLength: 1 },
  },
}

export async function explainOutcome(
  agent: ResolvedAgent,
  input: {
    candidates: TheoryCandidate[]
    decision: string
    outcome: string
    strata: string
  },
  invoke: (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) => Promise<InvokeResult>,
): Promise<TheoryServiceResult> {
  const library = input.candidates
    .map((theory) => {
      const concepts = theory.concepts
        .slice(0, 5)
        .map((concept) => `${concept.name}：${concept.definition}`)
        .join('；')
      return `- ${theory.name}｜核心问题：${theory.coreQuestion ?? '—'}｜关键概念：${concepts}`
    })
    .join('\n')

  const { data, calls } = await runAgent(
    { ...agent, contractSchema: agent.contractSchema ?? theoryContract },
    { library, decision: input.decision, outcome: input.outcome, strata: input.strata },
    invoke,
  )

  const known = new Set(input.candidates.map((theory) => theory.name))
  const raw = (data as { explanations?: unknown; takeaway?: unknown })
  const list = Array.isArray(raw.explanations) ? raw.explanations : []
  const explanations: TheoryEmergence[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const theory = typeof row.theory === 'string' ? row.theory.trim() : ''
    const point = typeof row.point === 'string' ? row.point.trim() : ''
    const counterfactual = typeof row.counterfactual === 'string' ? row.counterfactual.trim() : ''
    // 只接受候选库内的理论，防止模型把课堂引到课外概念
    if (!known.has(theory) || !point || !counterfactual) continue
    explanations.push({ theory, point, counterfactual })
  }

  return {
    explanations,
    takeaway: typeof raw.takeaway === 'string' ? raw.takeaway.trim() : '',
    calls,
    degraded: explanations.length === 0,
  }
}
