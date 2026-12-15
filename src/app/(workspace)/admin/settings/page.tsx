import { adminTokenConfigured } from '@/core/auth/admin'
import { requireRole } from '@/core/auth/context'
import { loadSettings } from '@/core/settings/service'
import { SETTING_DEFS } from '@/core/settings/defs'
import { SettingsForm } from './settings-form'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  // 显式按本校读：这里的每一项都只对本校生效，改了不会影响其他学校
  const auth = await requireRole('tenant_admin')
  const settings = await loadSettings(auth.tenant.id)
  const values: Record<string, string | boolean | number> = {
    'platform.name': settings.platformName,
    'platform.tagline': settings.platformTagline,
    'voice.enabled': settings.voiceEnabled,
    'answer.maxLength': settings.answerMaxLength,
    'session.dailyLimit': settings.dailyLimit,
  }

  return (
    <main>
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">系统配置</p>
        <h1 className="mt-2 text-2xl">平台设置</h1>
        <p className="mt-3 max-w-3xl leading-relaxed">
          这里放的是「一套部署一套值」的参数。教师层的编排在「教学模式」里，模型端点在「模型能力」里——
          设置页不重复那两块，只放跨模式、跨课程生效的东西。
        </p>
        <p className="mt-2 text-xs text-gray-400">
          共 {SETTING_DEFS.length} 项，全部有默认值：库里没有对应行时按默认值运行，不需要先设置再使用。
          这里保存的值只对 <strong className="font-medium text-gray-600">{auth.tenant.name}</strong> 生效，
          不会改动平台默认值，也不影响其他学校。
        </p>
      </header>

      <SettingsForm values={values} stored={settings.stored} tokenRequired={adminTokenConfigured()} />
    </main>
  )
}
