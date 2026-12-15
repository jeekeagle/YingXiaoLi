import { NextResponse, type NextRequest } from 'next/server'

/**
 * 只做一件事：没带登录 cookie 的访客访问受保护路径时，直接 HTTP 重定向到登录页。
 *
 * 为什么不在这里校验会话是否有效：
 * 中间件跑在边缘运行时，读不到数据库（本项目数据库是本机 PGlite 或独立 PG，
 * 都不该在中间件里连）。真正的校验在各工作台的 layout 里做。
 *
 * 两层各司其职：
 *   中间件 —— 未登录的人根本进不到渲染阶段（响应是真 307，直链与无 JS 都正确）
 *   layout —— 会话过期、账号停用、角色不符，在服务端判定后跳转
 */
const PROTECTED = ['/admin', '/ops', '/teach']

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  const needsAuth = PROTECTED.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  if (!needsAuth) return NextResponse.next()

  if (request.cookies.has('yxl_session')) return NextResponse.next()

  const url = request.nextUrl.clone()
  url.pathname = '/login'
  url.search = ''
  url.searchParams.set('next', pathname)
  return NextResponse.redirect(url)
}

export const config = {
  matcher: ['/admin/:path*', '/ops/:path*', '/teach/:path*'],
}
