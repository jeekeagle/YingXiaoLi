'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import { Check, Copy, FileStack, Radio, X } from 'lucide-react'
import { claimGuestRow, decideEnrollment, type ClassState } from '../../admin/classes/actions'

interface StudentRow {
  id: string
  studentNo: string
  studentName: string
  status: string
  sessions: number
  completed: number
}

/** 这个班在上的某一次课 */
interface LessonRow {
  id: string
  seq: number | null
  title: string
  modeName: string | null
  status: 'draft' | 'ready'
  /** 这个班在这 次课上的会话数 */
  sessions: number
  completed: number
  /** 有没有正在进行的局 */
  live: boolean
}

const initial: ClassState = {}

export function ClassDetail({
  classId,
  classCode,
  courseId,
  courseName,
  lessons,
  students,
  canManage,
}: {
  classId: string
  classCode: string
  courseId: string | null
  courseName: string | null
  lessons: LessonRow[]
  students: StudentRow[]
  canManage: boolean
}) {
  const [state, action, pending] = useActionState(
    async (prev: ClassState, formData: FormData): Promise<ClassState> => {
      switch (String(formData.get('intent') ?? '')) {
        case 'decide': return decideEnrollment(prev, formData)
        case 'claim': return claimGuestRow(prev, formData)
        default: return { error: '未知操作' }
      }
    },
    initial,
  )
  const [copied, setCopied] = useState(false)

  // 扫码进来的临时身份和正式名册分开放：
  // 混在一张表里，教师看到 60 行 G-xx 会以为名册导错了，
  // 而他们真正需要的动作也不一样——访客要「认领」，学生要「批准/移出」。
  const guests = students.filter((student) => student.status === 'guest')
  const roster = students.filter((student) => student.status !== 'guest')
  const activeStudents = roster.filter((student) => student.status === 'active')

  return (
    <div className="grid gap-6">
      {state.error ? <p className="soft-danger rounded-xl px-4 py-3 text-sm" role="alert">{state.error}</p> : null}
      {state.ok ? <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{state.ok}</p> : null}

      {/* 「布置模式」这一块被删掉了。
          旧模型里班级自己挂一串模式（assignments），于是同一个模式在每个班各挂一次，
          而「这次是第几次课」还是没人知道。现在班级只挂一门课程，
          要上的就是那门课排好的那几次——这一块改成只读地把它们列出来，
          要改排课次去课程页，要发码去上课台。 */}
      <section id="lessons" className="soft-card scroll-mt-24 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <h2 className="text-base">这个班在上的课</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-500">
              {courseId
                ? `全班一起上《${courseName ?? '未命名课程'}》排好的这几次课。平行班共用同一次课的材料，备一次两个班都能上。`
                : '这个班还没挂到课程上。先建一门课程、排好课次，再让班挂上去——否则没有可上的课。'}
            </p>
          </div>
          {courseId ? (
            <Link
              className="soft-btn soft-btn-secondary min-h-9 shrink-0 px-3 text-xs"
              href={`/courses/${courseId}`}
            >
              看这门课
            </Link>
          ) : (
            <Link className="soft-btn soft-btn-primary min-h-9 shrink-0 px-3 text-xs" href="/courses">
              去建课程
            </Link>
          )}
        </div>

        {lessons.length ? (
          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {lessons.map((lesson) => (
              <div key={lesson.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-slate-100 font-mono text-[11px] text-slate-600">
                  {lesson.seq ?? '—'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium text-slate-900">{lesson.title}</span>
                    {lesson.modeName ? (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-800">
                        {lesson.modeName}
                      </span>
                    ) : null}
                    {lesson.live ? (
                      <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800">
                        <Radio aria-hidden="true" size={10} />
                        正在上课
                      </span>
                    ) : null}
                    {lesson.status !== 'ready' ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">草稿</span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    这个班在这一次课上开过 {lesson.sessions} 局
                    {lesson.completed ? ` · 完成 ${lesson.completed}` : ''}
                  </p>
                </div>
                <Link
                  href={`/prep/${lesson.id}`}
                  className="soft-btn soft-btn-secondary min-h-8 shrink-0 px-2.5 text-[11px]"
                >
                  <FileStack aria-hidden="true" size={12} />
                  材料册
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <p className="border-t border-slate-100 px-5 py-6 text-sm text-gray-500">
            {courseId
              ? '这门课还没有排定可以上的课次。到课程页排好第 1 次、第 2 次……学生端才会出现它们。'
              : '挂上课程之后，这里会列出这个班要上的每一次课。'}
          </p>
        )}
      </section>

      {/* 待认领的临时身份：上课台那个「待认领访客 N」的徽标就落到这里。
          不认领的话，这些人的成绩永远算不到任何人头上。 */}
      {guests.length ? (
        <section id="guests" className="soft-card scroll-mt-24 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <h2 className="text-base">扫码进来的临时身份（{guests.length}）</h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-gray-500">
                他们扫签到码进了课堂，系统先发了 G- 开头的临时身份，做的实验都记在这个身份下。
                认领不会丢实验：并入会把整局迁移到那名学生身上，转正就是就地改名改学号。
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {guests.map((guest) => (
              <div key={guest.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm text-slate-900">
                      {guest.studentName}
                      <span className="ml-2 font-mono text-xs text-slate-400">{guest.studentNo}</span>
                    </p>
                    <p className="text-[11px] text-slate-500">{guest.sessions} 局实验挂在这个身份下</p>
                  </div>
                </div>

                {canManage ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {/* 转正：这个人本来就不在名册上（旁听、转专业） */}
                    <form action={action} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="intent" value="claim" />
                      <input type="hidden" name="classId" value={classId} />
                      <input type="hidden" name="guestEnrollmentId" value={guest.id} />
                      <label className="text-xs text-gray-500">
                        学号
                        <input name="studentNo" required className="soft-input mt-1 h-9 w-32 text-xs" placeholder="2026xxxx" />
                      </label>
                      <label className="text-xs text-gray-500">
                        姓名
                        <input name="studentName" required className="soft-input mt-1 h-9 w-24 text-xs" />
                      </label>
                      <button className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs" type="submit" disabled={pending}>
                        转正
                      </button>
                    </form>

                    {/* 并入：这个人在名册上，只是没输学号 → 把整局迁过去 */}
                    <form action={action} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="intent" value="claim" />
                      <input type="hidden" name="classId" value={classId} />
                      <input type="hidden" name="guestEnrollmentId" value={guest.id} />
                      <label className="min-w-0 flex-1 text-xs text-gray-500">
                        并入已有学生
                        <select name="targetEnrollmentId" className="soft-input mt-1 h-9 w-full text-xs" defaultValue="">
                          <option value="">选择名册里的学生…</option>
                          {activeStudents.map((student) => (
                            <option key={student.id} value={student.id}>
                              {student.studentNo} {student.studentName}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button className="soft-btn min-h-9 px-3 text-xs" type="submit" disabled={pending}>
                        并入
                      </button>
                    </form>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="soft-card overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <h2 className="text-base">名册（{activeStudents.length} 人）</h2>
          {roster.some((student) => student.status === 'pending') ? (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-700">
              {roster.filter((student) => student.status === 'pending').length} 条待批准
            </span>
          ) : null}
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-gray-500">
            <tr>
              <th className="px-5 py-2.5 font-medium">学号</th>
              <th className="px-5 py-2.5 font-medium">姓名</th>
              <th className="px-5 py-2.5 font-medium">状态</th>
              <th className="px-5 py-2.5 font-medium">会话</th>
              <th className="px-5 py-2.5 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {roster.map((student) => (
              <tr key={student.id} className="border-t border-gray-100">
                <td className="px-5 py-2.5 font-mono text-xs text-gray-600">{student.studentNo}</td>
                <td className="px-5 py-2.5 text-gray-800">{student.studentName}</td>
                <td className="px-5 py-2.5 text-xs">
                  <span
                    className={
                      student.status === 'active'
                        ? 'soft-badge'
                        : student.status === 'pending'
                          ? 'rounded-full bg-amber-50 px-2 py-0.5 text-amber-700'
                          : 'rounded-full bg-gray-100 px-2 py-0.5 text-gray-500'
                    }
                  >
                    {student.status === 'active' ? '在册' : student.status === 'pending' ? '待批准' : '已移出'}
                  </span>
                </td>
                <td className="px-5 py-2.5 text-xs text-gray-500">
                  {student.sessions} 局{student.completed ? ` · 完成 ${student.completed}` : ''}
                </td>
                <td className="px-5 py-2.5">
                  <div className="flex justify-end gap-1.5">
                    {student.status === 'pending' && canManage ? (
                      <>
                        <form action={action}>
                          <input type="hidden" name="intent" value="decide" />
                          <input type="hidden" name="enrollmentId" value={student.id} />
                          <input type="hidden" name="decision" value="active" />
                          <button className="soft-btn soft-btn-primary min-h-8 px-2 text-xs" type="submit">
                            <Check aria-hidden="true" size={13} />
                            批准
                          </button>
                        </form>
                        <form action={action}>
                          <input type="hidden" name="intent" value="decide" />
                          <input type="hidden" name="enrollmentId" value={student.id} />
                          <input type="hidden" name="decision" value="removed" />
                          <button className="soft-btn soft-btn-ghost min-h-8 px-2 text-xs" type="submit">
                            <X aria-hidden="true" size={13} />
                            拒绝
                          </button>
                        </form>
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {!roster.length ? (
              <tr>
                <td className="px-5 py-8 text-center text-sm text-gray-400" colSpan={5}>
                  名册为空。可以批量导入，也可以等学生自己用班级码申请。
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      <p className="flex items-center gap-2 text-xs text-gray-400">
        <button
          type="button"
          className="soft-btn soft-btn-ghost min-h-8 px-2 text-xs"
          onClick={async () => {
            await navigator.clipboard.writeText(classCode).catch(() => undefined)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          <Copy aria-hidden="true" size={13} />
          {copied ? '已复制' : '复制班级码'}
        </button>
        学生用「班级码 + 学号 + 姓名」进入，不需要账号。
      </p>
    </div>
  )
}
