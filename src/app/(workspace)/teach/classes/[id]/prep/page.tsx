import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

/**
 * 旧地址：班级备课页（/teach/classes/<id>/prep）。
 *
 * 为什么删掉这条路由的内容而不是留着：备课的粒度改成了「第几次课」。
 * 一个班对应的是它那门课的 N 次课，所以「这个班的备课」不再是一个
 * 能直接打开的页面——它必然要追问「哪一次」。
 *
 * 留着它只会有三种结局，三种都不好：
 *   · 按班把 N 次课全列出来（和备课台完全重复）
 *   · 猜一个「最近一次」直接跳过去（老师看到的可能不是他要备的那次）
 *   · 报 404（旧链接失效，而它可能已经出现在收藏夹和聊天记录里）
 *
 * 所以保留这条路径、跳回备课台：老师在那里按「第几次课」找到目标，
 * 一次点击就到，而地址不会烂。
 */
export default function LegacyClassPrepPage() {
  redirect('/prep')
}
