// ---------------------------------------------------------------------------
// 教学简报展示组件（BriefView）
//
// 一页纸简报的阅读版式：眉题 + 标题 + 导语，下面按区块排关键数字、情境背景、
// 关键观察、角色立场、思考问题与学生任务。既用在介质阅读页（/media/<id>），
// 也用在学生课堂的阶段材料卡片里（compact 模式）。
//
// 旧三字段简报（只有 title / summary / task）同样能渲染：空区块自动不显示。
// ---------------------------------------------------------------------------

import type { BriefContent } from '@/core/medium/brief'
import { normalizeBriefContent } from '@/core/medium/brief'

function SectionLabel({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'indigo' }) {
  return (
    <h2
      className={`flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] ${
        tone === 'indigo' ? 'text-indigo-600' : 'text-slate-400'
      }`}
    >
      <span aria-hidden="true" className={`inline-block h-1.5 w-1.5 rounded-full ${tone === 'indigo' ? 'bg-indigo-500' : 'bg-slate-300'}`} />
      {children}
    </h2>
  )
}

export function BriefView({
  content,
  compact = false,
  className = '',
}: {
  content: BriefContent | unknown
  /** 紧凑版：用于课堂阶段卡片等窄容器 */
  compact?: boolean
  className?: string
}) {
  const brief = normalizeBriefContent(content)
  if (!brief) return null

  const pad = compact ? 'px-4 py-4 sm:px-5' : 'px-6 py-6 sm:px-8'
  const titleSize = compact ? 'text-lg sm:text-xl' : 'text-2xl sm:text-3xl'
  const gap = compact ? 'gap-4' : 'gap-6'

  return (
    <article
      aria-label={`教学简报：${brief.title}`}
      className={`overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200/80 shadow-[var(--soft-shadow-sm)] ${className}`}
    >
      <header
        className={`relative border-b border-slate-100 bg-gradient-to-br from-indigo-50/80 via-white to-white ${
          compact ? 'px-4 py-4 sm:px-5' : 'px-6 py-6 sm:px-8 sm:py-7'
        }`}
      >
        {brief.kicker ? (
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-indigo-600">{brief.kicker}</p>
        ) : null}
        <h1 className={`${brief.kicker ? 'mt-2' : ''} font-semibold leading-snug tracking-tight text-slate-900 ${titleSize}`}>
          {brief.title}
        </h1>
        {brief.summary ? (
          <p className={`mt-3 max-w-3xl whitespace-pre-line leading-relaxed text-slate-600 ${compact ? 'text-xs' : 'text-sm sm:text-[15px]'}`}>
            {brief.summary}
          </p>
        ) : null}
      </header>

      <div className={`grid ${gap} ${pad}`}>
        {brief.numbers.length ? (
          <section aria-label="关键数字" className={`grid gap-3 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`}>
            {brief.numbers.map((item, index) => (
              <div key={`${item.label}-${index}`} className="rounded-2xl bg-slate-50/80 px-4 py-3 ring-1 ring-slate-100">
                <p className="text-[11px] text-slate-500">{item.label}</p>
                <p className={`mt-1 font-semibold tracking-tight text-indigo-700 ${compact ? 'text-lg' : 'text-xl sm:text-2xl'}`}>
                  {item.value}
                </p>
                {item.note ? <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{item.note}</p> : null}
              </div>
            ))}
          </section>
        ) : null}

        {brief.context ? (
          <section>
            <SectionLabel>情境背景</SectionLabel>
            <p className={`mt-2 whitespace-pre-line leading-relaxed text-slate-700 ${compact ? 'text-xs' : 'text-sm'}`}>
              {brief.context}
            </p>
          </section>
        ) : null}

        {brief.keyPoints.length ? (
          <section>
            <SectionLabel>关键观察</SectionLabel>
            <ol className={`mt-3 grid gap-3 ${compact ? '' : 'sm:grid-cols-2'}`}>
              {brief.keyPoints.map((point, index) => (
                <li key={`${point.title}-${index}`} className="rounded-2xl border border-slate-100 bg-white p-4">
                  <p className={`flex items-start gap-2 font-medium text-slate-900 ${compact ? 'text-xs' : 'text-sm'}`}>
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-semibold text-white">
                      {index + 1}
                    </span>
                    {point.title}
                  </p>
                  {point.detail ? (
                    <p className={`mt-1.5 leading-relaxed text-slate-600 ${compact ? 'text-[11px]' : 'text-xs'}`}>
                      {point.detail}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {brief.voices.length ? (
          <section>
            <SectionLabel>不同角色的看法</SectionLabel>
            <ul className={`mt-3 grid gap-2 ${compact ? '' : 'sm:grid-cols-2'}`}>
              {brief.voices.map((voice, index) => (
                <li key={`${voice.role}-${index}`} className="rounded-2xl bg-slate-50/70 px-4 py-3">
                  <p className="text-[11px] font-medium text-indigo-700">{voice.role}</p>
                  <p className={`mt-1 leading-relaxed text-slate-700 ${compact ? 'text-[11px]' : 'text-xs'}`}>
                    「{voice.view}」
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {brief.questions.length ? (
          <section>
            <SectionLabel>带着问题读</SectionLabel>
            <ol className="mt-3 grid gap-2">
              {brief.questions.map((question, index) => (
                <li key={index} className={`flex gap-3 leading-relaxed text-slate-800 ${compact ? 'text-xs' : 'text-sm'}`}>
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[10px] font-semibold text-slate-600">
                    Q{index + 1}
                  </span>
                  <span>{question}</span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {brief.task ? (
          <section className="rounded-2xl bg-indigo-50/70 p-4 ring-1 ring-indigo-100 sm:p-5">
            <SectionLabel tone="indigo">你的任务</SectionLabel>
            <p className={`mt-2 whitespace-pre-line leading-relaxed text-indigo-950 ${compact ? 'text-xs' : 'text-sm'}`}>
              {brief.task}
            </p>
            {brief.steps.length ? (
              <ol className="mt-3 grid gap-1.5">
                {brief.steps.map((step, index) => (
                  <li key={index} className={`flex gap-2 leading-relaxed text-indigo-900 ${compact ? 'text-[11px]' : 'text-xs'}`}>
                    <span className="font-mono text-indigo-400">{index + 1}.</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            ) : null}
          </section>
        ) : null}
      </div>
    </article>
  )
}
