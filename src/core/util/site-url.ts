// ---------------------------------------------------------------------------
// 站点根地址
//
// 二维码里必须写绝对地址：手机上扫出来的是一个相对路径，相机不知道该去哪。
// 而绝对地址只能从请求里推——不能写死，写死的话换一台服务器、换一个端口，
// 投影上的二维码就指向一个打不开的地址，而教师要到学生扫了才发现。
//
// 优先级：
//   1. YXL_SITE_URL  部署时显式指定（反代后面、域名与内网不同的时候唯一可靠的办法）
//   2. 请求头里的 host + 协议（课堂局域网直连时正确）
//
// 第 2 条的坑：反代后面 x-forwarded-proto 才是真协议。不看它的话，
// https 站点会生成 http 的二维码，学生扫进去被浏览器拦掉或直接降级。
// ---------------------------------------------------------------------------

import { headers } from 'next/headers'

/** 去掉末尾斜杠，拼接路径时不会多出 // */
function trimSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

export async function siteOrigin(): Promise<string> {
  const configured = process.env.YXL_SITE_URL?.trim()
  if (configured) return trimSlash(configured)

  const list = await headers()
  const host = list.get('x-forwarded-host')?.split(',')[0]?.trim() || list.get('host')?.trim()
  if (!host) return ''

  const proto = list.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'http'
  return `${proto}://${host}`
}

/** 签到码 → 学生扫码要打开的绝对地址 */
export function checkinUrl(origin: string, code: string): string {
  const path = `/checkin/${encodeURIComponent(code)}`
  return origin ? `${trimSlash(origin)}${path}` : path
}
