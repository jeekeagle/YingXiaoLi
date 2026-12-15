'use server'

import { revalidatePath } from 'next/cache'
import { runCasePanel } from '@/core/casereview/service'

export interface PanelState {
  status: 'idle' | 'ok' | 'error'
  message: string
}

export async function runPanel(_previous: PanelState, form: FormData): Promise<PanelState> {
  const sessionId = String(form.get('sessionId') ?? '')
  if (!sessionId) return { status: 'error', message: '缺少会话标识' }
  const regenerate = String(form.get('regenerate') ?? '') === '1'
  try {
    const outcome = await runCasePanel(sessionId, { regenerate })
    revalidatePath(`/case/${sessionId}`)
    if (!outcome.ok) return { status: 'error', message: outcome.error ?? '评审失败' }
    const warnings = outcome.warnings ?? []
    return {
      status: 'ok',
      message: warnings.length ? `评审完成，其中 ${warnings.length} 处未成功。` : '评审完成',
    }
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '评审失败' }
  }
}
