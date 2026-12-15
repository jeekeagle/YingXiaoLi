'use client'

// ---------------------------------------------------------------------------
// 课程总结：一课结束时的收口
//
// 这一屏有两半，缺一半都不成立：
//
//   上半是「智能体说的」——逐条目标的达成判定、这一课的理论、能带走的方法、
//   还没解决的那个问题。每个判定都必须带着证据，判定依据是刚跑完的四轮记录。
//
//   下半是「学生自己写的」——一句话带走，和一个迁移判断。
//   这一半不能省：目标达成与否是别人告诉他，能带走什么必须由他自己说出来。
//   写下来这件事本身就是一次提取练习，也是这门课唯一一处由学生产出的东西。
// ---------------------------------------------------------------------------

import { useActionState } from 'react'
import { CheckCircle2, CircleDashed, RotateCcw, Sparkles, XCircle } from 'lucide-react'
import type { CourseSummary, SummaryTakeaway } from '@/core/summary/course-summary'
import type { LearningObjective } from '@/core/types'
import { OBJECTIVE_LEVEL_LABEL } from '@/content/learning-objectives'
import { generateSummary, writeTakeaway, type SummaryState } from '../actions'

const initial: SummaryState = {}

const VERDICT_STYLE: Record<string, string> = {
  达成: 'bg-emerald-50 text-emerald-800',
  部分达成: 'bg-amber-50 text-amber-800',
  未达成: 'bg-rose-50 text-rose-700',
  未判定: 'bg-slate-100 text-gray-600',
}

const LEVEL_STYLE: Record<LearningObjective['level'], string> = {
  theory: 'bg-slate-100 text-gray-600',
  method: 'bg-indigo-600 text-white',
  transfer: 'bg-amber-100 text-amber-900',
}

function VerdictIcon({ verdict }: { verdict: string }) {
  if (verdict === '达成') return <CheckCircle2 aria-hidden="true" size={15} className="text-emerald-600" />
  if (verdict === '未达成') return <XCircle aria-hidden="true" size={15} className="text-rose-500" />
  return <CircleDashed aria-hidden="true" size={15} className="text-gray-400" />
}

export function CourseSummaryView({
  sessionId,
  modeName,
  objectives,
  summary,
  takeaways,
}: {
  sessionId: string
  modeName: string
  /** 模式声明的目标：没有生成过总结时用它撑起清单骨架 */
  objectives: LearningObjective[]
  summary: CourseSummary | null
  takeaways: SummaryTakeaway[]
}) {
  const [genState, genAction, generating] = useActionState(generateSummary, initial)
  const [writeState, writeAction, writing] = useActionState(writeTakeaway, initial)

  const content = summary?.content ?? null
  const latest = takeaways.length ? takeaways[takeaways.length - 1] : null

  return (
    <div className="space-y-5">
      <section className="soft-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base">课程总结 · {modeName}</h2>
          <span className="soft-badge bg-slate-100 text-xs text-gray-600">
            {summary
              ? summary.source === 'agent'
                ? `课程总结智能体 v${summary.agentVersion ?? '?'}`
                : '结构化版本（未调用模型）'
              : '尚未生成'}
          </span>
        </div>

        {!content ? (
          <>
            <p className="mt-3 text-sm leading-relaxed text-gray-700">
              这一课要带走的东西在上面那张目标卡里。点下面的按钮，智能体会拿你真实走过的决策轨迹、
              过程中被点亮过的理论、以及你在教练问答里写下的判断，逐条给出达成情况。
            </p>
            <form action={genAction} className="mt-4">
              <input type="hidden" name="sessionId" value={sessionId} />
              <button
                type="submit"
                className="soft-btn soft-btn-primary inline-flex min-h-10 items-center gap-1.5 px-4 text-sm"
                disabled={generating}
              >
                <Sparkles aria-hidden="true" size={14} />
                {generating ? '正在读这一课的全部记录…' : '生成课程总结'}
              </button>
            </form>
          </>
        ) : (
          <>
            <p className="mt-3 text-lg leading-relaxed text-gray-800">{content.summary}</p>

            {/* 目标核对：这一屏的主件。目标清单永远完整，缺判定的按「未判定」摆出来 */}
            <div className="mt-5 border-t border-gray-100 pt-4">
              <p className="text-xs font-medium text-gray-500">这一课的目标，逐条核对</p>
              <ol className="mt-3 space-y-2.5">
                {(content.objectives.length
                  ? content.objectives
                  : objectives.map((objective) => ({
                      objectiveKey: objective.key,
                      statement: objective.statement,
                      level: objective.level,
                      verdict: '未判定' as const,
                      evidence: objective.evidence,
                      stages: [],
                    }))
                ).map((item, index) => (
                  <li key={item.objectiveKey} className="rounded-2xl bg-slate-50/70 px-4 py-3">
                    <div className="flex flex-wrap items-start gap-2">
                      <span className="mt-0.5 font-mono text-[11px] text-gray-400">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] ${LEVEL_STYLE[item.level]}`}>
                        {OBJECTIVE_LEVEL_LABEL[item.level]}
                      </span>
                      <p className="min-w-0 flex-1 text-sm leading-relaxed text-gray-800">{item.statement}</p>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] ${
                          VERDICT_STYLE[item.verdict] ?? 'bg-slate-100 text-gray-600'
                        }`}
                      >
                        <VerdictIcon verdict={item.verdict} />
                        {item.verdict}
                      </span>
                    </div>
                    <p className="mt-1.5 pl-7 text-[11px] leading-relaxed text-gray-500">依据：{item.evidence}</p>
                    {item.stages?.length ? (
                      <p className="mt-0.5 pl-7 text-[11px] text-gray-400">练到它的地方：{item.stages.join(' → ')}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>

            {/* 方法：高阶产出，单独成块，不藏在理论里 */}
            {content.methods.length ? (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <p className="text-xs font-medium text-gray-500">
                  能带走的方法
                  <span className="ml-2 font-normal text-gray-400">不是这一课的结论，是换个市场还能用的动作</span>
                </p>
                <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                  {content.methods.map((method, index) => (
                    <li key={`${method.name}-${index}`} className="rounded-2xl border border-indigo-100 bg-indigo-50/30 px-4 py-3">
                      <p className="text-sm font-medium text-indigo-900">{method.name}</p>
                      <p className="mt-1 text-[13px] leading-relaxed text-gray-700">{method.how}</p>
                      {method.whenToUse ? (
                        <p className="mt-1 text-[11px] text-gray-500">什么时候用：{method.whenToUse}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* 理论：这一课挂过的理论体，本课的一句话版本 */}
            {content.theories.length ? (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <p className="text-xs font-medium text-gray-500">这一课用到的理论</p>
                <ul className="mt-3 space-y-2">
                  {content.theories.map((theory) => (
                    <li key={theory.name} className="rounded-2xl bg-slate-50/70 px-4 py-3">
                      <p className="text-sm font-medium text-gray-800">{theory.name}</p>
                      <p className="mt-1 text-[13px] leading-relaxed text-gray-700">{theory.gist}</p>
                      {theory.moment ? <p className="mt-1 text-[11px] text-gray-500">它在这里起作用：{theory.moment}</p> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* 没解决的和下一步 */}
            {content.unfinished.length || content.nextMove.task ? (
              <div className="mt-5 grid gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2">
                {content.unfinished.length ? (
                  <div>
                    <p className="text-xs font-medium text-gray-500">还没弄明白的</p>
                    <ul className="mt-2 space-y-1.5">
                      {content.unfinished.map((item, index) => (
                        <li key={index} className="text-[13px] leading-relaxed text-gray-700">
                          · {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {content.nextMove.task ? (
                  <div>
                    <p className="text-xs font-medium text-gray-500">离开这节课该做的下一件事</p>
                    <p className="mt-2 text-[13px] leading-relaxed text-gray-800">{content.nextMove.task}</p>
                    {content.nextMove.why ? (
                      <p className="mt-1 text-[11px] leading-relaxed text-gray-500">为什么是它：{content.nextMove.why}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {content.closing ? (
              <p className="mt-5 border-t border-gray-100 pt-4 text-sm font-medium text-indigo-800">{content.closing}</p>
            ) : null}

            {summary?.notes?.length ? (
              <ul className="mt-3 space-y-1 text-[11px] leading-relaxed text-amber-700">
                {summary.notes.map((note, index) => (
                  <li key={index}>· {note}</li>
                ))}
              </ul>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4">
              <form action={genAction}>
                <input type="hidden" name="sessionId" value={sessionId} />
                <input type="hidden" name="regenerate" value="1" />
                <button
                  type="submit"
                  className="soft-btn soft-btn-secondary inline-flex min-h-9 items-center gap-1.5 px-3 text-xs"
                  disabled={generating}
                >
                  <RotateCcw aria-hidden="true" size={13} />
                  {generating ? '正在重写…' : '换一版'}
                </button>
              </form>
              <span className="text-[11px] text-gray-400">
                {summary?.generatedAt ? `${new Date(summary.generatedAt).toLocaleString('zh-CN')} 生成` : ''}
                {genState.error ? ` · ${genState.error}` : ''}
              </span>
              <details className="ml-auto">
                <summary className="cursor-pointer text-[11px] text-gray-400">看事实包（总结的输入，用来核对有没有编）</summary>
                <pre className="mt-2 max-h-72 w-full overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-[11px] leading-relaxed text-gray-600">
                  {summary?.facts ?? ''}
                </pre>
              </details>
            </div>
          </>
        )}
      </section>

      {/* 学生自己写的那一半 */}
      <section className="soft-card p-5">
        <h2 className="text-base">一句话带走</h2>
        <p className="mt-1 text-xs text-gray-500">
          上面是智能体说的。这一句得你自己说——说不出来，说明这一课还没收进你身上。
        </p>

        {latest ? (
          <div className="mt-4 rounded-2xl bg-slate-50 px-4 py-3">
            <p className="text-xs font-medium text-gray-500">你写下的</p>
            <p className="mt-1 text-sm leading-relaxed text-gray-800">{latest.takeaway}</p>
            {latest.transfer ? (
              <>
                <p className="mt-3 text-xs font-medium text-gray-500">迁移判断</p>
                <p className="mt-1 text-sm leading-relaxed text-gray-800">{latest.transfer}</p>
              </>
            ) : null}
          </div>
        ) : null}

        <form action={writeAction} className="mt-4 space-y-3">
          <input type="hidden" name="sessionId" value={sessionId} />
          <label className="block text-xs text-gray-500">
            这一课要带走的一句话（写完可以再改）
            <textarea
              name="takeaway"
              rows={2}
              maxLength={200}
              required
              defaultValue={latest?.takeaway ?? ''}
              placeholder="例：定价不是定在成本上，是定在人群的支付意愿上。"
              className="soft-input mt-1.5 w-full text-sm"
            />
          </label>
          <label className="block text-xs text-gray-500">
            迁移判断：把成本或人群换掉，你的结论还成不成立？为什么
            <textarea
              name="transfer"
              rows={3}
              maxLength={400}
              defaultValue={latest?.transfer ?? ''}
              placeholder="例：成本到 82 元时，低价那一档基本不能做——价格敏感型占四成多，但他们的支付意愿撑不起这个成本。"
              className="soft-input mt-1.5 w-full text-sm"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="soft-btn soft-btn-primary inline-flex min-h-9 items-center gap-1.5 px-4 text-xs"
              disabled={writing}
            >
              {writing ? '正在记下…' : latest ? '改一下' : '写下来'}
            </button>
            <span role={writeState.error ? 'alert' : undefined} className="text-xs text-red-600">
              {writeState.error ?? ''}
            </span>
            {writeState.ok ? <span className="text-xs text-emerald-700">已记下。</span> : null}
          </div>
        </form>
      </section>
    </div>
  )
}
