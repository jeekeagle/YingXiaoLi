'use client'

import { useActionState, useEffect, useRef } from 'react'
import { VoiceInput } from '@/app/_components/voice-input'
import { sendTurn, type SendState } from '../actions'

const initial: SendState = {}

export function SeminarChat({
  sessionId,
  status,
  stages,
  stageIndex,
  problem,
  messages,
  voiceEnabled = true,
}: {
  sessionId: string
  status: string
  stages: { key: string; title: string; guidance: string }[]
  stageIndex: number
  problem: string
  messages: { id: string; role: string; speaker: string | null; content: string; kind: string; payload: Record<string, unknown> | null }[]
  /** 平台设置里的语音开关：关掉就不出现录音按钮 */
  voiceEnabled?: boolean
}) {
  const [state, action, pending] = useActionState(sendTurn, initial)
  const formRef = useRef<HTMLFormElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const finished = status === 'completed'

  useEffect(() => {
    if (!pending) formRef.current?.reset()
  }, [pending])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_240px]">
      <section className="soft-card flex max-h-[74vh] min-h-[420px] flex-col p-5">
        <ol className="flex-1 space-y-4 overflow-y-auto pr-1">
          {problem ? (
            <li className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-gray-700">
              <p className="text-xs text-gray-500">你带来的问题</p>
              <p className="mt-1">{problem}</p>
            </li>
          ) : null}
          {messages.map((message) => {
            if (message.role === 'student') {
              return (
                <li key={message.id} className="ml-auto max-w-[85%] rounded-2xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
                  {message.content}
                </li>
              )
            }
            const followUp = typeof message.payload?.followUp === 'string' ? message.payload.followUp : ''
            const anchor = typeof message.payload?.anchor === 'string' ? message.payload.anchor : ''
            return (
              <li key={message.id} className="max-w-[92%] rounded-2xl bg-white px-4 py-3 text-sm text-gray-800 ring-1 ring-gray-100">
                {anchor ? <p className="mb-1 text-xs text-indigo-700">用到的理论环节：{anchor}</p> : null}
                <p className="whitespace-pre-line leading-relaxed">{message.content}</p>
                {followUp ? (
                  <p className="mt-2 border-t border-gray-100 pt-2 text-xs leading-relaxed text-gray-500">追问：{followUp}</p>
                ) : null}
              </li>
            )
          })}
          {pending ? <li className="text-xs text-gray-400">导师正在读你的话…</li> : null}
          <div ref={endRef} />
        </ol>

        {finished ? (
          <p className="mt-4 border-t border-gray-100 pt-3 text-sm text-gray-500">这次讨论已经结束。回顾一下你最后压出来的那句判断。</p>
        ) : (
          <form ref={formRef} action={action} className="mt-4 border-t border-gray-100 pt-4">
            <input type="hidden" name="sessionId" value={sessionId} />
            <label className="sr-only" htmlFor="turn">
              你的回应
            </label>
            <textarea
              id="turn"
              name="text"
              className="soft-input min-h-20 w-full"
              placeholder="说你的判断、你的证据，或者直接说「这一步我不知道」"
              maxLength={2000}
              required
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button className="soft-btn soft-btn-primary min-h-10 px-5 text-sm" disabled={pending}>
                {pending ? '发送中…' : '说这句'}
              </button>
              {voiceEnabled ? <VoiceInput targetId="turn" label="说出来" /> : null}
              <span role={state.error ? 'alert' : undefined} aria-live="polite" className="text-sm text-red-600">
                {state.error ?? ''}
              </span>
            </div>
          </form>
        )}
      </section>

      <aside className="space-y-3">
        <section className="soft-card p-4">
          <h2 className="text-sm text-gray-800">讨论进程</h2>
          <ol className="mt-3 space-y-2">
            {stages.map((stage, index) => {
              const active = index === stageIndex && !finished
              const done = index < stageIndex || finished
              return (
                <li key={stage.key} className="text-xs">
                  <p className={active ? 'text-indigo-700' : done ? 'text-gray-400' : 'text-gray-500'}>
                    {done ? '✓ ' : active ? '● ' : '○ '}
                    {stage.title}
                  </p>
                  {active && stage.guidance ? <p className="mt-1 leading-relaxed text-gray-400">{stage.guidance}</p> : null}
                </li>
              )
            })}
          </ol>
        </section>
        <p className="px-1 text-xs leading-relaxed text-gray-400">
          导师只使用你指定的那一条理论。它不给标准答案，只指出你哪一步还缺证据。
        </p>
      </aside>
    </div>
  )
}
