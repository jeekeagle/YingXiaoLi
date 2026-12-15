import { z } from 'zod'
import { runAgent } from '../runtime/agent-runner'
import type { ChatMessage, InvokeResult, ResolvedAgent } from '../types'

export const briefContract = z.object({
  title: z.string().trim().min(1).max(255),
  summary: z.string().trim().min(1).max(8000),
  task: z.string().trim().min(1).max(4000),
})

export async function generateBrief(agent: ResolvedAgent, source: unknown, style: string,
  invoke: (messages: ChatMessage[], params: ResolvedAgent['params']) => Promise<InvokeResult>) {
  const result = await runAgent(agent, { source, style, medium: '教学简报' }, invoke)
  const brief = briefContract.safeParse(result.data)
  if (!brief.success) throw new Error('模型未返回有效的教学简报，本次不保存。')
  return { brief: brief.data, calls: result.calls, contractResult: result.result }
}
