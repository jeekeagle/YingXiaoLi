'use client'

import { useActionState } from 'react'
import { Plus } from 'lucide-react'
import { createCourseAction, type CourseState } from './actions'

const initial: CourseState = {}

/**
 * 新建课程。
 *
 * 只有两个必填项：课程名与学期。简介可以不填——教师此刻脑子里有的
 * 通常只是「这门课叫什么」，多问一句就会让他先放下这件事去写文档。
 *
 * 建完直接进课程页排课次（服务端 redirect）：建一门空课程不算完成，
 * 排好那 8 次课才算，所以流程不能被一个「保存成功」打断在这里。
 */
export function NewCourseForm() {
  const [state, action, pending] = useActionState(createCourseAction, initial)

  return (
    <form action={action} className="soft-card grid gap-4 p-6 sm:grid-cols-[1.2fr_0.8fr_auto] sm:items-end">
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium text-gray-700">课程名称</span>
        <input
          className="soft-input min-h-11 px-3"
          name="name"
          required
          maxLength={128}
          placeholder="市场营销学"
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium text-gray-700">学期</span>
        <input className="soft-input min-h-11 px-3" name="term" maxLength={32} placeholder="2026-2027-1" />
      </label>
      <button className="soft-btn soft-btn-primary min-h-11 px-4" disabled={pending} type="submit">
        <Plus aria-hidden="true" size={16} />
        {pending ? '创建中…' : '建课程'}
      </button>
      <label className="grid gap-1.5 text-sm sm:col-span-3">
        <span className="font-medium text-gray-700">课程简介（可空）</span>
        <input
          className="soft-input min-h-11 px-3"
          name="description"
          maxLength={1000}
          placeholder="这门课要训练哪些判断，一句话就够"
        />
      </label>
      {state.error ? (
        <p className="soft-danger rounded-xl px-3 py-2 text-sm sm:col-span-3" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  )
}
