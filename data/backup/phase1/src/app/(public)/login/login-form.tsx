'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, Play } from 'lucide-react'

/**
 * 登录表单。
 *
 * 公开产品的登录表单要回答三件事，缺一件用户就会卡住：
 *   1. 我在哪个系统里？——品牌在左栏，不在表单里
 *   2. 输错了怎么办？——错误提示具体，且不泄露账号是否存在
 *   3. 我不是教师怎么办？——学生入口就在下面，不用猜
 *
 * 「忘记密码」现在不假装能用：没有找回流程时放一个死链接只会让人更困惑，
 * 所以它写明找谁重置，而不是做成一个点了没反应的按钮。
 *
 * 现场演示还有第四件事：**别让人在台上打密码**。所以登录框上面有一个
 * 「一键演示登录」，点一下就进——演示账号是种子建的固定账号。
 *
 * ── 为什么两个表单都是普通 POST，而不是 Server Action ──
 *
 * 线上托管环境里 Server Action（带 Next-Action 头的 POST）出现过
 * React error #441、403 与 500，而同一个登录动作走普通表单 POST 是通的。
 * 在那个环境下这不是 bug，是代理不支持那种协议。
 *
 * 所以这里改走 /api/auth/login 与 /api/auth/demo：
 * 表单提交后由 Route Handler 判定并 303 跳转，浏览器地址栏与错误提示都正常，
 * 行为与 Server Action 一致，但少了一条对托管环境的依赖。
 * 两个表单仍然带 method="post"：JavaScript 没加载完时也能登录。
 */
export function LoginForm({
  next,
  demoEnabled,
  demoNote,
  error,
  email,
}: {
  next: string
  demoEnabled: boolean
  demoNote?: string
  /** Route Handler 跳回来时带上的错误文案 */
  error?: string
  /** 失败时把邮箱带回来，用户不用重打 */
  email?: string
}) {
  const [showPassword, setShowPassword] = useState(false)

  return (
    <div className="w-full max-w-sm">
      <div className="mb-7">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">登录</h1>
        <p className="mt-1.5 text-sm text-slate-500">使用学校邮箱登录你的工作台</p>
      </div>

      {demoEnabled ? (
        <form action="/api/auth/demo" method="post" className="mb-5">
          <input type="hidden" name="next" value={next} />
          <button type="submit" className="soft-btn soft-btn-secondary h-11 w-full justify-center gap-2 text-sm">
            <Play aria-hidden="true" size={15} />
            一键演示登录
          </button>
          <p className="mt-2 text-center text-xs leading-relaxed text-slate-500">
            {demoNote ?? '直接以示范学校的演示身份进入，无需输入密码。'}
          </p>
        </form>
      ) : null}

      {demoEnabled ? (
        <div className="mb-5 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-slate-200" />
          <span className="text-xs text-slate-400">或用账号登录</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>
      ) : null}

      <form action="/api/auth/login" method="post" className="space-y-4">
        <input type="hidden" name="next" value={next} />

        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
            邮箱
          </label>
          <div className="relative">
            <Mail
              aria-hidden="true"
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              id="email"
              className="soft-input h-10 pl-9 pr-3"
              name="email"
              type="email"
              autoComplete="username"
              autoFocus
              defaultValue={email ?? ''}
              placeholder="name@school.edu.cn"
              required
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="password" className="text-sm font-medium text-slate-700">
              密码
            </label>
            <span className="text-xs text-slate-400">忘记密码请联系学校管理员重置</span>
          </div>
          <div className="relative">
            <Lock
              aria-hidden="true"
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              id="password"
              className="soft-input h-10 pl-9 pr-10"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label={showPassword ? '隐藏密码' : '显示密码'}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>

        {error ? (
          <p className="soft-danger rounded-lg px-3 py-2 text-sm" role="alert">
            {error}
          </p>
        ) : null}

        <button className="soft-btn soft-btn-primary h-10 w-full" type="submit">
          <Loader2 aria-hidden="true" size={16} className="hidden animate-spin" />
          登录
          <ArrowRight aria-hidden="true" size={16} />
        </button>
      </form>

      <div className="mt-6 border-t border-slate-200 pt-5">
        <p className="text-sm text-slate-500">
          你是学生？不需要账号。
          <Link className="ml-1 font-medium text-indigo-600 hover:text-indigo-700" href="/join">
            用班级码进入 →
          </Link>
        </p>
      </div>
    </div>
  )
}
