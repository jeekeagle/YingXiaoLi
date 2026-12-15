import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { requirePermission } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { loadAdminSessions } from '@/core/sessions/admin'

export const dynamic = 'force-dynamic'

const KIND_LABEL: Record<string, string> = {
  experiment: '定价实验',
  seminar: '对话课',
  case: '方案评审',
}

const STATUS_LABEL: Record<string, string> = {
  active: '进行中',
  completed: '已完成',
  abandoned: '已放弃',
}

export default async function SessionsPage({
  searchParams,
}: {
  searchParams: Promise<{ student?: string; mode?: string; status?: string }>
}) {
  const { student, mode, status } = await searchParams
  const clean = (value?: string) => (value && value.trim() ? value.trim().slice(0, 128) : undefined)

  // 这一页原先既没有守卫、查询也不收窄：任何登录用户都能看到所有学校的课堂会话。
  // 现在先按权限拦人，再按租户（教师再按自己带的班）收窄。
  const auth = await requirePermission('session.read_all')
  const seesAll = can(auth.role, 'audit.read') || can(auth.role, 'member.manage')

  const { rows, modes } = await loadAdminSessions({
    student: clean(student),
    modeKey: clean(mode),
    status: clean(status),
    scope: { tenantId: auth.tenant.id, ownerId: seesAll ? null : auth.user.id },
  })

  const active = rows.filter((row) => row.status === 'active').length
  const finished = rows.filter((row) => row.status === 'completed').length
  const withReview = rows.filter((row) => row.hasReview).length

  return (
    <main>
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">教学运行</p>
        <h1 className="mt-2 text-2xl">课堂会话</h1>
        <p className="mt-3 max-w-3xl leading-relaxed">
          教师视角的会话清单：谁开了什么、走到第几轮、复盘生成了没有。这里只读——
          学生的决策记录是复盘的证据链，后台不该改。
        </p>
      </header>

      <form className="soft-card flex flex-wrap items-end gap-3 p-4" action="/admin/sessions">
        <label className="text-xs text-gray-500">
          学号 / 昵称
          <input name="student" defaultValue={student ?? ''} className="soft-input mt-1 w-44" placeholder="精确匹配" />
        </label>
        <label className="text-xs text-gray-500">
          教学模式
          <select name="mode" defaultValue={mode ?? ''} className="soft-input mt-1 w-48">
            <option value="">全部</option>
            {modes.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-gray-500">
          状态
          <select name="status" defaultValue={status ?? ''} className="soft-input mt-1 w-32">
            <option value="">全部</option>
            <option value="active">进行中</option>
            <option value="completed">已完成</option>
          </select>
        </label>
        <button className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" type="submit">
          筛选
        </button>
        <Link className="text-xs text-gray-500 hover:underline" href="/admin/sessions">
          清空
        </Link>
        <span className="flex-1" />
        <span className="text-xs text-gray-500">
          共 {rows.length} 条 · 进行中 {active} · 已完成 {finished} · 有复盘 {withReview}
        </span>
      </form>

      {rows.length === 0 ? (
        <p className="mt-5 soft-card p-6 text-gray-600">
          没有符合条件的会话。学生一开局这里就会出现记录；没有记录说明这节课还没人开始。
        </p>
      ) : (
        <section className="mt-5 soft-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="px-4 py-3 font-normal">学生</th>
                  <th className="px-4 py-3 font-normal">模式</th>
                  <th className="px-4 py-3 font-normal">进度</th>
                  <th className="px-4 py-3 font-normal">状态</th>
                  <th className="px-4 py-3 font-normal">消息</th>
                  <th className="px-4 py-3 font-normal">开始时间</th>
                  <th className="px-4 py-3 font-normal">打开</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-gray-100">
                    <td className="px-4 py-2.5">
                      <span className="text-gray-800">{row.studentName ?? row.studentId}</span>
                      {row.studentName ? <code className="ml-1.5 text-[11px] text-gray-400">{row.studentId}</code> : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="text-gray-700">{row.modeName}</span>
                      <span className="ml-1.5 text-[11px] text-gray-400">{KIND_LABEL[row.kind]}</span>
                    </td>
                    <td className="px-4 py-2.5 text-gray-600">
                      {row.kind === 'experiment' ? `第 ${Math.min(row.round + 1, row.totalRounds || row.round + 1)} / ${row.totalRounds} 轮` : row.kind === 'case' ? (row.hasReview ? '已评审' : '待评审') : `第 ${row.round + 1} 阶段`}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`soft-badge ${
                          row.status === 'completed' ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'
                        }`}
                      >
                        {STATUS_LABEL[row.status] ?? row.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-gray-500">{row.messageCount}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-500">
                      {new Date(row.createdAt).toLocaleString('zh-CN', { hour12: false })}
                    </td>
                    <td className="px-4 py-2.5">
                      <Link className="inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline" href={row.href}>
                        查看
                        <ExternalLink aria-hidden="true" size={12} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
        最多显示 200 条。要按学号导出完整原始记录（含每条消息），用 <code>/api/student/&lt;学号&gt;</code>。
      </p>
    </main>
  )
}
