import Link from 'next/link'
import type { Metadata } from 'next'
import { ShieldAlert } from 'lucide-react'
import { currentAuth } from '@/core/auth/context'
import { LogoutButton } from '@/app/_components/logout-button'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '无法访问' }

const REASONS: Record<string, { title: string; text: string; next?: { href: string; label: string } }> = {
  'no-tenant': {
    title: '账号还没有归属学校',
    text: '这个账号尚未加入任何学校。请联系邀请你的学校管理员确认邀请是否已完成，或使用另一个账号登录。',
  },
  'wrong-workspace': {
    title: '这个工作台不属于你的角色',
    text: '你没有进入该工作台的权限。不同角色看到的是不同的工作台：平台运营方、学校管理员、教师与助教。',
  },
}

export default async function NoAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string; permission?: string }>
}) {
  const { reason, permission } = await searchParams
  const auth = await currentAuth()
  const info = REASONS[reason ?? ''] ?? {
    title: '没有访问权限',
    text: permission
      ? `当前角色缺少「${permission}」这项权限。如果这是课堂需要，请联系所在学校管理员调整角色。`
      : '当前账号没有访问这个页面的权限。',
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-12">
      <div className="soft-card p-7 sm:p-9">
        <div className="soft-icon mb-5 size-12">
          <ShieldAlert aria-hidden="true" size={22} />
        </div>
        <h1 className="text-2xl">{info.title}</h1>
        <p className="mt-3 leading-relaxed text-gray-600">{info.text}</p>

        {auth ? (
          <dl className="mt-5 grid gap-2 rounded-2xl bg-slate-50 p-4 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-gray-500">当前账号</dt>
              <dd className="text-gray-800">{auth.user.name}（{auth.user.email}）</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-gray-500">当前身份</dt>
              <dd className="text-gray-800">
                {auth.role} · {auth.tenant.name}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-gray-500">所属学校数</dt>
              <dd className="text-gray-800">{auth.memberships.length}</dd>
            </div>
          </dl>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link className="soft-btn soft-btn-primary min-h-11 px-4" href="/">
            返回首页
          </Link>
          {auth ? <LogoutButton /> : <Link className="soft-btn soft-btn-ghost min-h-11 px-4" href="/login">去登录</Link>}
        </div>
      </div>
    </main>
  )
}
