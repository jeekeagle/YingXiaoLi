'use server'

// ---------------------------------------------------------------------------
// 材料册的服务端动作
//
// 四件：一键成套生成、单独重做一份、撤掉一份、轮询现状。
//
// 为什么只有这四件：教师在这一页面对的是「这次课要用的那一册」，
// 册子里每一份介质都有自己的生成器智能体。他能决定的是
// 「整册按编队生成」「这一份重做」「这一份不要了」，
// 不能决定的是「哪一份该由谁生成」——那是介质定义里配置的。
//
// 所有写动作都要 medium.generate：材料是模型时间换来的，
// 助教（只读角色）不该有这个按钮，页面藏了按钮也不代表动作被拦住。
// ---------------------------------------------------------------------------

import { revalidatePath } from 'next/cache'
import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requirePermission } from '@/core/auth/context'
import { logAdminAction } from '@/core/auth/audit'
import { loadKit, planKit, runKit, type KitPlan } from '@/core/medium/kit'
import { removePrepBySlot, startPrep } from '@/core/medium/lesson-prep'
import {
  loadStudyBoard,
  recommendStudyMedia,
  saveStudyMedia,
  startStudyPrep,
  STUDY_STAGE_KEY,
  type StudyMediaItem,
  type StudySlot,
} from '@/core/medium/study-media'

/** 认课次：必须属于本校。教师的写权限由 medium.generate 统一把关。 */
async function ownedLesson(topicId: string) {
  const auth = await requirePermission('medium.generate')
  const db = await getDb()
  const [lesson] = await db
    .select({
      id: schema.topics.id,
      courseId: schema.topics.course_id,
      seq: schema.topics.seq,
      title: schema.topics.title,
      modeKey: schema.topics.mode_key,
      status: schema.topics.status,
    })
    .from(schema.topics)
    .where(and(eq(schema.topics.id, topicId), eq(schema.topics.tenant_id, auth.tenant.id)))
    .limit(1)
  if (!lesson) throw new Error('找不到这次课，或它不属于本校')
  if (!lesson.courseId) throw new Error('这次课已经从课程里撤掉了，没有可备的材料')
  if (!lesson.modeKey) throw new Error('这次课还没绑定教学模式，先去课程里排好')
  return { auth, lesson }
}

export interface KitState {
  error?: string
  ok?: string
  /** 编队方案：成套生成时让老师看见「智能体给每一份分派了什么角色」 */
  plan?: Pick<KitPlan, 'title' | 'summary' | 'source' | 'notes' | 'items'>
}

/**
 * 一键成套生成：编队智能体出方案 → 只取可提前备的 → 并发登记生成。
 *
 * 不等待生成完成。一份材料两分钟，六份就是十来分钟，同步等会让老师
 * 以为按钮没反应；登记完就返回，界面轮询 lesson_preps 的状态。
 */
export async function runKitAction(_prev: KitState, formData: FormData): Promise<KitState> {
  const topicId = String(formData.get('topicId') ?? '')
  const intent = String(formData.get('intent') ?? '').trim()
  const force = formData.get('force') === '1'

  try {
    const { auth, lesson } = await ownedLesson(topicId)
    const { plan, result } = await runKit({
      tenantId: auth.tenant.id,
      topicId: lesson.id,
      intent,
      force,
      createdBy: auth.user.id,
    })

    await logAdminAction({
      tenantId: auth.tenant.id,
      userId: auth.user.id,
      actorName: auth.user.name,
      action: 'medium.prep',
      targetType: 'topic',
      targetId: lesson.id,
      detail: {
        modeKey: lesson.modeKey,
        via: 'kit',
        planSource: plan.source,
        agentKey: plan.agentKey,
        agentVersion: plan.agentVersion,
        started: result.started.length,
        skipped: result.skipped.length,
        force,
      },
    })

    revalidatePath('/prep')
    revalidatePath(`/prep/${lesson.id}`)

    if (!result.started.length) {
      return {
        plan: brief(plan),
        error: result.skipped[0] ?? '这一册没有需要生成的材料。',
      }
    }
    const tail = result.skipped.length ? `，${result.skipped.length} 份跳过` : ''
    return {
      plan: brief(plan),
      ok: `已开始生成 ${result.started.length} 份${tail}。这一页会自动更新进度。`,
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '成套生成失败' }
  }
}

/**
 * 只出方案、不生成：让老师在花模型时间之前先看清楚
 * 「这六份分别负责讲什么、写作要求是什么」。
 *
 * 与 runKitAction 分开是刻意的：编队智能体内部走 planKit，
 * 一起做的话「我想先看看它打算怎么分」就变成了「先花掉六份生成额度」。
 */
export async function planKitAction(_prev: KitState, formData: FormData): Promise<KitState> {
  const topicId = String(formData.get('topicId') ?? '')
  const intent = String(formData.get('intent') ?? '').trim()

  try {
    const { auth, lesson } = await ownedLesson(topicId)
    const plan = await planKit({
      tenantId: auth.tenant.id,
      topicId: lesson.id,
      intent,
    })
    return { plan: brief(plan) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '出方案失败' }
  }
}

/**
 * 重做一份。
 *
 * force 恒为真：这一份已经有成品了，教师点「重做」就是要再看一版；
 * 不带 force 会被 startPrep 判成「已有成品」直接跳过，按钮看起来像坏了。
 *
 * brief 允许教师自己写：编队的方案是一份建议，某一份他觉得写得不对，
 * 应该能对着那一份改要求，而不是改整册的意图重跑六份。
 */
export async function prepOneAction(_prev: KitState, formData: FormData): Promise<KitState> {
  const topicId = String(formData.get('topicId') ?? '')
  const stageKey = String(formData.get('stageKey') ?? '')
  const mediumKey = String(formData.get('mediumKey') ?? '')
  const brief = String(formData.get('brief') ?? '').trim()
  const styleKey = String(formData.get('styleKey') ?? '').trim()

  try {
    const { auth, lesson } = await ownedLesson(topicId)
    if (!stageKey || !mediumKey) return { error: '缺了要备哪一份的信息' }

    const result = await startPrep({
      tenantId: auth.tenant.id,
      topicId: lesson.id,
      slots: [{ stageKey, mediumKey, brief: brief || null, styleKey: styleKey || null }],
      intent: brief || undefined,
      createdBy: auth.user.id,
      force: true,
    })

    await logAdminAction({
      tenantId: auth.tenant.id,
      userId: auth.user.id,
      actorName: auth.user.name,
      action: 'medium.prep',
      targetType: 'topic',
      targetId: lesson.id,
      detail: { modeKey: lesson.modeKey, via: 'single', stageKey, mediumKey, started: result.started.length },
    })

    revalidatePath(`/prep/${lesson.id}`)
    if (!result.started.length) return { error: result.skipped[0] ?? '这一份没能开始生成。' }
    return { ok: '这一份已开始重新生成。' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '重做失败' }
  }
}

/**
 * 撤掉一份。
 *
 * 按槽位撤而不是按 id：教师看到的是「brief 幕 · 课堂简报」，
 * 让它回传一个内部 id，等于把存储细节漏到页面上，
 * 也会在「开了两个标签页、其中一个已经撤过」时给出一句看不懂的错误。
 * 撤一个不存在的槽位就当成功——结果是一样的。
 */
export async function removePrepAction(_prev: KitState, formData: FormData): Promise<KitState> {
  const topicId = String(formData.get('topicId') ?? '')
  const stageKey = String(formData.get('stageKey') ?? '')
  const mediumKey = String(formData.get('mediumKey') ?? '')

  try {
    const { auth, lesson } = await ownedLesson(topicId)
    await removePrepBySlot({ tenantId: auth.tenant.id, topicId: lesson.id, stageKey, mediumKey })
    revalidatePath(`/prep/${lesson.id}`)
    revalidatePath('/prep')
    return { ok: '已撤掉这一份。' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '撤销失败' }
  }
}

/** 轮询用：只回状态，不回正文（一份 HTML 几十万字节，轮询里带回正文会把页面压死） */
export interface KitSnapshot {
  items: { stageKey: string; mediumKey: string; status: string; instanceId: string | null }[]
  progress: { total: number; generated: number; generating: number; failed: number; runtimeOnly: number }
}

export async function readKitAction(topicId: string): Promise<KitSnapshot | null> {
  try {
    const auth = await requirePermission('asset.read')
    const kit = await loadKit({ tenantId: auth.tenant.id, topicId })
    if (!kit) return null
    return {
      items: kit.items.map((item) => ({
        stageKey: item.stageKey,
        mediumKey: item.mediumKey,
        status: item.status,
        instanceId: item.instanceId,
      })),
      progress: kit.progress,
    }
  } catch {
    return null
  }
}

/** 方案只回界面要用的那几段，不回智能体原文 */
const brief = (plan: KitPlan): KitState['plan'] => ({
  title: plan.title,
  summary: plan.summary,
  source: plan.source,
  notes: plan.notes,
  items: plan.items.map((item) => ({
    stageKey: item.stageKey,
    stageTitle: item.stageTitle,
    mediumKey: item.mediumKey,
    mediumName: item.mediumName,
    container: item.container,
    role: item.role,
    brief: item.brief,
    styleKey: item.styleKey,
    preparable: item.preparable,
    status: item.status,
    instanceId: item.instanceId,
    error: item.error,
  })),
})

// ---------------------------------------------------------------------------
// 学习介质
//
// 与上面那组动作彻底分开，不共用状态、不共用候选来源：
//   课堂介质来自模式的阶段声明，有「可不可提前备」的判据；
//   学习介质来自这次课的清单，按教学目标配，全部可以课前备。
// 两者唯一共享的是 ownedLesson 这个「认课次」的校验——那是租户边界，不是业务判据。
// ---------------------------------------------------------------------------

export interface StudyState {
  error?: string
  ok?: string
  /** 推荐结果：只在教师点「让智能体配一份」之后才有 */
  recommendation?: {
    summary: string
    source: 'agent' | 'rule'
    notes: string[]
    items: StudyMediaItem[]
  }
}

/**
 * 让推荐智能体按教学目标配一份清单。
 *
 * 只出清单不改库：清单要教师看见、能改、能不采纳。
 * 与「一键生成」分开是刻意的——配清单与花掉几份生成额度是两件事。
 */
export async function recommendStudyAction(_prev: StudyState, formData: FormData): Promise<StudyState> {
  const topicId = String(formData.get('topicId') ?? '')
  const intent = String(formData.get('intent') ?? '').trim()

  try {
    const { auth, lesson } = await ownedLesson(topicId)
    const result = await recommendStudyMedia({ tenantId: auth.tenant.id, topicId: lesson.id, intent })
    return {
      recommendation: {
        summary: result.summary,
        source: result.source,
        notes: result.notes,
        items: result.items,
      },
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '推荐失败' }
  }
}

/**
 * 存清单：教师勾选/编辑之后落库。
 *
 * 收口在服务层做（saveStudyMedia），不在这里：越界的 mediumKey 与 objectiveKeys
 * 必须在进库之前被丢掉，否则别的读路径会读到它们。
 */
export async function saveStudyMediaAction(_prev: StudyState, formData: FormData): Promise<StudyState> {
  const topicId = String(formData.get('topicId') ?? '')
  const raw = String(formData.get('items') ?? '')

  let items: StudyMediaItem[]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return { error: '清单格式不对' }
    items = parsed as StudyMediaItem[]
  } catch {
    return { error: '清单格式不对' }
  }

  try {
    const { auth, lesson } = await ownedLesson(topicId)
    const result = await saveStudyMedia({ tenantId: auth.tenant.id, topicId: lesson.id, items })
    revalidatePath(`/prep/${lesson.id}`)
    revalidatePath('/prep')
    const tail = result.notes.length ? `（${result.notes.join(' ')}）` : ''
    return { ok: `已存下 ${result.items.length} 份学习介质${tail}。` }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '保存失败' }
  }
}

/** 生成清单里的学习介质（全部或指定的那几份） */
export async function prepStudyAction(_prev: StudyState, formData: FormData): Promise<StudyState> {
  const topicId = String(formData.get('topicId') ?? '')
  const intent = String(formData.get('intent') ?? '').trim()
  const mediumKey = String(formData.get('mediumKey') ?? '').trim()
  const force = formData.get('force') === '1'

  try {
    const { auth, lesson } = await ownedLesson(topicId)
    const result = await startStudyPrep({
      tenantId: auth.tenant.id,
      topicId: lesson.id,
      mediumKeys: mediumKey ? [mediumKey] : undefined,
      intent: intent || undefined,
      createdBy: auth.user.id,
      // 单独重做一份时 force 恒真：教师点「重做」就是要再看一版，
      // 不带 force 会被判成「已有成品」直接跳过，按钮看起来像坏了。
      force: force || Boolean(mediumKey),
    })

    await logAdminAction({
      tenantId: auth.tenant.id,
      userId: auth.user.id,
      actorName: auth.user.name,
      action: 'medium.prep',
      targetType: 'topic',
      targetId: lesson.id,
      detail: {
        modeKey: lesson.modeKey,
        via: mediumKey ? 'study-single' : 'study-all',
        mediumKey: mediumKey || null,
        started: result.started.length,
        skipped: result.skipped.length,
        force,
      },
    })

    revalidatePath(`/prep/${lesson.id}`)
    revalidatePath('/prep')
    if (!result.started.length) return { error: result.skipped[0] ?? '没有需要生成的学习介质。' }
    const tail = result.skipped.length ? `，${result.skipped.length} 份跳过` : ''
    return { ok: `已开始生成 ${result.started.length} 份学习介质${tail}。这一页会自动更新进度。` }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '生成失败' }
  }
}

/** 撤掉一份学习介质（清单留着，成品撤掉后可重新生成） */
export async function removeStudyPrepAction(_prev: StudyState, formData: FormData): Promise<StudyState> {
  const topicId = String(formData.get('topicId') ?? '')
  const mediumKey = String(formData.get('mediumKey') ?? '').trim()

  try {
    const { auth, lesson } = await ownedLesson(topicId)
    if (!mediumKey) return { error: '缺了要撤哪一份的信息' }
    await removePrepBySlot({
      tenantId: auth.tenant.id,
      topicId: lesson.id,
      stageKey: STUDY_STAGE_KEY,
      mediumKey,
      scope: 'study',
    })
    revalidatePath(`/prep/${lesson.id}`)
    revalidatePath('/prep')
    return { ok: '已撤掉这一份。' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '撤销失败' }
  }
}

/** 轮询用：学习介质那一栏的现状 */
export interface StudySnapshot {
  items: { mediumKey: string; status: StudySlot['status']; instanceId: string | null }[]
  progress: { total: number; generated: number; generating: number; failed: number }
}

export async function readStudyAction(topicId: string): Promise<StudySnapshot | null> {
  try {
    const auth = await requirePermission('asset.read')
    const board = await loadStudyBoard({ tenantId: auth.tenant.id, topicId })
    if (!board) return null
    return {
      items: board.items.map((item) => ({
        mediumKey: item.mediumKey,
        status: item.status,
        instanceId: item.instanceId,
      })),
      progress: board.progress,
    }
  } catch {
    return null
  }
}
