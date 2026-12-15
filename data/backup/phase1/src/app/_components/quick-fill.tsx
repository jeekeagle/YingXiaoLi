'use client'

// ---------------------------------------------------------------------------
// 一键填入
//
// 演示时没人愿意手打一屏表单。这个组件把一整套演示情境灌进指定表单，
// 灌完照常由用户点提交——不自动提交，演示的人要保留「我决定开始」这一步。
//
// 为什么用原生 setter 而不是直接改 value：
//   React 的受控输入把 value 存在自己的 fiber 里，直接赋 el.value 不会触发重渲染，
//   用户接着改一个字就会把整段冲掉。走 HTMLInputElement.prototype 的 setter
//   再派发 input 事件，React 才认这次赋值。
//
// 为什么 select 要按 value 而不是按文本匹配：
//   选项文字里可能带「（行业）」这类后缀，演示数据里写的是纯名称。
// ---------------------------------------------------------------------------

import { useState } from 'react'
import { Sparkles } from 'lucide-react'

type FieldValue = string | number

export interface DemoPreset {
  key: string
  title: string
  /** 演示内容未装配时的提示（例如引用的理论不在库里） */
  unavailable?: string
  /** 表单字段名 → 值 */
  fields: Record<string, FieldValue>
  /** 给主持人的提示：这一场要让人看到什么 */
  coachNote?: string
  /** 填完后的说明，展示在按钮下方 */
  summary?: string
  /**
   * 填完是否立即提交。
   *
   * 「一键演示」的意思是不用手打表单；但「开始」这一步要不要也包进来，
   * 取决于它后面接的是什么：
   *   · 开局表单——提交只是建一个会话，没有不可逆后果，包进来才叫一键；
   *   · 决策表单——提交会真的结算、真的推进世界状态，必须留给主持人点，
   *     否则点错一下这一轮就过去了，退不回来。
   * 所以默认不自动提交，只有开局类表单显式打开它。
   */
  autoSubmit?: boolean
  /** 自动提交后按钮上显示的文字 */
  submitLabel?: string
}

/** 填完每个字段后回调——受控输入（React useState 持有值）要靠它才能跟上 */
export type FieldApplier = (name: string, value: string) => void

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value')
  if (descriptor?.set) descriptor.set.call(element, value)
  else element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
}

export function QuickFill({
  formId,
  presets,
  heading = '一键演示',
  description = '点一下就把整屏表单填好，填完仍然由你点提交。',
  onField,
}: {
  /** 目标表单的 id */
  formId: string
  presets: DemoPreset[]
  heading?: string
  description?: string
  /** 可选：字段被填时的通知，供受控输入同步自己的 state */
  onField?: FieldApplier
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [note, setNote] = useState<string>('')

  if (!presets.length) return null

  const apply = (preset: DemoPreset) => {
    const form = document.getElementById(formId) as HTMLFormElement | null
    if (!form) {
      setNote('没找到表单，这个演示入口在当前页面不可用。')
      return
    }
    if (preset.unavailable) {
      setNote(preset.unavailable)
      return
    }

    const missing: string[] = []
    for (const [name, raw] of Object.entries(preset.fields)) {
      const value = String(raw)
      onField?.(name, value)
      const element = form.elements.namedItem(name)
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) {
        missing.push(name)
        continue
      }
      setNativeValue(element, value)
    }

    setActiveKey(preset.key)
    if (missing.length) {
      setNote(`已填「${preset.title}」，但有 ${missing.length} 个字段没找到（${missing.join('、')}）。`)
      return
    }

    if (preset.autoSubmit) {
      setNote(`已填好「${preset.title}」，正在开始…`)
      // 等一帧再提交：字段值刚派发完 input 事件，React 的受控输入还没走完一轮渲染。
      // 立刻 requestSubmit 有可能带着上一轮的旧值提交——这类 bug 只在演示现场出现。
      requestAnimationFrame(() => {
        // requestSubmit 而不是 submit()：前者会走浏览器的原生校验与 submit 事件，
        // 后者会绕过 required 校验，填漏一个字段就默默提交。
        form.requestSubmit()
      })
    } else {
      setNote(preset.summary ?? `已填好「${preset.title}」。检查一遍，然后点提交。`)
    }
    if (preset.coachNote) {
      setNote(
        `${preset.autoSubmit ? `已填好「${preset.title}」并开始。` : (preset.summary ?? `已填好「${preset.title}」。`)} 演示提示：${preset.coachNote}`,
      )
    }
  }

  return (
    <section aria-label={heading} className="soft-card mb-6 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="soft-icon size-8">
          <Sparkles aria-hidden="true" size={16} />
        </span>
        <h2 className="text-base">{heading}</h2>
        <span className="text-xs text-gray-400">现场演示用，不必手打表单</span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-gray-600">{description}</p>

      <div className="mt-4 flex flex-wrap gap-2">
        {presets.map((preset) => (
          <button
            key={preset.key}
            type="button"
            onClick={() => apply(preset)}
            aria-pressed={activeKey === preset.key}
            className={`soft-btn min-h-10 px-4 text-sm ${
              activeKey === preset.key ? 'soft-btn-primary' : 'soft-btn-secondary'
            }`}
          >
            {preset.title}
          </button>
        ))}
      </div>

      {note ? (
        <p role="status" className="mt-3 rounded-xl bg-indigo-50/70 px-3 py-2 text-sm leading-relaxed text-indigo-900">
          {note}
        </p>
      ) : null}
    </section>
  )
}
