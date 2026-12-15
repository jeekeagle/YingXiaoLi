'use server'

// ---------------------------------------------------------------------------
// 上课台的服务端动作：发码上课、下课关码
//
// 两个动作都只有一件事要做对——「这个班是不是你的」。
// 扫码入场是整条链路上最容易被误用的一环：签到码一旦泄露，任何拿到码的人
// 都能往名册里塞一条 guest 记录。所以这里对 classId 的校验不是走个流程，
// 而是把「本校」和「本人带班」两道条件都落到 SQL 的 where 里，
// 让越权查询返回的是「不存在」，而不是「查到了但不该给你」。
// ---------------------------------------------------------------------------

import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { closeCheckin, openCheckin } from '@/core/tenant/checkin'
import { checkinQrSvg } from '@/core/tenant/checkin-qr'
import { checkinUrl, siteOrigin } from '@/core/util/site-url'
import { loadClassroomBoard, loadClassroomProgress, type ClassroomBoard, type ClassroomProgress } from '@/core/classroom/board'
import { loadProjectionBoard, type ProjectionBoard } from '@/core/classroom/projection'

export interface CheckinPayload {
  id: string
  classId: string
  /** 这次课上的是哪一次课；投影屏靠它找课次，而不是靠模式 */
  topicId: string | null
  modeKey: string
  code: string
  title: string
  /** ISO 字符串：Server Action 的返回值要能被客户端直接 JSON 化，不传 Date */
  expiresAt: string | null
}

export interface OpenCheckinResult {
  ok?: boolean
  error?: string
  checkin?: CheckinPayload
  /** 可直接内联的 SVG；手机上不必缩，投影上放大不糊 */
  qrSvg?: string
  /** 二维码里编的完整地址，教师复制到群里也能用 */
  url?: string
}

const toPayload = (row: {
  id: string
  classId: string
  topicId: string | null
  modeKey: string
  code: string
  title: string
  expiresAt: Date | null
}): CheckinPayload => ({
  id: row.id,
  classId: row.classId,
  topicId: row.topicId,
  modeKey: row.modeKey,
  code: row.code,
  title: row.title,
  expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
})

/**
 * 发码上课。
 *
 * 二维码里编的是绝对地址，而绝对地址只能从请求头推（见 core/util/site-url）。
 * 这一点不能省成相对路径：手机相机扫出一个 `/checkin/ABC123` 是打不开的，
 * 而教师通常要等到学生举着手机说「扫不出来」才会发现问题。
 */
export async function openCheckinAction(input: {
  classId: string
  /** 这一次课（topics.id）：发码绑课次，模式由课次决定 */
  topicId: string
}): Promise<OpenCheckinResult> {
  try {
    const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
    if (!can(auth.role, 'class.assign')) return { error: '你的角色不能开课' }

    const db = await getDb()
    const ownsAll = can(auth.role, 'class.read_all')
    const [klass] = await db
      .select({ id: schema.classes.id, owner_id: schema.classes.owner_id, status: schema.classes.status })
      .from(schema.classes)
      .where(
        ownsAll
          ? and(eq(schema.classes.id, input.classId), eq(schema.classes.tenant_id, auth.tenant.id))
          : and(
              eq(schema.classes.id, input.classId),
              eq(schema.classes.tenant_id, auth.tenant.id),
              eq(schema.classes.owner_id, auth.user.id),
            ),
      )
      .limit(1)
    if (!klass) return { error: '找不到这个班级，或它不在你名下' }
    if (klass.status !== 'open') return { error: '这个班级已归档，不能再开课' }

    const row = await openCheckin({
      tenantId: auth.tenant.id,
      classId: klass.id,
      topicId: input.topicId,
      createdBy: auth.user.id,
    })

    const origin = await siteOrigin()
    const url = checkinUrl(origin, row.code)

    return {
      ok: true,
      checkin: toPayload(row),
      // moduleSize 6：签到码要投到教室前排也能看清，模糊的码学生要扫三次
      qrSvg: checkinQrSvg(url, { moduleSize: 6 }),
      url,
    }
  } catch (error) {
    // Server Action 抛出的异常在生产环境会被替换成一句通用报错，
    // 教师只会看到「出了点问题」，不知道是模式不支持还是网络断了。
    return { error: error instanceof Error ? error.message : '发码失败，请重试' }
  }
}

/** 下课关码。已入场的 guest 不受影响——关的是入口，不是已经坐在教室里的人。 */
export async function closeCheckinAction(input: { classId: string; checkinId: string }): Promise<{
  ok?: boolean
  error?: string
}> {
  try {
    const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
    if (!can(auth.role, 'class.assign')) return { error: '你的角色不能关码' }

    const db = await getDb()
    const ownsAll = can(auth.role, 'class.read_all')
    const [klass] = await db
      .select({ id: schema.classes.id })
      .from(schema.classes)
      .where(
        ownsAll
          ? and(eq(schema.classes.id, input.classId), eq(schema.classes.tenant_id, auth.tenant.id))
          : and(
              eq(schema.classes.id, input.classId),
              eq(schema.classes.tenant_id, auth.tenant.id),
              eq(schema.classes.owner_id, auth.user.id),
            ),
      )
      .limit(1)
    if (!klass) return { error: '找不到这个班级，或它不在你名下' }

    // 这里必须再查一次「这张码是不是这个班的」。
    // 上面那段只证明了「这个班是你的」，证明不了「这张码属于这个班」——
    // closeCheckin 内部只按 (id, tenant_id) 收窄，同校另一位教师的码
    // 只要 id 被换进来就能被关掉，而页面上的按钮看起来完全正常。
    const [row] = await db
      .select({ id: schema.checkins.id })
      .from(schema.checkins)
      .where(
        and(
          eq(schema.checkins.id, input.checkinId),
          eq(schema.checkins.class_id, klass.id),
          eq(schema.checkins.tenant_id, auth.tenant.id),
        ),
      )
      .limit(1)
    if (!row) return { error: '这张签到码不属于这个班级' }

    await closeCheckin({ tenantId: auth.tenant.id, checkinId: input.checkinId })
    return { ok: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '关码失败，请重试' }
  }
}

// ---------------------------------------------------------------------------
// 投影屏：课程进度 + 课堂主持智能体写的这一屏内容
// ---------------------------------------------------------------------------

/** 认班：与发码同一条口径（本校 + 本人带班，或看全校的角色） */
async function ownedClassForBoard(classId: string) {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  if (!can(auth.role, 'class.assign')) throw new Error('你的角色不能控制课堂投影')
  const db = await getDb()
  const ownsAll = can(auth.role, 'class.read_all')
  const [klass] = await db
    .select({ id: schema.classes.id })
    .from(schema.classes)
    .where(
      ownsAll
        ? and(eq(schema.classes.id, classId), eq(schema.classes.tenant_id, auth.tenant.id))
        : and(
            eq(schema.classes.id, classId),
            eq(schema.classes.tenant_id, auth.tenant.id),
            eq(schema.classes.owner_id, auth.user.id),
          ),
    )
    .limit(1)
  if (!klass) throw new Error('找不到这个班级，或它不在你名下')
  return { auth, klass }
}

export interface BoardResult {
  board?: ClassroomBoard
  error?: string
}

export interface ProjectionResult {
  board?: ProjectionBoard
  error?: string
}

/**
 * 打开投影屏时取一次静态版式（不调模型，秒开）。
 *
 * 这是投影的默认来源。旧 readClassroomBoardAction 保留，供教师想「让智能体
 * 给这一幕写几句提示」时手动点一次——生成物可以有，但不该是投影的唯一来源。
 */
export async function readProjectionAction(input: {
  classId: string
  modeKey: string
}): Promise<ProjectionResult> {
  try {
    const { auth, klass } = await ownedClassForBoard(input.classId)
    const board = await loadProjectionBoard({
      tenantId: auth.tenant.id,
      classId: klass.id,
      modeKey: input.modeKey,
    })
    return { board }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '投影屏读取失败' }
  }
}

/**
 * 打开投影屏时取一次完整内容（会调课堂主持智能体）。
 * 模型不可用时服务层会返回规则兜底版并带 notes，不阻塞投影。
 */
export async function readClassroomBoardAction(input: {
  classId: string
  modeKey: string
}): Promise<BoardResult> {
  try {
    const { auth, klass } = await ownedClassForBoard(input.classId)
    const board = await loadClassroomBoard({
      tenantId: auth.tenant.id,
      classId: klass.id,
      modeKey: input.modeKey,
    })
    return { board }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '投影内容生成失败' }
  }
}

/** 轻量刷新进度（不调模型）：投影屏每几秒调用一次 */
export async function readClassroomProgressAction(input: {
  classId: string
  modeKey: string
}): Promise<{ progress?: ClassroomProgress; error?: string }> {
  try {
    const { auth, klass } = await ownedClassForBoard(input.classId)
    const progress = await loadClassroomProgress({
      tenantId: auth.tenant.id,
      classId: klass.id,
      modeKey: input.modeKey,
    })
    return { progress }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '进度读取失败' }
  }
}
