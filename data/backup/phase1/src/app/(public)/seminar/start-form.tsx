'use client'

import { useActionState } from 'react'
import { startSeminar, type StartState } from './actions'
import { QuickFill, type DemoPreset } from '@/app/_components/quick-fill'

const initial: StartState = {}

export function StartSeminarForm({
  theories,
  modeKey,
  requiresTheory = true,
  demos = [],
}: {
  theories: { id: string; name: string; domain: string }[]
  modeKey?: string
  /** 理论对话课才引导选理论；别的对话模式可以完全不需要理论库 */
  requiresTheory?: boolean
  demos?: DemoPreset[]
}) {
  const [state, action, pending] = useActionState(startSeminar, initial)
  const grouped = theories.reduce<Record<string, { id: string; name: string }[]>>((acc, theory) => {
    acc[theory.domain] = [...(acc[theory.domain] ?? []), { id: theory.id, name: theory.name }]
    return acc
  }, {})

  return (
    <>
      <QuickFill formId="seminar-start-form" presets={demos} heading="一键演示 · 理论对话课" />
      <form id="seminar-start-form" action={action} className="soft-card grid gap-5 p-6 sm:grid-cols-2">
      {modeKey ? <input type="hidden" name="modeKey" value={modeKey} /> : null}
      <label className="grid gap-2">
        学号 / 昵称
        <input name="studentId" className="soft-input" required placeholder="用于区分不同学生的讨论记录" />
      </label>
      <label className="grid gap-2">
        姓名（可选）
        <input name="studentName" className="soft-input" placeholder="展示用" />
      </label>
      <label className="grid gap-2 sm:col-span-2">
        你想弄明白什么
        <textarea
          name="problem"
          className="soft-input min-h-24"
          required
          maxLength={300}
          placeholder="例如：我们产品比竞品贵 20%，老客户还是在复购，但我不知道这是为什么，也不知道能撑多久"
        />
      </label>
      <label className="grid gap-2 sm:col-span-2">
        {requiresTheory ? '用哪条理论来谈（可不选，导师会判断）' : '关联一条理论（可选）'}
        <select name="theoryId" className="soft-input" defaultValue="">
          <option value="">不指定</option>
          {Object.entries(grouped).map(([domain, list]) => (
            <optgroup key={domain} label={domain}>
              {list.map((theory) => (
                <option key={theory.id} value={theory.id}>
                  {theory.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
          {pending ? '正在建立讨论…' : '开始讨论'}
        </button>
        <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
          {state.error ?? ''}
        </span>
      </div>
      </form>
    </>
  )
}
