'use client'

// ---------------------------------------------------------------------------
// 课次编排面板（客户端）
//
// 一次课一行：序号、标题、模式、备课进度、以及「去备课」。
// 为什么把备课入口放在课次行上，而不是另起一个备课页的列表：
//
//   教师排完课次，下一件事必然是「把这次课的材料备出来」。
//   两者分在两个页面，就得先记住第几次课、再回去找它。行上的按钮直接带走这个上下文。
//
// 编辑采用「行内展开」而不是跳转到编辑页：改一个标题、换一个模式，
// 是一秒钟的动作；跳页会把上下文（其余七次课排成什么样）丢掉。
//
// 表单分派沿用班级页那套（intent + useActionState）：一个面板上十几个表单，
// 每个各配一份状态既啰嗦，又会让「哪条提示属于哪一行」变得说不清。
// ---------------------------------------------------------------------------

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { BookOpen, ChevronDown, Loader2, Plus, Sparkles, Trash2, TriangleAlert, Wand2 } from 'lucide-react'
import {
  createLessonAction,
  removeLessonAction,
  updateLessonAction,
  type CourseState,
} from '../actions'

export interface LessonRowView {
  id: string
  seq: number | null
  title: string
  summary: string | null
  modeKey: string | null
  modeName: string | null
  status: 'draft' | 'ready'
  /** 可提前备的份数 / 已备好 / 课堂上现场生成 */
  total: number
  generated: number
  /** 学习介质清单的份数 / 已备好 */
  studyTotal: number
  studyGenerated: number
  runtimeOnly: number
  running: boolean
  /** 课次内容三列：生成器读的就是它们 */
  coreContent: string | null
  theoryRefs: string[]
  caseRefs: string[]
}

export interface ModeOption {
  key: string
  name: string
  hasWorld: boolean
  /** 这个模式声明了几个阶段、几份介质；0 表示装配器里还没挂介质 */
  stageCount: number
  mediumCount: number
}

const initial: CourseState = {}

export function LessonsPanel({
  courseId,
  lessons,
  modes,
}: {
  courseId: string
  lessons: LessonRowView[]
  modes: ModeOption[]
}) {
  const [state, action, pending] = useActionState(
    async (prev: CourseState, formData: FormData): Promise<CourseState> => {
      switch (String(formData.get('intent') ?? '')) {
        case 'add':
          return createLessonAction(prev, formData)
        case 'edit':
        case 'status':
          return updateLessonAction(prev, formData)
        case 'remove':
          return removeLessonAction(prev, formData)
        default:
          return { error: '未知操作' }
      }
    },
    initial,
  )
  const [openId, setOpenId] = useState<string | null>(null)

  return (
    <div className="grid gap-5">
      {state.error ? (
        <p className="soft-danger rounded-xl px-4 py-3 text-sm" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{state.ok}</p> : null}

      {/* 新增课次 */}
      <form action={action} className="soft-card grid gap-4 p-5 sm:grid-cols-[0.4fr_1.4fr_1.2fr_auto] sm:items-end">
        <input type="hidden" name="intent" value="add" />
        <input type="hidden" name="courseId" value={courseId} />
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-gray-700">第几次</span>
          <input
            className="soft-input min-h-11 px-3"
            name="seq"
            type="number"
            min={1}
            max={99}
            placeholder={String(lessons.length + 1)}
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-gray-700">这次课讲什么</span>
          <input
            className="soft-input min-h-11 px-3"
            name="title"
            required
            maxLength={255}
            placeholder="价格与销量：第一次见到边际成本"
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-gray-700">用哪个模式</span>
          <select className="soft-input min-h-11 px-3" name="modeKey" required defaultValue="">
            <option value="" disabled>
              {modes.length ? '选一个教学模式' : '还没有可用模式'}
            </option>
            {modes.map((mode) => (
              <option key={mode.key} value={mode.key}>
                {mode.name}（{mode.stageCount} 幕 · {mode.mediumCount} 份介质）
              </option>
            ))}
          </select>
        </label>
        <button className="soft-btn soft-btn-primary min-h-11 px-4" disabled={pending} type="submit">
          <Plus aria-hidden="true" size={16} />
          {pending ? '处理中…' : '加一次课'}
        </button>
      </form>

      {/* 课次清单 */}
      {lessons.length ? (
        <div className="soft-card divide-y divide-slate-100">
          {lessons.map((lesson) => {
            const open = openId === lesson.id
            const ready = lesson.total > 0 && lesson.generated >= lesson.total
            return (
              <section key={lesson.id} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500">
                        {lesson.seq ? `第 ${lesson.seq} 次` : '未编号'}
                      </span>
                      {lesson.title}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-normal ${
                          lesson.status === 'ready'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {lesson.status === 'ready' ? '可上' : '草稿'}
                      </span>
                    </h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {[
                        lesson.modeName ?? '未绑定模式',
                        lesson.total ? `课堂介质 ${lesson.generated}/${lesson.total} 份` : '没有可提前备的介质',
                        lesson.studyTotal ? `学习介质 ${lesson.studyGenerated}/${lesson.studyTotal} 份` : '',
                        lesson.runtimeOnly ? `课堂上现场生成 ${lesson.runtimeOnly} 份` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {lesson.summary ? (
                      <p className="mt-1 line-clamp-2 max-w-2xl text-xs leading-relaxed text-slate-400">
                        {lesson.summary}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Link
                      href={`/prep/${lesson.id}/design`}
                      className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                    >
                      <BookOpen aria-hidden="true" size={13} />
                      教学设计
                    </Link>
                    <Link
                      href={`/prep/${lesson.id}`}
                      className={`min-h-9 px-3 text-xs ${
                        ready ? 'soft-btn soft-btn-secondary' : 'soft-btn soft-btn-primary'
                      }`}
                    >
                      <Sparkles aria-hidden="true" size={13} />
                      {ready ? '材料册' : lesson.total ? '去备课' : '看材料'}
                    </Link>
                    <button
                      type="button"
                      onClick={() => setOpenId(open ? null : lesson.id)}
                      className="soft-btn min-h-9 px-3 text-xs"
                    >
                      <Wand2 aria-hidden="true" size={13} />
                      调整
                      <ChevronDown aria-hidden="true" size={13} className={open ? 'rotate-180 transition' : 'transition'} />
                    </button>
                  </div>
                </div>

                {open ? (
                  <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4">
                    <form
                      action={action}
                      className="grid gap-3 sm:grid-cols-[0.4fr_1.4fr_1.2fr_auto] sm:items-end"
                    >
                      <input type="hidden" name="intent" value="edit" />
                      <input type="hidden" name="courseId" value={courseId} />
                      <input type="hidden" name="lessonId" value={lesson.id} />
                      <label className="grid gap-1.5 text-xs">
                        <span className="font-medium text-gray-700">第几次</span>
                        <input
                          className="soft-input min-h-10 px-3"
                          name="seq"
                          type="number"
                          min={1}
                          max={99}
                          defaultValue={lesson.seq ?? undefined}
                        />
                      </label>
                      <label className="grid gap-1.5 text-xs">
                        <span className="font-medium text-gray-700">标题</span>
                        <input
                          className="soft-input min-h-10 px-3"
                          name="title"
                          required
                          maxLength={255}
                          defaultValue={lesson.title}
                        />
                      </label>
                      <label className="grid gap-1.5 text-xs">
                        <span className="font-medium text-gray-700">模式</span>
                        <select
                          className="soft-input min-h-10 px-3"
                          name="modeKey"
                          required
                          defaultValue={lesson.modeKey ?? ''}
                        >
                          <option value="" disabled>
                            选一个教学模式
                          </option>
                          {modes.map((mode) => (
                            <option key={mode.key} value={mode.key}>
                              {mode.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button className="soft-btn soft-btn-secondary min-h-10 px-3 text-xs" disabled={pending} type="submit">
                        保存
                      </button>
                      <label className="grid gap-1.5 text-xs sm:col-span-4">
                        <span className="font-medium text-gray-700">这次课要解决什么（会给备课智能体读）</span>
                        <textarea
                          className="soft-input min-h-20 px-3 py-2 text-xs leading-relaxed"
                          name="summary"
                          maxLength={1000}
                          defaultValue={lesson.summary ?? ''}
                          placeholder="学生第一次面对边际成本，要让他自己算出「降价不一定多赚」。"
                        />
                      </label>
                      {/* 下面三列是生成器真正读到的内容。它们不是「更多字段」，
                          而是「同一模式上两次课差别在哪」的唯一来源：不填，第 3 次课
                          和第 7 次课备出来的是同一份材料。 */}
                      <label className="grid gap-1.5 text-xs sm:col-span-4">
                        <span className="font-medium text-gray-700">这次课的核心内容（生成器照着它写材料）</span>
                        <textarea
                          className="soft-input min-h-28 px-3 py-2 text-xs leading-relaxed"
                          name="coreContent"
                          maxLength={8000}
                          defaultValue={lesson.coreContent ?? ''}
                          placeholder="一、需求上限存在…&#10;二、投放与价格不是独立的…"
                        />
                      </label>
                      <label className="grid gap-1.5 text-xs sm:col-span-2">
                        <span className="font-medium text-gray-700">这次课只用的理论（逗号分隔，按名称查库）</span>
                        <input
                          className="soft-input min-h-10 px-3"
                          name="theoryRefs"
                          maxLength={1000}
                          defaultValue={lesson.theoryRefs.join('、')}
                          placeholder="价格歧视理论、心理定价"
                        />
                      </label>
                      <label className="grid gap-1.5 text-xs sm:col-span-2">
                        <span className="font-medium text-gray-700">这次课参照的案例（逗号分隔，按名称查库）</span>
                        <input
                          className="soft-input min-h-10 px-3"
                          name="caseRefs"
                          maxLength={1000}
                          defaultValue={lesson.caseRefs.join('、')}
                          placeholder="蜜雪冰城：极致供应链下的低价护城河"
                        />
                      </label>
                    </form>

                    <div className="flex flex-wrap items-center gap-2">
                      <form action={action}>
                        <input type="hidden" name="intent" value="status" />
                        <input type="hidden" name="courseId" value={courseId} />
                        <input type="hidden" name="lessonId" value={lesson.id} />
                        <input type="hidden" name="status" value={lesson.status === 'ready' ? 'draft' : 'ready'} />
                        <button className="soft-btn soft-btn-ghost min-h-9 px-3 text-xs" type="submit" disabled={pending}>
                          {lesson.status === 'ready' ? '退回草稿（学生看不到）' : '设为可上'}
                        </button>
                      </form>
                      <form action={action}>
                        <input type="hidden" name="intent" value="remove" />
                        <input type="hidden" name="courseId" value={courseId} />
                        <input type="hidden" name="lessonId" value={lesson.id} />
                        <button className="soft-btn min-h-9 px-3 text-xs text-red-700" type="submit" disabled={pending}>
                          <Trash2 aria-hidden="true" size={13} />
                          从课程里移出
                        </button>
                      </form>
                      {pending ? (
                        <span className="flex items-center gap-1 text-[11px] text-slate-400">
                          <Loader2 aria-hidden="true" size={12} className="animate-spin" />
                          处理中
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </section>
            )
          })}
        </div>
      ) : (
        <div className="soft-card p-8 text-center text-sm text-gray-500">
          这门课还没排课次。一门 8 次课的课程，就是在这里一行一行排出来的。
        </div>
      )}

      {!modes.length ? (
        <p className="flex items-start gap-1.5 text-xs text-amber-700">
          <TriangleAlert aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
          本校还没有可用的教学模式。先到「教学模式」里造一门，课次才有东西可绑。
        </p>
      ) : null}
    </div>
  )
}
