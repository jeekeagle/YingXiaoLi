import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { loadDesign, loadDesignInputs } from '@/core/course/design'
import { DesignBoard } from './design-board'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '教学设计' }

/**
 * 教学设计：每个课次一份独立的授课文档。
 *
 * 地址是 /prep/<课次 id>/design，与材料册 /prep/<课次 id> 并列：
 * 材料册回答「这次课用哪些介质」，教学设计回答「这节课怎么上」——
 * 一个由生成器写产物，一个由教师写稿子（可让智能体起草）。
 *
 * 只读角色（助教）能看这一页，不能改；写动作在 actions.ts 里统一要 medium.generate。
 */
export default async function DesignPage({ params }: { params: Promise<{ topicId: string }> }) {
  const { topicId } = await params
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher', 'assistant')

  const loaded = await loadDesign({ tenantId: auth.tenant.id, topicId })
  if (!loaded) notFound()
  const inputs = await loadDesignInputs({ tenantId: auth.tenant.id, topicId })

  const { lesson, design, saved } = loaded
  const canEdit = can(auth.role, 'medium.generate')

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <header className="mb-6">
        <nav className="flex items-center gap-2 text-xs text-gray-400">
          <Link className="inline-flex items-center gap-1 hover:underline" href="/prep">
            <ArrowLeft aria-hidden="true" size={12} />
            备课台
          </Link>
          <span>/</span>
          <Link className="inline-flex items-center gap-1 hover:underline" href={`/prep/${lesson.id}`}>
            <BookOpen aria-hidden="true" size={12} />
            材料册
          </Link>
        </nav>

        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-baseline gap-2 text-2xl">
              {lesson.seq ? (
                <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-sm text-slate-600">
                  第 {lesson.seq} 次
                </span>
              ) : null}
              {lesson.title}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-500">
              <span>{lesson.courseName ?? '未归属课程'}</span>
              {lesson.modeName ? <span>· {lesson.modeName}</span> : null}
              <span>·</span>
              <span>教学设计</span>
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs" href={`/prep/${lesson.id}`}>
              材料册
            </Link>
            <Link
              className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
              href={lesson.courseId ? `/courses/${lesson.courseId}` : '/courses'}
            >
              回到这门课
            </Link>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-gray-500">
          这一页是这次课的教学设计：教学目标、教学过程、需要同学们做的事。
          {canEdit
            ? '可以语音说一段想法、上传教材或讲义，让智能体自动备课；也可以直接填写或改写。保存后随课次留在备课台。'
            : '当前账号只读，不能修改。'}
        </p>
      </header>

      <DesignBoard
        topicId={lesson.id}
        initial={design}
        initialAttachments={inputs.attachments}
        saved={saved}
        canEdit={canEdit}
      />

      {/* 教学介质入口：教学设计回答「怎么上」，材料册回答「用哪些材料」 */}
      <section className="soft-card mt-5 flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-slate-800">这节课的教学介质</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            教学设计写完之后，可以到材料册让编队智能体按阶段生成整套课堂材料：教学简报、教学页、课堂学习单、板书设计、预习导学单、速查卡、问题链课件等。每份介质都能单独重做。
          </p>
        </div>
        <Link className="soft-btn soft-btn-secondary min-h-9 shrink-0 px-3 text-xs" href={`/prep/${lesson.id}`}>
          去材料册生成介质
        </Link>
      </section>
    </main>
  )
}
