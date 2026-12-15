'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { ArrowRight, Ticket } from 'lucide-react'
import { joinClass, type JoinState } from './actions'

const initial: JoinState = {}

export function JoinForm({ code, className }: { code?: string; className?: string }) {
  const [state, action, pending] = useActionState(joinClass, initial)
  const step2 = Boolean(code)

  return (
    <form action={action} className="soft-card p-7 sm:p-9">
      <div className="soft-icon mb-5 size-12">
        <Ticket aria-hidden="true" size={22} />
      </div>
      <h1 className="text-2xl">{step2 ? '确认你是谁' : '输入班级码'}</h1>
      <p className="mt-2 text-sm leading-relaxed text-gray-500">
        {step2
          ? `即将进入「${className ?? '这个班级'}」。填写你的学号与姓名，教师的名册会核对。`
          : '班级码由任课教师在课上公布。不需要注册账号，输一次就行。'}
      </p>

      <input type="hidden" name="intent" value={step2 ? 'enter' : 'code'} />
      {step2 ? <input type="hidden" name="code" value={code} /> : null}

      <div className="mt-6 grid gap-4">
        {step2 ? (
          <>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-gray-700">学号</span>
              <input
                className="soft-input min-h-11 px-3 font-mono"
                name="studentNo"
                inputMode="numeric"
                autoComplete="off"
                placeholder="3220101234"
                required
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-gray-700">姓名</span>
              <input
                className="soft-input min-h-11 px-3"
                name="studentName"
                autoComplete="name"
                placeholder="陈同学"
                required
              />
            </label>
          </>
        ) : (
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-gray-700">班级码</span>
            <input
              className="soft-input min-h-11 px-3 text-center font-mono text-lg tracking-[0.3em]"
              name="code"
              autoComplete="off"
              autoCapitalize="characters"
              placeholder="MKT2026"
              required
            />
          </label>
        )}
      </div>

      {state.error ? (
        <p className="soft-danger mt-4 rounded-xl px-3 py-2 text-sm" role="alert">{state.error}</p>
      ) : null}
      {state.notice ? (
        <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{state.notice}</p>
      ) : null}

      <button className="soft-btn soft-btn-primary mt-6 min-h-11 w-full" disabled={pending} type="submit">
        {pending ? '处理中…' : step2 ? '进入班级' : '下一步'}
        {!pending ? <ArrowRight aria-hidden="true" size={16} /> : null}
      </button>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-4 text-sm">
        {step2 ? (
          <Link className="text-indigo-700 hover:underline" href="/join">
            换一个班级码
          </Link>
        ) : (
          <Link className="text-indigo-700 hover:underline" href="/login">
            我是教师，用账号登录
          </Link>
        )}
        <Link className="text-gray-500 hover:underline" href="/">
          返回首页
        </Link>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-gray-400">
        说明：学生不需要密码，凭班级码与学号进入。这意味着知道你的学号与班级码的人可以看到你的记录——
        我们不做权限假象，只用于课堂找回自己的实验与成绩。
      </p>
    </form>
  )
}
