'use client'

import { useActionState } from 'react'
import { KeyRound, UserPlus } from 'lucide-react'
import { ROLE_HINTS, ROLE_LABELS, type Role } from '@/core/auth/permissions'
import { memberAction, type MemberState } from './actions'

interface MemberRow {
  membershipId: string
  userId: string
  name: string
  email: string
  role: Role
  status: string
  lastLoginAt: Date | null
  isSelf: boolean
}

const initial: MemberState = {}

const dateText = (value: Date | null) =>
  value ? new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '从未登录'

export function MembersPanel({
  members,
  assignable,
  quota,
}: {
  members: MemberRow[]
  assignable: { value: Role; label: string }[]
  quota: { used: number; max: number }
}) {
  const [state, action, pending] = useActionState(memberAction, initial)

  return (
    <div className="grid gap-6">
      {state.error ? (
        <p className="soft-danger rounded-xl px-4 py-3 text-sm" role="alert">{state.error}</p>
      ) : null}
      {state.ok ? (
        <div className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <p>{state.ok}</p>
          {state.issued ? (
            <p className="mt-1 font-mono text-xs">
              账号 {state.issued.email} · 初始密码 {state.issued.password}
              <span className="ml-2 font-sans text-emerald-700">（只显示这一次，请转告本人并让他首次登录后修改）</span>
            </p>
          ) : null}
        </div>
      ) : null}

      <form action={action} className="soft-card grid gap-4 p-6 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
        <input type="hidden" name="intent" value="invite" />
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-gray-700">邮箱</span>
          <input className="soft-input min-h-11 px-3" name="email" type="email" required placeholder="name@school.edu.cn" />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-gray-700">姓名</span>
          <input className="soft-input min-h-11 px-3" name="name" required placeholder="张老师" />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium text-gray-700">角色</span>
          <select className="soft-input min-h-11 px-3" name="role" defaultValue={assignable[assignable.length - 1]?.value}>
            {assignable.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </select>
        </label>
        <button className="soft-btn soft-btn-primary min-h-11 px-4" disabled={pending} type="submit">
          <UserPlus aria-hidden="true" size={16} />
          {pending ? '处理中…' : '添加成员'}
        </button>
      </form>

      <p className="text-xs leading-relaxed text-gray-400">
        本校成员 {quota.used} / {quota.max > 0 ? quota.max : '不限'} 人。新成员会得到一个一次性初始密码；
        若邮箱已在平台上注册过（跨校兼课），只增加本校成员关系，不改动其密码。
      </p>

      <div className="soft-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-gray-500">
            <tr>
              <th className="px-4 py-3 font-medium">成员</th>
              <th className="px-4 py-3 font-medium">角色</th>
              <th className="px-4 py-3 font-medium">最近登录</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.membershipId} className="border-t border-gray-100 align-middle">
                <td className="px-4 py-3">
                  <p className="font-medium text-gray-800">
                    {member.name}
                    {member.isSelf ? <span className="ml-2 text-xs text-gray-400">（我）</span> : null}
                  </p>
                  <p className="text-xs text-gray-400">{member.email}</p>
                </td>
                <td className="px-4 py-3">
                  {member.isSelf ? (
                    <span className="text-gray-600">{ROLE_LABELS[member.role]}</span>
                  ) : (
                    <form action={action} className="flex items-center gap-1.5">
                      <input type="hidden" name="intent" value="role" />
                      <input type="hidden" name="membershipId" value={member.membershipId} />
                      <select
                        className="soft-input min-h-9 px-2 text-xs"
                        name="role"
                        defaultValue={member.role}
                        title={ROLE_HINTS[member.role]}
                      >
                        {assignable.map((item) => (
                          <option key={item.value} value={item.value}>{item.label}</option>
                        ))}
                      </select>
                      <button className="soft-btn soft-btn-ghost min-h-9 px-2 text-xs" type="submit">改</button>
                    </form>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-gray-500">{dateText(member.lastLoginAt)}</td>
                <td className="px-4 py-3">
                  <span className={member.status === 'active' ? 'soft-badge' : 'rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500'}>
                    {member.status === 'active' ? '正常' : '已停用'}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    <form action={action}>
                      <input type="hidden" name="intent" value="reset" />
                      <input type="hidden" name="membershipId" value={member.membershipId} />
                      <button
                        className="soft-btn soft-btn-ghost min-h-9 px-2 text-xs"
                        type="submit"
                        disabled={member.isSelf}
                        title={member.isSelf ? '不能重置自己的密码' : '生成一次性新密码，并让该成员所有会话失效'}
                      >
                        <KeyRound aria-hidden="true" size={13} />
                        重置密码
                      </button>
                    </form>
                    {!member.isSelf ? (
                      <form action={action}>
                        <input type="hidden" name="intent" value="status" />
                        <input type="hidden" name="membershipId" value={member.membershipId} />
                        <input type="hidden" name="status" value={member.status === 'active' ? 'disabled' : 'active'} />
                        <button className="soft-btn soft-btn-ghost min-h-9 px-2 text-xs" type="submit">
                          {member.status === 'active' ? '停用' : '恢复'}
                        </button>
                      </form>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {!members.length ? (
              <tr>
                <td className="px-4 py-8 text-center text-sm text-gray-400" colSpan={5}>
                  本校还没有其他成员。用上方表单添加第一位教师。
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}
