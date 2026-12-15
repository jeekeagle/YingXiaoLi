import { desc, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { requirePermission } from '@/core/auth/context'

export const dynamic = 'force-dynamic'

const ACTION_LABELS: Record<string, string> = {
  'auth.login': '登录成功',
  'auth.logout': '退出登录',
  'auth.login_failed': '登录失败',
  'membership.invite': '添加成员',
  'membership.role_change': '修改角色',
  'membership.disable': '停用成员',
  'membership.enable': '恢复成员',
  'membership.password_reset': '重置密码',
  'class.create': '建班',
  'class.code_reset': '重置班级码',
  'class.roster_import': '导入名册',
  'class.roster_remove': '移出名册',
  'class.assign_modes': '布置模式',
  'medium.prep': '备课生成介质',
  'medium.prep_remove': '撤掉备课材料',
  'checkin.open': '发布签到码',
  'checkin.close': '关闭签到码',
  'checkin.claim': '认领访客身份',
  'asset.publish': '发布内置资产',
  'tenant.create': '开通学校',
}

function detailText(detail: unknown): string {
  if (!detail || typeof detail !== 'object') return ''
  return Object.entries(detail as Record<string, unknown>)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
    .join(' · ')
}

export default async function AuditPage() {
  const auth = await requirePermission('audit.read')
  const db = await getDb()

  const rows = await db
    .select()
    .from(schema.adminAuditLogs)
    .where(eq(schema.adminAuditLogs.tenant_id, auth.tenant.id))
    .orderBy(desc(schema.adminAuditLogs.created_at))
    .limit(200)

  return (
    <main className="grid gap-6">
      <header>
        <h1 className="text-2xl">管理操作审计</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
          这里记录「人做了什么」：谁改了谁的角色、谁重置了班级码、谁登录过。
          与调用审计分开——那个记的是模型调用，这个记的是管理动作。最近 200 条。
        </p>
      </header>

      <div className="soft-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-gray-500">
            <tr>
              <th className="px-4 py-3 font-medium">时间</th>
              <th className="px-4 py-3 font-medium">操作者</th>
              <th className="px-4 py-3 font-medium">动作</th>
              <th className="px-4 py-3 font-medium">详情</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-gray-100">
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-gray-500">
                  {new Date(row.created_at).toLocaleString('zh-CN')}
                </td>
                <td className="px-4 py-2.5 text-gray-700">{row.actor_name ?? '系统'}</td>
                <td className="px-4 py-2.5">
                  <span className={row.action.includes('failed') ? 'text-rose-700' : 'text-gray-800'}>
                    {ACTION_LABELS[row.action] ?? row.action}
                  </span>
                </td>
                <td className="px-4 py-2.5 font-mono text-xs leading-relaxed text-gray-500">
                  {detailText(row.detail)}
                </td>
              </tr>
            ))}
            {!rows.length ? (
              <tr>
                <td className="px-4 py-8 text-center text-sm text-gray-400" colSpan={4}>
                  还没有管理操作记录。添加成员、建班、重置班级码都会出现在这里。
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </main>
  )
}
