// ---------------------------------------------------------------------------
// 把环境变量里的模型端点写进 model_capabilities，并实测连通性
//
//   npm run model:setup                     # 写入 + 探测
//   npm run model:setup -- --probe-only     # 只探测不写入
//
// 为什么不并进 db:seed：
// 模型端点是「本机部署配置」，不是「平台内置资产」。种子应当在任何机器上
// 幂等地重建平台资产，而端点配置依赖部署方的密钥——两者混在一起，
// 换机器跑一次 seed 就会把别人的配置洗掉。
//
// 密钥只以 env:变量名 形式落库，真实密钥留在 .env.local。
//
// 收尾必须 closeDb()：PGlite 检查点异步落盘，process.exit 硬杀会留下坏 WAL
// （2026-12-12 实际踩过，整站起不来）。
// ---------------------------------------------------------------------------

import './load-env'
import { closeDb } from '../src/db/client'
import { loadCapabilityConfig, saveCapabilityConfig } from '../src/core/runtime/model-capability'
import { probeCapability } from '../src/core/runtime/model-router'
import type { ModelCapabilityKey, ModelEndpoint } from '../src/core/types'

const TARGETS: { capability: ModelCapabilityKey; required: boolean }[] = [
  { capability: 'llm', required: true },
  { capability: 'tts', required: false },
  { capability: 'asr', required: false },
  { capability: 'image', required: false },
]

/**
 * 读取某能力的环境变量端点。
 *
 * 主端点用 YXL_LLM_*，回退端点用 YXL_LLM2_*、YXL_LLM3_*……按序号组成回退链。
 * 序号即优先级：数字小的先试，失败自动切下一个。
 * 不配 *_2_* 就只有单端点——单供应商也完全合法，回退链是可选能力。
 */
function readEndpoints(prefix: string): ModelEndpoint[] {
  const endpoints: ModelEndpoint[] = []
  const suffixes = ['', '2', '3', '4']

  suffixes.forEach((suffix, index) => {
    const key = `${prefix}${suffix}`
    const baseUrl = process.env[`${key}_BASE_URL`]?.trim() ?? ''
    const model = process.env[`${key}_MODEL`]?.trim() ?? ''
    const hasKey = Boolean(process.env[`${key}_API_KEY`]?.trim())

    if (!baseUrl || !model || !hasKey) return

    endpoints.push({
      name: suffix ? `备用供应商 ${suffix}` : '主供应商',
      baseUrl,
      model,
      // 只落引用名，真实密钥留在环境变量
      apiKey: `env:${key}_API_KEY`,
      enabled: true,
      priority: index,
    })
  })

  return endpoints
}

async function main() {
  const probeOnly = process.argv.includes('--probe-only')

  for (const { capability, required } of TARGETS) {
    const prefix = `YXL_${capability.toUpperCase()}`
    const endpoints = readEndpoints(prefix)

    if (!endpoints.length) {
      console.log(`· ${capability.padEnd(5)} 未配置${required ? '（这是必须的：没有它角色与评审不会开口）' : '（可选）'}`)
      continue
    }

    if (!probeOnly) {
      await saveCapabilityConfig({
        capability,
        endpoints,
        // 不兜底：端点挂了就明确报错。mock 会让演示看起来「成功」但内容是假的，
        // 那比失败更糟——教师会拿假内容去上课。
        fallback: 'none',
        params: {},
      })
      endpoints.forEach((endpoint, index) => {
        const tag = index === 0 ? '主' : `回退 ${index}`
        console.log(`✓ ${capability.padEnd(5)} ${tag}：${endpoint.baseUrl} · ${endpoint.model}`)
      })
    }

    const probe = await probeCapability(capability)
    if (probe.ok) {
      console.log(`  连通正常：${probe.endpointName}，${probe.durationMs}ms`)
    } else {
      console.log(`  ✗ 连通失败：${probe.error ?? '未知原因'}`)
      if (required) process.exitCode = 1
    }
  }

  const llm = await loadCapabilityConfig('llm')
  if (llm.endpoints.length === 0) {
    console.log('\n没有可用的语言模型端点。先在 .env.local 里填 YXL_LLM_BASE_URL / YXL_LLM_MODEL / YXL_LLM_API_KEY。')
    process.exitCode = 1
  } else if (llm.endpoints.length > 1) {
    console.log(`\n回退链就绪：${llm.endpoints.map((e) => e.name).join(' → ')}（全部失败才报错）`)
  }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    // 无论成败都要释放 PGlite 文件锁，否则进程挂住不退、也可能留下坏 WAL
    await closeDb()
  })
