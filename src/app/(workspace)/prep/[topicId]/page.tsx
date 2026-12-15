import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ArrowLeft, BookOpen, Target } from 'lucide-react'
import { requireRole } from '@/core/auth/context'
import { can } from '@/core/auth/permissions'
import { loadKit } from '@/core/medium/kit'
import { loadStudyBoard, loadStudyCandidates } from '@/core/medium/study-media'
import { KitBoard } from './kit-board'
import { StudyBoard } from './study-board'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '材料册' }

/**
 * 材料册：一次课要用的全部介质的容器页。
 *
 * 地址是 /prep/<课次 id> 而不是 /workshop?topic=...：材料册必须和一个具体课次绑定，
 * 它上面每一份产物都要能回答「为哪次课、由哪个智能体、哪一版生成的」。
 *
 * 页面的结构分两栏，这两栏的界限是整个系统里最要紧的一条：
 *
 *   课堂介质   由模式的阶段声明，运行时按阶段供给；资料包含本局事实，
 *              第一个带人群的阶段之后那几份只能课堂上现场生成。
 *   学习介质   由这次课的清单声明，按教学目标配；资料只有理论、案例与目标，
 *              不含任何会话事实，全部可以课前备好。
 *
 * 合成一栏的代价已经写进 docs/06-教学模式的组件体系.md：两类的来源、时机、
 * 资料包、判据、分母都不同，混在一栏迟早出现「给一份课后阅读挂了某个阶段的 key」
 * 这种无法解释的行，而界面上看不出它错在哪。
 */
export default async function KitPage({ params }: { params: Promise<{ topicId: string }> }) {
  const { topicId } = await params
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher', 'assistant')

  const kit = await loadKit({ tenantId: auth.tenant.id, topicId })
  if (!kit) notFound()

  const { lesson, items, progress } = kit
  const canPrep = can(auth.role, 'medium.generate')

  // 学习介质那一栏：没有绑模式就没有目标，没有目标就配不出清单——
  // 那时连候选都不用查，直接给空态，省一次查询。
  const study = lesson.modeKey ? await loadStudyBoard({ tenantId: auth.tenant.id, topicId }) : null
  const candidates = lesson.modeKey ? await loadStudyCandidates() : []

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-6">
        <Link className="inline-flex items-center gap-1 text-xs text-gray-400 hover:underline" href="/prep">
          <ArrowLeft aria-hidden="true" size={12} />
          备课台
        </Link>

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
              {lesson.status === 'ready' ? (
                <span className="text-emerald-700">已排定，可以发码上课</span>
              ) : (
                <span className="text-amber-700">草稿：学生看不到，排定后才能发码</span>
              )}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
              href={`/prep/${lesson.id}/design`}
            >
              <BookOpen aria-hidden="true" size={13} />
              教学设计
            </Link>
            <Link
              className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
              href={lesson.courseId ? `/courses/${lesson.courseId}` : '/courses'}
            >
              回到这门课
            </Link>
          </div>
        </div>

        {lesson.objectives.length ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-indigo-50/60 px-4 py-3">
            <Target aria-hidden="true" size={14} className="mt-0.5 shrink-0 text-indigo-700" />
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-indigo-900">
              <span className="font-medium">这次课要达到：</span>
              {lesson.objectives.map((objective) => objective.statement).join('；')}
            </p>
          </div>
        ) : null}
      </header>

      {!lesson.modeKey ? (
        <div className="soft-card p-6 text-sm text-gray-600">
          这次课还没绑定教学模式，所以还没有材料册。先回
          <Link className="mx-1 text-indigo-700 hover:underline" href={lesson.courseId ? `/courses/${lesson.courseId}` : '/courses'}>
            课程页
          </Link>
          给它选一个模式。
        </div>
      ) : (
        <div className="grid gap-10">
          <section>
            <div className="mb-3">
              <h2 className="text-lg">课堂介质</h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">
                学生在课堂上进入某一幕时系统供给的材料。清单来自这个模式的阶段编排；
                标着「课堂上现场生成」的那几份要等学生跑出自己的结果，提前备出来的只会是一份通用稿。
              </p>
            </div>
            {items.length ? (
              <KitBoard
                topicId={lesson.id}
                items={items}
                progress={progress}
                canPrep={canPrep}
                defaultIntent={''}
              />
            ) : (
              <div className="soft-card p-6 text-sm text-gray-600">
                这个模式没有声明任何介质。介质是在「介质与风格」里挂在阶段上的——一个阶段挂了几份，材料册就有几份。
              </div>
            )}
          </section>

          <section>
            <div className="mb-3">
              <h2 className="text-lg">学习介质</h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">
                基于这次课的理论与教学目标生成、学生课前课后自己读的材料。它不依赖课堂上的任何一次决策，
                所以全部可以课前备好；每份都必须说清自己服务于哪条教学目标。
              </p>
            </div>
            {lesson.objectives.length ? (
              <StudyBoard
                topicId={lesson.id}
                items={study?.items ?? []}
                candidates={candidates.map((candidate) => ({
                  mediumKey: candidate.mediumKey,
                  name: candidate.name,
                  description: candidate.description,
                  teachingFocus: candidate.teachingFocus,
                  container: candidate.container,
                }))}
                objectives={lesson.objectives.map((objective) => ({
                  key: objective.key,
                  statement: objective.statement,
                  level: objective.level,
                }))}
                canPrep={canPrep}
              />
            ) : (
              <div className="soft-card p-6 text-sm text-gray-600">
                这个模式没有声明教学目标，而学习介质是按目标配的。先到「教学模式」里给它补上学习目标。
              </div>
            )}
          </section>
        </div>
      )}

      <section className="mt-8 soft-card p-5">
        <h2 className="text-base">这一册是怎么生成的</h2>
        <ol className="mt-2 grid gap-1.5 text-sm leading-relaxed text-gray-600">
          <li>1. 课堂介质：编队智能体读这次课的目标与阶段编排，决定每一份负责讲什么、给生成器写什么要点。</li>
          <li>2. 每一份再交给它自己在「介质与风格」里配的生成器智能体，各写一份单文件 HTML（或 JSON、讲稿）。</li>
          <li>3. 学习介质：推荐智能体按教学目标在平台全部介质里挑，这次课配哪几份、每份服务哪条目标。</li>
          <li>4. 产物都落在介质实例上、挂回这一次课——所以第 3 次课和第 7 次课用同一个模式，材料也是两份。</li>
          <li>5. 标着「课堂上现场生成」的那几份不在这里生成：它们要等学生跑出自己的结果。</li>
        </ol>
      </section>
    </main>
  )
}
