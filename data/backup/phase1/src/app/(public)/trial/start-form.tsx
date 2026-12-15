'use client'

import { useActionState } from 'react'
import { startTrial, type StartState } from './actions'

const initial: StartState = {}

export function StartTrialForm() {
  const [state, action, pending] = useActionState(startTrial, initial)

  return (
    <form action={action} className="soft-card grid gap-5 p-6 sm:grid-cols-2">
      <label className="grid gap-2">
        学号 / 昵称
        <input name="studentId" className="soft-input" required placeholder="用于区分不同学生的质证记录" />
      </label>
      <label className="grid gap-2">
        姓名（可选）
        <input name="studentName" className="soft-input" placeholder="展示用" />
      </label>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
          {pending ? '正在发报告…' : '开始质证'}
        </button>
        <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
          {state.error ?? ''}
        </span>
      </div>
    </form>
  )
}
