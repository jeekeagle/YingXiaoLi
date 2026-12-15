'use client'

import { useActionState } from 'react'
import { startCounterfactual, type StartState } from './actions'

const initial: StartState = {}

export function StartCfForm({ shifts }: { shifts: { key: string; label: string }[] }) {
  const [state, action, pending] = useActionState(startCounterfactual, initial)

  return (
    <form action={action} className="soft-card grid gap-5 p-6 sm:grid-cols-2">
      <label className="grid gap-2">
        学号 / 昵称
        <input name="studentId" className="soft-input" required placeholder="用于区分不同学生的记录" />
      </label>
      <label className="grid gap-2">
        姓名（可选）
        <input name="studentName" className="soft-input" placeholder="展示用" />
      </label>
      <label className="grid gap-2 sm:col-span-2">
        改动哪一个条件
        <select name="shiftKey" className="soft-input" defaultValue={shifts[0]?.key}>
          {shifts.map((shift) => (
            <option key={shift.key} value={shift.key}>
              {shift.label}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
          {pending ? '正在建立两个世界…' : '开始反事实实验'}
        </button>
        <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
          {state.error ?? ''}
        </span>
      </div>
    </form>
  )
}
