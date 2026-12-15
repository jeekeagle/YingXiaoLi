'use client'

import { useEffect, useRef, useState } from 'react'
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react'

export interface PlayerSegment {
  index: number
  text: string
}

/**
 * 逐句播放器。
 *
 * 只有一句一句播，课堂上才能「回到刚才那句再听一遍」——
 * 整段音频做不到这件事，而这件事恰好是讲稿最常被用到的时刻。
 */
export function ScriptPlayer({ instanceId, segments }: { instanceId: string; segments: PlayerSegment[] }) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const playingRef = useRef(false)
  const [current, setCurrent] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)

  const total = segments.length

  useEffect(() => {
    const element = audioRef.current
    if (!element || !total) return
    element.src = `/media/${instanceId}/audio/${segments[current]?.index ?? 0}`
    setFailed(false)
    if (playingRef.current) {
      void element.play().catch(() => {
        playingRef.current = false
        setPlaying(false)
        setFailed(true)
      })
    }
  }, [current, instanceId, segments, total])

  const toggle = () => {
    const element = audioRef.current
    if (!element) return
    if (playingRef.current) {
      element.pause()
      playingRef.current = false
      setPlaying(false)
    } else {
      void element.play().then(() => {
        playingRef.current = true
        setPlaying(true)
      }).catch(() => setFailed(true))
    }
  }

  const jump = (index: number) => {
    if (index < 0 || index >= total) return
    playingRef.current = true
    setPlaying(true)
    setCurrent(index)
  }

  if (!total) return null

  return (
    <article className="soft-card p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg">语音讲稿</h2>
        <span className="soft-badge bg-slate-100 text-gray-600">
          {current + 1} / {total}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" className="soft-btn soft-btn-secondary min-h-10 px-3" onClick={() => jump(current - 1)} disabled={current === 0} aria-label="上一句">
            <SkipBack aria-hidden="true" size={16} />
          </button>
          <button type="button" className="soft-btn soft-btn-primary min-h-10 px-4" onClick={toggle}>
            {playing ? <Pause aria-hidden="true" size={16} /> : <Play aria-hidden="true" size={16} />}
            {playing ? '暂停' : '从这句播放'}
          </button>
          <button type="button" className="soft-btn soft-btn-secondary min-h-10 px-3" onClick={() => jump(current + 1)} disabled={current >= total - 1} aria-label="下一句">
            <SkipForward aria-hidden="true" size={16} />
          </button>
        </div>
      </div>

      <audio
        ref={audioRef}
        onEnded={() => {
          if (current < total - 1) {
            setCurrent(current + 1)
          } else {
            playingRef.current = false
            setPlaying(false)
          }
        }}
        onError={() => setFailed(true)}
        preload="none"
        className="hidden"
      />

      {failed ? <p className="mt-3 text-xs text-rose-600">这一句音频读不出来，可能文件已被清理，重新合成一次即可。</p> : null}

      <ol className="mt-4 space-y-2">
        {segments.map((segment, index) => {
          const active = index === current
          return (
            <li key={segment.index}>
              <button
                type="button"
                onClick={() => jump(index)}
                className={`flex w-full gap-3 rounded-xl px-3 py-2 text-left text-sm leading-relaxed transition ${
                  active ? 'bg-indigo-50 text-indigo-900' : 'text-gray-700 hover:bg-slate-50'
                }`}
              >
                <span className={`w-6 shrink-0 text-right text-xs ${active ? 'text-indigo-600' : 'text-gray-400'}`}>{index + 1}</span>
                <span>{segment.text}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </article>
  )
}
