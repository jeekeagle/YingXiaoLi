// ---------------------------------------------------------------------------
// 登录的 Route Handler 入口：/api/auth/login
//
// ── 为什么需要它 ──
//
// 线上托管环境里，登录的 Server Action（带 Next-Action 头的 POST）出现过
// React error #441、403 与 500，而同一个登录动作走普通表单 POST 是通的。
// 在那个环境下，Server Action 这条路不是「有 bug」，是「不被代理支持」。
//
// 所以登录页给两条路：优先走这个 Route Handler（普通表单 POST，
// 不依赖 Server Action 协议），Server Action 留作本地与自建部署的路径。
// 两者共用 core/auth/login.ts 的判定逻辑，限流、校验、审计完全一致。
//
// ── 为什么用 303 而不是 302 ──
//
// 登录成功后要跳转到工作台，而登录是 POST。用 302 会让浏览器按 GET 重发，
// 多数情况下能对，但对某些代理/缓存不友好；303 明确表示「去 GET 那个地址」。
// 失败时跳回登录页并带上错误码，由页面渲染成中文提示——
// 这里不返回 JSON，因为浏览器是表单提交，返回 JSON 用户只会看到一段乱码。
// ---------------------------------------------------------------------------

import { NextResponse } from 'next/server'
import { authenticateWithPassword } from '@/core/auth/login'

/**
 * 跳转一律用相对路径的 Location，不拼绝对地址。
 *
 * ── 为什么不能拼绝对地址 ──
 *
 * 三种取法都试过，线上都不对：
 *   · request.url      → 反代后面是内网地址（实测 https://localhost:3000）
 *   · x-forwarded-host → 沙箱反代根本不传这个头（实测 303 落到 https://127.0.0.1）
 *   · YXL_SITE_URL     → 要为每个部署域名配一次，漏配就是白屏
 *
 * 共同点是「服务端猜用户看到的域名」，而这个猜测在反代链路上天然不可靠。
 * 相对路径不猜：浏览器按当前页面的域名解析，用户从哪个域名进来就跳回哪里。
 * RFC 7231 明确允许 Location 用相对引用，现代浏览器都支持。
 */
function redirectTo(path: string, status: 303): NextResponse {
  return new NextResponse(null, { status, headers: { location: path } })
}

const loginUrl = (params: Record<string, string | undefined>): string => {
  const url = new URL('/login', 'http://localhost')
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value)
  }
  return `${url.pathname}${url.search}`
}

async function readBody(request: Request): Promise<Record<string, string>> {
  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    return Object.fromEntries(
      Object.entries(body).map(([key, value]) => [key, typeof value === 'string' ? value : '']),
    )
  }
  const form = await request.formData()
  const out: Record<string, string> = {}
  for (const [key, value] of form.entries()) {
    if (typeof value === 'string') out[key] = value
  }
  return out
}

/** 表单 POST：email / password / next */
export async function POST(request: Request) {
  const body = await readBody(request)
  const outcome = await authenticateWithPassword({
    email: body.email ?? '',
    password: body.password ?? '',
    next: body.next,
  })

  if (outcome.ok) {
    // 303 See Other：把 POST 变成对工作台的 GET
    return redirectTo(outcome.redirectTo, 303)
  }

  return redirectTo(loginUrl({
    error: outcome.error,
    email: outcome.email,
    next: body.next,
  }), 303)
}
