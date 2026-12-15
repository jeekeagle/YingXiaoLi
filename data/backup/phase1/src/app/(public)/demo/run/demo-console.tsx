'use client'

import { useActionState } from 'react'
import Link from 'next/link'
import { ArrowRight, Check, Circle, Loader2, RotateCcw, TriangleAlert } from 'lucide-react'
import { nextDemoStep, restartDemo, type DemoActionState } from './actions'
import type { DemoScript, DemoStep } from '@/content/demo-scripts'

const initial: DemoActionState = {}

/**
 * 演示台的主控区。
 *
 * 界面上最显眼的东西必须是「下一步」——主持人站在台上，需要一眼找到它。
 * 其余信息（这一步看什么、刚才发生了什么）都排在它下面，不抢焦点。
 */
export function DemoConsole({
  script,
  stepIndex,
  currentStep,
  log,
  sessionHref,
  isLast,
}: {
  script: DemoScript
  stepIndex: number
  currentStep: DemoStep | null
  log: string[]
  sessionHref: string | null
  isLast: boolean
}) {
  const [state, action, pending] = useActionState(nextDemoStep, initial)
  const [resetState, resetAction, resetting] = useActionState(restartDemo, initial)

  const total = script.steps.length
  const doneCount = stepIndex

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
      {/* 左：控制区 */}
      <aside className="space-y-4">
        <section className="soft-card p-5">
          <p className="text-xs font-medium text-indigo-700">演示控制</p>
          <h2 className="mt-1.5 text-lg font-semibold text-slate-900">
            第 {Math.min(stepIndex + 1, total)} / {total} 步
          </h2>

          {/* 进度条：一眼看出还剩多少 */}
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all"
              style={{ width: `${Math.round((doneCount / total) * 100)}%` }}
            />
          </div>

          {currentStep ? (
            <>
              <p className="mt-4 text-sm font-medium text-slate-900">{currentStep.title}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{currentStep.lookAt}</p>
              {currentStep.expectSeconds && currentStep.expectSeconds > 10 ? (
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  这一步要调模型发声，大约等 {currentStep.expectSeconds} 秒。按钮会一直转，不是卡住。
                </p>
              ) : null}
            </>
          ) : (
            <p className="mt-4 text-sm text-emerald-700">整堂课演示完了。</p>
          )}

          {state.error ? (
            <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              <TriangleAlert aria-hidden="true" size={14} className="mt-0.5 shrink-0" />
              <span>{state.error}（进度没动，可以直接再点一次）</span>
            </p>
          ) : null}
          {state.ok && state.summary ? (
            <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{state.summary}</p>
          ) : null}

          <form action={action} className="mt-4">
            <input type="hidden" name="scriptKey" value={script.key} />
            <button
              className="soft-btn soft-btn-primary min-h-12 w-full text-base"
              type="submit"
              disabled={pending || !currentStep}
            >
              {pending ? (
                <>
                  <Loader2 aria-hidden="true" size={18} className="mr-2 animate-spin" />
                  执行中…
                </>
              ) : isLast ? (
                '完成演示'
              ) : (
                <>
                  下一步
                  <ArrowRight aria-hidden="true" size={18} className="ml-2" />
                </>
              )}
            </button>
          </form>

          {sessionHref ? (
            <Link
              className="soft-btn soft-btn-secondary mt-2.5 min-h-10 w-full text-sm"
              href={sessionHref}
              target="_blank"
            >
              在新窗口打开学生视角
            </Link>
          ) : null}

          <form action={resetAction} className="mt-2">
            <input type="hidden" name="scriptKey" value={script.key} />
            <button
              className="soft-btn soft-btn-ghost min-h-9 w-full text-xs"
              type="submit"
              disabled={resetting || stepIndex === 0}
            >
              <RotateCcw aria-hidden="true" size={13} className="mr-1" />
              {resetting ? '重置中…' : '从头再来'}
            </button>
          </form>
          {resetState.ok ? <p className="mt-2 text-xs text-emerald-700">{resetState.summary}</p> : null}
        </section>

        <section className="soft-card p-4">
          <h3 className="text-xs font-medium text-slate-500">换一堂课</h3>
          <ul className="mt-2 space-y-1">
            {script.key === 'tea-launch' ? null : null}
          </ul>
          <nav className="mt-2 flex flex-wrap gap-1.5">
            {[
              { key: 'tea-launch', label: '案例一' },
              { key: 'convenience-brand', label: '案例二' },
              { key: 'price-hike', label: '案例三' },
            ].map((item) => (
              <Link
                key={item.key}
                href={`/demo/run?script=${item.key}`}
                className={
                  item.key === script.key
                    ? 'rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700'
                    : 'rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-200'
                }
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </section>
      </aside>

      {/* 右：剧本全貌 */}
      <section className="soft-card p-5">
        <h2 className="text-sm font-medium text-slate-700">整堂课的剧本</h2>
        <p className="mt-1 text-xs text-slate-500">{script.tension}</p>

        <ol className="mt-4 space-y-2">
          {script.steps.map((step, index) => {
            const done = index < stepIndex
            const current = index === stepIndex
            return (
              <li
                key={index}
                className={
                  current
                    ? 'rounded-xl border border-indigo-200 bg-indigo-50/50 p-3'
                    : done
                      ? 'rounded-xl bg-slate-50 p-3'
                      : 'rounded-xl border border-slate-100 p-3 opacity-60'
                }
              >
                <div className="flex items-start gap-2.5">
                  {done ? (
                    <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <Check aria-hidden="true" size={10} />
                    </span>
                  ) : (
                    <Circle
                      aria-hidden="true"
                      size={16}
                      className={current ? 'mt-0.5 shrink-0 text-indigo-600' : 'mt-0.5 shrink-0 text-slate-300'}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">{step.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{step.lookAt}</p>
                    {step.plan ? (
                      <p className="mt-1.5 font-mono text-[11px] text-slate-500">
                        定价 {step.plan.price} · 投放 {step.plan.campaignSpend} · 服务 {step.plan.serviceQuality}
                        {step.plan.channel ? ` · 渠道 ${step.plan.channel}` : ''}
                        {step.plan.claim ? ` · 主张 ${step.plan.claim}` : ''}
                      </p>
                    ) : null}
                    {step.studentText ? (
                      <p className="mt-1.5 rounded bg-white px-2 py-1 text-[11px] text-slate-600">
                        学生写：「{step.studentText}」
                      </p>
                    ) : null}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>

        {log.length ? (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-medium text-slate-500">已经发生了什么</h3>
            <ul className="mt-2 space-y-1 text-xs text-slate-600">
              {log.map((line, index) => (
                <li key={index} className="font-mono text-[11px]">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  )
}
