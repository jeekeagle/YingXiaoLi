import { adminTokenConfigured } from '@/core/auth/admin'
import { requirePermission } from '@/core/auth/context'
import {
  CAPABILITY_HINTS,
  CAPABILITY_KEYS,
  CAPABILITY_LABELS,
  loadAllCapabilities,
} from '@/core/runtime/model-capability'
import { ModelsEditor, type CapabilityCard } from './form'

export const dynamic = 'force-dynamic'

/**
 * 模型能力与回退链 —— 归平台运营方。
 *
 * 为什么在这个工作区而不在校管的「系统配置」里：
 *   `model_capabilities` 表没有 tenant_id，是全平台一份的全局配置，
 *   保存动作要的是 `settings.manage_platform`。它本来就不属于任何学校。
 *
 * 重构前页面放在 `/admin/models`：校管看得见、点得动、存不了（权限不对），
 * 运营方有权限却进不去（被校管工作区的角色守卫拦住）——两边都卡死。
 * 页面归属跟数据归属不一致，就是这种结果。
 */
export default async function ModelsPage() {
  await requirePermission('settings.manage_platform')

  const capabilities = await loadAllCapabilities()
  const cards: CapabilityCard[] = CAPABILITY_KEYS.map((key) => {
    const config = capabilities[key]
    return {
      capability: key,
      label: CAPABILITY_LABELS[key],
      hint: CAPABILITY_HINTS[key],
      source: config.source,
      fallback: config.fallback,
      endpoints: config.endpoints.map((endpoint) => ({
        name: endpoint.name,
        baseUrl: endpoint.baseUrl,
        model: endpoint.model,
        apiKey: endpoint.apiKey ?? '',
        enabled: endpoint.enabled,
        priority: endpoint.priority,
      })),
      temperature: config.params?.temperature,
      maxTokens: config.params?.maxTokens,
      concurrency: config.params?.concurrency,
    }
  })

  return (
    <main>
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">系统配置</p>
        <h1 className="mt-2 text-2xl">模型能力与回退链</h1>
        <p className="mt-3 max-w-3xl leading-relaxed">
          同一份配置结构覆盖语言模型、语音合成、语音识别、文生图与视频生成。端点按优先级逐个尝试，
          任一端点失败自动切换下一个；全部失败后按兜底方式处理。密钥建议以
          <code className="mx-1 rounded bg-slate-100 px-1 text-xs">env:变量名</code>
          形式引用，不写入数据库。
        </p>
      </header>
      <ModelsEditor cards={cards} tokenRequired={adminTokenConfigured()} />
    </main>
  )
}
