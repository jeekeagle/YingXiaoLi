import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: '营小理 · 市场营销虚拟教学实验',
  // 搜索与分享卡片上，这句话比功能清单更能说清这是什么的平台。
  // 它同时承担「定义」职能：虚拟教学实验不是仿真，是把决策处境压成
  // 可复现模型、让学生在课堂内承担后果、为抽象理论建立经验锚点的教学形式。
  description:
    '虚拟教学实验，就是把一个决策处境压缩成可复现的模型，让学生在课堂内承担后果、反复试错，从而为抽象理论建立经验锚点。面向全国普通高校市场营销专业：先让学生做决定，再告诉他那叫什么。',
}

/**
 * 根布局只负责 html / body。
 *
 * 导航不在这里：已登录的教职工走 `(workspace)` 的左侧栏外壳，
 * 公开页与学生端走 `(public)` 的顶部导航。两类页面的形态本来就不同，
 * 塞进同一个布局就必然出现「两套菜单同时可见」——
 * 重构前正是这样：顶部导航 + /admin 侧栏并存，同一个用户在站内看到两套菜单。
 */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  )
}
