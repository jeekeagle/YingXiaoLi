// ---------------------------------------------------------------------------
// 学习目标卡：课前就把「这一课你要带走什么」摆出来
//
// 为什么要在实验开始前显示目标：
//   不显示的时候，学生面对一个四轮定价实验，默认的任务就是「把利润调高」——
//   他会试参数、撞极值，最后记住一个数字，但没有带走任何能被另一门课复用的判断。
//   目标一摆出来，同一场实验的任务就变了：不是把分刷高，而是做出某几件事。
//
// 三层的顺序是刻意反过来的：理论（说清一个现象）最容易在课堂上被拿到，
// 方法（先假设再动手）最难也最该带走，迁移（换场景还成不成立）是它的检验。
// 所以卡上把「方法」标出来，并说明最后一条最难。
// ---------------------------------------------------------------------------

import type { LearningObjective } from '@/core/types'
import { OBJECTIVE_LEVEL_LABEL } from '@/content/learning-objectives'

const LEVEL_STYLE: Record<LearningObjective['level'], string> = {
  theory: 'bg-slate-100 text-gray-600',
  method: 'bg-indigo-600 text-white',
  transfer: 'bg-amber-100 text-amber-900',
}

export function ObjectivesCard({
  objectives,
  stageKey,
  stageTitle,
  defaultOpen = true,
}: {
  objectives: LearningObjective[]
  /** 当前阶段；用来标出「这一幕在追哪几条」 */
  stageKey: string | null
  stageTitle?: string
  defaultOpen?: boolean
}) {
  if (!objectives.length) return null
  const active = objectives.filter((objective) => stageKey && objective.stages.includes(stageKey))
  const methods = objectives.filter((objective) => objective.level === 'method').length

  return (
    <details open={defaultOpen} className="soft-card mb-6 p-5">
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <span className="font-medium text-gray-800">这一课你要带走什么</span>
        <span className="text-xs text-gray-500">
          {objectives.length} 条目标 · 理论 {objectives.length - methods - objectives.filter((o) => o.level === 'transfer').length} 条 ·
          方法 {methods} 条 · 迁移 {objectives.filter((o) => o.level === 'transfer').length} 条
        </span>
        {active.length ? (
          <span className="text-xs text-indigo-700">
            {stageTitle ? `这一幕（${stageTitle}）在追：${active.map((o) => OBJECTIVE_LEVEL_LABEL[o.level]).join('、')}` : `这一幕在追 ${active.length} 条`}
          </span>
        ) : (
          <span className="text-xs text-gray-400">这一幕不单独追目标，它在为后面的目标攒材料</span>
        )}
      </summary>

      <ol className="mt-4 space-y-3">
        {objectives.map((objective, index) => {
          const on = active.some((item) => item.key === objective.key)
          return (
            <li
              key={objective.key}
              className={`rounded-2xl border px-4 py-3 ${
                on ? 'border-indigo-200 bg-indigo-50/40' : 'border-gray-100 bg-slate-50/50'
              }`}
            >
              <div className="flex flex-wrap items-start gap-2">
                <span className="mt-0.5 font-mono text-[11px] text-gray-400">{String(index + 1).padStart(2, '0')}</span>
                <span className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] ${LEVEL_STYLE[objective.level]}`}>
                  {OBJECTIVE_LEVEL_LABEL[objective.level]}
                </span>
                <p className="min-w-0 flex-1 text-sm leading-relaxed text-gray-800">{objective.statement}</p>
              </div>
              <p className="mt-1.5 pl-7 text-[11px] leading-relaxed text-gray-500">判定依据：{objective.evidence}</p>
            </li>
          )
        })}
      </ol>

      <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
        课末的「课程总结」会拿这些目标逐条回扣：哪条达成、哪条只是部分达成，都要指向你自己留下的记录。
        理论会忘，方法会留在手上——标了「方法」的那几条才是这门课最该带走的东西。
      </p>
    </details>
  )
}
