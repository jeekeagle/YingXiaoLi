// ---------------------------------------------------------------------------
// 一键演示登录的 Route Handler 入口：/api/auth/demo
//
// 与 /api/auth/login 同一个理由：线上托管环境对 Server Action 支持不稳，
// 演示登录必须有一条不依赖 Next-Action 协议的路径，否则现场演示会卡在登录页。
//
// 安全边界与 authenticateDemo 完全一致（它就是那个函数）：
// 只认服务端配置的那一个演示邮箱，不接受任何表单传进来的账号。
// YXL_DEMO_ACCOUNT=0 时关闭。
// ---------------------------------------------------------------------------

import { NextResponse } from 'next/server'
import { authenticateDemo } from '@/core/auth/login'

/** 相对路径 Location：浏览器按当前域名解析，不猜反代后面的真实域名。理由见 /api/auth/login/route.ts */
function redirectTo(path: string, status: 303): NextResponse {
  return new NextResponse(null, { status, headers: { location: path } })
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null)
  const next = form?.get('next')
  const outcome = await authenticateDemo(typeof next === 'string' ? next : undefined)

  if (outcome.ok) {
    return redirectTo(outcome.redirectTo, 303)
  }

  const url = new URL('/login', 'http://localhost')
  url.searchParams.set('demo', outcome.error === '演示登录已关闭' ? 'off' : 'missing')
  return redirectTo(`${url.pathname}${url.search}`, 303)
}
