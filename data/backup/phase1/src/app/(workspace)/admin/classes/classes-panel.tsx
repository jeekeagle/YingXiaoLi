'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { ArrowRight, BookOpen, Copy, RotateCcw, Plus, Users, ChevronDown } from 'lucide-react'
import { createClass, importRoster, removeEnrollment, resetClassCode, type ClassState } from './actions'

interface StudentRow {
  id: string
  studentNo: string
  studentName: string
  status: string
}

interface ClassRow {
  id: string
  name: string
  term: string | null
  courseName: string | null
  code: string
  status: string
  ownerName: string
  students: StudentRow[]
}

export interface CourseOption {
  id: string
  name: string
  term: string | null
  /** 这门课排了几次课——0 次课的课程挂不上班（挂上去也没课可上） */
  lessonCount: number
}

const initial: ClassState = {}

export function ClassesPanel({
  classes,
  courses,
  canManage,
}: {
  classes: ClassRow[]
  courses: CourseOption[]
  canManage: boolean
}) {
  const [state, action, pending] = useActionState(
    async (prev: ClassState, formData: FormData): Promise<ClassState> => {
      switch (String(formData.get('intent') ?? '')) {
        case 'create': return createClass(prev, formData)
        case 'reset': return resetClassCode(prev, formData)
        case 'roster': return importRoster(prev, formData)
        case 'remove': return removeEnrollment(prev, formData)
        default: return { error: '未知操作' }
      }
    },
    initial,
  )
  const [openId, setOpenId] = useState<string | null>(classes[0]?.id ?? null)
  const [copied, setCopied] = useState<string | null>(null)

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(code)
      setTimeout(() => setCopied(null), 1600)
    } catch {
      setCopied(null)
    }
  }

  return (
    <div className="grid gap-6">
      {state.error ? <p className="soft-danger rounded-xl px-4 py-3 text-sm" role="alert">{state.error}</p> : null}
      {state.ok ? <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{state.ok}</p> : null}

      {canManage ? (
        <form action={action} className="soft-card grid gap-4 p-6 sm:grid-cols-[1.1fr_1.2fr_0.8fr_auto] sm:items-end">
          <input type="hidden" name="intent" value="create" />
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-gray-700">班级名称</span>
            <input className="soft-input min-h-11 px-3" name="name" required placeholder="市场营销 2026 级 1 班" />
          </label>
          {/* 课程是必选项：班级上的就是这门课的那几次课，「先有课程才有班级」
              在界面上就是这一栏没有「不选」这个选项。 */}
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-gray-700">上哪门课</span>
            <select className="soft-input min-h-11 px-3" name="courseId" required defaultValue="">
              <option value="" disabled>
                {courses.length ? '选一门课程' : '还没有课程，先去建'}
              </option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name}
                  {course.term ? ` · ${course.term}` : ''}（{course.lessonCount} 次课）
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium text-gray-700">学期</span>
            <input className="soft-input min-h-11 px-3" name="term" placeholder="2026-2027-1" />
          </label>
          <button className="soft-btn soft-btn-primary min-h-11 px-4" disabled={pending} type="submit">
            <Plus aria-hidden="true" size={16} />
            {pending ? '处理中…' : '建班'}
          </button>
        </form>
      ) : null}

      {canManage && !courses.length ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          还没有课程。班级上的是一门课程的那几次课，先去{' '}
          <Link className="underline" href="/courses">
            建一门课程并排好课次
          </Link>
          ，再回来建班。
        </p>
      ) : null}

      <div className="grid gap-4">
        {classes.map((item) => {
          const open = openId === item.id
          const active = item.students.filter((student) => student.status === 'active')
          return (
            <section key={item.id} className="soft-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  {/* 班级名就是进班级页的入口：布置模式、备课、看单个班的进度都在那一页，
                      列表页只放「这个班是什么状态」。 */}
                  <h2 className="text-lg">
                    {/* 箭头常态就露出来：只靠 hover 变色的链接，在没人去指它的时候看起来就是纯文字，
                        而「点班级名能进班级页」这件事恰恰是要被看见的。 */}
                    <Link
                      href={`/teach/classes/${item.id}`}
                      className="group inline-flex items-center gap-1 hover:text-indigo-700 hover:underline"
                    >
                      {item.name}
                      <ArrowRight
                        aria-hidden="true"
                        size={15}
                        className="text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-700"
                      />
                    </Link>
                  </h2>
                  <p className="mt-1 text-xs text-gray-500">
                    {[item.courseName, item.term, `任课：${item.ownerName}`].filter(Boolean).join(' · ')}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gray-400">班级码</span>
                    <code className="rounded-lg bg-indigo-50 px-2.5 py-1 font-mono text-base tracking-widest text-indigo-800">
                      {item.code}
                    </code>
                    <button
                      type="button"
                      className="soft-btn soft-btn-ghost min-h-8 px-2 text-xs"
                      onClick={() => copy(item.code)}
                    >
                      <Copy aria-hidden="true" size={13} />
                      {copied === item.code ? '已复制' : '复制'}
                    </button>
                    <span className="text-xs text-gray-400">名册 {active.length} 人</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                    onClick={() => setOpenId(open ? null : item.id)}
                  >
                    <Users aria-hidden="true" size={13} />
                    名册
                    <ChevronDown aria-hidden="true" size={13} className={open ? 'rotate-180 transition' : 'transition'} />
                  </button>
                  {/* 班级不再逐门「布置模式」：它上哪门课由课程决定。
                      这里指到课程页——教师点这个按钮，要办的是「这节课还没排好」。 */}
                  <Link
                    href="/courses"
                    className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                  >
                    <BookOpen aria-hidden="true" size={13} />
                    课程与课次
                  </Link>
                  <Link
                    href={`/teach/classes/${item.id}`}
                    className="soft-btn soft-btn-primary min-h-9 px-3 text-xs"
                  >
                    进入班级
                    <ArrowRight aria-hidden="true" size={13} />
                  </Link>
                </div>
              </div>

              {open ? (
                <div className="mt-5 grid gap-4 border-t border-gray-100 pt-4">
                  {canManage ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50/70 px-3 py-2">
                      <p className="text-xs text-gray-500">
                        班级码泄露时重置：旧码立即失效，学生要重新输入新码进入。
                      </p>
                      <form action={action}>
                        <input type="hidden" name="intent" value="reset" />
                        <input type="hidden" name="classId" value={item.id} />
                        <button className="soft-btn soft-btn-ghost min-h-8 px-2 text-xs" type="submit">
                          <RotateCcw aria-hidden="true" size={13} />
                          重置班级码
                        </button>
                      </form>
                    </div>
                  ) : null}
                  {canManage ? (
                    <form action={action} className="grid gap-2">
                      <input type="hidden" name="intent" value="roster" />
                      <input type="hidden" name="classId" value={item.id} />
                      <label className="grid gap-1.5 text-sm">
                        <span className="font-medium text-gray-700">批量导入名册</span>
                        <textarea
                          className="soft-input min-h-24 px-3 py-2 font-mono text-xs leading-relaxed"
                          name="roster"
                          placeholder={'每行一条：学号 姓名\n3220101234 陈同学\n3220101235 周同学'}
                        />
                      </label>
                      <div className="flex items-center gap-3">
                        <button className="soft-btn soft-btn-primary min-h-9 px-3 text-xs" type="submit">
                          导入
                        </button>
                        <span className="text-xs text-gray-400">已存在的学号会跳过，不会覆盖姓名</span>
                      </div>
                    </form>
                  ) : null}

                  <div className="overflow-hidden rounded-xl border border-gray-100">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-left text-xs text-gray-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">学号</th>
                          <th className="px-3 py-2 font-medium">姓名</th>
                          <th className="px-3 py-2 font-medium">状态</th>
                          <th className="px-3 py-2 text-right font-medium">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {item.students.map((student) => (
                          <tr key={student.id} className="border-t border-gray-100">
                            <td className="px-3 py-2 font-mono text-xs text-gray-600">{student.studentNo}</td>
                            <td className="px-3 py-2 text-gray-800">{student.studentName}</td>
                            <td className="px-3 py-2 text-xs text-gray-500">
                              {student.status === 'active' ? '在册' : student.status === 'pending' ? '待批准' : '已移出'}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {canManage && student.status === 'active' ? (
                                <form action={action}>
                                  <input type="hidden" name="intent" value="remove" />
                                  <input type="hidden" name="enrollmentId" value={student.id} />
                                  <button className="soft-btn soft-btn-ghost min-h-8 px-2 text-xs" type="submit">
                                    移出
                                  </button>
                                </form>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                        {!item.students.length ? (
                          <tr>
                            <td className="px-3 py-6 text-center text-xs text-gray-400" colSpan={4}>
                              名册为空。学生在 /join 输入班级码时，若学号不在名册，会进入待批准状态。
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </section>
          )
        })}

        {!classes.length ? (
          <div className="soft-card p-8 text-center text-sm text-gray-500">
            本校还没有班级。先建一个班，再把班级码发给学生。
          </div>
        ) : null}
      </div>
    </div>
  )
}
