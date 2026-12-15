import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { currentAuth, homeFor } from '@/core/auth/context'
import { loadSettings } from '@/core/settings/service'
import { LoginForm } from './login-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '登录' }

/**
 * 登录页。
 *
 * 重构前是「一个图标 + 一个表单」加一段写给评委看的文案
 * （「平台供给能力，教师决定怎样教」+ 三行角色说明）。
 * 真实用户在这里只想做一件事：登录。左栏只回答「这是什么」，用一行说完。
 *
 * 左栏的产品价值用能力说，不用口号说——「把理论变成能动手的实验」比
 * 「平台供给能力」更具体，具体的话才让人相信。
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; demo?: string; error?: string; email?: string }>
}) {
  const { next, demo, error, email } = await searchParams
  const auth = await currentAuth()
  // 已登录还来看登录页：直接送回自己的工作台，而不是让他在两个页面之间打转
  if (auth) redirect(homeFor(auth))

  const settings = await loadSettings()
  // 演示登录只在显式开启时出现（YXL_DEMO_ACCOUNT=0 可关）。
  // 生产环境关掉它，否则任何访客都能以校管身份进入示范学校。
  const demoEnabled = process.env.YXL_DEMO_ACCOUNT !== '0'
  const demoNote =
    demo === 'missing'
      ? '演示账号还没建：执行一次 npm run db:seed 后刷新本页。'
      : demo === 'off'
        ? '演示登录已在当前环境关闭（YXL_DEMO_ACCOUNT=0）。'
        : undefined

  return (
    <main className="flex min-h-[calc(100vh-3.5rem)] items-center">
      <div className="mx-auto grid w-full max-w-5xl gap-12 px-6 py-12 lg:grid-cols-[1fr_auto] lg:gap-20">
        {/* 左：这是什么 */}
        <div className="flex flex-col justify-center">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-600" aria-hidden="true">
              <span className="size-2 rounded-full bg-white" />
            </span>
            <span className="text-base font-semibold text-slate-900">{settings.platformName}</span>
          </Link>

          <h2 className="mt-8 text-3xl font-semibold leading-tight tracking-tight text-slate-900">
            把营销理论
            <br />
            变成能动手的实验
          </h2>

          <p className="mt-4 max-w-md text-base leading-relaxed text-slate-600">
            定价、渠道、人群、方案评审——学生在模拟市场里做决策，
            教师只决定这门课怎么教。
          </p>

          <dl className="mt-9 grid max-w-md grid-cols-3 gap-6 border-t border-slate-200 pt-6">
            {[
              ['19 种', '教学介质'],
              ['31 套', '视觉风格'],
              ['7 类', '课堂模式'],
            ].map(([value, label]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="mt-1 text-lg font-semibold text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* 右：登录 */}
        <div className="flex items-center">
          <div className="soft-card w-full p-7 sm:p-9 lg:w-[22rem]">
            <LoginForm
              next={next ?? ''}
              demoEnabled={demoEnabled}
              demoNote={demoNote}
              error={error}
              email={email}
            />
          </div>
        </div>
      </div>
    </main>
  )
}
