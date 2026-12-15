'use client'

import { useActionState } from 'react'
import { AudioLines } from 'lucide-react'
import { synthesizeAudio, type AudioState } from './actions'

const initial: AudioState = { status: 'idle', message: '' }

export function SynthesizeButton({ instanceId, hasAudio }: { instanceId: string; hasAudio: boolean }) {
  const [state, action, pending] = useActionState(synthesizeAudio, initial)
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="instanceId" value={instanceId} />
      <button type="submit" className={`soft-btn min-h-10 px-4 text-sm ${hasAudio ? 'soft-btn-secondary' : 'soft-btn-primary'}`} disabled={pending}>
        <AudioLines aria-hidden="true" size={15} />
        {pending ? '正在逐句合成…' : hasAudio ? '重新合成语音' : '合成语音'}
      </button>
      {state.message ? (
        <span className={`text-xs ${state.status === 'error' ? 'text-rose-600' : 'text-emerald-700'}`}>{state.message}</span>
      ) : (
        <span className="text-xs text-gray-400">逐句调用 TTS，每句单独落一个音频文件。</span>
      )}
    </form>
  )
}
