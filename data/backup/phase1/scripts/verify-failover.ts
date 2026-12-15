// ---------------------------------------------------------------------------
// 验证回退链真的会在主端点失败时切到备用供应商。
//
// 「配置了回退链」和「回退链真的能切换」是两回事——不实测无法区分。
// 做法：把主端点临时指向必然失败的地址，断言调用仍然成功且命中的是备用端点，
// 测完原样恢复配置。
//
// 收尾走 closeDb()（PGlite 检查点异步落盘，硬退出会留下坏 WAL）。
// ---------------------------------------------------------------------------
import './load-env'
import { closeDb } from '../src/db/client'
import { loadCapabilityConfig, saveCapabilityConfig } from '../src/core/runtime/model-capability'
import { invokeLlm } from '../src/core/runtime/model-router'

async function main() {
  const original = await loadCapabilityConfig('llm')
  console.log('当前回退链:', original.endpoints.map((e) => `${e.name}(${e.baseUrl})`).join(' → '))

  if (original.endpoints.length < 2) {
    console.log('只有单端点，无回退可测。在 .env.local 配 YXL_LLM2_* 后重试。')
    process.exitCode = 1
    return
  }

  // 临时把主端点指向不可达地址（端口 9 是 discard 协议，连上即断）
  const broken = original.endpoints.map((endpoint, index) =>
    index === 0 ? { ...endpoint, baseUrl: 'https://127.0.0.1:9/v1' } : endpoint)

  await saveCapabilityConfig({ ...original, endpoints: broken })
  console.log('主端点已临时指向 127.0.0.1:9（必然失败）\n')

  try {
    const result = await invokeLlm([{ role: 'user', content: '只回复两个字：回退' }], {
      maxTokens: 20,
      timeoutMs: 20_000,
    })
    const hitBackup = result.endpointName !== original.endpoints[0].name
    console.log('调用成功')
    console.log('  命中端点:', result.endpointName)
    console.log('  返回内容:', result.content.trim().slice(0, 40))
    console.log('  尝试端点数:', result.endpointAttempts, '（1 = 首个即成功，2 = 失败一次后切换）')
    console.log('  耗时:', result.durationMs, 'ms')
    console.log(hitBackup ? '\n✓ 回退生效：主端点失败后自动切到备用供应商' : '\n⚠️ 命中的是主端点，回退可能没生效')
    if (!hitBackup) process.exitCode = 1
  } catch (error: any) {
    console.log('✗ 调用失败（回退链没生效）:', error?.message?.slice(0, 200))
    process.exitCode = 1
  } finally {
    await saveCapabilityConfig(original)
    console.log('已恢复原回退链')
  }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 2
  })
  .finally(async () => {
    await closeDb()
  })
