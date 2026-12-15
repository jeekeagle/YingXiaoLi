'use client'

// ---------------------------------------------------------------------------
// 新建模式 / 改基本信息
// ---------------------------------------------------------------------------

import { useActionState } from 'react'
import { createMode, removeMode, updateModeProfile, type AssetState } from '@/app/(workspace)/admin/assets-actions'
import { AssetFeedback, TokenField } from './asset-feedback'

const initial: AssetState = { status: 'idle', message: '' }

export function NewModeForm({ tokenRequired }: { tokenRequired: boolean }) {
  const [state, action, pending] = useActionState(createMode, initial)
  return (
    <form action={action} className="soft-card space-y-4 p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-gray-600">
          模式标识
          <input name="key" className="soft-input mt-1 w-full font-mono text-xs" placeholder="channel_lab" required />
          <span className="mt-1 block text-xs text-gray-400">小写字母开头，建好之后不能改（会话按它找模式）</span>
        </label>
        <label className="text-sm text-gray-600">
          模式名称
          <input name="name" className="soft-input mt-1 w-full" placeholder="例如 渠道冲突谈判课" required />
        </label>
        <label className="text-sm text-gray-600 sm:col-span-2">
          一句话说明（学生选课时看到）
          <input name="description" className="soft-input mt-1 w-full" placeholder="学生在这节课里练什么判断" />
        </label>
        <label className="text-sm text-gray-600 sm:col-span-2">
          教学法说明（为什么这样设计）
          <textarea name="pedagogy" rows={3} className="soft-input mt-1 w-full" placeholder="这节课训练什么、为什么必须按这个顺序练" />
        </label>
        <label className="text-sm text-gray-600 sm:col-span-2">
          类型
          <select name="kind" className="soft-input mt-1 w-full" defaultValue="dialogue">
            <option value="dialogue">纯对话型（无结算世界，按阶段推进）</option>
            <option value="pricing_world">带状态世界（复制定价实验的结算定义）</option>
          </select>
          <span className="mt-1 block text-xs text-gray-400">
            结算引擎是确定性代码，不是配置项：目前只有定价引擎，别的引擎要新增函数。
          </span>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <TokenField required={tokenRequired} />
        <button className="soft-btn soft-btn-primary min-h-10 px-5 text-sm" type="submit" disabled={pending}>
          {pending ? '创建中…' : '建好，去排版'}
        </button>
        <AssetFeedback state={state} />
      </div>
      <p className="text-xs leading-relaxed text-gray-400">
        建出来只有一张空的阶段骨架，接着在装配器里排出顺序、挂上智能体与角色。
      </p>
    </form>
  )
}

export function ModeProfileForm({
  modeKey,
  name,
  description,
  pedagogy,
  rounds,
  eventsEnabled,
  intensity,
  tokenRequired,
}: {
  modeKey: string
  name: string
  description: string
  pedagogy: string
  rounds: number | null
  eventsEnabled: boolean
  intensity: string
  tokenRequired: boolean
}) {
  const [state, action, pending] = useActionState(updateModeProfile, initial)
  return (
    <form action={action} className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4">
      <input type="hidden" name="key" value={modeKey} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-gray-500">
          模式名称
          <input name="name" className="soft-input mt-1 w-full" defaultValue={name} required />
        </label>
        {rounds !== null ? (
          <label className="text-xs text-gray-500">
            轮次（1–20）
            <input name="rounds" type="number" min="1" max="20" className="soft-input mt-1 w-28" defaultValue={rounds} />
          </label>
        ) : null}
        <label className="text-xs text-gray-500 sm:col-span-2">
          一句话说明
          <input name="description" className="soft-input mt-1 w-full" defaultValue={description} />
        </label>
        <label className="text-xs text-gray-500 sm:col-span-2">
          教学法说明
          <textarea name="pedagogy" rows={3} className="soft-input mt-1 w-full" defaultValue={pedagogy} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" name="eventsEnabled" defaultChecked={eventsEnabled} />
          启用事件涌现
        </label>
        <label className="text-xs text-gray-500">
          强度
          <select name="intensity" className="soft-input ml-2 mt-1 w-28" defaultValue={intensity}>
            <option value="mild">温和</option>
            <option value="intense">剧烈</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <TokenField required={tokenRequired} />
        <button className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" type="submit" disabled={pending}>
          {pending ? '保存中…' : '保存基本信息'}
        </button>
        <AssetFeedback state={state} />
      </div>
      <p className="text-[11px] leading-relaxed text-gray-400">
        标识 <code>{modeKey}</code> 不可改：会话按标识找模式，改了等于把已开的局丢掉。
      </p>
    </form>
  )
}

export function DeleteModeForm({ modeKey, tokenRequired }: { modeKey: string; tokenRequired: boolean }) {
  const [state, action, pending] = useActionState(removeMode, initial)
  return (
    <form
      action={action}
      className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-rose-50 p-3"
      onSubmit={(event) => {
        if (!window.confirm(`确定删除模式 ${modeKey}？只允许删从没开过局的模式，删了不恢复。`)) {
          event.preventDefault()
        }
      }}
    >
      <input type="hidden" name="key" value={modeKey} />
      <span className="text-xs text-rose-700">这个模式还没人开过局，可以删掉。</span>
      <TokenField required={tokenRequired} />
      <button className="soft-btn soft-btn-ghost min-h-9 px-3 text-xs text-rose-700" type="submit" disabled={pending}>
        {pending ? '删除中…' : '删除这个模式'}
      </button>
      <AssetFeedback state={state} />
    </form>
  )
}
