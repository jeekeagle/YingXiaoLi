'use client'

import { useActionState } from 'react'
import { startExperiment, type CreateState } from './actions'
import { DEFAULT_SCENARIO } from '@/core/experiment/scenario'
import { QuickFill, type DemoPreset } from '@/app/_components/quick-fill'

const initial: CreateState = {}

export function StartForm({
  modes,
  demos = [],
}: {
  modes: { key: string; name: string; description: string | null; engine?: string }[]
  demos?: DemoPreset[]
}) {
  const [state, action, pending] = useActionState(startExperiment, initial)

  return (
    <>
      <QuickFill
        formId="experiment-start-form"
        presets={demos}
        heading="一键演示 · 点一下直接开局"
        description="点一个情境，整屏表单填好并立即开始，不用手打任何内容。开完局再回去改参数也来得及。"
      />
      <form id="experiment-start-form" action={action} className="soft-card p-6 sm:p-8">
      <h2 className="text-lg">建立本次实验</h2>
      <p className="mt-1 text-sm text-gray-500">情境参数决定这场实验的起点。同一套参数 + 同一个 seed 才能复现同一结果。</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <label className="text-sm text-gray-600">
          实验模式
          <select name="mode" className="soft-input mt-1 w-full" defaultValue="pricing_lab">
            {modes.map((mode) => (
              <option key={mode.key} value={mode.key}>
                {mode.name}
                {mode.engine === 'campaign' ? '（数字人三向选择 + 流失归因）' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-gray-600">
          学号 / 昵称
          <input name="studentId" className="soft-input mt-1 w-full" placeholder="用于区分不同学生的实验记录" required />
        </label>
        <label className="text-sm text-gray-600">
          姓名（可选）
          <input name="studentName" className="soft-input mt-1 w-full" placeholder="展示用" />
        </label>
        <label className="text-sm text-gray-600">
          你想验证的真实问题（可选）
          <input name="problem" className="soft-input mt-1 w-full" placeholder="例如：涨价 10% 会不会把老客赶走" />
        </label>
      </div>

      <div className="mt-6 grid gap-4 border-t border-gray-100 pt-6 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-gray-600">
          市场基准价
          <input name="basePrice" type="number" step="0.01" min="1" className="soft-input mt-1 w-full" defaultValue={DEFAULT_SCENARIO.basePrice} />
        </label>
        <label className="text-sm text-gray-600">
          需求上限（件）
          <input name="baseDemand" type="number" min="10" className="soft-input mt-1 w-full" defaultValue={DEFAULT_SCENARIO.baseDemand} />
        </label>
        <label className="text-sm text-gray-600">
          单位成本
          <input name="unitCost" type="number" step="0.01" min="0" className="soft-input mt-1 w-full" defaultValue={DEFAULT_SCENARIO.unitCost} />
        </label>
        <label className="text-sm text-gray-600">
          可用预算
          <input name="budget" type="number" min="0" className="soft-input mt-1 w-full" defaultValue={DEFAULT_SCENARIO.budget} />
        </label>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button type="submit" className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
          {pending ? '正在建立市场…' : '开始实验'}
        </button>
        <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
          {state.error ?? ''}
        </span>
      </div>
      <p className="mt-4 text-xs text-gray-400">
        首次把消费者请出来时，需要模型能力已配置（管理端 → 模型能力）。未配置也能完成结算，只是没有人说话。
      </p>
      </form>
    </>
  )
}
