// ---------------------------------------------------------------------------
// 人群模拟：数值来自确定性函数，话语来自智能体
//
// 分工是刻意的：
//   数值（价格敏感度、忠诚度……）→ 生成一次后固定，结算完全可复现；
//   话语（抱怨、犹豫、被说服）→ 只对抽样出的 K 个成员调用模型，
//   其余成员不产生 token 成本，但他们的数值仍参与结算。
// 这样既有"上千人市场"的统计真实感，又有"具体的人在说话"的叙事真实感。
// ---------------------------------------------------------------------------

import type { CrowdMember, CrowdSampling } from '../types'
import { createRng } from '../util/rng'
import { type StratumSpec } from './dimension'
import { allocateSlots, generateCrowdFromProfile } from './sampling'

export type { StratumSpec }

export interface CrowdSpec {
  size: number
  strata: StratumSpec[]
  seed: string
}

const DIM_SD = 0.14

/**
 * 只有分层、没有维度画像时的简化生成路径。
 * 名额用最大余数法精确分配（600 人按 45/35/20 一定是 270/210/120），
 * 连续画像按中心值正态抖动。
 *
 * 需要「维度 × 分布 × 相关」的完整能力时走 generateCrowdWithProfile。
 */
export function generateCrowd(spec: CrowdSpec): CrowdMember[] {
  const rng = createRng(`crowd:${spec.seed}`)
  const total = Math.max(1, Math.floor(spec.size))
  const members: CrowdMember[] = []

  for (const { spec: stratum, size: count } of allocateSlots(spec.strata, total)) {
    for (let i = 0; i < count; i++) {
      const index = i + 1
      members.push({
        id: `${stratum.key}-${String(index).padStart(3, '0')}`,
        label: `${stratum.label} ${index} 号`,
        stratum: stratum.key,
        traits: stratum.traits,
        priceSensitivity: clamp01(rng.normal(stratum.profile.priceSensitivity, DIM_SD, 0.02, 0.98)),
        brandLoyalty: clamp01(rng.normal(stratum.profile.brandLoyalty, DIM_SD, 0.02, 0.98)),
        channelPref: clamp01(rng.normal(stratum.profile.channelPref, DIM_SD, 0.02, 0.98)),
        conformity: clamp01(rng.normal(stratum.profile.conformity, DIM_SD, 0.02, 0.98)),
        income: clamp01(rng.normal(stratum.profile.income, DIM_SD, 0.02, 0.98)),
      })
    }
  }
  return members
}

export { generateCrowdFromProfile }

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number(value.toFixed(4))))
}

/**
 * 抽样：决定"这一轮由谁来开口"。
 * 分层抽样保证各阶层都能被听见（不会因为人数少就完全沉默），
 * 组内按轮次轮转，避免同一批人反复发言。
 */
export function sampleMembers(
  members: CrowdMember[],
  sampling: CrowdSampling,
  seed: string,
  round: number,
): CrowdMember[] {
  const k = Math.max(0, Math.min(sampling.speakPerRound, members.length))
  if (k === 0) return []
  const rng = createRng(`sample:${seed}:${round}:${sampling.strategy}`)

  if (sampling.strategy === 'random') {
    return shuffle(members, rng.next).slice(0, k)
  }

  if (sampling.strategy === 'outlier') {
    return [...members]
      .sort((a, b) => Math.abs(b.priceSensitivity - 0.5) - Math.abs(a.priceSensitivity - 0.5))
      .slice(0, k)
  }

  // stratified：按阶层比例分配名额，余数给人数最多的阶层
  const groups = new Map<string, CrowdMember[]>()
  for (const member of members) {
    const key = member.stratum ?? 'default'
    const list = groups.get(key) ?? []
    list.push(member)
    groups.set(key, list)
  }
  const quotas = [...groups.entries()].map(([key, list]) => {
    const raw = (list.length / members.length) * k
    return { key, list, quota: Math.floor(raw), remainder: raw - Math.floor(raw) }
  })
  let assigned = quotas.reduce((acc, item) => acc + item.quota, 0)
  quotas.sort((a, b) => b.remainder - a.remainder)
  for (const item of quotas) {
    if (assigned >= k) break
    item.quota += 1
    assigned += 1
  }

  const picked: CrowdMember[] = []
  for (const { list, quota } of quotas) {
    if (quota <= 0) continue
    const offset = round % list.length
    const rotated = [...list.slice(offset), ...list.slice(0, offset)]
    picked.push(...rotated.slice(0, Math.min(quota, list.length)))
  }
  return picked.slice(0, k)
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

export interface StratumStat {
  key: string
  label: string
  population: number
  /** 该阶层中实际转化的人数 */
  converted: number
  /** 转化率 0-1 */
  rate: number
  /** 平均价格敏感度，用于解释"为什么这一层不买" */
  avgPriceSensitivity: number
  avgLoyalty: number
}

export interface CrowdOutcome {
  memberId: string
  converted: boolean
  units?: number
}

/** 分群聚合：把逐成员结果折成"哪一层买了、哪一层走了" */
export function aggregateByStratum(
  members: CrowdMember[],
  outcomes: CrowdOutcome[],
  labels: Record<string, string> = {},
): StratumStat[] {
  const byId = new Map(outcomes.map((item) => [item.memberId, item]))
  const groups = new Map<string, CrowdMember[]>()
  for (const member of members) {
    const key = member.stratum ?? 'default'
    const list = groups.get(key) ?? []
    list.push(member)
    groups.set(key, list)
  }
  return [...groups.entries()].map(([key, list]) => {
    const converted = list.filter((member) => byId.get(member.id)?.converted).length
    return {
      key,
      label: labels[key] ?? key,
      population: list.length,
      converted,
      rate: list.length ? Number((converted / list.length).toFixed(4)) : 0,
      avgPriceSensitivity: Number((list.reduce((acc, m) => acc + m.priceSensitivity, 0) / list.length).toFixed(3)),
      avgLoyalty: Number((list.reduce((acc, m) => acc + m.brandLoyalty, 0) / list.length).toFixed(3)),
    }
  })
}

/** 给模型看的人群摘要：只给统计与代表样本，避免把上千人塞进上下文 */
export function describeCrowdForPrompt(members: CrowdMember[], sampleSize = 6): string {
  const strata = new Map<string, CrowdMember[]>()
  for (const member of members) {
    const key = member.stratum ?? 'default'
    const list = strata.get(key) ?? []
    list.push(member)
    strata.set(key, list)
  }
  const lines: string[] = [`人群规模：${members.length} 人`]
  for (const [key, list] of strata) {
    const avg = (dim: keyof CrowdMember) =>
      (list.reduce((acc, m) => acc + Number(m[dim] ?? 0), 0) / list.length).toFixed(2)
    lines.push(
      `- ${key}：${list.length} 人，价格敏感度均值 ${avg('priceSensitivity')}，忠诚度均值 ${avg('brandLoyalty')}，渠道偏好均值 ${avg('channelPref')}`,
    )
  }
  const sample = members.slice(0, sampleSize)
  if (sample.length) {
    lines.push('代表样本：')
    for (const member of sample) {
      lines.push(`- ${member.label}：${member.traits ?? '普通消费者'}（价格敏感度 ${member.priceSensitivity}，忠诚度 ${member.brandLoyalty}）`)
    }
  }
  return lines.join('\n')
}
