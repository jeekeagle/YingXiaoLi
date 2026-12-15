'use client'

// ---------------------------------------------------------------------------
// 教学设计 · 语音输入
//
// 老师备课时更习惯「说出来」：这节课想怎么上、上次学生卡在哪。
// 这里把一段口述转成文字，追加到上面的备课想法输入框，不自动提交——
// 语音识别难免有错字，老师要先看一眼、改一改再交给智能体。
//
// 两条路：
//   1. 浏览器自带的语音识别（Chrome / Edge 的 SpeechRecognition）——
//      边说边出字，说完点停止；识别在浏览器/系统侧完成，不需要服务端模型。
//   2. 浏览器不支持时，退回「录音 → 上传 /api/asr 转写」——需要管理员配置
//      语音识别模型；没配就如实告诉老师先打字，不假装在听。
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'

interface SpeechAlternative {
  transcript: string
}
interface SpeechResult {
  isFinal: boolean
  0: SpeechAlternative
}
interface SpeechEvent {
  resultIndex: number
  results: ArrayLike<SpeechResult>
}
interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((event: SpeechEvent) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
}
type SpeechCtor = new () => SpeechRecognitionLike

const MAX_RECORD_SECONDS = 60

const SPEECH_ERROR: Record<string, string> = {
  'not-allowed': '没有拿到麦克风权限：请在地址栏允许麦克风，或直接打字。',
  'service-not-allowed': '浏览器语音服务被禁用：请直接打字，或换 Edge / Chrome 再试。',
  'audio-capture': '没有检测到麦克风设备，请检查系统输入设备，或直接打字。',
  'no-speech': '没有听到声音，再说一次试试。',
  network: '浏览器语音识别需要联网（Chrome 用 Google、Edge 用微软服务）；网络不通时请直接打字。',
  aborted: '',
}

export function VoiceIntent({
  onText,
  label = '语音输入',
}: {
  /** 识别出一段文字就回调一次，由外层追加到输入框 */
  onText: (text: string) => void
  label?: string
}) {
  const [mode, setMode] = useState<'checking' | 'speech' | 'record'>('checking')
  const [listening, setListening] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [interim, setInterim] = useState('')
  const [note, setNote] = useState('')

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const onTextRef = useRef(onText)
  onTextRef.current = onText

  useEffect(() => {
    const scope = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }
    const Ctor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition
    setMode(Ctor ? 'speech' : 'record')
  }, [])

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
  }
  const releaseStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }

  useEffect(
    () => () => {
      stopTimer()
      releaseStream()
      try {
        recognitionRef.current?.abort()
      } catch {
        /* 已经结束 */
      }
    },
    [],
  )

  const startSpeech = () => {
    const scope = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }
    const Ctor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition
    if (!Ctor) return
    setNote('')
    setInterim('')
    let recognition: SpeechRecognitionLike
    try {
      recognition = new Ctor()
    } catch {
      setNote('这个浏览器启动不了语音识别，请直接打字。')
      return
    }
    recognition.lang = 'zh-CN'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onresult = (event) => {
      let finalChunk = ''
      let pending = ''
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i]
        const transcript = result[0]?.transcript ?? ''
        if (result.isFinal) finalChunk += transcript
        else pending += transcript
      }
      setInterim(pending)
      if (finalChunk.trim()) onTextRef.current(finalChunk.trim())
    }
    recognition.onerror = (event) => {
      const message = SPEECH_ERROR[event.error ?? ''] ?? `语音识别中断了（${event.error ?? '未知原因'}），请直接打字。`
      if (message) setNote(message)
    }
    recognition.onend = () => {
      setListening(false)
      setInterim('')
      stopTimer()
    }
    try {
      recognition.start()
      recognitionRef.current = recognition
      setListening(true)
      setSeconds(0)
      timerRef.current = setInterval(() => setSeconds((value) => value + 1), 1000)
    } catch {
      setNote('语音识别启动失败，请再点一次，或直接打字。')
    }
  }

  const stopSpeech = () => {
    stopTimer()
    try {
      recognitionRef.current?.stop()
    } catch {
      /* 已经结束 */
    }
    recognitionRef.current = null
    setListening(false)
    setInterim('')
  }

  const uploadRecording = async (blob: Blob) => {
    setUploading(true)
    setNote('')
    try {
      const body = new FormData()
      body.append('file', blob, blob.type.includes('mp4') ? 'intent.m4a' : 'intent.webm')
      const res = await fetch('/api/asr', { method: 'POST', body })
      const payload = (await res.json().catch(() => ({}))) as { text?: string; error?: string; degraded?: boolean }
      if (!res.ok || !payload.text) {
        setNote(payload.error ?? '这段没听清，请再说一次或直接打字。')
        return
      }
      onTextRef.current(payload.text.trim())
      setNote(payload.degraded ? '识别结果来自演示态模型，交之前请自己读一遍。' : '已转成文字，改完再让智能体备课。')
    } catch {
      setNote('上传失败：网络或服务没响应，先打字吧。')
    } finally {
      setUploading(false)
    }
  }

  const startRecording = async () => {
    setNote('')
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setNote('这个浏览器不支持录音，请用 Chrome / Edge，或直接打字。')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(
        (type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type),
      )
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        releaseStream()
        if (blob.size) void uploadRecording(blob)
        else setListening(false)
      }
      recorder.start()
      recorderRef.current = recorder
      setListening(true)
      setSeconds(0)
      timerRef.current = setInterval(() => {
        setSeconds((value) => {
          if (value + 1 >= MAX_RECORD_SECONDS) stopRecording()
          return value + 1
        })
      }, 1000)
    } catch {
      releaseStream()
      setNote('拿不到麦克风：请在浏览器里允许录音权限（用 localhost 或 https 打开本站）。')
    }
  }

  const stopRecording = () => {
    stopTimer()
    const recorder = recorderRef.current
    recorderRef.current = null
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    else setListening(false)
  }

  const busy = uploading

  return (
    <div className="flex flex-wrap items-center gap-2">
      {listening ? (
        <button
          type="button"
          className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
          onClick={mode === 'speech' ? stopSpeech : stopRecording}
        >
          <Square aria-hidden="true" size={13} className="mr-1" />
          {mode === 'speech' ? `说完了，停止（${seconds}s）` : `停止录音（${seconds}s / ${MAX_RECORD_SECONDS}s）`}
        </button>
      ) : (
        <button
          type="button"
          className="soft-btn soft-btn-ghost min-h-9 px-3 text-xs"
          onClick={() => (mode === 'speech' ? startSpeech() : void startRecording())}
          disabled={busy || mode === 'checking'}
          aria-label={label}
        >
          {busy ? <Loader2 aria-hidden="true" size={13} className="mr-1 animate-spin" /> : <Mic aria-hidden="true" size={13} className="mr-1" />}
          {busy ? '识别中…' : label}
        </button>
      )}
      {listening && mode === 'speech' ? (
        <span className="text-xs text-indigo-700" role="status" aria-live="polite">
          正在听{interim ? `：${interim}` : '…'}
        </span>
      ) : null}
      {note ? (
        <span className="text-xs text-gray-500" role="status" aria-live="polite">
          {note}
        </span>
      ) : null}
    </div>
  )
}
