// ---------------------------------------------------------------------------
// 自洽采样：先骨架、再边际、后修补
//
// 三步的分工是刻意的：
//   骨架分配 —— 用最大余数法把 N 个名额精确分给原型人群，份额不因取整而漂移；
//   边际抽样 —— 每个成员在各维度上按其取值偏好加权抽取，保持目标分布的整体形状；
//   结构修补 —— 相关性方向相反、配额不达标的成员被就地改写属性，
//                而不是丢掉重抽（重抽会让边际分布再次走样）。
//
// 全部走确定性 PRNG，同一个 seed 必得同一份人群。
// ---------------------------------------------------------------------------

import type { CrowdMember } from '../types'
import { createRng, type Rng } from '../util/rng'
import {
  normalizeArchetypes,
  normalizeDimensions,
  type CrowdProfile,
  type CrowdQuota,
  type NormalizedDimension,
  type StratumSpec,
} from './dimension'

/** 连续画像的抖动标准差：太小则千人一面，太大则阶层特征被抹平 */
const PROFILE_SD = 0.14
/** 视为「相关方向已被违反」的最小偏离量，避免把 0.48 当成高收入去修正 */
const ASSOCIATION_DEADZONE = 0.15
/** 修补力度上限，保留一部分「真实人群里本来就有的反常个体」 */
const REPAIR_CEILING = 0.7

export interface SampledMember {
  id: string
  archetypeKey: string
  archetypeLabel: string
  traits: string
  /** 维度 key → 取值 key */
  values: Record<string, string>
}

export interface SampleResult {
  members: SampledMember[]
  /** 原型人群的实际名额（最大余数法结果，总和等于请求规模） */
  allocation: { key: string; label: string; size: number }[]
  /** 修补统计，用于在代表性报告里解释「画像不是纯自由抽样」 */
  repairs: { association: number; quota: number }
}

/**
 * 最大余数法：先按比例取整，再把剩下的名额依次给余数最大的原型。
 * 不能简单四舍五入——600 人按 45/35/20 分，四舍五入会得到 601 或 599。
 */
export function allocateSlots(archetypes: StratumSpec[], size: number): { spec: StratumSpec; size: number }[] {
  const total = Math.max(0, Math.floor(size))
  if (!archetypes.length) return []
  const weighted = normalizeArchetypes(archetypes)
  const raw = weighted.map((item) => ({ spec: item.spec, exact: item.weight * total }))
  const base = raw.map((item) => ({ spec: item.spec, size: Math.floor(item.exact), rest: item.exact - Math.floor(item.exact) }))
  let assigned = base.reduce((acc, item) => acc + item.size, 0)
  const order = [...base].sort((a, b) => b.rest - a.rest)
  let cursor = 0
  while (assigned < total && order.length) {
    order[cursor % order.length].size += 1
    assigned += 1
    cursor += 1
  }
  return base.map((item) => ({ spec: item.spec, size: item.size }))
}

function pickValue(dimension: NormalizedDimension, bias: Record<string, number> | undefined, rand: () => number): string {
  const weights = dimension.values.map((value) => {
    const factor = bias?.[value.key]
    return value.share * (factor && factor > 0 ? factor : 1)
  })
  const sum = weights.reduce((acc, item) => acc + item, 0)
  if (sum <= 0) return dimension.values[0].key
  let cursor = rand() * sum
  for (let i = 0; i < dimension.values.length; i++) {
    cursor -= weights[i]
    if (cursor <= 0) return dimension.values[i].key
  }
  return dimension.values[dimension.values.length - 1].key
}

function scoreOf(dimension: NormalizedDimension, valueKey: string): number | undefined {
  return dimension.values.find((value) => value.key === valueKey)?.score
}

/** 相关性修补：把方向相反的成员改到「与另一维度同向」的取值上 */
function repairAssociations(
  members: SampledMember[],
  dimensions: NormalizedDimension[],
  profile: CrowdProfile,
  rng: Rng,
): number {
  const associations = profile.associations ?? []
  if (!associations.length) return 0
  const byKey = new Map(dimensions.map((item) => [item.key, item]))
  let repaired = 0

  for (const association of associations) {
    const dimA = byKey.get(association.a)
    const dimB = byKey.get(association.b)
    if (!dimA || !dimB) continue
    const strength = Math.min(1, Math.max(-1, association.strength))
    if (Math.abs(strength) < 0.25) continue

    for (const member of members) {
      const sa = scoreOf(dimA, member.values[dimA.key])
      const sb = scoreOf(dimB, member.values[dimB.key])
      if (sa === undefined || sb === undefined) continue
      const da = sa - 0.5
      const db = sb - 0.5
      if (Math.abs(da) <= ASSOCIATION_DEADZONE || Math.abs(db) <= ASSOCIATION_DEADZONE) continue
      // 正相关要求同号，负相关要求异号
      const aligned = strength > 0 ? da * db > 0 : da * db < 0
      if (aligned) continue
      if (rng.next() > Math.abs(strength) * REPAIR_CEILING) continue

      // 改偏离更大的那一侧，保留更"典型"的属性；两侧相等时改 b，
      // 避免总是动排在前面的维度把它的边际分布带偏
      const target = Math.abs(da) > Math.abs(db) ? dimA : dimB
      const anchor = target === dimA ? sb : sa
      /**
       * 目标维度的取值只需与「另一侧的方向」一致，不能直接拿两边的 score 比大小——
       * 城市等级的 0.35 和收入的 0.5 不在同一把尺子上比，
       * 那样比出来的候选集常常是空的，修补等于没做。
       */
      const desiredNegative = strength > 0 ? anchor < 0.5 : anchor > 0.5
      const candidates = target.values
        .filter((value) => {
          const score = value.score
          if (score === undefined) return false
          return desiredNegative ? score < 0.5 : score > 0.5
        })
        // 取最靠近中点的那一档，改动幅度最小
        .sort((x, y) => (desiredNegative ? y.score! - x.score! : x.score! - y.score!))
      if (!candidates.length) continue
      member.values[target.key] = candidates[0].key
      repaired += 1
    }
  }
  return repaired
}

function quotaHolds(member: SampledMember, quota: CrowdQuota): boolean {
  return Object.entries(quota.when).every(([key, value]) => member.values[key] === value)
}

function quotaSatisfied(member: SampledMember, quota: CrowdQuota): boolean {
  return Object.entries(quota.then).every(([key, value]) => member.values[key] === value)
}

/**
 * 配额修补：条件成立的人里，满足 then 组合的比例不足时，
 * 把「已符合条件但不满足组合」的成员逐个改写。
 * 只改 then 里指定的维度，不动条件维度——否则会把条件本身改掉，
 * 变成「为了达标而改变被统计的人群」，这是统计上不允许的。
 */
function repairQuotas(members: SampledMember[], quotas: CrowdQuota[], rng: Rng): number {
  if (!quotas.length) return 0
  let repaired = 0

  for (const quota of quotas) {
    const pool = members.filter((member) => quotaHolds(member, quota))
    if (!pool.length) continue
    const satisfied = pool.filter((member) => quotaSatisfied(member, quota)).length
    const need = Math.ceil(pool.length * quota.minShare) - satisfied
    if (need <= 0) continue

    const candidates = pool.filter((member) => !quotaSatisfied(member, quota))
    // 确定性打散，避免总是改前几个人
    const ordered = shuffle(candidates, () => rng.next())
    for (const member of ordered.slice(0, need)) {
      for (const [key, value] of Object.entries(quota.then)) {
        member.values[key] = value
      }
      repaired += 1
    }
  }
  return repaired
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/** 按画像生成一份属性自洽的人群（不含连续画像抖动） */
export function sampleConsistent(profile: CrowdProfile, size: number, seed: string): SampleResult {
  const total = Math.max(0, Math.floor(size))
  const dimensions = normalizeDimensions(profile.dimensions)
  const rng = createRng(`crowd:${seed}`)
  const allocation = allocateSlots(profile.archetypes, total)
  const members: SampledMember[] = []
  const counters = new Map<string, number>()

  for (const { spec, size: count } of allocation) {
    for (let i = 0; i < count; i++) {
      const index = (counters.get(spec.key) ?? 0) + 1
      counters.set(spec.key, index)
      const values: Record<string, string> = {}
      for (const dimension of dimensions) {
        values[dimension.key] = pickValue(dimension, spec.bias?.[dimension.key], rng.next)
      }
      members.push({
        id: `${spec.key}-${String(index).padStart(3, '0')}`,
        archetypeKey: spec.key,
        archetypeLabel: spec.label,
        traits: spec.traits,
        values,
      })
    }
  }

  const associationRepairs = repairAssociations(members, dimensions, profile, rng)
  const quotaRepairs = repairQuotas(members, profile.quotas ?? [], rng)

  return {
    members,
    allocation: allocation.map((item) => ({ key: item.spec.key, label: item.spec.label, size: item.size })),
    repairs: { association: associationRepairs, quota: quotaRepairs },
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number(value.toFixed(4))))
}

/** 把分类属性 + 连续画像合成结算可直接使用的成员 */
export function toCrowdMembers(sampled: SampledMember[], archetypes: StratumSpec[], seed: string): CrowdMember[] {
  const rng = createRng(`profile:${seed}`)
  const byKey = new Map(archetypes.map((spec) => [spec.key, spec]))
  return sampled.map((member) => {
    const spec = byKey.get(member.archetypeKey)
    const base = spec?.profile ?? {
      priceSensitivity: 0.5,
      brandLoyalty: 0.5,
      channelPref: 0.5,
      conformity: 0.5,
      income: 0.5,
    }
    return {
      id: member.id,
      label: `${member.archetypeLabel} ${Number(member.id.split('-').pop()) || 0} 号`,
      stratum: member.archetypeKey,
      traits: member.traits,
      priceSensitivity: clamp01(rng.normal(base.priceSensitivity, PROFILE_SD, 0.02, 0.98)),
      brandLoyalty: clamp01(rng.normal(base.brandLoyalty, PROFILE_SD, 0.02, 0.98)),
      channelPref: clamp01(rng.normal(base.channelPref, PROFILE_SD, 0.02, 0.98)),
      conformity: clamp01(rng.normal(base.conformity, PROFILE_SD, 0.02, 0.98)),
      income: clamp01(rng.normal(base.income, PROFILE_SD, 0.02, 0.98)),
      dimensions: member.values,
    }
  })
}

export interface GenerateFromProfileResult {
  members: CrowdMember[]
  allocation: { key: string; label: string; size: number }[]
  repairs: { association: number; quota: number }
}

export function generateCrowdFromProfile(profile: CrowdProfile, size: number, seed: string): GenerateFromProfileResult {
  const sampled = sampleConsistent(profile, size, seed)
  return {
    members: toCrowdMembers(sampled.members, profile.archetypes, seed),
    allocation: sampled.allocation,
    repairs: sampled.repairs,
  }
}
