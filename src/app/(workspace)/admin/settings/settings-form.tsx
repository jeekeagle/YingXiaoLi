'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import { updatePlatformSettings, type SettingsState } from './actions'
import { SETTING_DEFS } from '@/core/settings/defs'
import { AssetFeedback, TokenField } from '@/components/admin/asset-feedback'

const initial: SettingsState = { status: 'idle', message: '' }

export function SettingsForm({
  values,
  stored,
  tokenRequired,
}: {
  values: Record<string, string | boolean | number>
  stored: Record<string, unknown>
  tokenRequired: boolean
}) {
  const [state, action, pending] = useActionState(updatePlatformSettings, initial)

  return (
    <form action={action} className="soft-card p-5">
      <div className="space-y-5">
        {SETTING_DEFS.map((def) => {
          const value = values[def.key]
          const isStored = Object.hasOwn(stored, def.key)
          return (
            <div key={def.key} className="border-b border-gray-100 pb-4 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label className="text-sm text-gray-700" htmlFor={`setting-${def.key}`}>
                  {def.label}
                </label>
                <span className={`text-[11px] ${isStored ? 'text-emerald-700' : 'text-gray-400'}`}>
                  {isStored ? '已设置' : `默认：${String(def.defaultValue)}`}
                </span>
              </div>

              {def.type === 'boolean' ? (
                <label className="mt-2 flex items-center gap-2 text-sm text-gray-600">
                  <input id={`setting-${def.key}`} type="checkbox" name={def.key} defaultChecked={Boolean(value)} />
                  启用
                </label>
              ) : def.type === 'number' ? (
                <input
                  id={`setting-${def.key}`}
                  type="number"
                  name={def.key}
                  className="soft-input mt-2 w-40"
                  defaultValue={Number(value)}
                  min={def.min}
                  max={def.max}
                />
              ) : (
                <input
                  id={`setting-${def.key}`}
                  type="text"
                  name={def.key}
                  className="soft-input mt-2 w-full max-w-xl"
                  defaultValue={String(value)}
                />
              )}

              <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">
                {def.hint}
                <code className="ml-1 text-gray-300">{def.key}</code>
              </p>
            </div>
          )
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <TokenField required={tokenRequired} />
        <button className="soft-btn soft-btn-primary min-h-10 px-5 text-sm" type="submit" disabled={pending}>
          {pending ? '保存中…' : '保存设置'}
        </button>
        <AssetFeedback state={state} />
        <Link href="/admin/logs" className="text-xs text-indigo-700 hover:underline">
          去看调用审计 →
        </Link>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
        只允许改上面列出的键：写进一个没人读的键，等于「设置了但没生效」，那比没有设置更伤人。空值会被拒绝保存。
      </p>
    </form>
  )
}
