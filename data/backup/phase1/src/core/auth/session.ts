// ---------------------------------------------------------------------------
// 登录会话（教师/管理员）
//
// 只把 token 的 sha256 存库：数据库泄露不等于会话被盗。
// 原始 token 只在 httpOnly cookie 里，前端 JS 取不到。
//
// 与学生的「学号 cookie」（core/auth/student.ts）是两回事：
// 那个用来少输一次学号，不是安全机制；这里的是真正的认证凭据。
// ---------------------------------------------------------------------------

import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { and, eq, gt, lt } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { newId } from '../util/id'

export const SESSION_COOKIE = 'yxl_session'
/** 当前激活的学校（一个人可属多校，跨校兼课时切换） */
export const TENANT_COOKIE = 'yxl_tenant'

const TTL_DAYS = 14

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export interface SessionUser {
  id: string
  email: string
  name: string
  isPlatformAdmin: boolean
  status: string
}

/** 建立登录会话并写入 cookie；返回原始 token（仅用于需要展示的场景） */
export async function createLoginSession(
  userId: string,
  meta: { ip?: string; userAgent?: string } = {},
): Promise<string> {
  const db = await getDb()
  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + TTL_DAYS * 24 * 60 * 60 * 1000)

  // 顺手清理过期会话：登录是低频操作，不会成为负担
  await db.delete(schema.userSessions).where(lt(schema.userSessions.expires_at, new Date()))

  await db.insert(schema.userSessions).values({
    id: newId(),
    user_id: userId,
    token_hash: sha256(token),
    expires_at: expiresAt,
    ip: meta.ip?.slice(0, 64),
    user_agent: meta.userAgent?.slice(0, 255),
  })

  const jar = await cookies()
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production' && process.env.YXL_INSECURE_COOKIE !== '1',
    maxAge: TTL_DAYS * 24 * 60 * 60,
  })
  return token
}

/** 读 cookie 并校验会话；失效返回 null（不抛异常，页面按未登录处理） */
export async function readLoginSession(): Promise<SessionUser | null> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (!token) return null

  const db = await getDb()
  const [row] = await db
    .select({
      sessionId: schema.userSessions.id,
      userId: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      isPlatformAdmin: schema.users.is_platform_admin,
      status: schema.users.status,
    })
    .from(schema.userSessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.userSessions.user_id))
    .where(
      and(
        eq(schema.userSessions.token_hash, sha256(token)),
        gt(schema.userSessions.expires_at, new Date()),
      ),
    )
    .limit(1)

  if (!row) return null
  if (row.status !== 'active') return null

  return {
    id: row.userId,
    email: row.email,
    name: row.name,
    isPlatformAdmin: row.isPlatformAdmin,
    status: row.status,
  }
}

/** 退出：删库里的会话 + 清 cookie */
export async function destroyLoginSession(): Promise<void> {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (token) {
    const db = await getDb()
    await db.delete(schema.userSessions).where(eq(schema.userSessions.token_hash, sha256(token)))
  }
  jar.delete(SESSION_COOKIE)
  jar.delete(TENANT_COOKIE)
}

export async function markLogin(userId: string): Promise<void> {
  const db = await getDb()
  await db.update(schema.users).set({ last_login_at: new Date() }).where(eq(schema.users.id, userId))
}

/** 记住当前学校（跨校用户切换时调用） */
export async function setActiveTenant(tenantId: string): Promise<void> {
  const jar = await cookies()
  jar.set(TENANT_COOKIE, tenantId, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 180 })
}

export async function readActiveTenant(): Promise<string | null> {
  const jar = await cookies()
  return jar.get(TENANT_COOKIE)?.value ?? null
}
