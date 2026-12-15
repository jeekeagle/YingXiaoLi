'use client'

// ---------------------------------------------------------------------------
// 阶段面板：把「这堂课有几步」画出来
//
// 过去学生端只有一张表单和一条消息流——教师在装配器里排的四个阶段，
// 学生一个也看不见：开局直接落在带人群的那一幕，情境页从未出现过，
// 归因诊断与复盘这两幕也没有入口。阶段编排因此只是装配器里的一串文字。
//
// 这个组件补的是三件界面上的事：
//   1. 步骤条 —— 现在在第几步、这堂课一共几步、每一步要做什么
//   2. 阶段介质 —— 本阶段供给的材料（简报、图解、练习），点开就能看
//   3. 交接与教练 —— 学生自己点「进入下一阶段」；有教练的阶段可以写判断并得到回应
//
// 它不复制任何业务逻辑：介质由 stage-supply 供给、交接由 advanceStage 判定、
// 教练由 askCoach 回应，这里只负责把结果显示出来。
// ---------------------------------------------------------------------------

import { useActionState } from 'react'
import { ArrowRight, Bot, FileText, Layers } from 'lucide-react'
import { normalizeBriefContent } from '@/core/medium/brief'
import { BriefView } from '@/app/_components/brief-view'
import { advance, consultCoach, type AdvanceState, type CoachState } from '../actions'

export interface StageView {
  key: string
  title: string
  guidance: string
  presentation: string
  transition: string
  media: string[]
}

export interface StageMediumView {
  id: string
  stageKey: string
  mediumKey: string
  mediumName: string
  title: string
  container: string
  /** generating / generated / failed */
  status: string
  error?: string
  html?: string
  json?: unknown
  generatedAt: string
  agentKey?: string
  styleKey?: string
}

export interface CoachTurnView {
  id: string
  agentKey: string
  studentText: string
  verdict: string
  correction: string
  question: string
  createdAt: string
  degraded: boolean
}

const initialAdvance: AdvanceState = {}
const initialCoach: CoachState = {}

export function StagePanel({
  sessionId,
  stages,
  currentIndex,
  media,
  coachAgentKey,
  coachTurns,
  acceptsDecision,
  roundsLeft,
  finished,
}: {
  sessionId: string
  stages: StageView[]
  currentIndex: number
  media: StageMediumView[]
  /** 本阶段的教练智能体 key；没有则不显示问答区 */
  coachAgentKey: string | null
  coachTurns: CoachTurnView[]
  /** 当前阶段是否接收决策（挂了人群才有结算） */
  acceptsDecision: boolean
  /** 距离本阶段轮次用尽还差几轮；0 表示可以交接 */
  roundsLeft: number
  finished: boolean
}) {
  const [advanceState, advanceAction, advancing] = useActionState(advance, initialAdvance)
  const [coachState, coachAction, asking] = useActionState(consultCoach, initialCoach)

  const current = stages[currentIndex]
  const isLast = currentIndex >= stages.length - 1

  return (
    <section className="soft-card mb-6 p-5">
      {/* 步骤条：一眼看清这堂课的形状 */}
      <ol className="flex flex-wrap items-center gap-2" aria-label="本堂课的阶段">
        {stages.map((stage, index) => {
          const done = index < currentIndex
          const active = index === currentIndex
          return (
            <li key={`${stage.key}-${index}`} className="flex items-center gap-2">
              <span
                aria-current={active ? 'step' : undefined}
                className={`rounded-xl px-3 py-1.5 text-xs ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : done
                      ? 'bg-indigo-50 text-indigo-800'
                      : 'bg-slate-100 text-gray-500'
                }`}
              >
                {stage.title}
              </span>
              {index < stages.length - 1 ? <span aria-hidden="true" className="text-xs text-gray-300">→</span> : null}
            </li>
          )
        })}
      </ol>

      {current?.guidance ? (
        <p className="mt-4 text-sm leading-relaxed text-gray-700">{current.guidance}</p>
      ) : null}

      {/* 阶段介质：由 stage-supply 用「本堂课的事实」生成，这里只渲染 */}
      {media.length ? (
        <div className="mt-5 border-t border-gray-100 pt-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Layers aria-hidden="true" size={14} className="text-indigo-600" />
            本阶段供给的材料
            <span className="font-normal text-gray-400">由本堂课的事实生成，不是通用模板</span>
          </p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {media.map((item) => (
              <li key={item.id} className="rounded-2xl border border-gray-100 bg-slate-50/60 p-4">
                <p className="flex items-center gap-1.5 text-sm font-medium text-gray-800">
                  <FileText aria-hidden="true" size={14} className="shrink-0 text-indigo-600" />
                  {item.title}
                </p>
                <p className="mt-1 text-[11px] text-gray-400">
                  {item.mediumName} · 生成器 {item.agentKey ?? '—'}
                  {item.styleKey ? ` · 风格 ${item.styleKey}` : ''}
                </p>
                {item.status === 'generating' ? (
                  <p className="mt-3 text-xs leading-relaxed text-gray-500">
                    正在用这一局的结算事实生成，生成完会自动出现在这里——不用等，先做别的。
                  </p>
                ) : item.status === 'failed' ? (
                  <p className="mt-3 text-xs leading-relaxed text-amber-700">
                    这份材料没能生成：{item.error ?? '未知原因'}。不影响上课，继续往下做。
                  </p>
                ) : (
                  <>
                    <BriefBody item={item} />
                    <a
                      href={`/media/${item.id}`}
                      className="mt-2 inline-block text-xs text-indigo-700 hover:underline"
                    >
                      打开完整材料 →
                    </a>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* 教练问答：只有本阶段挂了教练智能体才出现 */}
      {coachAgentKey ? (
        <div className="mt-5 border-t border-gray-100 pt-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Bot aria-hidden="true" size={14} className="text-indigo-600" />
            教练
            <span className="font-normal text-gray-400">
              写下你的判断，它只指出你读对了没有，不给答案
            </span>
          </p>

          {coachTurns.length ? (
            <ol className="mt-3 space-y-3">
              {coachTurns.map((turn) => (
                <li key={turn.id} className="rounded-2xl bg-slate-50 px-4 py-3 text-sm">
                  <p className="text-xs font-medium text-gray-500">你的判断</p>
                  <p className="mt-1 whitespace-pre-line leading-relaxed text-gray-800">{turn.studentText}</p>
                  <div className="mt-3 border-t border-gray-200/70 pt-2">
                    <p className="text-xs font-medium text-indigo-700">
                      教练 · {turn.verdict}
                      {turn.degraded ? <span className="ml-2 text-[11px] text-amber-700">（教练未按契约返回，兜底回应）</span> : null}
                    </p>
                    {turn.correction ? (
                      <p className="mt-1 leading-relaxed text-gray-700">{turn.correction}</p>
                    ) : null}
                    <p className="mt-2 text-gray-800">追问：{turn.question}</p>
                  </div>
                </li>
              ))}
            </ol>
          ) : null}

          <form action={coachAction} className="mt-3 space-y-2">
            <input type="hidden" name="sessionId" value={sessionId} />
            <textarea
              name="studentText"
              rows={3}
              maxLength={2000}
              placeholder="写下你的判断：哪一轮的哪个数字说明了什么，你据此改了什么。"
              className="soft-input w-full text-sm"
              required
            />
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className="soft-btn soft-btn-secondary min-h-9 px-4 text-xs" disabled={asking}>
                {asking ? '教练正在读你的判断…' : '提交给教练'}
              </button>
              <span role={coachState.error ? 'alert' : undefined} className="text-xs text-red-600">
                {coachState.error ?? ''}
              </span>
            </div>
          </form>
        </div>
      ) : null}

      {/* 阶段交接：教师排的顺序在这里才真的起作用 */}
      {!isLast ? (
        <form action={advanceAction} className="mt-5 border-t border-gray-100 pt-4">
          <input type="hidden" name="sessionId" value={sessionId} />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="soft-btn soft-btn-primary inline-flex min-h-10 items-center gap-1.5 px-4 text-sm"
              disabled={advancing}
            >
              {advancing ? '正在交接…' : `进入下一阶段：${stages[currentIndex + 1]?.title ?? ''}`}
              <ArrowRight aria-hidden="true" size={14} />
            </button>
            <span className="text-xs text-gray-400">
              {acceptsDecision && roundsLeft > 0
                ? `本阶段还有 ${roundsLeft} 轮没提交，提交完才能交接。`
                : current?.transition === 'teacher'
                  ? '这一步由教师放行；课堂演示时学生可直接点。'
                  : '这一阶段的任务完成后进入下一步。'}
            </span>
          </div>
          <span role={advanceState.error ? 'alert' : undefined} className="mt-2 block text-sm text-red-600">
            {advanceState.error ?? ''}
          </span>
          {advanceState.ok ? <p className="mt-2 text-sm text-emerald-700">{advanceState.ok}</p> : null}
          {advanceState.warnings?.length ? (
            <ul className="mt-2 space-y-1 text-xs text-amber-700">
              {advanceState.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          ) : null}
        </form>
      ) : finished ? (
        <p className="mt-5 border-t border-gray-100 pt-4 text-xs text-gray-400">
          已经是最后一个阶段。右侧保留了全部过程，对照着看。
        </p>
      ) : null}
    </section>
  )
}

/** 阶段介质的正文预览：HTML 直接嵌，教学简报用结构化版式，其他 JSON 退回文字摘要 */
function BriefBody({ item }: { item: StageMediumView }) {
  if (item.container === 'html' && item.html) {
    return (
      <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-gray-100">
        <iframe
          title={item.title}
          srcDoc={item.html}
          sandbox="allow-scripts"
          className="h-64 w-full bg-white"
        />
      </div>
    )
  }

  if (normalizeBriefContent(item.json)) {
    return <BriefView content={item.json} compact className="mt-3" />
  }

  const json = (item.json ?? {}) as Record<string, unknown>
  const summary = typeof json.summary === 'string' ? json.summary : ''
  const task = typeof json.task === 'string' ? json.task : ''
  const question = typeof json.question === 'string' ? json.question : ''
  const text = [summary, task, question].filter(Boolean).join('\n\n')

  if (!text) {
    return (
      <pre className="mt-3 max-h-40 overflow-auto rounded-xl bg-white p-3 text-[11px] leading-relaxed text-gray-600">
        {JSON.stringify(json, null, 2)}
      </pre>
    )
  }

  return (
    <p className="mt-3 line-clamp-6 whitespace-pre-line text-xs leading-relaxed text-gray-600">{text}</p>
  )
}
