import { redirect } from 'next/navigation'

/**
 * 旧的教学台地址，跳转到新的「上课」工作线落地页。
 *
 * 为什么要跳而不是留着：这一页原本把三件事混在一起——班级名册、待批准申请、
 * 介质工坊、班级数据——正好是拆线要拆开的三种时刻。改成三条线之后留着它，
 * 老师会同时有两个「首页」，而两个首页上的数字还不一定一致。
 *
 * 旧地址继续可用：收藏、群里发过的链接、文档里的截图都不会变成 404。
 */
export default function TeachHomeRedirect() {
  redirect('/class')
}
