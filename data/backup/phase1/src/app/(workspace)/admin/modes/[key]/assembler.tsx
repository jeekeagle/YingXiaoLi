'use client'

// ---------------------------------------------------------------------------
// 模式装配器（可视化编排）
//
// 为什么要可视化：JSON 编阶段只有开发者能用。平台的说法是「模式 = 编排配置」，
// 那么编排就应该是教师能看懂、能改动的东西——每一格都是挑出来的，不是背出来的。
//
// 左侧是阶段序列（顺序就是课堂顺序），右侧是该阶段的四类引用：
// 智能体（谁说话）、角色（以什么身份说话）、人群（谁被模拟）、介质（产出什么）。
// 保存前先做一次体检，error 级问题服务器也会再拦一次。
// ---------------------------------------------------------------------------

import { useActionState, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  Copy,
  Plus,
  Save,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import {
  emptyStage,
  moveStage,
  removeStage,
  STAGE_PRESENTATIONS,
  STAGE_TRANSITIONS,
  summarize,
  toggleStage,
  updateStage,
  validateStages,
  validateWorld,
  type AssemblerCatalog,
  type StageIssue,
} from '@/core/modes/assembler'
import { AGENT_KIND_LABEL } from '@/core/modes/assembler'
import type { Stage, StagePresentation, StageTransition } from '@/core/types'
import { updateModeStages, type AssetState } from '../../assets-actions'
import { AssetFeedback, TokenField } from '@/components/admin/asset-feedback'

const initial: AssetState = { status: 'idle', message: '' }

export function Assembler({
  modeKey,
  initialStages,
  catalog,
  hasWorld,
  tokenRequired,
}: {
  modeKey: string
  initialStages: Stage[]
  catalog: AssemblerCatalog
  hasWorld: boolean
  tokenRequired: boolean
}) {
  const [stages, setStages] = useState<Stage[]>(initialStages)
  const [active, setActive] = useState(0)
  const [state, action, pending] = useActionState(updateModeStages, initial)

  const issues = useMemo(
    () => [...validateStages(stages, catalog), ...validateWorld(stages, hasWorld)],
    [stages, catalog, hasWorld],
  )
  const stats = useMemo(() => summarize(stages, issues), [stages, issues])
  const blocking = stats.errors > 0
  const current = stages[active]

  const apply = (next: Stage[]) => {
    setStages(next)
    setActive((index) => Math.max(0, Math.min(index, next.length - 1)))
  }

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="key" value={modeKey} />
      <input type="hidden" name="stages" value={JSON.stringify(stages)} />

      <div className="flex flex-wrap items-center gap-3">
        <span className="soft-badge bg-slate-100 text-gray-600">
          {stats.enabled}/{stats.stages} 个阶段启用 · 用到 {stats.agents} 个智能体
        </span>
        {stats.errors ? (
          <span className="soft-badge bg-rose-50 text-rose-700">
            <CircleAlert aria-hidden="true" size={14} className="mr-1" />
            {stats.errors} 个必须先修
          </span>
        ) : null}
        {stats.warns ? (
          <span className="soft-badge bg-amber-50 text-amber-700">
            <TriangleAlert aria-hidden="true" size={14} className="mr-1" />
            {stats.warns} 条提醒
          </span>
        ) : null}
        <span className="flex-1" />
        <TokenField required={tokenRequired} />
        <button
          className="soft-btn soft-btn-primary min-h-10 px-4 text-sm"
          type="submit"
          disabled={pending || blocking}
          title={blocking ? '先修掉标红的编排问题' : '保存编排'}
        >
          <Save aria-hidden="true" size={16} className="mr-1" />
          {pending ? '保存中…' : '保存编排'}
        </button>
      </div>

      <AssetFeedback state={state} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
        {/* 阶段序列 */}
        <section className="soft-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-gray-700">课堂顺序</h2>
            <button
              type="button"
              className="soft-btn soft-btn-ghost min-h-9 px-2 text-xs"
              onClick={() => apply([...stages, emptyStage(stages.length)])}
            >
              <Plus aria-hidden="true" size={14} className="mr-1" />
              加阶段
            </button>
          </div>
          <ol className="mt-3 space-y-2">
            {stages.map((stage, index) => {
              const scoped = issues.filter((issue) => issue.stageKey === stage.key)
              const disabled = stage.enabled === false
              return (
                <li key={`${stage.key}-${index}`}>
                  <div
                    className={`rounded-xl border px-3 py-2 text-sm transition ${
                      index === active ? 'border-indigo-200 bg-indigo-50/60' : 'border-transparent bg-slate-50'
                    } ${disabled ? 'opacity-55' : ''}`}
                  >
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={() => setActive(index)}
                    >
                      <span className="text-gray-800">
                        {index + 1}. {stage.title || '(无标题)'}
                      </span>
                      <span className="mt-0.5 block text-xs text-gray-500">
                        {stage.presentation ?? 'chat'} ·{' '}
                        {(stage.agents?.length ?? 0) + (stage.roles?.length ?? 0) + (stage.crowds?.length ?? 0)} 项引用
                        {scoped.some((issue) => issue.level === 'error') ? ' · 有错' : ''}
                      </span>
                    </button>
                    <div className="mt-1 flex items-center gap-1 text-xs text-gray-400">
                      <button type="button" className="rounded px-1 hover:bg-white" onClick={() => apply(moveStage(stages, index, index - 1))} aria-label="上移">
                        <ArrowUp aria-hidden="true" size={13} />
                      </button>
                      <button type="button" className="rounded px-1 hover:bg-white" onClick={() => apply(moveStage(stages, index, index + 1))} aria-label="下移">
                        <ArrowDown aria-hidden="true" size={13} />
                      </button>
                      <button type="button" className="rounded px-1 hover:bg-white" onClick={() => apply(toggleStage(stages, index))}>
                        {disabled ? '启用' : '停用'}
                      </button>
                      <button type="button" className="rounded px-1 hover:bg-white" onClick={() => apply(removeStage(stages, index))} aria-label="删除">
                        <Trash2 aria-hidden="true" size={13} />
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
          {!stages.length ? <p className="mt-3 text-sm text-gray-500">还没有阶段，点「加阶段」开始排一节课。</p> : null}
        </section>

        {/* 阶段编辑 */}
        <section className="soft-card p-5">
          {current ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-gray-500">
                  标识（运行与版本锁定用它）
                  <input
                    className="soft-input mt-1 w-full font-mono text-xs"
                    value={current.key}
                    onChange={(event) => apply(updateStage(stages, active, { key: event.target.value.trim() }))}
                  />
                </label>
                <label className="text-xs text-gray-500">
                  标题（学生看到的步骤名）
                  <input
                    className="soft-input mt-1 w-full"
                    value={current.title}
                    onChange={(event) => apply(updateStage(stages, active, { title: event.target.value }))}
                  />
                </label>
                <label className="text-xs text-gray-500">
                  呈现方式
                  <select
                    className="soft-input mt-1 w-full"
                    value={current.presentation ?? 'chat'}
                    onChange={(event) => apply(updateStage(stages, active, { presentation: event.target.value as StagePresentation }))}
                  >
                    {STAGE_PRESENTATIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label} — {item.hint}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-gray-500">
                  怎么进入下一阶段
                  <select
                    className="soft-input mt-1 w-full"
                    value={current.transition ?? 'student'}
                    onChange={(event) => apply(updateStage(stages, active, { transition: event.target.value as StageTransition }))}
                  >
                    {STAGE_TRANSITIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label} — {item.hint}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="mt-3 block text-xs text-gray-500">
                阶段指引（会作为上下文交给这一阶段的智能体）
                <textarea
                  className="soft-input mt-1 min-h-20 w-full text-sm leading-relaxed"
                  value={current.guidance ?? ''}
                  onChange={(event) => apply(updateStage(stages, active, { guidance: event.target.value }))}
                />
              </label>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <PickGroup
                  title="智能体 · 谁说话"
                  hint="按类别分组；同名多版本默认取当前版本"
                  options={catalog.agents.map((item) => ({
                    key: item.key,
                    label: item.name,
                    hint: `${AGENT_KIND_LABEL[item.kind] ?? item.kind} · ${item.key}`,
                  }))}
                  selected={current.agents ?? []}
                  onChange={(agents) => apply(updateStage(stages, active, { agents }))}
                />
                <PickGroup
                  title="角色 · 以什么身份"
                  hint="角色背后指到一个智能体，人格在智能体里"
                  options={catalog.roles.map((item) => ({
                    key: item.key,
                    label: item.name,
                    hint: `→ ${item.agentKey}`,
                  }))}
                  selected={current.roles ?? []}
                  onChange={(roles) => apply(updateStage(stages, active, { roles }))}
                />
                <PickGroup
                  title="人群 · 谁被模拟"
                  hint="人群挂了才会跑数值结算"
                  options={catalog.crowds.map((item) => ({
                    key: item.key,
                    label: item.name,
                    hint: `${item.size} 人`,
                  }))}
                  selected={current.crowds ?? []}
                  onChange={(crowds) => apply(updateStage(stages, active, { crowds }))}
                />
                <PickGroup
                  title="介质 · 产出什么"
                  hint="介质由生成智能体按风格产出"
                  options={catalog.media.map((item) => ({
                    key: item.key,
                    label: item.name,
                    hint: item.key,
                  }))}
                  selected={current.media ?? []}
                  onChange={(media) => apply(updateStage(stages, active, { media }))}
                />
              </div>

              {issues.filter((issue) => issue.stageKey === current.key).length ? (
                <ul className="mt-4 space-y-1 text-xs">
                  {issues
                    .filter((issue) => issue.stageKey === current.key)
                    .map((issue, index) => (
                      <IssueLine key={index} issue={issue} />
                    ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-gray-500">左边还没有阶段。</p>
          )}
        </section>
      </div>

      {issues.filter((issue) => !issue.stageKey).length ? (
        <section className="soft-card p-4">
          <h2 className="text-sm font-medium text-gray-700">整体体检</h2>
          <ul className="mt-2 space-y-1 text-xs">
            {issues
              .filter((issue) => !issue.stageKey)
              .map((issue, index) => (
                <IssueLine key={index} issue={issue} />
              ))}
          </ul>
        </section>
      ) : null}
    </form>
  )
}

function IssueLine({ issue }: { issue: StageIssue }) {
  const error = issue.level === 'error'
  return (
    <li className={error ? 'text-rose-700' : 'text-amber-700'}>
      {error ? (
        <CircleAlert aria-hidden="true" size={13} className="mr-1 inline" />
      ) : (
        <TriangleAlert aria-hidden="true" size={13} className="mr-1 inline" />
      )}
      {issue.message}
    </li>
  )
}

function PickGroup({
  title,
  hint,
  options,
  selected,
  onChange,
}: {
  title: string
  hint: string
  options: { key: string; label: string; hint: string }[]
  selected: string[]
  onChange: (next: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const keyword = query.trim().toLowerCase()
  const visible = keyword
    ? options.filter((item) => `${item.label} ${item.key}`.toLowerCase().includes(keyword))
    : options

  const toggle = (key: string) => {
    onChange(selected.includes(key) ? selected.filter((item) => item !== key) : [...selected, key])
  }

  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm text-gray-700">{title}</p>
        <span className="text-xs text-gray-400">已选 {selected.length}</span>
      </div>
      <p className="mt-0.5 text-xs text-gray-400">{hint}</p>
      {options.length > 6 ? (
        <input
          className="soft-input mt-2 w-full text-xs"
          placeholder="搜索…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      ) : null}
      <div className="mt-2 max-h-44 space-y-1 overflow-y-auto pr-1">
        {visible.map((item) => {
          const checked = selected.includes(item.key)
          return (
            <label
              key={item.key}
              className={`flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
                checked ? 'bg-indigo-50 text-indigo-800' : 'hover:bg-white'
              }`}
            >
              <input type="checkbox" className="mt-0.5" checked={checked} onChange={() => toggle(item.key)} />
              <span className="min-w-0">
                <span className="block truncate">{item.label}</span>
                <span className="block truncate text-[11px] text-gray-400">{item.hint}</span>
              </span>
            </label>
          )
        })}
        {!visible.length ? <p className="px-2 py-1 text-xs text-gray-400">没有匹配项</p> : null}
      </div>
      {selected.length ? (
        <p className="mt-2 flex items-start gap-1 text-[11px] text-gray-400">
          <Copy aria-hidden="true" size={11} className="mt-0.5 shrink-0" />
          <span className="break-all">{selected.join('、')}</span>
        </p>
      ) : null}
    </div>
  )
}
