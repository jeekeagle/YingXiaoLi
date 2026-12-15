'use server'

import { revalidatePath } from 'next/cache'
import { synthesizeScript } from '@/core/medium/audio'

export interface AudioState {
  status: 'idle' | 'ok' | 'error'
  message: string
}

export async function synthesizeAudio(_previous: AudioState, form: FormData): Promise<AudioState> {
  const instanceId = String(form.get('instanceId') ?? '')
  if (!instanceId) return { status: 'error', message: '缺少介质标识' }
  try {
    const result = await synthesizeScript(instanceId)
    revalidatePath(`/media/${instanceId}`)
    if (!result.ok) return { status: 'error', message: result.error ?? '合成失败' }
    const count = result.script?.segments.length ?? 0
    const failures = result.script?.failures.length ?? 0
    return {
      status: 'ok',
      message: failures
        ? `已合成 ${count} 句，${failures} 句失败。`
        : `已合成 ${count} 句，可以连续播放了。`,
    }
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '合成失败' }
  }
}
