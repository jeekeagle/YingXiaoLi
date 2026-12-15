// ---------------------------------------------------------------------------
// 角色分类页：利益相关方 / 理论体 / 教学者
//
// 三类角色的数据结构完全相同（都是 roles 表按 kind 分的三组），差别只在
// 教学含义与教师在这一页要做的判断。所以三页共用这一个组件，只换标题、
// 说明与「这一类要盯什么」——不为每一类写一份页面，是为了让三类角色的
// 展示口径保持一致：同一张卡片、同一套字段名、同一种触发说法。
// ---------------------------------------------------------------------------

import { RoleCard } from './role-card'
import type { RoleRow } from '@/core/assets/roles-data'

export interface RoleKindViewProps {
  title: string
  /** 这一类角色在课堂里扮演什么 */
  intro: string
  /** 教师在这一页要盯住什么——不同类别的关注点不同 */
  watchFor: string[]
  rows: RoleRow[]
  /** 卡片底部的补充说明按类别给 */
  footnoteOf?: (row: RoleRow) => string | undefined
  /** 一条都没有时的说明。空状态也要说清「为什么空」，不能只写「暂无」——
   *  教师看到「暂无」只会以为系统坏了，而真实原因可能是这类职能由别的机制承担。 */
  emptyHint: string
}

export function RoleKindView({ title, intro, watchFor, rows, footnoteOf, emptyHint }: RoleKindViewProps) {
  return (
    <section>
      <header className="mb-5">
        <h2 className="text-lg">{title}</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-gray-600">{intro}</p>
        <ul className="mt-3 space-y-1 rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-gray-600">
          {watchFor.map((item) => (
            <li key={item}>· {item}</li>
          ))}
        </ul>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {rows.map((row) => (
          <RoleCard key={row.key} row={row} usedBy={row.usedBy} footnote={footnoteOf?.(row)} />
        ))}
      </div>
      {rows.length === 0 ? <p className="text-sm text-gray-400">{emptyHint}</p> : null}
    </section>
  )
}
