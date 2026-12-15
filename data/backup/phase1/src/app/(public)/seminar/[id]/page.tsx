import Link from 'next/link'
import { notFound } from 'next/navigation'
import { loadSeminar } from '@/core/seminar/service'
import { loadSettings } from '@/core/settings/service'
import { PinnedAgents } from '@/app/_components/pinned-agents'
import { SeminarChat } from './chat'

export const dynamic = 'force-dynamic'

export default async function SeminarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let bundle
  try {
    bundle = await loadSeminar(id)
  } catch {
    notFound()
  }

  const settings = await loadSettings()

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 lg:px-8">
      <header className="mb-5">
        <Link href="/seminar" className="text-sm text-indigo-700 hover:underline">
          ← 理论对话课
        </Link>
        <h1 className="mt-2 text-2xl">{bundle.mode.name}</h1>
        <p className="mt-2 text-sm text-gray-500">
          学生 {bundle.session.student_name ?? bundle.session.student_id}
          {bundle.theory ? ` · 讨论理论《${bundle.theory.name}》` : ' · 未指定理论'}
          {bundle.session.status === 'completed' ? ' · 已结束' : ''}
        </p>
      </header>

      <SeminarChat
        sessionId={id}
        status={bundle.session.status}
        stages={bundle.stages.map((stage) => ({ key: stage.key, title: stage.title, guidance: stage.guidance ?? '' }))}
        stageIndex={bundle.stageIndex}
        voiceEnabled={settings.voiceEnabled}
        problem={bundle.session.problem ?? ''}
        messages={bundle.messages.map((message) => ({
          id: message.id,
          role: message.role,
          speaker: message.speaker,
          content: message.content,
          kind: message.kind,
          payload: (message.payload ?? null) as Record<string, unknown> | null,
        }))}
      />

      <PinnedAgents versions={bundle.session.agent_versions} sessionId={id} className="mt-5" />
    </main>
  )
}
