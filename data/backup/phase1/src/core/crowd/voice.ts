// ---------------------------------------------------------------------------
// 人群发声：只让抽样出的成员开口
//
// 输入是"这些人的数值画像 + 本轮发生了什么 + 结算结果"，
// 输出是一句话反应。模型不被允许编造新的数字——数字已经由结算引擎定死了，
// 它只负责把数字翻译成人的语气。
// ---------------------------------------------------------------------------

import type { CallMeta, CrowdMember, JsonSchema, ResolvedAgent } from '../types'
import { runAgent } from '../runtime/agent-runner'
import type { InvokeResult } from '../types'
import { describeMemberDimensions, type CrowdProfile } from './dimension'

export interface CrowdVoice {
  id: string
  label: string
  text: string
  /** 支持 / 犹豫 / 反对 */
  stance: string
}

export interface CrowdVoiceResult {
  voices: CrowdVoice[]
  calls: CallMeta[]
  degraded: boolean
}

export const crowdVoiceContract: JsonSchema = {
  type: 'object',
  required: ['voices'],
  properties: {
    voices: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'text'],
        properties: {
          id: { type: 'string', minLength: 1 },
          text: { type: 'string', minLength: 1 },
          stance: { type: 'string' },
        },
      },
    },
  },
}

const fallbackContract: JsonSchema = {
  type: 'object',
  required: ['voices'],
  properties: { voices: { type: 'array', items: { type: 'object', required: ['id', 'text'] } } },
}

export async function generateCrowdVoices(
  agent: ResolvedAgent,
  input: {
    members: CrowdMember[]
    world: string
    decision: string
    /** 例如"这一层转化率 12%，主要卡在价格" */
    outcome: string
    /** 可选：带上画像后，发言人会说出自己的城市、收入档位等具体身份 */
    profile?: CrowdProfile
  },
  invoke: (messages: { role: 'system' | 'user' | 'assistant'; content: string }[], params: { temperature?: number; maxTokens?: number }) => Promise<InvokeResult>,
): Promise<CrowdVoiceResult> {
  const roster = input.members
    .map((member) => {
      const identity = input.profile ? describeMemberDimensions(member, input.profile) : ''
      return `- ${member.id}｜${member.label}${identity ? `｜${identity}` : ''}｜${member.traits ?? ''}｜价格敏感度 ${member.priceSensitivity}，忠诚度 ${member.brandLoyalty}，渠道偏好 ${member.channelPref}，从众 ${member.conformity}`
    })
    .join('\n')

  const { data, calls } = await runAgent(
    { ...agent, contractSchema: agent.contractSchema ?? crowdVoiceContract },
    { roster, world: input.world, decision: input.decision, outcome: input.outcome },
    invoke,
  )

  const known = new Map(input.members.map((member) => [member.id, member]))
  const raw = (data as { voices?: unknown })?.voices
  const voices: CrowdVoice[] = []
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue
      const row = item as Record<string, unknown>
      const id = typeof row.id === 'string' ? row.id.trim() : ''
      const text = typeof row.text === 'string' ? row.text.trim() : ''
      const member = known.get(id)
      if (!member || !text) continue
      voices.push({
        id,
        label: member.label,
        text,
        stance: typeof row.stance === 'string' ? row.stance : '',
      })
    }
  }
  return { voices, calls, degraded: voices.length === 0 }
}

export { fallbackContract }
