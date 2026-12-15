'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { QuickFill, type DemoPreset } from '@/app/_components/quick-fill'
import { createMedium, type MediumResult } from '../actions'

type Choice = { value: string; label: string }
type MediumChoice = Choice & { container: 'html' | 'json' | 'audio'; hint: string }

const containerLabel: Record<string, string> = { html: 'HTML 单文件', json: '结构化内容', audio: '音频脚本' }

export function WorkshopForm({
  theories,
  cases,
  agents,
  styles,
  media,
  requireToken,
  demos = [],
}: {
  theories: Choice[]
  cases: Choice[]
  agents: Choice[]
  styles: Choice[]
  media: MediumChoice[]
  requireToken: boolean
  demos?: DemoPreset[]
}) {
  const [state, action, pending] = useActionState<MediumResult, FormData>(createMedium, { error: '' })
  const disabled = pending || agents.length === 0 || styles.length === 0 || theories.length + cases.length === 0 || media.length === 0
  const ok = 'id' in state

  return (
    <>
      <QuickFill
        formId="workshop-form"
        presets={demos}
        heading="一键演示 · 介质组合"
        description="演示数据、介质与风格的组合。生成一次通常要 20–60 秒，HTML 介质更久——先填好再点生成。"
      />
      <form id="workshop-form" action={action} className="soft-card grid gap-5 p-6 sm:grid-cols-2" aria-busy={pending}>
        <label className="grid gap-2 sm:col-span-2">
          教学资料
          <select className="soft-input" name="source" required defaultValue="">
            <option value="" disabled>
              选择一个理论或案例
            </option>
            <optgroup label="营销理论">
              {theories.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="商业案例">
              {cases.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label className="grid gap-2">
          目标介质
          <select className="soft-input" name="medium" required defaultValue={media[0]?.value ?? ''}>
            {media.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label} · {containerLabel[o.container]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2">
          表达风格
          <select className="soft-input" name="style" required defaultValue="">
            {styles.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2">
          生成智能体版本
          <select className="soft-input" name="agent" required defaultValue="">
            {agents.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2">
          教师访问码{requireToken ? '' : '（本机开放模式，可留空）'}
          <input
            className="soft-input"
            name="access"
            type="password"
            autoComplete="off"
            maxLength={256}
            required={requireToken}
          />
        </label>
        <p className="text-xs leading-relaxed text-gray-400 sm:col-span-2">
          介质与生成智能体是两件独立的事：同一条理论可以生成教学页、讲稿或简报，换生成器与风格不需要改代码。
        </p>
        <button className="soft-btn soft-btn-primary min-h-11 px-6 sm:col-span-2 sm:justify-self-start" disabled={disabled}>
          {pending ? '正在生成…' : '生成并保存'}
        </button>
      </form>

      {!ok && state.error ? (
        <p role="alert" className="mt-5 rounded-2xl bg-rose-50 p-4 text-rose-800">
          {state.error}
        </p>
      ) : null}

      {ok ? (
        <article aria-live="polite" className="soft-card mt-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-indigo-700">
              已保存 · {state.mediumName}
              {typeof state.retries === 'number' && state.retries > 0 ? ` · 修正 ${state.retries} 次后通过门禁` : ''}
            </p>
            <Link className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs" href={`/media/${state.id}`}>
              打开独立页面
            </Link>
          </div>
          <h2 className="mt-3 text-xl">{state.title}</h2>

          {state.container === 'html' && state.html ? (
            <div className="mt-4 overflow-hidden rounded-2xl ring-1 ring-gray-100">
              <iframe
                title={state.title}
                srcDoc={state.html}
                sandbox="allow-scripts"
                className="h-[520px] w-full bg-white"
              />
            </div>
          ) : null}

          {state.brief ? (
            <>
              <p className="mt-3 whitespace-pre-wrap">{state.brief.summary}</p>
              <h3 className="mt-5">学生任务</h3>
              <p className="mt-2 whitespace-pre-wrap">{state.brief.task}</p>
            </>
          ) : null}

          {state.json ? (
            <pre className="mt-4 max-h-96 overflow-auto rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed text-gray-700">
              {JSON.stringify(state.json, null, 2)}
            </pre>
          ) : null}
        </article>
      ) : null}
    </>
  )
}
