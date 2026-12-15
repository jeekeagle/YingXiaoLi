'use server'

// ---------------------------------------------------------------------------
// 平台运营方：开通学校、调整配额、暂停学校
//
// 一条边界写在代码里而不是文档里：
//   运营方能看到「用量」，看不到「课堂内容」。这里所有查询都只返回计数，
//   不返回学生姓名、消息、复盘。开一家学校不等于有资格读它的课堂。
// ---------------------------------------------------------------------------

import { revalidatePath } from 'next/cache'
import { eq, sql } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requirePermission } from '@/core/auth/context'
import { logAdminAction } from '@/core/auth/audit'
import { newId } from '@/core/util/id'

export interface OpsState {
  error?: string
  ok?: string
}

const slugify = (value: string) =>
  value.toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)

export async function createTenant(_prev: OpsState, formData: FormData): Promise<OpsState> {
  const auth = await requirePermission('tenant.create')
  const name = String(formData.get('name') ?? '').trim()
  const slugInput = String(formData.get('slug') ?? '').trim()
  const intro = String(formData.get('intro') ?? '').trim()
  const maxTeachers = Number(formData.get('maxTeachers') ?? 20)
  const maxClasses = Number(formData.get('maxClasses') ?? 30)
  const monthlyCalls = Number(formData.get('monthlyCalls') ?? 5000)

  if (!name) return { error: '请填写学校名称' }
  const slug = slugify(slugInput || name)
  if (!slug) return { error: '请填写英文短标识（用于登录与链接）' }

  const db = await getDb()
  const [clash] = await db.select({ id: schema.tenants.id }).from(schema.tenants)
    .where(eq(schema.tenants.slug, slug)).limit(1)
  if (clash) return { error: `短标识「${slug}」已被占用` }

  const id = newId()
  await db.insert(schema.tenants).values({
    id, slug, name, kind: 'school', plan: 'standard', intro: intro || null,
    quota: {
      maxTeachers: Number.isFinite(maxTeachers) ? maxTeachers : 20,
      maxClasses: Number.isFinite(maxClasses) ? maxClasses : 30,
      monthlyCalls: Number.isFinite(monthlyCalls) ? monthlyCalls : 5000,
      monthlyMedia: 200,
    },
    status: 'active',
  })

  await logAdminAction({
    tenantId: auth.tenant.id, userId: auth.user.id, actorName: auth.user.name,
    action: 'tenant.create', targetType: 'tenant', targetId: id,
    detail: { name, slug },
  })

  revalidatePath('/ops')
  return { ok: `已开通「${name}」。接下来让该校第一位管理员注册，再把他加为学校管理员。` }
}

export async function updateQuota(_prev: OpsState, formData: FormData): Promise<OpsState> {
  const auth = await requirePermission('quota.manage')
  const tenantId = String(formData.get('tenantId') ?? '')
  const maxTeachers = Number(formData.get('maxTeachers') ?? 0)
  const maxClasses = Number(formData.get('maxClasses') ?? 0)
  const monthlyCalls = Number(formData.get('monthlyCalls') ?? 0)
  if (!tenantId) return { error: '参数不完整' }

  const db = await getDb()
  const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1)
  if (!tenant) return { error: '找不到这所学校' }

  const quota = {
    ...((tenant.quota ?? {}) as Record<string, unknown>),
    maxTeachers: Math.max(0, maxTeachers || 0),
    maxClasses: Math.max(0, maxClasses || 0),
    monthlyCalls: Math.max(0, monthlyCalls || 0),
  }
  await db.update(schema.tenants).set({ quota, updated_at: new Date() }).where(eq(schema.tenants.id, tenantId))

  await logAdminAction({
    tenantId: auth.tenant.id, userId: auth.user.id, actorName: auth.user.name,
    action: 'tenant.quota_update', targetType: 'tenant', targetId: tenantId,
    detail: { name: tenant.name, ...quota },
  })

  revalidatePath('/ops')
  return { ok: `已更新「${tenant.name}」的配额` }
}

export async function setTenantStatus(_prev: OpsState, formData: FormData): Promise<OpsState> {
  const auth = await requirePermission('tenant.manage')
  const tenantId = String(formData.get('tenantId') ?? '')
  const status = String(formData.get('status') ?? '')
  if (!tenantId || !['active', 'suspended'].includes(status)) return { error: '参数不完整' }

  const db = await getDb()
  const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1)
  if (!tenant) return { error: '找不到这所学校' }

  await db.update(schema.tenants).set({ status, updated_at: new Date() }).where(eq(schema.tenants.id, tenantId))

  await logAdminAction({
    tenantId: auth.tenant.id, userId: auth.user.id, actorName: auth.user.name,
    action: status === 'suspended' ? 'tenant.suspend' : 'tenant.resume',
    targetType: 'tenant', targetId: tenantId, detail: { name: tenant.name },
  })

  revalidatePath('/ops')
  return { ok: status === 'suspended' ? `已暂停「${tenant.name}」，该校成员将无法登录` : `已恢复「${tenant.name}」` }
}

export async function opsAction(prev: OpsState, formData: FormData): Promise<OpsState> {
  switch (String(formData.get('intent') ?? '')) {
    case 'create': return createTenant(prev, formData)
    case 'quota': return updateQuota(prev, formData)
    case 'status': return setTenantStatus(prev, formData)
    case 'count':
      // 仅用于让类型完整：实际计数在页面里查
      return { ok: '' }
    default: return { error: '未知操作' }
  }
}

/** 全站用量：只返回计数，不返回内容 */
export async function usageSnapshot() {
  const db = await getDb()
  const [{ sessions }] = await db.select({ sessions: sql<number>`count(*)::int` }).from(schema.sessions)
  const [{ calls }] = await db.select({ calls: sql<number>`count(*)::int` }).from(schema.invocationLogs)
  const [{ media }] = await db.select({ media: sql<number>`count(*)::int` }).from(schema.mediumInstances)
  const [{ classes }] = await db.select({ classes: sql<number>`count(*)::int` }).from(schema.classes)
  return { sessions: Number(sessions), calls: Number(calls), media: Number(media), classes: Number(classes) }
}
