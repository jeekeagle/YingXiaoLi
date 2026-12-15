'use client'

// ---------------------------------------------------------------------------
// 语音输入按钮
//
// 只做「录 → 转文字 → 追加到指定的输入框」，不做自动发送：
// 语音识别的错字不可避免，学生必须有机会先看一眼再交出去。
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'

type Status = 'idle' | 'recording' | 'uploading'

const MAX_SECONDS = 60

export function VoiceInput({
  targetId,
  label = '说出来',
  className = '',
}: {
  /** 转出来的文字追加到这个元素（textarea/input 的 id） */
  targetId: string
  label?: string
  className?: string
}) {
  const [status, setStatus] = useState<Status>('idle')
  const [seconds, setSeconds] = useState(0)
  const [note, setNote] = useState('')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
  }

  const releaseStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }

  useEffect(() => () => {
    stopTimer()
    releaseStream()
  }, [])

  const appendText = (text: string) => {
    const target = document.getElementById(targetId) as HTMLTextAreaElement | HTMLInputElement | null
    if (!target) return
    const body = text.trim()
    if (!body) return
    const needsSpace = target.value && !/\s$/.test(target.value)
    target.value = target.value ? `${target.value}${needsSpace ? ' ' : ''}${body}` : body
    target.focus()
    // 受控组件也能收到这次变化
    target.dispatchEvent(new Event('input', { bubbles: true }))
  }

  const upload = async (blob: Blob) => {
    setStatus('uploading')
    setNote('')
    try {
      const body = new FormData()
      body.append('file', blob, blob.type.includes('mp4') ? 'answer.m4a' : 'answer.webm')
      const res = await fetch('/api/asr', { method: 'POST', body })
      const payload = (await res.json().catch(() => ({}))) as { text?: string; error?: string; degraded?: boolean }
      if (!res.ok || !payload.text) {
        setNote(payload.error ?? '这句没听清，请再说一次或直接打字')
        return
      }
      appendText(payload.text)
      setNote(payload.degraded ? '识别结果来自演示态模型，交之前请自己读一遍' : '已转成文字，改完再交')
    } catch {
      setNote('上传失败：网络或服务没响应，先打字吧')
    } finally {
      setStatus('idle')
    }
  }

  const start = async () => {
    setNote('')
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setNote('这个浏览器不支持录音，请用 Chrome / Edge，或直接打字')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) =>
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type),
      )
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        releaseStream()
        if (blob.size) void upload(blob)
        else setStatus('idle')
      }
      recorder.start()
      recorderRef.current = recorder
      setStatus('recording')
      setSeconds(0)
      timerRef.current = setInterval(() => {
        setSeconds((value) => {
          if (value + 1 >= MAX_SECONDS) stop()
          return value + 1
        })
      }, 1000)
    } catch {
      releaseStream()
      setNote('拿不到麦克风：请在浏览器里允许录音权限（用 localhost 或 https 打开本站）')
    }
  }

  const stop = () => {
    stopTimer()
    const recorder = recorderRef.current
    recorderRef.current = null
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    else setStatus('idle')
  }

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {status === 'recording' ? (
        <button type="button" className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs" onClick={stop}>
          <Square aria-hidden="true" size={13} className="mr-1" />
          停止（{seconds}s / {MAX_SECONDS}s）
        </button>
      ) : (
        <button
          type="button"
          className="soft-btn soft-btn-ghost min-h-9 px-3 text-xs"
          onClick={() => void start()}
          disabled={status === 'uploading'}
        >
          {status === 'uploading' ? (
            <Loader2 aria-hidden="true" size={13} className="mr-1 animate-spin" />
          ) : (
            <Mic aria-hidden="true" size={13} className="mr-1" />
          )}
          {status === 'uploading' ? '识别中…' : label}
        </button>
      )}
      {note ? (
        <span className="text-xs text-gray-500" role="status" aria-live="polite">
          {note}
        </span>
      ) : null}
    </div>
  )
}
