'use server'

import { revalidatePath } from 'next/cache'
import { denyUnless } from '@/core/auth/guard'
import { currentAuth } from '@/core/auth/context'
import { saveSettings } from '@/core/settings/service'
import { SETTING_DEFS } from '@/core/settings/defs'

export interface SettingsState {
  status: 'idle' | 'ok' | 'error'
  message: string
}

/**
 * 平台设置：只写定义表里列出的键。
 *
 * 显式传 auth.tenant.id 而不是让 service 自己猜：
 * 「存到哪所学校」是权限判定的一部分，必须来自已校验的会话，
 * 不能来自一个「当前请求看起来像哪所学校」的推断。
 */
export async function updatePlatformSettings(_previous: SettingsState, form: FormData): Promise<SettingsState> {
  const denied = await denyUnless('settings.manage')
  if (denied) return { status: 'error', message: denied }

  const auth = await currentAuth()
  if (!auth) return { status: 'error', message: '登录已失效，请重新登录后再操作' }

  const entries: Record<string, unknown> = {}
  for (const def of SETTING_DEFS) {
    const raw = form.get(def.key)
    if (def.type === 'boolean') {
      entries[def.key] = raw === 'on'
      continue
    }
    if (def.type === 'number') {
      const value = Number(raw)
      if (!Number.isFinite(value)) {
        return { status: 'error', message: `${def.label}必须是数字` }
      }
      if (value < (def.min ?? 0) || value > (def.max ?? Number.MAX_SAFE_INTEGER)) {
        return { status: 'error', message: `${def.label}应在 ${def.min ?? 0}–${def.max ?? '不限'} 之间` }
      }
      entries[def.key] = value
      continue
    }
    const text = String(raw ?? '').trim()
    if (!text) return { status: 'error', message: `${def.label}不能为空` }
    entries[def.key] = text
  }

  try {
    const { saved, ignored } = await saveSettings(entries, auth.tenant.id)
    revalidatePath('/', 'layout')
    revalidatePath('/admin/settings')
    return {
      status: 'ok',
      message: `已保存 ${saved.length} 项设置${ignored.length ? `，忽略 ${ignored.length} 个未定义的键` : ''}`,
    }
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '保存失败' }
  }
}
