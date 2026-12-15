'use server'

import { revalidatePath } from 'next/cache'
import { DEMO_SCRIPTS, findScript } from '@/content/demo-scripts'
import { runDemoStep, resetDemo } from '@/core/experiment/demo-runner'

export interface DemoActionState {
  ok?: boolean
  error?: string
  summary?: string
}

/**
 * 演示台的动作只有三个：下一步、重新开始、切剧本。
 *
 * 主持人的全部操作就是点「下一步」——这是这个功能存在的全部理由。
 * 任何需要主持人填东西的演示都等于没有演示。
 */
export async function nextDemoStep(_previous: DemoActionState, form: FormData): Promise<DemoActionState> {
  const key = String(form.get('scriptKey') ?? '')
  const script = findScript(key)
  if (!script) return { ok: false, error: '找不到这个演示剧本。' }

  const outcome = await runDemoStep(script)
  revalidatePath('/demo/run')
  return outcome.ok ? { ok: true, summary: outcome.summary } : { ok: false, error: outcome.error ?? outcome.summary }
}

export async function restartDemo(_previous: DemoActionState, form: FormData): Promise<DemoActionState> {
  const key = String(form.get('scriptKey') ?? '')
  const script = findScript(key)
  if (!script) return { ok: false, error: '找不到这个演示剧本。' }

  await resetDemo(script.key)
  revalidatePath('/demo/run')
  return { ok: true, summary: '已重置，下一步从开局开始。' }
}

/** 演示台不要求登录，所以这里不做权限判定，只暴露剧本清单 */
export async function listScripts(): Promise<{ key: string; title: string }[]> {
  return DEMO_SCRIPTS.map((script) => ({ key: script.key, title: script.title }))
}
