// ---------------------------------------------------------------------------
// 登录核心：密码登录与演示登录的判定逻辑，只写一份
//
// 为什么要从 app/(public)/login/actions.ts 里抽出来：
// 线上托管环境里 Server Action（带 Next-Action 头的 POST）出现过 React #441 /
// 403 / 500，而同一个登录动作走普通表单 POST 到 Route Handler 是通的。
// 于是登录需要两条入口——Server Action 与 Route Handler——它们必须共用判定逻辑。
// 判定写两份的代价不是重复，而是两份会慢慢不一样：
// 一边限流、一边不限流，或者一边审计、一边不审计。
//
// 所以这里只放「判定」：限流、校验、建会话、写审计。
// 「跳转到哪」留给调用方——Server Action 用 redirect()，Route Handler 用 303。
// ---------------------------------------------------------------------------

import { eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { getDb, schema } from '@/db/client'
import { PLATFORM_TENANT_ID } from '@/db/schema'
import { verifyPassword } from './password'
import { createLoginSession, markLogin } from './session'
import { currentAuth, homeFor } from './context'
import { logAdminAction } from './audit'

export type LoginOutcome =
  | { ok: true; redirectTo: string }
  | { ok: false; error: string; email?: string; status?: number }

const WINDOW_MS = 10 * 60 * 1000
const MAX_ATTEMPTS = 6
const attempts = new Map<string, { count: number; resetAt: number }>()

function tooManyAttempts(key: string): boolean {
  const record = attempts.get(key)
  if (!record) return false
  if (Date.now() > record.resetAt) {
    attempts.delete(key)
    return false
  }
  return record.count >= MAX_ATTEMPTS
}

function recordFailure(key: string): void {
  const now = Date.now()
  const record = attempts.get(key)
  if (!record || now > record.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS })
    return
  }
  record.count += 1
}

function clearFailures(key: string): void {
  attempts.delete(key)
}

export const normalizeEmail = (value: unknown): string =>
  typeof value === 'string' ? value.trim().toLowerCase().slice(0, 160) : ''

/** 只接受站内相对路径，防止被当成开放重定向 */
export const safeNextPath = (value: unknown): string => {
  const next = typeof value === 'string' ? value : ''
  return next.startsWith('/') && !next.startsWith('//') ? next : ''
}

/** 客户端 IP：反代后面取第一段 */
export async function clientIp(): Promise<string> {
  const headerList = await headers()
  return (
    headerList.get('x-forwarded-for')?.split(',')[0].trim() ||
    headerList.get('x-real-ip') ||
    'local'
  )
}

async function userAgent(): Promise<string | undefined> {
  const headerList = await headers()
  return headerList.get('user-agent') ?? undefined
}

/**
 * 邮箱 + 密码登录。
 *
 * 三条安全细节，缺一条都会在真实环境出问题：
 *   1. 限流：同一邮箱 + IP 连续失败要挡（否则密码可被在线爆破）
 *   2. 不泄露账号是否存在：邮箱不存在与密码错误返回同一句提示，
 *      且两者走同样次数的哈希校验，耗时一致
 *   3. 失败也要审计：连续失败是入侵信号，不能只在成功时留痕
 */
export async function authenticateWithPassword(input: {
  email: string
  password: string
  next?: string
}): Promise<LoginOutcome> {
  const email = normalizeEmail(input.email)
  const password = typeof input.password === 'string' ? input.password : ''
  const next = safeNextPath(input.next)

  if (!email || !password) return { ok: false, error: '请填写邮箱与密码', email }

  const ip = await clientIp()
  const throttleKey = `${email}|${ip}`
  if (tooManyAttempts(throttleKey)) {
    return { ok: false, error: '尝试次数过多，请 10 分钟后再试', email, status: 429 }
  }

  const db = await getDb()
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1)

  // 邮箱不存在时也走一次哈希校验，让耗时一致：
  // 否则「快速失败 = 账号不存在」本身就是一个可被枚举的信号。
  const stored = user?.password_hash ?? 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA'
  const ok = await verifyPassword(password, stored)

  if (!user || !ok) {
    recordFailure(throttleKey)
    await logAdminAction({
      tenantId: PLATFORM_TENANT_ID,
      action: 'auth.login_failed',
      targetType: 'user',
      targetId: user?.id ?? null,
      detail: { email, ip },
    })
    return { ok: false, error: '邮箱或密码不正确', email, status: 401 }
  }

  if (user.status !== 'active') {
    recordFailure(throttleKey)
    return { ok: false, error: '该账号已被停用，请联系所在学校管理员', email, status: 403 }
  }

  clearFailures(throttleKey)
  await createLoginSession(user.id, { ip, userAgent: await userAgent() })
  await markLogin(user.id)
  await logAdminAction({
    tenantId: PLATFORM_TENANT_ID,
    userId: user.id,
    actorName: user.name,
    action: 'auth.login',
    targetType: 'user',
    targetId: user.id,
    detail: { ip },
  })

  if (next) return { ok: true, redirectTo: next }
  const auth = await currentAuth()
  return { ok: true, redirectTo: auth ? homeFor(auth) : '/' }
}

/**
 * 一键演示登录。
 *
 * 现场演示不能停在「请问密码是多少」上，而种子脚本生成的密码是随机的，
 * 演示的人自己也未必记得。这里直接用服务端的演示身份建立会话，
 * 不把口令写进页面——写进页面等于把凭据印在源码里，谁都能拿去用。
 *
 * 安全边界（三道，缺一道都不该开）：
 *   1. 只认一个固定邮箱，不接受任何从表单传进来的账号，无法提权到别的用户。
 *   2. 必须存在那个账号且处于启用状态；它只是示范学校的校管，
 *      碰不到平台设置与模型能力。
 *   3. YXL_DEMO_ACCOUNT=0 时整个功能关闭——生产环境应当关掉。
 *
 * `next` 只在演示登录成功时生效，用于回到用户原本想去的页面。
 */
export async function authenticateDemo(next?: string): Promise<LoginOutcome> {
  if (process.env.YXL_DEMO_ACCOUNT === '0') {
    return { ok: false, error: '演示登录已关闭', status: 403, email: '' }
  }
  const email = normalizeEmail(process.env.YXL_DEMO_EMAIL || 'demo@ouc.edu.cn')
  const db = await getDb()
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1)
  if (!user || user.status !== 'active') {
    return { ok: false, error: '演示账号未建立', status: 404, email: '' }
  }

  await createLoginSession(user.id, { ip: await clientIp(), userAgent: await userAgent() })
  await markLogin(user.id)
  await logAdminAction({
    tenantId: PLATFORM_TENANT_ID,
    userId: user.id,
    actorName: user.name,
    action: 'auth.demo_login',
    targetType: 'user',
    targetId: user.id,
    detail: { demo: true },
  })

  const safeNext = safeNextPath(next)
  if (safeNext) return { ok: true, redirectTo: safeNext }
  const auth = await currentAuth()
  return { ok: true, redirectTo: auth ? homeFor(auth) : '/' }
}
