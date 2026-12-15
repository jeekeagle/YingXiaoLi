// ---------------------------------------------------------------------------
// 教练的事实包：只挑本阶段该看的事实
//
// 为什么单独一个模块：
//   教练的提示词模板是固定的（诊断教练读归因、效度教练读偏离值），
//   但两种课的事实完全不同。把「怎么取事实」写进教练的提示词，
//   换一种课就要改提示词——而提示词是资产，应该在管理端改，不该被代码逼着改。
//
// 所以这里按「阶段声明了哪些资产」决定给什么事实：
//   阶段挂了人群      → 给本轮方案、结算、流失归因、分群流向
//   阶段有世界状态    → 给轮次进度
//   课带了样本效度信息 → 给偏离值与卡方结果
//
// 变量名与两个教练智能体的 user_prompt 模板对齐：
//   诊断教练  {{world}} {{decision}} {{outcome}} {{studentDiagnosis}}
//   效度教练  {{profile}} {{validity}} {{studentClaim}}
// 模板里写了什么变量，这里就给什么；缺一个，composeAgentMessages 会抛错——
// 那是好事：宁可在开发时崩，也不要在课堂上静默少给一份事实。
// ---------------------------------------------------------------------------

import { eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { CLAIMS, CHANNELS, LOSS_LABELS } from '../settle/campaign'
import type { Stage, WorldState } from '../types'
import type { SessionScenario } from './scenario'
import type { CrowdProfile } from '../crowd/dimension'
import { reportValidityForMembers } from '../crowd/validity'
import type { CrowdMember } from '../types'

export interface CoachFacts {
  /** 交给教练智能体的变量表 */
  toVariables: (studentText: string) => Record<string, string>
}

const pct = (value: number, digits = 1) => `${(value * 100).toFixed(digits)}%`

function planNarrative(decision: Record<string, unknown>): string {
  const channel = CHANNELS.find((item) => item.key === decision.channel)?.label ?? String(decision.channel ?? '未选')
  const claim = CLAIMS.find((item) => item.key === decision.claim)?.label ?? String(decision.claim ?? '未选')
  const parts = [
    `定价 ${decision.price ?? '—'} 元`,
    `渠道「${channel}」`,
    `主张「${claim}」`,
    `投放 ${decision.campaignSpend ?? '—'} 元`,
    `服务质量 ${decision.serviceQuality ?? '—'}`,
  ]
  return parts.join('，')
}

export async function buildFactsForCoach(input: {
  sessionId: string
  stage: Stage
  /** 本模式全部启用阶段：诊断幕自己不带人群，人群要从带决策的那一幕借 */
  stages?: Stage[]
  state: WorldState
  scenario: Partial<SessionScenario>
  modeName: string
}): Promise<CoachFacts> {
  const db = await getDb()
  const last = input.state.history[input.state.history.length - 1]
  const world = [
    `${input.scenario.industry ?? ''}${input.scenario.product ?? ''}市场`,
    `基准价 ${input.scenario.basePrice ?? '—'}，单位成本 ${input.scenario.unitCost ?? '—'}，每轮预算 ${input.scenario.budget ?? '—'}`,
    `已完成 ${input.state.round} 轮`,
  ].join('；')

  // 结算事实：从落库的 settle / attribution 消息里读，不重新算。
  // 重新算会用当前的人群与参数，和学生当时看到的那一版可能不一致。
  const settleRows = await db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.session_id, input.sessionId))

  const settle = [...settleRows].reverse().find((row) => row.kind === 'settle')
  const attribution = [...settleRows].reverse().find((row) => row.kind === 'attribution')

  const settlePayload = (settle?.payload ?? {}) as {
    metrics?: Record<string, number>
    diagnosis?: Record<string, number>
    reasons?: { reason: string; label: string; count: number; share: number }[]
  }

  const outcome = [
    settle?.content ?? '还没有结算结果。',
    attribution?.content ?? '',
  ].filter(Boolean).join('\n')

  const reasons = settlePayload.reasons ?? []
  const reasonLine = reasons.length
    ? reasons.map((item) => `${item.label ?? LOSS_LABELS[item.reason as keyof typeof LOSS_LABELS] ?? item.reason} ${item.count} 人（${pct(item.share, 0)}）`).join('；')
    : '本轮没有归因数据。'

  // 人群画像与效度。
  //
  // 过去只看当前阶段挂没挂人群，于是「诊断幕」这一类不接收决策的阶段拿不到人群：
  // 效度教练的 {{profile}} / {{validity}} 落到兜底文案「这个阶段没有挂人群」，
  // 学生问「这个样本能不能代表市场」，教练答的是「无目标人群分布与代表性检验」。
  // 教练自己反而成了没有事实的那一个。
  //
  // 正确的做法是向全模式借人群：本堂课只有一套人群挂在带决策的那一幕上，
  // 诊断幕读的就是这一套。哪一幕挂人群是编排问题，不是这一幕有没有人群的问题。
  let profileText = '这个模式没有挂任何人群。'
  let validityText = '这个模式没有人群代表性检验。'
  const crowdKeys = [
    ...new Set((input.stages ?? [input.stage]).flatMap((stage) => stage.crowds ?? [])),
  ]
  if (crowdKeys.length) {
    const rows = await db
      .select()
      .from(schema.crowds)
      .where(eq(schema.crowds.status, 'active'))
    const row = rows.find((item) => crowdKeys.includes(item.key))
    if (row) {
      const profile = (row.profile ?? null) as CrowdProfile | null
      const members = (row.members ?? []) as CrowdMember[]
      if (profile) {
        profileText = [
          `人群「${profile.name}」，规模 ${members.length} 人。`,
          `维度：${profile.dimensions.map((d) => `${d.name}（${d.values.map((v) => `${v.label} ${pct(v.share, 0)}`).join('、')}）`).join('；')}`,
        ].join('\n')
        if (members.length) {
          const report = reportValidityForMembers(members, profile)
          validityText = report.summary
        }
      }
    }
  }

  const decision = (last?.decision ?? {}) as Record<string, unknown>

  return {
    toVariables: (studentText: string) => ({
      world,
      decision: last ? planNarrative(decision) : '学生还没有提交方案。',
      outcome: [outcome, `流失归因：${reasonLine}`].filter(Boolean).join('\n'),
      studentDiagnosis: studentText,
      profile: profileText,
      validity: validityText,
      studentClaim: studentText,
      // 两个教练的模板各用各的变量名；把同一个 studentText 同时喂给两个名字，
      // 换教练不需要改这里。
    }),
  }
}
