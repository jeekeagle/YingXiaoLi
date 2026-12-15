import { enforceContract } from '../contract/validator'
import type { ChatMessage, InvokeResult, ResolvedAgent } from '../types'

export function composeAgentMessages(agent: ResolvedAgent, variables: Record<string, unknown>): ChatMessage[] {
  const input = agent.userPrompt.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key: string) => {
    if (!Object.hasOwn(variables, key) || variables[key] === undefined) {
      throw new Error(`缺少智能体输入变量：${key}`)
    }
    return typeof variables[key] === 'string' ? variables[key] : JSON.stringify(variables[key])
  })
  const system = [agent.systemPrompt, agent.forcePrompt && `【输出契约】\n${agent.forcePrompt}`].filter(Boolean).join('\n\n')
  return [{ role: 'system', content: system }, { role: 'user', content: input }]
}

export async function runAgent<T>(agent: ResolvedAgent, variables: Record<string, unknown>,
  invoke: (messages: ChatMessage[], params: ResolvedAgent['params']) => Promise<InvokeResult>) {
  const messages = composeAgentMessages(agent, variables)
  const calls = [await invoke(messages, agent.params)]
  const output = await enforceContract<T>({
    raw: calls[0].content,
    schema: agent.contractSchema,
    retry: async (repair) => {
      const next = await invoke([...messages, { role: 'user', content: repair }], agent.params)
      calls.push(next)
      return next.content
    },
  })
  return { ...output, calls: calls.map(({ content: _content, ...meta }) => meta) }
}
