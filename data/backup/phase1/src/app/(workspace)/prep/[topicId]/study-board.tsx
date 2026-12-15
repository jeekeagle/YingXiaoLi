'use client'

// ---------------------------------------------------------------------------
// 学习介质面板（客户端）
//
// 与 kit-board（课堂介质）是两个组件，不共用 state、不共用候选来源。
// 理由与 core/medium/study-media.ts 开头那段一样：两类介质的来源、时机、
// 资料包、判据都不同，合成一个组件迟早会出现「给一份课后阅读挂了某个阶段」
// 这种说不清的行。
//
// 这一层只做三件事：
//   · 让教师看见这次课配了哪几份学习介质、每份服务于哪条教学目标
//   · 让教师改这份清单（智能体推荐只是建议，他可以增删改）
//   · 生成 / 重做 / 撤掉，生成中时轮询
//
// 清单编辑放在本地 draft，存库才落：教师勾选到一半切走页面不该留下半份清单。
// 而生成按钮作用于「已存的那一份」——界面上分不清这两者，教师就会以为
// 「我刚勾的这份怎么没生成」，所以 draft 变脏时保存按钮要显眼。

import { useActionState, useEffect, useState, useTransition } from 'react'
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileAudio,
  FileJson,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  TriangleAlert,
  Wand2,
} from 'lucide-react'
import type { StudyMediaItem, StudySlot } from '@/core/medium/study-media'
import {
  prepStudyAction,
  readStudyAction,
  recommendStudyAction,
  removeStudyPrepAction,
  saveStudyMediaAction,
  type StudyState,
} from './actions'

interface CandidateView {
  mediumKey: string
  name: string
  description: string
  teachingFocus: string
  container: 'html' | 'json' | 'audio'
}

interface ObjectiveView {
  key: string
  statement: string
  level: string
}

const CONTAINER_ICON = { html: FileText, json: FileJson, audio: FileAudio } as const
const CONTAINER_LABEL = { html: 'HTML', json: 'JSON', audio: '讲稿' } as const

const STATUS_LABEL: Record<string, { text: string; tone: string }> = {
  generated: { text: '已备好', tone: 'bg-emerald-50 text-emerald-800' },
  generating: { text: '正在生成', tone: 'bg-indigo-50 text-indigo-800' },
  pending: { text: '排队中', tone: 'bg-indigo-50 text-indigo-800' },
  failed: { text: '没备上', tone: 'bg-amber-50 text-amber-800' },
  empty: { text: '还没备', tone: 'bg-slate-100 text-slate-600' },
}

const toDraft = (slot: StudySlot): StudyMediaItem => ({
  mediumKey: slot.mediumKey,
  objectiveKeys: slot.objectives.map((objective) => objective.key),
  focus: slot.focus,
  intent: slot.intent,
})

export function StudyBoard({
  topicId,
  items,
  candidates,
  objectives,
  canPrep,
}: {
  topicId: string
  items: StudySlot[]
  candidates: CandidateView[]
  objectives: ObjectiveView[]
  canPrep: boolean
}) {
  const [live, setLive] = useState<StudySlot[]>(items)
  const [draft, setDraft] = useState<StudyMediaItem[]>(() => items.map(toDraft))
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [adding, setAdding] = useState('')

  const [recState, recAction, recPending] = useActionState<StudyState, FormData>(recommendStudyAction, {})
  const [saveState, saveAction, savePending] = useActionState<StudyState, FormData>(saveStudyMediaAction, {})
  const [prepState, prepAction, prepPending] = useActionState<StudyState, FormData>(prepStudyAction, {})
  const [rmState, rmAction] = useActionState<StudyState, FormData>(removeStudyPrepAction, {})

  useEffect(() => {
    setLive(items)
    setDraft(items.map(toDraft))
  }, [items])

  // 推荐结果来了就填进 draft（不直接存库：智能体给的是建议，教师要能改）
  useEffect(() => {
    if (recState.recommendation) setDraft(recState.recommendation.items)
  }, [recState.recommendation])

  const saved = items.map(toDraft)
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft)

  const busy = live.some((item) => item.status === 'generating' || item.status === 'pending')
  const [, startRefresh] = useTransition()

  // 只在有任务在跑时轮询：备齐的册子不该每四秒打一次库
  useEffect(() => {
    if (!busy) return
    let alive = true
    const timer = setInterval(() => {
      startRefresh(async () => {
        const next = await readStudyAction(topicId)
        if (!alive || !next) return
        setLive((prev) =>
          prev.map((item) => {
            const hit = next.items.find((row) => row.mediumKey === item.mediumKey)
            return hit ? { ...item, status: hit.status, instanceId: hit.instanceId } : item
          }),
        )
      })
    }, 4000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [busy, topicId])

  const candidateOf = new Map(candidates.map((candidate) => [candidate.mediumKey, candidate]))
  const takenKeys = new Set(draft.map((item) => item.mediumKey))
  const available = candidates.filter((candidate) => !takenKeys.has(candidate.mediumKey))

  const generated = live.filter((item) => item.status === 'generated').length
  const okText = saveState.ok ?? prepState.ok ?? rmState.ok ?? null
  const notice = recState.error ?? saveState.error ?? prepState.error ?? rmState.error ?? null

  const update = (index: number, patch: Partial<StudyMediaItem>) =>
    setDraft((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  return (
    <div className="grid gap-5">
      {/* ── 进度与操作 ── */}
      <section className="soft-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-base">
              这次课配了 {draft.length} 份学习介质
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                已备好 {generated} / {live.length}
              </span>
            </h2>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500">
              学习介质按教学目标配，全部可以课前备好：它不依赖学生在课堂上的任何一次决策，
              学生课前课后自己读。课堂上按阶段供给的那一类在上一栏。
            </p>
          </div>

          {canPrep ? (
            <form action={recAction} className="grid w-full max-w-sm gap-2">
              <input type="hidden" name="topicId" value={topicId} />
              <textarea
                name="intent"
                rows={2}
                placeholder="这次课想让学生课外读什么？（可不填，推荐智能体会按教学目标自己配）"
                className="soft-input w-full text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={recPending || busy}
                  className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                >
                  {recPending ? (
                    <Loader2 aria-hidden="true" size={13} className="animate-spin" />
                  ) : (
                    <Sparkles aria-hidden="true" size={13} />
                  )}
                  {recPending ? '在配清单' : '让智能体配一份'}
                </button>
              </div>
            </form>
          ) : (
            <span className="text-xs text-amber-700">你的角色只能看，不能改清单也不能发起生成。</span>
          )}
        </div>

        {okText ? <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{okText}</p> : null}
        {notice ? (
          <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <TriangleAlert aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
            {notice}
          </p>
        ) : null}

        {/* 推荐说明：包括降级。模型不可用时教师必须知道这份清单不是智能体给的 */}
        {recState.recommendation ? (
          <div className="mt-4 rounded-xl bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-slate-800">推荐智能体的配法</h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] ${
                  recState.recommendation.source === 'agent'
                    ? 'bg-indigo-100 text-indigo-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {recState.recommendation.source === 'agent' ? '智能体给的' : '模型不可用，按规则兜底'}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{recState.recommendation.summary}</p>
            {recState.recommendation.notes.length ? (
              <ul className="mt-2 grid gap-1">
                {recState.recommendation.notes.map((note, index) => (
                  <li key={index} className="text-[11px] text-amber-700">
                    {note}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-2 text-[11px] text-slate-400">
              这只是建议，已经填进下面的清单里。改完要按「存下这份清单」才落库。
            </p>
          </div>
        ) : null}
      </section>

      {/* ── 清单（可编辑）── */}
      <section className="soft-card overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-2.5">
          <h3 className="text-sm font-medium text-slate-800">学习介质清单</h3>
          {canPrep && dirty ? (
            <form action={saveAction} className="flex items-center gap-2">
              <input type="hidden" name="topicId" value={topicId} />
              <input type="hidden" name="items" value={JSON.stringify(draft)} />
              <span className="text-[11px] text-amber-700">清单有改动，还没存</span>
              <button type="submit" disabled={savePending} className="soft-btn soft-btn-primary min-h-8 px-3 text-xs">
                {savePending ? '存中…' : '存下这份清单'}
              </button>
            </form>
          ) : null}
        </header>

        {!draft.length ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            这次课还没配学习介质。点「让智能体配一份」，或者在下面自己加一份。
          </p>
        ) : null}

        <div className="divide-y divide-slate-100">
          {draft.map((item, index) => {
            const slot = live.find((row) => row.mediumKey === item.mediumKey)
            const candidate = candidateOf.get(item.mediumKey)
            const Icon = CONTAINER_ICON[candidate?.container ?? 'html'] ?? FileText
            const status = STATUS_LABEL[slot?.status ?? 'empty'] ?? STATUS_LABEL.empty
            const expanded = openKey === item.mediumKey
            return (
              <div key={item.mediumKey} className="px-5 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <Icon aria-hidden="true" size={13} className="shrink-0 text-slate-400" />
                      <span className="font-medium text-slate-900">{candidate?.name ?? item.mediumKey}</span>
                      {candidate ? (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                          {CONTAINER_LABEL[candidate.container]}
                        </span>
                      ) : null}
                      {slot ? (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] ${status.tone}`}>{status.text}</span>
                      ) : (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
                          新加的，还没存
                        </span>
                      )}
                    </p>
                    {candidate?.teachingFocus ? (
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{candidate.teachingFocus}</p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {slot?.instanceId ? (
                      <>
                        {slot.container === 'html' ? (
                          <button
                            type="button"
                            onClick={() => setOpenKey(expanded ? null : item.mediumKey)}
                            className="soft-btn soft-btn-secondary min-h-8 px-2.5 text-[11px]"
                          >
                            {expanded ? (
                              <ChevronDown aria-hidden="true" size={12} />
                            ) : (
                              <ChevronRight aria-hidden="true" size={12} />
                            )}
                            预览
                          </button>
                        ) : null}
                        <a
                          href={`/media/${slot.instanceId}`}
                          target="_blank"
                          rel="noreferrer"
                          className="soft-btn soft-btn-secondary min-h-8 px-2.5 text-[11px]"
                        >
                          <ExternalLink aria-hidden="true" size={12} />
                          新窗
                        </a>
                      </>
                    ) : null}

                    {canPrep && !dirty ? (
                      <form action={prepAction}>
                        <input type="hidden" name="topicId" value={topicId} />
                        <input type="hidden" name="mediumKey" value={item.mediumKey} />
                        <button
                          type="submit"
                          disabled={slot?.status === 'generating' || slot?.status === 'pending'}
                          className="soft-btn soft-btn-secondary min-h-8 px-2.5 text-[11px]"
                        >
                          <RefreshCw aria-hidden="true" size={12} />
                          {slot?.status === 'generated' ? '重做' : '生成'}
                        </button>
                      </form>
                    ) : null}

                    {canPrep && slot?.instanceId && !dirty ? (
                      <form action={rmAction}>
                        <input type="hidden" name="topicId" value={topicId} />
                        <input type="hidden" name="mediumKey" value={item.mediumKey} />
                        <button className="soft-btn min-h-8 px-2 text-[11px] text-slate-500 hover:text-red-600" type="submit">
                          <Trash2 aria-hidden="true" size={12} />
                          撤掉
                        </button>
                      </form>
                    ) : null}

                    {canPrep ? (
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => prev.filter((_, i) => i !== index))}
                        className="soft-btn min-h-8 px-2 text-[11px] text-slate-500 hover:text-red-600"
                      >
                        从清单里去掉
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* 服务于哪几条教学目标：这一栏不能省。没有它，生成器拿到的只是
                    「生成一份概念图」，备出来的材料与这次课无关。 */}
                <div className="mt-2.5 grid gap-2">
                  <p className="text-[11px] font-medium text-slate-500">服务于哪几条教学目标（至少一条）</p>
                  <div className="flex flex-wrap gap-1.5">
                    {objectives.map((objective) => {
                      const checked = item.objectiveKeys.includes(objective.key)
                      return (
                        <button
                          key={objective.key}
                          type="button"
                          disabled={!canPrep}
                          onClick={() => {
                            const next = checked
                              ? item.objectiveKeys.filter((key) => key !== objective.key)
                              : [...item.objectiveKeys, objective.key]
                            update(index, { objectiveKeys: next })
                          }}
                          className={`rounded-full px-2.5 py-1 text-left text-[11px] transition ${
                            checked
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {objective.statement}
                        </button>
                      )
                    })}
                  </div>
                  {!item.objectiveKeys.length ? (
                    <p className="text-[11px] text-amber-700">
                      说不清服务哪条目标的材料存不进清单：它与这次课无关，备出来只是多一份要读的东西。
                    </p>
                  ) : null}
                </div>

                {canPrep ? (
                  <label className="mt-2.5 grid gap-1 text-[11px]">
                    <span className="text-slate-500">这份材料要让学生能自己做出哪个判断（可空）</span>
                    <input
                      className="soft-input min-h-9 px-3 text-xs"
                      value={item.focus ?? ''}
                      onChange={(event) => update(index, { focus: event.target.value || null })}
                      placeholder="例：读完能自己说出「降价多卖的那部分有没有吃掉利润」"
                    />
                  </label>
                ) : item.focus ? (
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-500">要让学生做出的判断：{item.focus}</p>
                ) : null}

                {slot?.status === 'failed' ? (
                  <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800">
                    上一次没生成成功：{slot.error ?? '没有记录下原因，通常是模型返回的内容没过门禁'}。
                    可以「重做」一次；同一份连续失败，就该去看这条介质的生成器提示词。
                  </p>
                ) : null}

                {expanded && slot?.instanceId && slot.container === 'html' ? (
                  <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-slate-100">
                    <iframe
                      title={slot.mediumName}
                      src={`/embed/media/${slot.instanceId}`}
                      className="h-[68vh] w-full bg-white"
                      sandbox="allow-scripts"
                    />
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>

        {canPrep && available.length ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3">
            <select
              className="soft-input min-h-9 px-3 text-xs"
              value={adding}
              onChange={(event) => setAdding(event.target.value)}
            >
              <option value="">再加一份…</option>
              {available.map((candidate) => (
                <option key={candidate.mediumKey} value={candidate.mediumKey}>
                  {candidate.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!adding}
              onClick={() => {
                // 默认勾第一条目标：一份说不清服务哪条目标的材料存不进去，
                // 让教师自己从零勾起只会让他以为按钮坏了。
                setDraft((prev) => [
                  ...prev,
                  { mediumKey: adding, objectiveKeys: objectives[0] ? [objectives[0].key] : [], focus: null, intent: null },
                ])
                setAdding('')
              }}
              className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
            >
              <Plus aria-hidden="true" size={13} />
              加进清单
            </button>
            <span className="text-[11px] text-slate-400">平台有 {candidates.length} 种介质可以用。</span>
          </div>
        ) : null}
      </section>

      {/* ── 全部生成 ── */}
      {canPrep && live.length && !dirty ? (
        <form action={prepAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="topicId" value={topicId} />
          <button
            type="submit"
            disabled={prepPending || busy}
            className="soft-btn soft-btn-primary min-h-9 px-3 text-xs"
          >
            {prepPending || busy ? (
              <Loader2 aria-hidden="true" size={13} className="animate-spin" />
            ) : (
              <Wand2 aria-hidden="true" size={13} />
            )}
            {generated === live.length && live.length > 0 ? '全部重做一遍' : '把清单里的都备上'}
          </button>
          <span className="text-[11px] text-slate-400">
            一份 14000 token 的教学页要跑两三分钟，登记完就返回，这一页会自动更新进度。
          </span>
        </form>
      ) : null}
    </div>
  )
}
