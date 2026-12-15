import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import { getDb, schema } from '@/db/client'
import { currentStudent, hasClass } from '@/core/auth/student'
import { loadSettings } from '@/core/settings/service'
import { JoinForm } from './join-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '进入班级' }

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams
  const settings = await loadSettings()
  const identity = await currentStudent()

  let className: string | undefined
  if (code) {
    const db = await getDb()
    const [row] = await db
      .select({ name: schema.classes.name, status: schema.classes.status })
      .from(schema.classes)
      .where(eq(schema.classes.code, code.trim().toUpperCase()))
      .limit(1)
    if (row?.status === 'open') className = row.name
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-12">
      <div className="grid gap-8">
        <header>
          <p className="text-sm font-medium text-indigo-700">{settings.platformName}</p>
          <p className="mt-1 text-sm text-gray-500">学生入口 · 不需要账号</p>
        </header>

        {identity && hasClass(identity) ? (
          <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            你已经以 <strong>{identity.studentName ?? identity.studentNo}</strong>（学号 {identity.studentNo}）的身份进入过班级。
            重新输入班级码可以切换到另一个班。
          </p>
        ) : null}

        {code && !className ? (
          <p className="soft-danger rounded-xl px-4 py-3 text-sm">
            班级码「{code}」不存在或已归档，请向任课教师确认。
          </p>
        ) : null}

        <JoinForm code={className ? code!.trim().toUpperCase() : undefined} className={className} />
      </div>
    </main>
  )
}
