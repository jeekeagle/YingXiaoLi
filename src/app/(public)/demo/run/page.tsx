// ---------------------------------------------------------------------------
// 零输入演示台
//
// 一句话：主持人点「下一步」，系统自己把整堂课走完。
//
// 为什么需要它：演示时没人愿意替学生填表。一堂四幕的课要提交四轮方案、读诊断、
// 写判断——真按学生的流程走，主持人要在台上填二十多个字段，演示就变成了填表比赛。
//
// 这里不做任何结算：每一步都调学生端用的同一套服务（createSession / submitRound /
// advanceStage / askCoach），所以演示时看到的数字就是真实结算出来的数字。
// 剧本在 src/content/demo-scripts.ts。
// ---------------------------------------------------------------------------

import Link from 'next/link'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ArrowLeft, Play } from 'lucide-react'
import { DEMO_SCRIPTS, findScript } from '@/content/demo-scripts'
import { loadDemoView } from '@/core/experiment/demo-runner'
import { DemoConsole } from './demo-console'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '零输入演示台' }

export default async function DemoRunPage({
  searchParams,
}: {
  searchParams: Promise<{ script?: string }>
}) {
  const params = await searchParams
  const script = findScript(params.script ?? '') ?? DEMO_SCRIPTS[0]
  if (!script) notFound()

  const view = await loadDemoView(script)
  const sessionHref = view.state.sessionId ? `/experiment/${view.state.sessionId}` : null
  const isLast = view.state.stepIndex >= script.steps.length - 1

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-6">
        <Link href="/demo" className="inline-flex items-center gap-1 text-sm text-indigo-700 hover:underline">
          <ArrowLeft aria-hidden="true" size={14} />
          演示台
        </Link>
        <p className="mt-3 flex items-center gap-1.5 text-sm font-medium text-indigo-700">
          <Play aria-hidden="true" size={14} />
          零输入演示
        </p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">{script.title}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
          你不需要填任何东西，也不需要学生提交任何信息。点「下一步」，系统会按剧本把整堂课走完——
          每一轮都照常结算、照常让数字人发声，所以屏幕上出现的数字都是真的算出来的。
        </p>
      </header>

      <DemoConsole
        script={script}
        stepIndex={view.state.stepIndex}
        currentStep={view.currentStep}
        log={view.state.log}
        sessionHref={sessionHref}
        isLast={isLast}
      />
    </main>
  )
}
