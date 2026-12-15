'use client'

// ---------------------------------------------------------------------------
// 教学设计编辑器（客户端）
//
// 三段文档：教学目标 / 教学过程 / 需要同学们做的事，外加一栏教师思考。
// 教师可以完全手写，也可以点「让智能体起草」拿一份草稿再改；
// 无论哪种，都要点「保存教学设计」才写进 topics.design——草稿不会自动落库。
// ---------------------------------------------------------------------------

import { useActionState, useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ClipboardList,
  FileText,
  Loader2,
  Paperclip,
  PenLine,
  Plus,
  Save,
  Sparkles,
  Target,
  Trash2,
  Upload,
  Workflow,
} from 'lucide-react'
import type {
  DesignAttachment,
  DesignObjective,
  DesignProcessStep,
  DesignStudentTask,
  LessonDesign,
  ObjectiveLevel,
  StudentTaskTiming,
} from '@/core/types'
import {
  draftDesignAction,
  removeAttachmentAction,
  saveDesignAction,
  uploadAttachmentAction,
} from './actions'
import { VoiceIntent } from './voice-intent'

const LEVEL_LABEL: Record<ObjectiveLevel, string> = { theory: '理论', method: '方法', transfer: '迁移' }
const TIMING_LABEL: Record<StudentTaskTiming, string> = { before: '课前', in: '课中', after: '课后' }
const SOURCE_LABEL: Record<string, string> = { mode: '来自模式', teacher: '教师填写', agent: '智能体起草' }
const KIND_LABEL: Record<DesignAttachment['kind'], string> = {
  pdf: 'PDF',
  docx: 'Word',
  txt: '文本',
  image: '图片',
  other: '其他',
}

const uid = () => `d-${Math.random().toString(36).slice(2, 10)}`

export function DesignBoard({
  topicId,
  initial,
  initialAttachments,
  saved,
  canEdit,
}: {
  topicId: string
  initial: LessonDesign
  initialAttachments: DesignAttachment[]
  saved: boolean
  canEdit: boolean
}) {
  const [design, setDesign] = useState<LessonDesign>(initial)
  const [dirty, setDirty] = useState(false)
  const [intent, setIntent] = useState('')
  const [attachments, setAttachments] = useState<DesignAttachment[]>(initialAttachments)
  const [saveState, saveAction, saving] = useActionState(saveDesignAction, {})
  const [draftState, draftAction, drafting] = useActionState(draftDesignAction, {})
  const [uploadState, uploadAction, uploading] = useActionState(uploadAttachmentAction, {})
  const [removeState, removeAction, removing] = useActionState(removeAttachmentAction, {})

  // 服务端收口后的结果回填编辑器：保存成功用库里那份，起草用草稿那份
  useEffect(() => {
    if (saveState.design && saveState.token) {
      setDesign(saveState.design)
      setDirty(false)
    }
  }, [saveState])

  useEffect(() => {
    if (draftState.design && draftState.token) {
      setDesign(draftState.design)
      setDirty(true)
    }
  }, [draftState])

  useEffect(() => {
    if (uploadState.attachments && uploadState.token) setAttachments(uploadState.attachments)
  }, [uploadState])

  useEffect(() => {
    if (removeState.attachments && removeState.token) setAttachments(removeState.attachments)
  }, [removeState])

  const updateObjectives = (fn: (list: DesignObjective[]) => DesignObjective[]) => {
    setDesign((prev) => ({ ...prev, objectives: fn(prev.objectives) }))
    setDirty(true)
  }
  const updateProcess = (fn: (list: DesignProcessStep[]) => DesignProcessStep[]) => {
    setDesign((prev) => ({ ...prev, process: fn(prev.process) }))
    setDirty(true)
  }
  const updateTasks = (fn: (list: DesignStudentTask[]) => DesignStudentTask[]) => {
    setDesign((prev) => ({ ...prev, studentTasks: fn(prev.studentTasks) }))
    setDirty(true)
  }
  const setNotes = (notes: string) => {
    setDesign((prev) => ({ ...prev, notes }))
    setDirty(true)
  }

  const addObjective = () =>
    updateObjectives((list) => [...list, { id: uid(), statement: '', level: 'method', evidence: '', source: 'teacher' }])
  const addStep = () =>
    updateProcess((list) => [...list, { id: uid(), title: '', minutes: null, teacherAction: '', studentAction: '', evidence: '' }])
  const addTask = () =>
    updateTasks((list) => [...list, { id: uid(), title: '', detail: '', timing: 'in', deliverable: '' }])

  const moveStep = (index: number, direction: -1 | 1) =>
    updateProcess((list) => {
      const target = index + direction
      if (target < 0 || target >= list.length) return list
      const next = [...list]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })

  const hasContent = design.objectives.length > 0 || design.process.length > 0 || design.studentTasks.length > 0
  const readOnly = !canEdit

  return (
    <div className="grid gap-5">
      {canEdit ? (
        <section className="soft-card grid gap-4 p-4 sm:p-5">
          <div>
            <h2 className="flex items-center gap-2 text-base">
              <Sparkles aria-hidden="true" size={16} className="text-indigo-700" />
              先说说这节课想怎么上
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              说一段话或写几句都行：重点想讲什么、学生上次卡在哪、时间怎么安排。还可以上传上课要用的教材或讲义，智能体会读着这些资料，把教学目标、教学过程、学生任务一起起草出来。
            </p>
          </div>

          <form action={draftAction} className="grid gap-2.5">
            <input type="hidden" name="topicId" value={topicId} />
            <textarea
              name="intent"
              value={intent}
              onChange={(event) => setIntent(event.target.value)}
              rows={4}
              maxLength={2000}
              className="soft-input w-full text-sm"
              placeholder="例如：这是第一次课，学生还没学过边际成本。想先用奶茶店涨价后利润反而下降的例子引入，再让他们在实验里试两轮；第三轮前留 8 分钟复盘。课后作业写 200 字复盘。"
              disabled={drafting}
              aria-label="老师这次课的想法"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <VoiceIntent
                  label="语音输入想法"
                  onText={(text) =>
                    setIntent((prev) => {
                      const body = text.trim()
                      if (!body) return prev
                      return prev && !/\s$/.test(prev) ? `${prev} ${body}` : `${prev}${body}`
                    })
                  }
                />
                {intent ? (
                  <button
                    type="button"
                    className="text-[11px] text-slate-400 hover:text-slate-600"
                    onClick={() => setIntent('')}
                  >
                    清空
                  </button>
                ) : null}
              </div>
              <button type="submit" className="soft-btn soft-btn-primary min-h-9 px-3 text-xs" disabled={drafting}>
                {drafting ? (
                  <Loader2 aria-hidden="true" size={14} className="animate-spin" />
                ) : (
                  <Sparkles aria-hidden="true" size={14} />
                )}
                {drafting ? '正在自动备课…' : hasContent ? '让智能体重写一版' : '让智能体自动备课'}
              </button>
            </div>
          </form>

          {/* 附加资料：上传后提取正文，随每次起草送进设计智能体 */}
          <div className="rounded-xl bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-600">
                <Paperclip aria-hidden="true" size={13} />
                附加资料
                <span className="font-normal text-slate-400">
                  教材 / 上课本 / 讲义（PDF、Word、TXT、Markdown，单份 ≤ 15MB）
                </span>
              </p>
              <form action={uploadAction} className="flex flex-wrap items-center gap-1.5">
                <input type="hidden" name="topicId" value={topicId} />
                <input
                  type="file"
                  name="file"
                  accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json,image/png,image/jpeg,image/webp"
                  className="max-w-56 text-[11px] text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-white file:px-2 file:py-1 file:text-[11px] file:text-slate-700"
                  disabled={uploading}
                  aria-label="选择要上传的附件"
                />
                <button
                  type="submit"
                  className="soft-btn soft-btn-secondary min-h-8 px-2.5 text-[11px]"
                  disabled={uploading}
                >
                  {uploading ? (
                    <Loader2 aria-hidden="true" size={12} className="animate-spin" />
                  ) : (
                    <Upload aria-hidden="true" size={12} />
                  )}
                  {uploading ? '解析中…' : '上传'}
                </button>
              </form>
            </div>

            {uploadState.error ? (
              <p className="mt-2 text-xs text-rose-700" role="alert">
                {uploadState.error}
              </p>
            ) : null}
            {uploadState.ok ? (
              <p className="mt-2 text-xs text-emerald-700" role="status">
                {uploadState.ok}
              </p>
            ) : null}
            {removeState.error ? (
              <p className="mt-2 text-xs text-rose-700" role="alert">
                {removeState.error}
              </p>
            ) : null}
            {removeState.ok ? (
              <p className="mt-2 text-xs text-emerald-700" role="status">
                {removeState.ok}
              </p>
            ) : null}

            {attachments.length ? (
              <ul className="mt-2 grid gap-1.5">
                {attachments.map((file) => (
                  <li
                    key={file.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-slate-100"
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <FileText aria-hidden="true" size={12} className="shrink-0 text-slate-400" />
                      <span className="max-w-64 truncate font-medium text-slate-700">{file.name}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                        {KIND_LABEL[file.kind]}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {file.chars ? `约 ${file.chars.toLocaleString('zh-CN')} 字` : '未提取到文字'}
                      </span>
                      {file.note ? <span className="text-[11px] text-amber-700">{file.note}</span> : null}
                    </span>
                    <form action={removeAction}>
                      <input type="hidden" name="topicId" value={topicId} />
                      <input type="hidden" name="attachmentId" value={file.id} />
                      <button
                        type="submit"
                        disabled={removing}
                        aria-label={`移除附件 ${file.name}`}
                        className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                      >
                        <Trash2 aria-hidden="true" size={13} />
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                还没有上传附件。上传后，智能体会把资料正文当作备课依据，目标与环节会落在你给的教材内容上。
              </p>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-slate-400">
            智能体读你的想法、上传的附件、这次课的模式目标与阶段编排，写一份草稿填进下方编辑器——不会直接保存，你检查、改过再点保存。
          </p>
          {draftState.error ? (
            <p className="text-xs text-rose-700" role="alert">
              {draftState.error}
            </p>
          ) : null}
          {draftState.notice ? (
            <div className="rounded-xl bg-indigo-50/60 px-3 py-2 text-xs leading-relaxed text-indigo-900">
              <span className="font-medium">{draftState.source === 'rule' ? '规则草稿' : '智能体草稿'}：</span>
              {draftState.notice}
              {draftState.materialNote ? (
                <span className="mt-1 block text-indigo-700/80">{draftState.materialNote}</span>
              ) : null}
              {draftState.notes?.length ? (
                <span className="mt-1 block text-amber-800">{draftState.notes.join(' ')}</span>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <form action={saveAction} className="flex flex-wrap items-center justify-between gap-3">
        <input type="hidden" name="topicId" value={topicId} />
        <input type="hidden" name="design" value={JSON.stringify(design)} />
        <div className="text-xs leading-relaxed">
          {saveState.ok ? (
            <span className="text-emerald-700">{saveState.ok}</span>
          ) : saveState.error ? (
            <span className="text-rose-700">{saveState.error}</span>
          ) : !saved ? (
            <span className="text-amber-700">这份教学设计还没保存过——写好或起草后记得点保存。</span>
          ) : dirty ? (
            <span className="text-amber-700">有未保存的修改。</span>
          ) : (
            <span className="text-slate-500">已保存。</span>
          )}
        </div>
        {canEdit ? (
          <button type="submit" className="soft-btn soft-btn-primary min-h-9 px-3 text-xs" disabled={saving}>
            {saving ? <Loader2 aria-hidden="true" size={14} className="animate-spin" /> : <Save aria-hidden="true" size={14} />}
            {saving ? '正在保存…' : '保存教学设计'}
          </button>
        ) : null}
      </form>

      {/* 一、教学目标 */}
      <section className="soft-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base">
              <Target aria-hidden="true" size={16} className="text-indigo-700" />
              教学目标
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              这节课要达到什么：动词开头、可被检查。来自模式的目标可改写，也可补充这次课自己的目标。
            </p>
          </div>
          {canEdit ? (
            <button type="button" className="soft-btn min-h-8 shrink-0 px-2.5 text-xs" onClick={addObjective}>
              <Plus aria-hidden="true" size={13} />
              加一条
            </button>
          ) : null}
        </div>

        {design.objectives.length ? (
          <ol className="mt-4 grid gap-3">
            {design.objectives.map((objective, index) => (
              <li key={objective.id} className="rounded-xl border border-slate-100 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    目标 {index + 1} · {SOURCE_LABEL[objective.source] ?? objective.source}
                  </span>
                  {canEdit ? (
                    <button
                      type="button"
                      aria-label="删除这条目标"
                      className="text-slate-400 hover:text-rose-600"
                      onClick={() => updateObjectives((list) => list.filter((item) => item.id !== objective.id))}
                    >
                      <Trash2 aria-hidden="true" size={14} />
                    </button>
                  ) : null}
                </div>
                <textarea
                  className="soft-input mt-2 min-h-16 w-full text-sm"
                  value={objective.statement}
                  disabled={readOnly}
                  placeholder="动词开头：学完这一课，学生能……"
                  onChange={(event) =>
                    updateObjectives((list) =>
                      list.map((item) => (item.id === objective.id ? { ...item, statement: event.target.value } : item)),
                    )
                  }
                />
                <div className="mt-2 grid gap-2 sm:grid-cols-[150px_1fr]">
                  <select
                    className="soft-input min-h-9 text-xs"
                    value={objective.level ?? ''}
                    disabled={readOnly}
                    aria-label="目标层级"
                    onChange={(event) =>
                      updateObjectives((list) =>
                        list.map((item) =>
                          item.id === objective.id
                            ? { ...item, level: (event.target.value || null) as ObjectiveLevel | null }
                            : item,
                        ),
                      )
                    }
                  >
                    <option value="">未分层级</option>
                    {(Object.keys(LEVEL_LABEL) as ObjectiveLevel[]).map((level) => (
                      <option key={level} value={level}>
                        {LEVEL_LABEL[level]}（{level}）
                      </option>
                    ))}
                  </select>
                  <input
                    className="soft-input min-h-9 text-xs"
                    value={objective.evidence ?? ''}
                    disabled={readOnly}
                    placeholder="判定依据：拿什么可见事实说明它达成了"
                    onChange={(event) =>
                      updateObjectives((list) =>
                        list.map((item) => (item.id === objective.id ? { ...item, evidence: event.target.value } : item)),
                      )
                    }
                  />
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            还没写教学目标。{canEdit ? '可以加一条，或让上方智能体先起草一份。' : ''}
          </p>
        )}
      </section>

      {/* 二、教学过程 */}
      <section className="soft-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base">
              <Workflow aria-hidden="true" size={16} className="text-indigo-700" />
              教学过程
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              这节课怎么一步步带到目标：每个环节写清教师做什么、学生做什么、留下什么证据。用上下箭头调整环节顺序。
            </p>
          </div>
          {canEdit ? (
            <button type="button" className="soft-btn min-h-8 shrink-0 px-2.5 text-xs" onClick={addStep}>
              <Plus aria-hidden="true" size={13} />
              加一个环节
            </button>
          ) : null}
        </div>

        {design.process.length ? (
          <ol className="mt-4 grid gap-3">
            {design.process.map((step, index) => (
              <li key={step.id} className="rounded-xl border border-slate-100 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">环节 {index + 1}</span>
                  {canEdit ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="上移这个环节"
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        disabled={index === 0}
                        onClick={() => moveStep(index, -1)}
                      >
                        <ArrowUp aria-hidden="true" size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label="下移这个环节"
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        disabled={index === design.process.length - 1}
                        onClick={() => moveStep(index, 1)}
                      >
                        <ArrowDown aria-hidden="true" size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label="删除这个环节"
                        className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        onClick={() => updateProcess((list) => list.filter((item) => item.id !== step.id))}
                      >
                        <Trash2 aria-hidden="true" size={14} />
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_120px]">
                  <input
                    className="soft-input min-h-9 text-sm"
                    value={step.title}
                    disabled={readOnly}
                    placeholder="环节名，如「情境导入」「实验决策」「复盘」"
                    onChange={(event) =>
                      updateProcess((list) =>
                        list.map((item) => (item.id === step.id ? { ...item, title: event.target.value } : item)),
                      )
                    }
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-500">
                    <input
                      type="number"
                      min={1}
                      max={600}
                      className="soft-input min-h-9 w-20 text-xs"
                      value={step.minutes ?? ''}
                      disabled={readOnly}
                      placeholder="分钟"
                      onChange={(event) =>
                        updateProcess((list) =>
                          list.map((item) =>
                            item.id === step.id
                              ? {
                                  ...item,
                                  minutes: event.target.value === '' ? null : Math.max(1, Math.trunc(Number(event.target.value) || 0)),
                                }
                              : item,
                          ),
                        )
                      }
                    />
                    分钟
                  </label>
                </div>

                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="grid gap-1 text-[11px] text-slate-500">
                    教师做什么
                    <textarea
                      className="soft-input min-h-20 w-full text-sm"
                      value={step.teacherAction}
                      disabled={readOnly}
                      placeholder="教师在这一环节做什么、说什么"
                      onChange={(event) =>
                        updateProcess((list) =>
                          list.map((item) =>
                            item.id === step.id ? { ...item, teacherAction: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="grid gap-1 text-[11px] text-slate-500">
                    学生做什么
                    <textarea
                      className="soft-input min-h-20 w-full text-sm"
                      value={step.studentAction}
                      disabled={readOnly}
                      placeholder="学生在这一环节做什么"
                      onChange={(event) =>
                        updateProcess((list) =>
                          list.map((item) =>
                            item.id === step.id ? { ...item, studentAction: event.target.value } : item,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
                <input
                  className="soft-input mt-2 min-h-9 w-full text-xs"
                  value={step.evidence ?? ''}
                  disabled={readOnly}
                  placeholder="这一环节留下的证据（产出 / 回答 / 决策记录），可不填"
                  onChange={(event) =>
                    updateProcess((list) =>
                      list.map((item) => (item.id === step.id ? { ...item, evidence: event.target.value } : item)),
                    )
                  }
                />
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            还没排教学过程。{canEdit ? '可以加一个环节，或让上方智能体按模式阶段先排一版。' : ''}
          </p>
        )}
      </section>

      {/* 三、需要同学们做的事 */}
      <section className="soft-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base">
              <ClipboardList aria-hidden="true" size={16} className="text-indigo-700" />
              需要同学们做的事
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              学生要动手做什么：写清时机（课前 / 课中 / 课后）与交付物，不写「认真听讲」这类无法检查的任务。
            </p>
          </div>
          {canEdit ? (
            <button type="button" className="soft-btn min-h-8 shrink-0 px-2.5 text-xs" onClick={addTask}>
              <Plus aria-hidden="true" size={13} />
              加一条任务
            </button>
          ) : null}
        </div>

        {design.studentTasks.length ? (
          <ol className="mt-4 grid gap-3">
            {design.studentTasks.map((task, index) => (
              <li key={task.id} className="rounded-xl border border-slate-100 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">任务 {index + 1}</span>
                  {canEdit ? (
                    <button
                      type="button"
                      aria-label="删除这条任务"
                      className="text-slate-400 hover:text-rose-600"
                      onClick={() => updateTasks((list) => list.filter((item) => item.id !== task.id))}
                    >
                      <Trash2 aria-hidden="true" size={14} />
                    </button>
                  ) : null}
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_110px]">
                  <input
                    className="soft-input min-h-9 text-sm"
                    value={task.title}
                    disabled={readOnly}
                    placeholder="任务名，如「读完案例并写下自己的决策」"
                    onChange={(event) =>
                      updateTasks((list) =>
                        list.map((item) => (item.id === task.id ? { ...item, title: event.target.value } : item)),
                      )
                    }
                  />
                  <select
                    className="soft-input min-h-9 text-xs"
                    value={task.timing}
                    disabled={readOnly}
                    aria-label="任务时机"
                    onChange={(event) =>
                      updateTasks((list) =>
                        list.map((item) =>
                          item.id === task.id ? { ...item, timing: event.target.value as StudentTaskTiming } : item,
                        ),
                      )
                    }
                  >
                    {(Object.keys(TIMING_LABEL) as StudentTaskTiming[]).map((timing) => (
                      <option key={timing} value={timing}>
                        {TIMING_LABEL[timing]}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  className="soft-input mt-2 min-h-16 w-full text-sm"
                  value={task.detail ?? ''}
                  disabled={readOnly}
                  placeholder="具体做什么：步骤或判断点"
                  onChange={(event) =>
                    updateTasks((list) =>
                      list.map((item) => (item.id === task.id ? { ...item, detail: event.target.value } : item)),
                    )
                  }
                />
                <input
                  className="soft-input mt-2 min-h-9 w-full text-xs"
                  value={task.deliverable ?? ''}
                  disabled={readOnly}
                  placeholder="交付物：交什么、交到哪里"
                  onChange={(event) =>
                    updateTasks((list) =>
                      list.map((item) => (item.id === task.id ? { ...item, deliverable: event.target.value } : item)),
                    )
                  }
                />
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            还没列学生任务。{canEdit ? '可以加一条，或让上方智能体先起草。' : ''}
          </p>
        )}
      </section>

      {/* 四、教师备课思考 */}
      <section className="soft-card p-5">
        <h2 className="flex items-center gap-2 text-base">
          <PenLine aria-hidden="true" size={16} className="text-indigo-700" />
          教师备课思考
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          为什么这么设计、上一次课踩过什么坑。只留在教师端，不发给学生。
        </p>
        <textarea
          className="soft-input mt-3 min-h-28 w-full text-sm"
          value={design.notes ?? ''}
          disabled={readOnly}
          placeholder="写给自己的提醒：这次课最容易走偏的地方、哪里需要留时间……"
          onChange={(event) => setNotes(event.target.value)}
        />
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>
          {design.generatedBy
            ? `最近一次起草：${design.generatedBy.source === 'rule' ? '规则草稿' : `智能体 ${design.generatedBy.agentKey} v${design.generatedBy.version}`}`
            : '这份设计由教师直接填写'}
        </span>
        <span>教学设计随课次保存，可在备课台与材料册随时回到这一页。</span>
      </footer>
    </div>
  )
}
