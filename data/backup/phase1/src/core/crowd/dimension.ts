// ---------------------------------------------------------------------------
// 维度空间：把「一群人」翻译成可计算的概率对象
//
// 这套结构来自数字人群模拟方法论的「维度 × (分布, 相关, 偏离)」：
//   维度 D  —— 基底，回答「用什么坐标系描述人群」
//   分布 P  —— 先验，回答「各类人占多少」
//   相关 R  —— 结构，回答「哪些属性必须一起出现」
//   偏离 δ  —— 反馈，回答「生成得够不够像」
// 四者都是有限离散对象，因此全流程可枚举、可精确计算、可单测。
//
// 落地时做了刻意裁剪：只保留分类维度做分布/相关/偏离的载体，
// 连续画像（价格敏感度等）仍由 archetype.profile 提供并抖动生成。
// 原因：结算需要的是 0-1 连续量，而偏离校验与配额约束只在分类维度上有意义，
// 混在一起会同时损害两者的清晰度。
// ---------------------------------------------------------------------------

/** 维度取值：份额即边际分布的一个原子 */
export interface DimensionValue {
  key: string
  label: string
  /** 目标人群中的占比，同一维度内 normalized 后应为 1 */
  share: number
  /**
   * 序位 0-1，仅有序维度需要给（收入档位、城市等级、年龄层）。
   * 相关性修补靠它判断「两个属性方向是否一致」，没有它就无法计算同向/反向。
   */
  score?: number
}

export interface CrowdDimension {
  key: string
  name: string
  /** 该维度的目标边际分布 */
  values: DimensionValue[]
}

/**
 * 维度对的相关约束。
 * strength 是「同向/反向」的定性强度（-1..1），用于生成时的取向偏置，
 * 不参与偏离计算——偏离只对边际分布度量，这是刻意的简化：
 * 联合分布的度量需要配对真实数据，教学场景拿不到，硬算会变成伪科学。
 */
export interface CrowdAssociation {
  /** 维度 key */
  a: string
  /** 维度 key */
  b: string
  /** -1 强负相关 … 0 无关 … 1 强正相关 */
  strength: number
  note?: string
}

/**
 * 交叉配额：对联合分布的显式补丁。
 * 「当 when 成立时，then 指定的组合至少占 minShare」。
 */
export interface CrowdQuota {
  when: Record<string, string>
  then: Record<string, string>
  /** 0-1，条件成立时 then 组合的最低占比 */
  minShare: number
  note?: string
}

/**
 * 原型人群：既是分层的锚点，也是相关性偏置的载体。
 * share 决定这一层在总人数里的名额；bias 决定它在各分类维度上偏向哪些取值。
 */
export interface StratumSpec {
  key: string
  label: string
  /** 占总体比例，全部 stratum 之和应为 1 */
  share: number
  /** 给模型看的性格描述 */
  traits: string
  /** 各连续维度中心值 0-1；生成时按正态分布抖动 */
  profile: {
    priceSensitivity: number
    brandLoyalty: number
    channelPref: number
    conformity: number
    income: number
  }
  /**
   * 分类维度偏好倍率：bias[维度key][取值key] = 倍率，缺省 1。
   * 这是「相关」的生成侧实现——让某一层天然落在某几个取值上，
   * 而不是先独立抽再事后纠正。
   */
  bias?: Record<string, Record<string, number>>
}

/** 一张完整的人群画像：维度空间 + 分布 + 相关 + 原型 */
export interface CrowdProfile {
  key: string
  name: string
  description?: string
  dimensions: CrowdDimension[]
  associations?: CrowdAssociation[]
  quotas?: CrowdQuota[]
  archetypes: StratumSpec[]
  /** 单次生成的人数上限，防止误配出离谱规模 */
  maxSize?: number
}

export const DEFAULT_MAX_CROWD_SIZE = 5000

export interface ProfileIssue {
  level: 'error' | 'warn'
  message: string
}

/** 归一化后的维度分布，供采样与偏离校验共用 */
export interface NormalizedDimension {
  key: string
  name: string
  values: { key: string; label: string; share: number; score?: number }[]
}

export function normalizeDimensions(dimensions: CrowdDimension[]): NormalizedDimension[] {
  return dimensions.map((dimension) => {
    const raw = dimension.values.map((value) => ({
      key: value.key,
      label: value.label,
      score: value.score,
      share: Math.max(0, value.share),
    }))
    const sum = raw.reduce((acc, item) => acc + item.share, 0)
    const safe = sum > 0 ? sum : raw.length || 1
    return {
      key: dimension.key,
      name: dimension.name,
      values: raw.map((item) => ({
        ...item,
        share: sum > 0 ? item.share / safe : 1 / (raw.length || 1),
      })),
    }
  })
}

export function normalizeArchetypes(archetypes: StratumSpec[]): { spec: StratumSpec; weight: number }[] {
  const sum = archetypes.reduce((acc, item) => acc + Math.max(0, item.share), 0)
  if (sum <= 0) return archetypes.map((spec) => ({ spec, weight: 1 / archetypes.length }))
  return archetypes.map((spec) => ({ spec, weight: Math.max(0, spec.share) / sum }))
}

/**
 * 画像自检：在生成之前把「配错了」的画像挡在门外。
 * 这类错误如果不挡，会退化成「600 个人长得一样」或「配额永远满足不了」，
 * 而学生看到的现象是「结果很怪」，没人能顺着猜到根因在画像定义里。
 */
export function validateProfile(profile: CrowdProfile): ProfileIssue[] {
  const issues: ProfileIssue[] = []
  const dimensionKeys = new Set<string>()

  if (!profile.dimensions.length) {
    issues.push({ level: 'error', message: '画像没有定义任何维度，无法生成人群' })
  }
  if (!profile.archetypes.length) {
    issues.push({ level: 'error', message: '画像没有定义任何原型人群，无法生成人群' })
  }

  for (const dimension of profile.dimensions) {
    if (dimensionKeys.has(dimension.key)) {
      issues.push({ level: 'error', message: `维度 key 重复：${dimension.key}` })
    }
    dimensionKeys.add(dimension.key)
    if (!dimension.values.length) {
      issues.push({ level: 'error', message: `维度「${dimension.name}」没有任何取值` })
      continue
    }
    const sum = dimension.values.reduce((acc, item) => acc + Math.max(0, item.share), 0)
    if (sum <= 0) {
      issues.push({ level: 'error', message: `维度「${dimension.name}」的取值占比之和为 0` })
    } else if (Math.abs(sum - 1) > 0.02) {
      issues.push({
        level: 'warn',
        message: `维度「${dimension.name}」的取值占比之和为 ${sum.toFixed(3)}，将按比例归一化`,
      })
    }
    const valueKeys = new Set<string>()
    for (const value of dimension.values) {
      if (valueKeys.has(value.key)) {
        issues.push({ level: 'error', message: `维度「${dimension.name}」取值 key 重复：${value.key}` })
      }
      valueKeys.add(value.key)
    }
  }

  const shareSum = profile.archetypes.reduce((acc, item) => acc + Math.max(0, item.share), 0)
  if (shareSum <= 0) {
    issues.push({ level: 'error', message: '原型人群的占比之和为 0' })
  } else if (Math.abs(shareSum - 1) > 0.02) {
    issues.push({
      level: 'warn',
      message: `原型人群占比之和为 ${shareSum.toFixed(3)}，将按比例归一化`,
    })
  }

  for (const archetype of profile.archetypes) {
    for (const dimKey of Object.keys(archetype.bias ?? {})) {
      if (!dimensionKeys.has(dimKey)) {
        issues.push({
          level: 'warn',
          message: `原型「${archetype.label}」的偏好指向了未定义的维度：${dimKey}`,
        })
      }
    }
  }

  for (const quota of profile.quotas ?? []) {
    for (const dimKey of [...Object.keys(quota.when), ...Object.keys(quota.then)]) {
      if (!dimensionKeys.has(dimKey)) {
        issues.push({ level: 'error', message: `交叉配额引用了未定义的维度：${dimKey}` })
      }
    }
    if (quota.minShare < 0 || quota.minShare > 1) {
      issues.push({ level: 'error', message: '交叉配额的最小占比必须落在 0-1 之间' })
    }
  }

  for (const association of profile.associations ?? []) {
    for (const dimKey of [association.a, association.b]) {
      if (!dimensionKeys.has(dimKey)) {
        issues.push({ level: 'warn', message: `相关性引用了未定义的维度：${dimKey}` })
      }
    }
    if (association.strength < -1 || association.strength > 1) {
      issues.push({ level: 'warn', message: `相关强度超出 -1..1，将被截断：${association.a} × ${association.b}` })
    }
  }

  return issues
}

export function hasBlockingIssue(issues: ProfileIssue[]): boolean {
  return issues.some((issue) => issue.level === 'error')
}

/** 给模型看的人群画像摘要（只讲结构，不讲成员） */
export function describeProfileForPrompt(profile: CrowdProfile): string {
  const lines: string[] = [`目标人群：${profile.name}`]
  if (profile.description) lines.push(profile.description)
  for (const dimension of normalizeDimensions(profile.dimensions)) {
    const parts = dimension.values
      .map((value) => `${value.label} ${(value.share * 100).toFixed(0)}%`)
      .join('、')
    lines.push(`- ${dimension.name}：${parts}`)
  }
  if (profile.quotas?.length) {
    for (const quota of profile.quotas) {
      const when = Object.entries(quota.when).map(([k, v]) => `${k}=${v}`).join(' 且 ')
      const then = Object.entries(quota.then).map(([k, v]) => `${k}=${v}`).join(' 且 ')
      lines.push(`- 约束：${when} 的人中，至少 ${(quota.minShare * 100).toFixed(0)}% 满足 ${then}`)
    }
  }
  return lines.join('\n')
}

/** 维度取值 key → 展示名，用于把成员翻译成自然语言 */
export function dimensionLabels(profile: CrowdProfile): Record<string, Record<string, string>> {
  const map: Record<string, Record<string, string>> = {}
  for (const dimension of profile.dimensions) {
    map[dimension.key] = Object.fromEntries(dimension.values.map((value) => [value.key, value.label]))
  }
  return map
}

/** 把成员的分类属性拼成「城市等级 一线｜月可支配收入 8k-15k」这样的短语 */
export function describeMemberDimensions(
  member: { dimensions?: Record<string, string> },
  profile: CrowdProfile,
): string {
  if (!member.dimensions) return ''
  const labels = dimensionLabels(profile)
  const parts: string[] = []
  for (const dimension of profile.dimensions) {
    const valueKey = member.dimensions[dimension.key]
    if (!valueKey) continue
    const label = labels[dimension.key]?.[valueKey] ?? valueKey
    parts.push(`${dimension.name} ${label}`)
  }
  return parts.join('｜')
}
