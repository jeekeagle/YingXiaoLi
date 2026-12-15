// ---------------------------------------------------------------------------
// 角色编排：谁在这一刻说话，说什么
//
// 角色不是"随机插话"的 NPC。每个角色带三个可配置的东西：
//   persona        它是谁（人格、立场、说话方式）
//   strategyVector 它在意什么（权重，用于判断它对决策的反应强度）
//   trigger        什么时候该它出场（条件表达式，由平台求值）
// 条件求值不执行任意代码，只支持变量比较，避免配置变成代码执行入口。
// ---------------------------------------------------------------------------

import type { CallMeta, ChatMessage, InvokeResult, JsonSchema, ResolvedAgent, Role } from '../types'
import { runAgent } from '../runtime/agent-runner'

export type TurnMoment = 'on_decision' | 'on_event' | 'on_state'

export interface RoleTurn {
  roleKey: string
  name: string
  text: string
  stance: string
}

export const roleTurnContract: JsonSchema = {
  type: 'object',
  required: ['text'],
  properties: {
    text: { type: 'string', minLength: 1 },
    stance: { type: 'string' },
  },
}

const CONDITION = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(>=|<=|==|!=|>|<)\s*(-?\d+(?:\.\d+)?)\s*$/

/** 求值形如 `awareness < 30` 的条件；无法解析视为不成立，并在调用方标注 */
export function evaluateCondition(condition: string | undefined, variables: Record<string, number>): boolean {
  if (!condition || !condition.trim()) return true
  const match = CONDITION.exec(condition)
  if (!match) return false
  const [, key, operator, raw] = match
  const left = variables[key]
  if (typeof left !== 'number' || Number.isNaN(left)) return false
  const right = Number(raw)
  switch (operator) {
    case '>':
      return left > right
    case '>=':
      return left >= right
    case '<':
      return left < right
    case '<=':
      return left <= right
    case '==':
      return left === right
    case '!=':
      return left !== right
    default:
      return false
  }
}

export function shouldSpeak(
  role: Role,
  moment: TurnMoment,
  variables: Record<string, number>,
  eventKind?: string,
): boolean {
  const trigger = role.trigger
  if (!trigger || trigger.when === 'always') return true
  if (trigger.when === 'on_state') return evaluateCondition(trigger.condition, variables)
  if (trigger.when === 'on_decision') return moment === 'on_decision' && evaluateCondition(trigger.condition, variables)
  if (trigger.when === 'on_event') {
    if (moment !== 'on_event') return false
    // 条件里可以写 `event:competitor` 指定只对某类事件发声
    const condition = trigger.condition?.trim()
    if (condition?.startsWith('event:')) return condition.slice(6) === eventKind
    return evaluateCondition(condition, variables)
  }
  return false
}

export interface RoleRunInput {
  roles: Role[]
  moment: TurnMoment
  variables: Record<string, number>
  eventKind?: string
  context: string
  /** 已结算事实，供角色引用，避免角色编造数字 */
  facts: string
}

export interface RoleRunResult {
  turns: RoleTurn[]
  calls: CallMeta[]
  /** 触发条件写错或智能体缺失的角色，返回给管理端排查 */
  skipped: { roleKey: string; reason: string }[]
}

export async function runRoleTurns(
  input: RoleRunInput,
  loadAgent: (key: string) => Promise<ResolvedAgent>,
  invoke: (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) => Promise<InvokeResult>,
): Promise<RoleRunResult> {
  const turns: RoleTurn[] = []
  const calls: CallMeta[] = []
  const skipped: { roleKey: string; reason: string }[] = []

  const active = input.roles.filter((role) => {
    const speak = shouldSpeak(role, input.moment, input.variables, input.eventKind)
    if (!speak) return false
    return true
  })

  for (const role of active) {
    let agent: ResolvedAgent
    try {
      agent = await loadAgent(role.agentKey)
    } catch {
      skipped.push({ roleKey: role.key, reason: '角色智能体不可用' })
      continue
    }
    try {
      const { data, calls: roleCalls } = await runAgent(
        { ...agent, contractSchema: agent.contractSchema ?? roleTurnContract },
        {
          role: role.name,
          persona: [role.persona?.stance, role.persona?.traits?.join('、'), role.persona?.speakingStyle]
            .filter(Boolean)
            .join('；'),
          context: input.context,
          facts: input.facts,
        },
        invoke,
      )
      calls.push(...roleCalls)
      const row = data as { text?: unknown; stance?: unknown }
      const text = typeof row?.text === 'string' ? row.text.trim() : ''
      if (!text) {
        skipped.push({ roleKey: role.key, reason: '角色未给出有效发言' })
        continue
      }
      turns.push({
        roleKey: role.key,
        name: role.name,
        text,
        stance: typeof row.stance === 'string' ? row.stance : '',
      })
    } catch (error) {
      skipped.push({ roleKey: role.key, reason: error instanceof Error ? error.message : '调用失败' })
    }
  }

  return { turns, calls, skipped }
}
