// ---------------------------------------------------------------------------
// 角色卡片：三类角色（利益相关方 / 理论体 / 教学者）共用的详细设计
//
// 为什么要拆出来：这三个页面本来是同一页里的三段，卡片结构完全一样。
// 拆成三个页面之后如果各写一份，三份会逐渐分叉——比如「触发条件」在
// 利益相关方页改成了「触发时机」，另两页还是旧说法，而教师会以为
// 这三种角色的触发规则不一样。
//
// 组件只负责「把一个角色的设计画出来」，不关心它属于哪一类、也不关心
// 权限与保存。分类与文案留在各自页面里，因为三类角色的教学含义不同。
// ---------------------------------------------------------------------------

import type { Role } from '@/core/types'

/** 触发时机的中文说法。三类角色共用一套，混用两套说法会让教师以为规则不同 */
const TRIGGER_LABEL: Record<string, string> = {
  always: '始终在场',
  on_event: '事件触发',
  on_decision: '学生决策后触发',
  on_state: '状态达到阈值时触发',
}

export interface RoleCardProps {
  row: {
    key: string
    name: string
    agent_key: string
    persona: unknown
    trigger: unknown
    visible_state: unknown
    theory_name: string | null
    status: string
  }
  /** 这个角色被哪些模式用到了（留空则不显示这一行） */
  usedBy?: string[]
  /** 卡片底部的补充说明，例如理论体要显示「它把哪条理论变成了可对话对象」 */
  footnote?: string
}

export function RoleCard({ row, usedBy, footnote }: RoleCardProps) {
  const persona = (row.persona ?? {}) as Role['persona']
  const trigger = (row.trigger ?? {}) as Role['trigger']
  const visible = (row.visible_state ?? []) as string[]
  const when = trigger?.when ?? 'always'

  return (
    <article className="soft-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-base">
          {row.name}
          <code className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-gray-500">{row.key}</code>
        </h3>
        <span className="soft-badge bg-slate-100 text-gray-600">{row.agent_key}</span>
      </div>

      {persona?.stance ? <p className="mt-2 text-sm leading-relaxed text-gray-600">{persona.stance}</p> : null}

      {persona?.traits?.length ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {persona.traits.map((trait) => (
            <li key={trait} className="rounded-lg bg-slate-50 px-2 py-1 text-xs text-gray-600">
              {trait}
            </li>
          ))}
        </ul>
      ) : null}

      <dl className="mt-4 space-y-1.5 text-xs text-gray-500">
        <div>
          <dt className="inline text-gray-400">立场：</dt>
          <dd className="inline">{persona?.stance ? '见上' : '未声明'}</dd>
        </div>
        <div>
          <dt className="inline text-gray-400">触发：</dt>
          <dd className="inline">
            {TRIGGER_LABEL[when] ?? when}
            {trigger?.condition ? <code className="ml-1.5 text-[11px] text-gray-500">{trigger.condition}</code> : null}
          </dd>
        </div>
        <div>
          <dt className="inline text-gray-400">发言风格：</dt>
          <dd className="inline">{persona?.speakingStyle ?? '未声明'}</dd>
        </div>
        <div>
          <dt className="inline text-gray-400">能看到什么：</dt>
          <dd className="inline">{visible.length ? visible.join('、') : '全部（本局全部事实）'}</dd>
        </div>
        {row.theory_name ? (
          <div>
            <dt className="inline text-gray-400">关联理论：</dt>
            <dd className="inline text-indigo-700">{row.theory_name}</dd>
          </div>
        ) : null}
        {usedBy?.length ? (
          <div>
            <dt className="inline text-gray-400">用在：</dt>
            <dd className="inline">{usedBy.join('、')}</dd>
          </div>
        ) : null}
      </dl>

      {footnote ? <p className="mt-3 border-t border-slate-100 pt-3 text-xs leading-relaxed text-gray-500">{footnote}</p> : null}
    </article>
  )
}
