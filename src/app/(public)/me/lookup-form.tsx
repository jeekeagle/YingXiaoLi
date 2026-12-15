'use client'

import { useActionState } from 'react'
import { lookupStudent, type LookupState } from './actions'

const initial: LookupState = {}

export function LookupForm({ defaultValue }: { defaultValue?: string }) {
  const [state, action, pending] = useActionState(lookupStudent, initial)

  return (
    <form action={action} className="soft-card p-6 sm:p-8">
      <h2 className="text-lg">认出你自己</h2>
      <p className="mt-1 max-w-lg text-sm leading-relaxed text-gray-500">
        输入你上课时用的学号或昵称，就能拿回做过的实验、没做完的轮次和已经生成的复盘。
        这一步不设密码——它只是帮你找回记录，不是权限验证。
      </p>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end">
        <label className="flex-1 text-sm text-gray-600">
          学号 / 昵称
          <input
            name="studentId"
            defaultValue={defaultValue}
            className="soft-input mt-1 w-full"
            placeholder="例如 3230101234"
            autoComplete="off"
            required
          />
        </label>
        <button type="submit" className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
          {pending ? '正在查找…' : '查看我的记录'}
        </button>
      </div>

      <p role={state.error ? 'alert' : undefined} className="mt-3 text-sm text-red-600">
        {state.error ?? ''}
      </p>
    </form>
  )
}
