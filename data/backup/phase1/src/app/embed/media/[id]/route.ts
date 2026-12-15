// ---------------------------------------------------------------------------
// 介质 HTML 容器：把一份生成出来的单文件 HTML 直接吐成一个地址。
//
// 为什么需要这条路由，而不是在材料册里把产物塞进 iframe 的 srcDoc：
//
//   1. 体积。一份 HTML 介质最大 400KB，一册可能八份。把它们全放进材料册的
//      props，页面体积就是几兆，而老师一次只看一份。
//   2. 外壳。介质库页（/media/<id>）是带导航的完整页面，嵌进材料册会把
//      「退出登录」这类按钮也一起嵌进来。这里只回产物本身，一个字节的外壳都没有。
//   3. 隔离。生成出来的页面不属于本站应用，它只该拿到自己的文档：
//      响应头带 sandbox，iframe 上也再声明一次 allow-scripts（不给 same-origin）。
//      两道都写不是冗余——少了响应头这层，直接打开地址的人就绕过了一次隔离。
//
// 为什么用 Route Handler 而不是页面组件：这份产物本来就是一个完整文档，
// 不需要经过 React 渲染、不需要 layout、不需要 hydration。直接回字节最准确。
// ---------------------------------------------------------------------------

import { eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const db = await getDb()
  const [instance] = await db
    .select({ content: schema.mediumInstances.content, key: schema.mediumInstances.medium_key })
    .from(schema.mediumInstances)
    .where(eq(schema.mediumInstances.id, id))
    .limit(1)

  const content = (instance?.content ?? {}) as { html?: unknown }
  const html = typeof content.html === 'string' ? content.html : null

  if (!html) {
    // 非 HTML 媒质（JSON 简报、讲稿）没有可嵌的文档，直接说清楚，
    // 而不是回一个空白页让人以为生成失败。
    return new Response('这份介质不是 HTML 产物，请在介质库里查看。', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }

  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // 不允许脚本拿到同源身份、不允许表单、不允许嵌套：沙箱里只留脚本，
      // 因为教学页要用键盘翻页这类交互。
      'content-security-policy': "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:",
      'cache-control': 'private, max-age=300',
    },
  })
}
