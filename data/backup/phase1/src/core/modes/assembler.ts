// ---------------------------------------------------------------------------
// 模式装配器（编排层）
//
// 平台的核心主张是「能力供给 + 编排配置」：智能体、角色、人群、介质都是资产，
// 模式只是把它们按阶段排成一节课。这里是排版面的纯逻辑——不碰数据库、不碰 React，
// 好让「哪些编排是坏的」可以被单测钉住。
//
// 三种问题分级：
//   error  编排跑不起来（引用不存在的资产、阶段没有 key、重复 key）
//   warn   能跑但不会教好（没人说话、没有可交接的阶段、带世界却没有人群）
// ---------------------------------------------------------------------------

import type { Stage, StagePresentation, StageTransition } from '../types'

export const STAGE_PRESENTATIONS: { value: StagePresentation; label: string; hint: string }[] = [
  { value: 'chat', label: '对话', hint: '学生与角色/教练轮流发言' },
  { value: 'panel', label: '评审团', hint: '多个角色各给一份结构化意见' },
  { value: 'compare', label: '对照', hint: '并列比较几份产出或几个方案' },
  { value: 'checklist', label: '清单', hint: '逐条核对硬性条件' },
  { value: 'workbench', label: '操作台', hint: '学生提交结构化决策并结算' },
]

export const STAGE_TRANSITIONS: { value: StageTransition; label: string; hint: string }[] = [
  { value: 'student', label: '学生决定', hint: '学生点「下一阶段」才走' },
  { value: 'auto', label: '自动进入', hint: '上一阶段产出齐了就自动走' },
  { value: 'teacher', label: '教师放行', hint: '教师确认后全班一起走' },
]

export const AGENT_KIND_LABEL: Record<string, string> = {
  platform: '平台内核',
  teaching: '教学',
  role: '角色',
  crowd: '人群成员',
  generator: '介质生成',
}

export interface CatalogAgent {
  key: string
  name: string
  kind: string
}
export interface CatalogRole {
  key: string
  name: string
  agentKey: string
}
export interface CatalogCrowd {
  key: string
  name: string
  size: number
}
export interface CatalogMedium {
  key: string
  name: string
}

export interface AssemblerCatalog {
  agents: CatalogAgent[]
  roles: CatalogRole[]
  crowds: CatalogCrowd[]
  media: CatalogMedium[]
}

export type IssueLevel = 'error' | 'warn'

export interface StageIssue {
  level: IssueLevel
  /** 归属阶段的 key；整体问题为空 */
  stageKey?: string
  message: string
}

const KEY_PATTERN = /^[a-z][a-z0-9_]{1,63}$/

/** 新阶段的骨架——放在末尾，默认停用，避免「加了就生效」 */
export function emptyStage(index: number): Stage {
  return {
    key: `stage_${index + 1}`,
    title: `第 ${index + 1} 阶段`,
    agents: [],
    roles: [],
    crowds: [],
    media: [],
    presentation: 'chat',
    transition: 'student',
    guidance: '',
    enabled: true,
  }
}

export function moveStage(stages: Stage[], from: number, to: number): Stage[] {
  if (from === to || from < 0 || from >= stages.length) return stages
  const next = [...stages]
  const [item] = next.splice(from, 1)
  const target = Math.max(0, Math.min(next.length, to))
  next.splice(target, 0, item)
  return next
}

export function toggleStage(stages: Stage[], index: number): Stage[] {
  return stages.map((stage, i) => (i === index ? { ...stage, enabled: stage.enabled === false ? true : false } : stage))
}

export function updateStage(stages: Stage[], index: number, patch: Partial<Stage>): Stage[] {
  return stages.map((stage, i) => (i === index ? { ...stage, ...patch } : stage))
}

export function removeStage(stages: Stage[], index: number): Stage[] {
  return stages.filter((_, i) => i !== index)
}

/** 编排体检：阶段能不能真的跑起来 */
export function validateStages(
  stages: Stage[] | null | undefined,
  catalog: AssemblerCatalog,
): StageIssue[] {
  const list = stages ?? []
  const issues: StageIssue[] = []
  if (!list.length) {
    issues.push({ level: 'error', message: '一个阶段都没有，这个模式点开是空白' })
    return issues
  }

  const agentKeys = new Set(catalog.agents.map((item) => item.key))
  const roleKeys = new Set(catalog.roles.map((item) => item.key))
  const crowdKeys = new Set(catalog.crowds.map((item) => item.key))
  const mediumKeys = new Set(catalog.media.map((item) => item.key))

  const seen = new Map<string, number>()
  list.forEach((stage, index) => {
    const label = `第 ${index + 1} 阶段「${stage.title || '(无标题)'}」`
    if (!stage.key || !KEY_PATTERN.test(stage.key)) {
      issues.push({ level: 'error', stageKey: stage.key, message: `${label} 的标识不合法（小写字母开头，可含数字下划线）` })
    }
    const duplicate = stage.key ? seen.get(stage.key) : undefined
    if (duplicate !== undefined) {
      issues.push({ level: 'error', stageKey: stage.key, message: `${label} 与第 ${duplicate + 1} 阶段用了同一个标识 ${stage.key}` })
    } else if (stage.key) {
      seen.set(stage.key, index)
    }
    if (!stage.title?.trim()) issues.push({ level: 'error', stageKey: stage.key, message: `${label} 没有标题，学生看不到自己在哪一步` })

    for (const key of stage.agents ?? []) {
      if (!agentKeys.has(key)) issues.push({ level: 'error', stageKey: stage.key, message: `${label} 引用了不存在的智能体 ${key}` })
    }
    for (const key of stage.roles ?? []) {
      if (!roleKeys.has(key)) issues.push({ level: 'error', stageKey: stage.key, message: `${label} 引用了不存在的角色 ${key}` })
    }
    for (const key of stage.crowds ?? []) {
      if (!crowdKeys.has(key)) issues.push({ level: 'error', stageKey: stage.key, message: `${label} 引用了不存在的人群 ${key}` })
    }
    for (const key of stage.media ?? []) {
      if (!mediumKeys.has(key)) issues.push({ level: 'error', stageKey: stage.key, message: `${label} 引用了不存在的介质 ${key}` })
    }

    if (!(stage.agents ?? []).length && !(stage.roles ?? []).length && !(stage.crowds ?? []).length) {
      issues.push({
        level: 'warn',
        stageKey: stage.key,
        message: `${label} 没有挂任何智能体/角色/人群——如果这一步就是让学生自己动手写，那没问题；否则学生只会看到一个空阶段`,
      })
    }
  })

  if (!list.some((stage) => stage.enabled !== false)) {
    issues.push({ level: 'error', message: '所有阶段都停用了，这个模式点开就走不动' })
  }
  if (!list.some((stage) => stage.transition === 'teacher')) {
    issues.push({ level: 'warn', message: '没有任何阶段交给教师放行——课堂节奏完全由学生自己掌握，可能来不及收束' })
  }
  return issues
}

/** 带世界（有结算）的模式必须至少有一个阶段挂了人群，否则结算无人可算 */
export function validateWorld(stages: Stage[] | null | undefined, hasWorld: boolean): StageIssue[] {
  if (!hasWorld) return []
  const anyCrowd = (stages ?? []).some((stage) => stage.enabled !== false && (stage.crowds ?? []).length > 0)
  return anyCrowd
    ? []
    : [{ level: 'error', message: '这个模式带状态世界，但没有任何阶段挂了人群——结算时无人可算' }]
}

export function summarize(stages: Stage[] | null | undefined, issues: StageIssue[]): {
  stages: number
  enabled: number
  agents: number
  errors: number
  warns: number
} {
  const list = stages ?? []
  const agentSet = new Set<string>()
  for (const stage of list) for (const key of stage.agents ?? []) agentSet.add(key)
  return {
    stages: list.length,
    enabled: list.filter((stage) => stage.enabled !== false).length,
    agents: agentSet.size,
    errors: issues.filter((issue) => issue.level === 'error').length,
    warns: issues.filter((issue) => issue.level === 'warn').length,
  }
}
