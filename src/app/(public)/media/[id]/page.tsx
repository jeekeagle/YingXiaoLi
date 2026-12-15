import Link from 'next/link'
import { notFound } from 'next/navigation'
import { desc, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { AUDIO_MEDIUM_KEYS, flattenScriptLines, type AudioScript } from '@/core/medium/audio'
import { normalizeBriefContent } from '@/core/medium/brief'
import { BriefView } from '@/app/_components/brief-view'
import { ScriptPlayer } from './script-player'
import { SynthesizeButton } from './synthesize-button'
import { ChaptersView, DeckView, GraphView, QuizView } from './json-views'

export const dynamic = 'force-dynamic'

export default async function MediumPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await getDb()
  const [instance] = await db.select().from(schema.mediumInstances).where(eq(schema.mediumInstances.id, id)).limit(1)
  if (!instance) notFound()
  const [definition] = await db.select().from(schema.mediumDefs).where(eq(schema.mediumDefs.key, instance.medium_key)).limit(1)
  const content = (instance.content ?? {}) as Record<string, unknown>
  const html = typeof content.html === 'string' ? content.html : null

  const canVoice = AUDIO_MEDIUM_KEYS.includes(instance.medium_key as (typeof AUDIO_MEDIUM_KEYS)[number])
  // 讲稿是 lines，听书解读是 chapters，两种都摊平成句子；摊平之后页面就不必分形态
  const scriptLines = canVoice ? flattenScriptLines(content) : []
  const isScript = canVoice && scriptLines.length > 0
  const chapters = Array.isArray(content.chapters) ? (content.chapters as { title?: string; sentences?: string[] }[]) : null
  const script = (content.audio ?? null) as AudioScript | null
  const synthesized = Boolean(script?.segments.length)

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 lg:px-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/media" className="text-sm text-indigo-700 hover:underline">
            ← 介质库
          </Link>
          <h1 className="mt-2 text-2xl">{instance.title}</h1>
          <p className="mt-2 text-xs text-gray-500">
            {definition?.name ?? instance.medium_key} · 生成器 {instance.generator_agent_key} v{instance.generator_agent_version} · 风格{' '}
            {instance.style_key ?? '默认'} · {new Date(instance.created_at).toLocaleString('zh-CN')}
          </p>
        </div>
        {definition?.teaching_focus ? (
          <p className="max-w-md rounded-xl bg-indigo-50/70 px-4 py-2 text-xs leading-relaxed text-indigo-900">
            训练什么：{definition.teaching_focus}
          </p>
        ) : null}
      </header>

      {html ? (
        <div className="overflow-hidden rounded-2xl ring-1 ring-gray-100">
          <iframe title={instance.title} srcDoc={html} sandbox="allow-scripts" className="h-[78vh] w-full bg-white" />
        </div>
      ) : isScript ? (
        <div className="space-y-4">
          <div className="soft-card flex flex-wrap items-center gap-3 p-4">
            <SynthesizeButton instanceId={instance.id} hasAudio={synthesized} />
            {synthesized && script ? (
              <span className="text-xs text-gray-400">
                {script.segments.length} 句音频 · 合成于 {new Date(script.synthesizedAt).toLocaleString('zh-CN')}
                {script.degraded ? ' · 含模拟音频' : ''}
              </span>
            ) : null}
          </div>

          {synthesized && script ? (
            <ScriptPlayer
              instanceId={instance.id}
              segments={script.segments.map((segment) => ({ index: segment.index, text: segment.text }))}
            />
          ) : chapters ? (
            <ChaptersView content={content as { title?: string; chapters?: { title?: string; sentences?: string[] }[]; question?: string }} />
          ) : (
            <article className="soft-card p-6">
              <h2 className="text-lg">逐句讲稿</h2>
              <ol className="mt-4 space-y-3">
                {scriptLines.map((line, index) => (
                  <li key={index} className="flex gap-3 text-sm leading-relaxed">
                    <span className="w-6 shrink-0 text-right text-xs text-gray-400">{index + 1}</span>
                    <span className="text-gray-800">{line.text}</span>
                  </li>
                ))}
              </ol>
              {typeof content.question === 'string' ? (
                <p className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-sm text-gray-700">留给学生的问题：{content.question}</p>
              ) : null}
            </article>
          )}

          {synthesized && typeof content.question === 'string' ? (
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-gray-700">留给学生的问题：{content.question}</p>
          ) : null}
        </div>
      ) : normalizeBriefContent(content) ? (
        <BriefView content={content} />
      ) : instance.medium_key === 'quiz' && Array.isArray(content.questions) ? (
        <QuizView content={content as { title?: string; questions: never[] }} />
      ) : instance.medium_key === 'concept_graph' && Array.isArray(content.nodes) ? (
        <GraphView content={content as { title?: string; nodes: never[]; relations: never[] }} />
      ) : Array.isArray(content.cards) ? (
        <DeckView content={content} />
      ) : (
        <article className="soft-card p-6">
          {typeof content.summary === 'string' ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{content.summary}</p> : null}
          {typeof content.task === 'string' ? (
            <>
              <h2 className="mt-5 text-base">学生任务</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{content.task}</p>
            </>
          ) : null}
          <pre className="mt-4 max-h-96 overflow-auto rounded-2xl bg-slate-50 p-4 text-xs leading-relaxed text-gray-700">
            {JSON.stringify(content, null, 2)}
          </pre>
        </article>
      )}
    </main>
  )
}
