'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { denyUnless } from '@/core/auth/guard'
import { loadAssemblerCatalog } from '@/core/modes/catalog'
import { createModeDraft, deleteModeIfUnused, type ModeKind } from '@/core/modes/service'
import { validateStages, validateWorld } from '@/core/modes/assembler'
import type { CrowdSampling, Stage } from '@/core/types'
import {
  DEFAULT_MAX_CROWD_SIZE,
  validateProfile,
  type CrowdProfile,
} from '@/core/crowd/dimension'
import { generateCrowdFromProfile } from '@/core/crowd/sampling'
import { reportValidityForMembers, type CrowdValidityReport } from '@/core/crowd/validity'
import type { CrowdMember } from '@/core/types'

export interface AssetState {
  status: 'idle' | 'ok' | 'error'
  message: string
  /**
   * 预览类动作的返回值：只算不存，给界面画「改完会变成什么样」。
   *
   * 只有「预览画像」这一个动作用它。加这个字段而不是新开一个 state 类型，
   * 是因为预览与保存共用同一套自检与生成逻辑，拆成两个类型会让两边逐渐分叉。
   */
  preview?: CrowdPreview
}

/** 一次未落库的生成结果：名义分配、修补次数、代表性报告 */
export interface CrowdPreview {
  size: number
  allocation: { key: string; label: string; size: number }[]
  repairs: { association: number; quota: number }
  validity: CrowdValidityReport
  /** 自检告警（error 级的已经在动作里拦掉了，这里只会有 warn） */
  warnings: string[]
  /** 前几个成员，给「这批人长什么样」一个具体的样子 */
  sample: CrowdMember[]
}

/** 介质定义 → 换绑生成智能体与默认风格 */
export async function updateMediumBinding(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  const agentKey = String(form.get('agentKey') ?? '').trim()
  const styleKey = String(form.get('styleKey') ?? '').trim()
  if (!key) return { status: 'error', message: '缺少介质标识' }
  if (!/^[a-z][a-z0-9_]{1,63}$/i.test(agentKey)) return { status: 'error', message: '生成智能体标识不合法' }

  const db = await getDb()
  const [agent] = await db.select({ id: schema.agents.id }).from(schema.agents).where(eq(schema.agents.key, agentKey)).limit(1)
  if (!agent) return { status: 'error', message: '找不到该智能体，请先在智能体页创建' }

  await db
    .update(schema.mediumDefs)
    .set({ generator_agent_key: agentKey, default_style_key: styleKey || null, updated_at: new Date() })
    .where(eq(schema.mediumDefs.key, key))
  revalidatePath('/admin/media')
  return { status: 'ok', message: `${key} 的生成器已切换为 ${agentKey}` }
}

/** 人群 → 调整每轮发声人数与抽样策略 */
export async function updateCrowdSampling(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  const speakPerRound = Number(form.get('speakPerRound') ?? 0)
  const strategy = String(form.get('strategy') ?? 'stratified')
  if (!key) return { status: 'error', message: '缺少人群标识' }
  if (!Number.isInteger(speakPerRound) || speakPerRound < 0 || speakPerRound > 30) {
    return { status: 'error', message: '每轮发声人数应在 0–30 之间（越大越贵）' }
  }
  if (!['stratified', 'random', 'outlier'].includes(strategy)) return { status: 'error', message: '抽样策略不合法' }

  const db = await getDb()
  const [row] = await db.select().from(schema.crowds).where(eq(schema.crowds.key, key)).limit(1)
  if (!row) return { status: 'error', message: '找不到该人群' }
  const sampling: CrowdSampling = { speakPerRound, strategy: strategy as CrowdSampling['strategy'] }
  await db.update(schema.crowds).set({ sampling, updated_at: new Date() }).where(eq(schema.crowds.key, key))
  revalidatePath('/admin/roles')
  return { status: 'ok', message: `已更新：每轮 ${speakPerRound} 人开口（${strategy}）` }
}

/** 模式 → 编辑阶段编排（JSON） */
export async function updateModeStages(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  const raw = String(form.get('stages') ?? '')
  if (!key) return { status: 'error', message: '缺少模式标识' }

  let stages: Stage[]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return { status: 'error', message: '阶段必须是至少含一项的数组' }
    for (const stage of parsed) {
      if (!stage || typeof stage.key !== 'string' || typeof stage.title !== 'string') {
        return { status: 'error', message: '每个阶段必须有 key 与 title' }
      }
      if (!Array.isArray(stage.agents)) return { status: 'error', message: '每个阶段必须有 agents 数组' }
    }
    stages = parsed as Stage[]
  } catch {
    return { status: 'error', message: '阶段 JSON 无法解析' }
  }

  const db = await getDb()
  // 服务器再验一次：装配器的体检只看当前页面加载时的资产目录，绕不过真库
  const catalog = await loadAssemblerCatalog()
  const [existing] = await db.select({ world: schema.modes.world }).from(schema.modes).where(eq(schema.modes.key, key)).limit(1)
  if (!existing) return { status: 'error', message: '找不到该模式' }
  const hasWorld = Boolean((existing.world as { engine?: string } | null)?.engine)
  const issues = [...validateStages(stages, catalog), ...validateWorld(stages, hasWorld)]
  const errors = issues.filter((issue) => issue.level === 'error')
  if (errors.length) {
    return { status: 'error', message: `编排还有 ${errors.length} 个必须先修的问题：${errors[0].message}` }
  }

  await db.update(schema.modes).set({ stages, updated_at: new Date() }).where(eq(schema.modes.key, key))
  revalidatePath('/admin/modes')
  revalidatePath(`/admin/modes/${key}`)
  const warns = issues.length - errors.length
  return {
    status: 'ok',
    message: `${key} 的阶段编排已保存（${stages.length} 个阶段${warns ? `，${warns} 条提醒` : ''}）`,
  }
}

/**
 * 模式 → 保存它自带的市场刻度
 *
 * 为什么单独一个动作而不是并进 updateModeStages：阶段编排改的是「怎么教」，
 * 刻度改的是「这堂课在什么张力上」，两者的修改频率与责任人都不一样——
 * 排课的人调顺序，定课的人定成本。
 *
 * 为什么刻度必须跟着模式走：同一套资产，单位成本 45 与 82 是两门完全不同的课。
 * 45 时「该不该涨价」是个假问题（不涨价最赚钱），82 时才是真问题。
 * 刻度只来自学生开局手填时，教师排好的课好不好，取决于学生填了什么。
 *
 * 留空 = 该项不覆盖，用系统默认。这样教师只需填他真正在意的那几项。
 */
export async function updateModeScenario(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  if (!key) return { status: 'error', message: '缺少模式标识' }

  /** 数字字段：留空不写，填了必须是有限数 */
  const numeric = (name: string): { value?: number; error?: string } => {
    const raw = String(form.get(name) ?? '').trim()
    if (!raw) return {}
    const value = Number(raw)
    if (!Number.isFinite(value)) return { error: `${name} 不是数字` }
    return { value }
  }

  const scenario: Record<string, unknown> = {}
  for (const name of ['basePrice', 'baseDemand', 'unitCost', 'budget', 'competitorStrength', 'rivalPrice']) {
    const parsed = numeric(name)
    if (parsed.error) return { status: 'error', message: parsed.error }
    if (parsed.value !== undefined) scenario[name] = parsed.value
  }

  // 成本高于基准价时，这堂课从第一轮起就亏——多半是填反了，不是想教「越卖越亏」
  if (typeof scenario.basePrice === 'number' && typeof scenario.unitCost === 'number' && scenario.unitCost > scenario.basePrice) {
    return { status: 'error', message: `单位成本 ${scenario.unitCost} 高于基准价 ${scenario.basePrice}，这样的课每一轮都亏。确认没填反再保存。` }
  }

  for (const name of ['industry', 'product']) {
    const raw = String(form.get(name) ?? '').trim()
    if (raw) scenario[name] = raw
  }

  const db = await getDb()
  const [existing] = await db.select({ id: schema.modes.id }).from(schema.modes).where(eq(schema.modes.key, key)).limit(1)
  if (!existing) return { status: 'error', message: '找不到该模式' }

  await db
    .update(schema.modes)
    .set({ scenario: Object.keys(scenario).length ? scenario : null, updated_at: new Date() })
    .where(eq(schema.modes.key, key))
  revalidatePath('/admin/modes')
  revalidatePath(`/admin/modes/${key}`)

  const filled = Object.keys(scenario).length
  return {
    status: 'ok',
    message: filled
      ? `${key} 的市场刻度已保存（${filled} 项）。之后开的局都按这个刻度结算。`
      : `${key} 的市场刻度已清空，恢复系统默认。`,
  }
}

/**
 * 模式 → 复制一份做新模式的起点
 *
 * 为什么要有：老师想改一节课的教学节奏，最怕的是改坏正在用的那个模式。
 * 复制出来的是一份独立的编排，可以随便试；阶段与原模式一样，但开局时各自锁定版本。
 */
export async function duplicateMode(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const sourceKey = String(form.get('key') ?? '')
  const rawKey = String(form.get('newKey') ?? '').trim()
  const rawName = String(form.get('newName') ?? '').trim()
  if (!sourceKey) return { status: 'error', message: '缺少源模式' }
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(rawKey)) return { status: 'error', message: '新模式标识不合法（小写字母开头，可含数字下划线）' }
  if (!rawName) return { status: 'error', message: '请给新模式起个名字' }

  const db = await getDb()
  const [source] = await db.select().from(schema.modes).where(eq(schema.modes.key, sourceKey)).limit(1)
  if (!source) return { status: 'error', message: '找不到源模式' }
  const [conflict] = await db.select({ id: schema.modes.id }).from(schema.modes).where(eq(schema.modes.key, rawKey)).limit(1)
  if (conflict) return { status: 'error', message: `标识 ${rawKey} 已被占用` }

  await db.insert(schema.modes).values({
    id: crypto.randomUUID(),
    key: rawKey,
    name: rawName,
    description: source.description,
    pedagogy: source.pedagogy,
    stages: source.stages,
    world: source.world,
    event_strategy: source.event_strategy,
    status: 'active',
  })
  revalidatePath('/admin/modes')
  return { status: 'ok', message: `已复制为 ${rawName}（${rawKey}），接下来在装配器里改它不影响原模式` }
}

/**
 * 画像 JSON → 自检 → 生成。
 *
 * 抽出来是因为预览与保存必须走**完全同一套**判定：预览说「可以、偏离 0.03」，
 * 点保存却失败或得到另一个数，预览就变成了摆设——而预览的全部意义就是让人
 * 敢在点保存之前先看一眼。seed 由调用方给，两者刻意不同：
 * 预览用固定 seed（同一个画像永远预览出同一批人，可反复比较），
 * 保存用带时间戳的 seed（每次重算都换一批人，避免两次课用同一批样本）。
 */
function prepareCrowd(raw: string, total: number, seed: string): {
  profile?: CrowdProfile
  generated?: ReturnType<typeof generateCrowdFromProfile>
  warnings: string[]
  error?: string
} {
  let profile: CrowdProfile
  try {
    profile = JSON.parse(raw) as CrowdProfile
  } catch {
    return { warnings: [], error: '画像 JSON 无法解析' }
  }

  const issues = validateProfile(profile)
  const blocking = issues.find((issue) => issue.level === 'error')
  if (blocking) {
    return { warnings: [], error: `画像未通过自检：${blocking.message}` }
  }

  if (!Number.isFinite(total) || total <= 0) {
    return { warnings: [], error: '人群规模必须是正整数' }
  }
  const limit = profile.maxSize ?? DEFAULT_MAX_CROWD_SIZE
  if (total > limit) {
    return { warnings: [], error: `人群规模上限为 ${limit} 人` }
  }

  return {
    profile,
    generated: generateCrowdFromProfile(profile, Math.floor(total), seed),
    warnings: issues.filter((issue) => issue.level === 'warn').map((issue) => issue.message),
  }
}

/**
 * 人群 → 只预览不保存。
 *
 * 为什么值得单独一个动作：画像是 JSON，改错一个数字不会有任何即时反馈，
 * 而保存会立刻把正在用的那批人换掉——上课前十分钟改坏画像，课就上不了。
 * 预览让人先看到「名义怎么分、修补了多少次、偏离变成多少、这批人长什么样」，
 * 确认没问题再点保存。
 */
export async function previewCrowdProfile(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  const raw = String(form.get('profile') ?? '')
  const size = Number(form.get('size') ?? 0)
  if (!key) return { status: 'error', message: '缺少人群标识' }

  // 固定 seed：同一个画像每次预览都得到同一批人，改一处再看一次才能比出差异
  const prepared = prepareCrowd(raw, size, `${key}:preview`)
  if (prepared.error || !prepared.profile || !prepared.generated) {
    return { status: 'error', message: prepared.error ?? '生成失败' }
  }

  const { profile, generated, warnings } = prepared
  const validity = reportValidityForMembers(generated.members, profile)
  return {
    status: 'ok',
    message: `预览 ${generated.members.length} 人：平均偏离 ${validity.meanTvd}（${validity.status}）。尚未保存。`,
    preview: {
      size: generated.members.length,
      allocation: generated.allocation,
      repairs: generated.repairs,
      validity,
      warnings,
      sample: generated.members.slice(0, 12),
    },
  }
}

/**
 * 人群 → 编辑画像并重新生成成员。
 *
 * 为什么必须重算而不是只存下来：成员是画像的采样结果。
 * 改了分布却留着旧成员，偏离校验会立刻报红，而那个红不是画像的问题，
 * 是「画像和成员来自两个不同版本」——学生看到的是假警报，且无法自查。
 */
export async function updateCrowdProfile(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  const raw = String(form.get('profile') ?? '')
  const size = Number(form.get('size') ?? 0)
  if (!key) return { status: 'error', message: '缺少人群标识' }

  const prepared = prepareCrowd(raw, size, `${key}:${Date.now()}`)
  if (prepared.error || !prepared.profile || !prepared.generated) {
    return { status: 'error', message: prepared.error ?? '生成失败' }
  }
  const { profile, generated, warnings } = prepared
  const validity = reportValidityForMembers(generated.members, profile)

  const db = await getDb()
  const [row] = await db.select({ id: schema.crowds.id }).from(schema.crowds).where(eq(schema.crowds.key, key)).limit(1)
  if (!row) return { status: 'error', message: '找不到该人群' }

  await db
    .update(schema.crowds)
    .set({ profile, members: generated.members, size: generated.members.length, updated_at: new Date() })
    .where(eq(schema.crowds.key, key))

  revalidatePath('/admin/roles')
  return {
    status: 'ok',
    message: `已按新画像重算 ${generated.members.length} 人（平均偏离 ${validity.meanTvd}，${validity.status}）${
      warnings.length ? `；注意 ${warnings.length} 条告警` : ''
    }`,
  }
}

/**
 * 模式 → 新建一节课的壳子
 *
 * 只建骨架不代劳编排：新模式的阶段是空的一张，教师进装配器自己排。
 * key 一旦开局就不能改——会话路由按 key 找模式，改 key 等于把已开的局丢掉。
 */
export async function createMode(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const kind = String(form.get('kind') ?? 'dialogue')
  if (!['dialogue', 'pricing_world'].includes(kind)) return { status: 'error', message: '模式类型不合法' }
  const key = String(form.get('key') ?? '').trim()

  try {
    await createModeDraft({
      key,
      name: String(form.get('name') ?? ''),
      description: String(form.get('description') ?? ''),
      pedagogy: String(form.get('pedagogy') ?? ''),
      kind: kind as ModeKind,
    })
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '创建失败' }
  }

  revalidatePath('/admin/modes')
  redirect(`/admin/modes/${key}`)
}

/** 模式 → 改基本信息（标识不可改） */
export async function updateModeProfile(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  const name = String(form.get('name') ?? '').trim()
  const description = String(form.get('description') ?? '').trim()
  const pedagogy = String(form.get('pedagogy') ?? '').trim()
  const roundsRaw = String(form.get('rounds') ?? '').trim()
  const eventsEnabled = form.get('eventsEnabled') === 'on'
  const intensity = String(form.get('intensity') ?? 'mild')
  if (!key) return { status: 'error', message: '缺少模式标识' }
  if (!name) return { status: 'error', message: '模式名称不能为空' }
  if (!['mild', 'intense'].includes(intensity)) return { status: 'error', message: '事件强度不合法' }

  const db = await getDb()
  const [mode] = await db.select().from(schema.modes).where(eq(schema.modes.key, key)).limit(1)
  if (!mode) return { status: 'error', message: '找不到该模式' }

  const world = (mode.world ?? null) as { engine: string; variables: unknown[]; rounds?: number } | null
  if (world && roundsRaw) {
    const rounds = Number(roundsRaw)
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 20) {
      return { status: 'error', message: '轮次应在 1–20 之间' }
    }
    world.rounds = rounds
  }

  await db
    .update(schema.modes)
    .set({
      name,
      description: description || null,
      pedagogy: pedagogy || null,
      world,
      event_strategy: { enabled: eventsEnabled, intensity },
      updated_at: new Date(),
    })
    .where(eq(schema.modes.key, key))

  revalidatePath('/admin/modes')
  revalidatePath(`/admin/modes/${key}`)
  return { status: 'ok', message: '基本信息已保存（标识不可改：会话是按标识找模式的）' }
}

/** 模式 → 删除（只允许从没开过局的） */
export async function removeMode(_previous: AssetState, form: FormData): Promise<AssetState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  if (!key) return { status: 'error', message: '缺少模式标识' }
  try {
    await deleteModeIfUnused(key)
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '删除失败' }
  }
  revalidatePath('/admin/modes')
  redirect('/admin/modes')
}
