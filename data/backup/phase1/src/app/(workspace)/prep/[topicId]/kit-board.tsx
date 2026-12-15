'use client'

// ---------------------------------------------------------------------------
// 材料册面板（客户端）
//
// 这一层只做「看得见、点得动」：
//   · 按阶段顺序把这一册摊开，标清每份是「可提前备」还是「课堂上现场生成」
//   · 一键成套生成（编队智能体分派），以及单份重做 / 撤销
//   · 有任务在跑时轮询状态，没在跑就一次都不打数据库
//
// 为什么状态要放本地 state 再合并轮询结果：
//   生成一份要一两分钟。若只靠 revalidate，老师得自己刷新才知道好了没有；
//   而整页 refresh 会把「正在读的那一份预览」也一起丢掉。
//   所以这里只合并「状态」这一小块，预览的选中项留在本地。
// ---------------------------------------------------------------------------

import { useActionState, useEffect, useMemo, useState, useTransition } from 'react'
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileAudio,
  FileJson,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  TriangleAlert,
  Wand2,
} from 'lucide-react'
import type { KitItem } from '@/core/medium/kit'
import {
  planKitAction,
  prepOneAction,
  readKitAction,
  removePrepAction,
  runKitAction,
  type KitState,
} from './actions'

interface ItemView {
  stageKey: string
  stageTitle: string
  mediumKey: string
  mediumName: string
  container: 'html' | 'json' | 'audio'
  role: string
  brief: string
  styleKey: string | null
  preparable: boolean
  status: string
  instanceId: string | null
  error: string | null
}

interface Progress {
  total: number
  generated: number
  generating: number
  failed: number
  runtimeOnly: number
}

const CONTAINER_ICON = { html: FileText, json: FileJson, audio: FileAudio } as const
const CONTAINER_LABEL = { html: 'HTML', json: 'JSON', audio: '讲稿' } as const

const STATUS_LABEL: Record<string, { text: string; tone: string }> = {
  generated: { text: '已备好', tone: 'bg-emerald-50 text-emerald-800' },
  generating: { text: '正在生成', tone: 'bg-indigo-50 text-indigo-800' },
  pending: { text: '排队中', tone: 'bg-indigo-50 text-indigo-800' },
  failed: { text: '没备上', tone: 'bg-amber-50 text-amber-800' },
  empty: { text: '还没备', tone: 'bg-slate-100 text-slate-600' },
}

export function KitBoard({
  topicId,
  items,
  progress,
  canPrep,
  defaultIntent,
}: {
  topicId: string
  items: KitItem[]
  progress: Progress
  canPrep: boolean
  defaultIntent: string
}) {
  const [live, setLive] = useState<ItemView[]>(() => items.map(toView))
  const [stats, setStats] = useState<Progress>(progress)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [kitState, kitAction, kitPending] = useActionState<KitState, FormData>(runKitAction, {})
  const [planState, planAction, planPending] = useActionState<KitState, FormData>(planKitAction, {})
  // 单份重做与撤销各用一个 state，但只用它带回的提示语——
  // 每一份的状态以轮询为准，不由动作返回值决定（模型可能几分钟后才落库）。
  const [oneState, oneAction] = useActionState<KitState, FormData>(prepOneAction, {})
  const [rmState, rmAction] = useActionState<KitState, FormData>(removePrepAction, {})
  const [showPlan, setShowPlan] = useState(false)

  useEffect(() => {
    setLive(items.map(toView))
    setStats(progress)
  }, [items, progress])

  const busy = live.some((item) => item.status === 'generating' || item.status === 'pending')
  const [, startRefresh] = useTransition()

  // 只在有任务在跑时轮询：备齐的册子不该每四秒打一次库
  useEffect(() => {
    if (!busy) return
    let alive = true
    const timer = setInterval(() => {
      startRefresh(async () => {
        const next = await readKitAction(topicId)
        if (!alive || !next) return
        setLive((prev) =>
          prev.map((item) => {
            const hit = next.items.find((row) => row.stageKey === item.stageKey && row.mediumKey === item.mediumKey)
            return hit ? { ...item, status: hit.status, instanceId: hit.instanceId } : item
          }),
        )
        setStats(next.progress)
      })
    }, 4000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [busy, topicId])

  // 按阶段分组，顺序照模式声明的阶段顺序，不重排
  const groups = useMemo(() => {
    const out: { stageKey: string; stageTitle: string; items: ItemView[] }[] = []
    for (const item of live) {
      const last = out[out.length - 1]
      if (last && last.stageKey === item.stageKey) last.items.push(item)
      else out.push({ stageKey: item.stageKey, stageTitle: item.stageTitle, items: [item] })
    }
    return out
  }, [live])

  const done = stats.total > 0 && stats.generated === stats.total
  const plan = planState.plan ?? kitState.plan
  // 提示语按「最近发生的那个动作」优先展示：成套生成的提示不该被一次
  // 早于它的单份重做结果盖掉，所以顺序是 成套 → 方案 → 单份 → 撤销。
  const okText = kitState.ok ?? oneState.ok ?? rmState.ok ?? null
  const notice = kitState.error ?? planState.error ?? oneState.error ?? rmState.error ?? null

  return (
    <div className="grid gap-5">
      {/* ── 进度与成套生成 ── */}
      <section className="soft-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-base">
              这一册共 {live.length} 份
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${done ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                可提前备 {stats.generated} / {stats.total}
              </span>
              {stats.runtimeOnly ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                  课堂上现场生成 {stats.runtimeOnly}
                </span>
              ) : null}
            </h2>

            <div className="mt-3 flex items-center gap-3">
              <div className="h-1.5 w-40 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full ${done ? 'bg-emerald-500' : 'bg-indigo-600'}`}
                  style={{ width: `${stats.total ? (stats.generated / stats.total) * 100 : 0}%` }}
                />
              </div>
              {stats.generating ? (
                <span className="flex items-center gap-1 text-[11px] text-indigo-700">
                  <Loader2 aria-hidden="true" size={11} className="animate-spin" />
                  {stats.generating} 份在生成
                </span>
              ) : null}
              {stats.failed ? <span className="text-[11px] text-amber-700">{stats.failed} 份没备上</span> : null}
            </div>
          </div>

          {canPrep ? (
            <form action={kitAction} className="grid w-full max-w-sm gap-2">
              <input type="hidden" name="topicId" value={topicId} />
              <textarea
                name="intent"
                rows={2}
                defaultValue={defaultIntent}
                placeholder="这次课想强调什么？（可不填，编队智能体会自己按目标与阶段分派）"
                className="soft-input w-full text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={kitPending || busy}
                  className="soft-btn soft-btn-primary min-h-9 px-3 text-xs"
                >
                  {kitPending || (busy && !done) ? (
                    <Loader2 aria-hidden="true" size={13} className="animate-spin" />
                  ) : (
                    <Wand2 aria-hidden="true" size={13} />
                  )}
                  {stats.total === 0 ? '没有可备的' : done ? '全部重做一遍' : '一键成套生成'}
                </button>
                <button
                  type="submit"
                  formAction={planAction}
                  disabled={planPending || busy}
                  className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                  onClick={() => setShowPlan(true)}
                >
                  <Sparkles aria-hidden="true" size={13} />
                  {planPending ? '在出方案' : '先看方案'}
                </button>
                {done ? (
                  <>
                    <input type="hidden" name="force" value="1" />
                    <span className="text-[11px] text-gray-400">已有成品时按钮会重做一遍</span>
                  </>
                ) : null}
              </div>
            </form>
          ) : (
            <span className="text-xs text-amber-700">你的角色只能看材料册，不能发起生成。</span>
          )}
        </div>

        {okText ? (
          <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{okText}</p>
        ) : null}
        {notice ? (
          <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <TriangleAlert aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
            {notice}
          </p>
        ) : null}

        {/* ── 方案：编队智能体给每一份分派了什么 ── */}
        {plan && showPlan ? (
          <div className="mt-4 rounded-xl bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-slate-800">{plan.title}</h3>
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${plan.source === 'agent' ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-800'}`}>
                {plan.source === 'agent' ? '编排智能体给的' : '模型不可用，按清单兜底'}
              </span>
            </div>
            {plan.summary ? <p className="mt-1 text-xs leading-relaxed text-slate-600">{plan.summary}</p> : null}
            <ul className="mt-3 grid gap-2">
              {plan.items.map((item) => (
                <li key={`${item.stageKey}|${item.mediumKey}`} className="rounded-lg bg-white px-3 py-2">
                  <p className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-slate-800">
                      {item.stageTitle} · {item.mediumName}
                    </span>
                    {!item.preparable ? (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800">课堂上现场生成</span>
                    ) : null}
                  </p>
                  {item.role ? <p className="mt-0.5 text-[11px] text-slate-600">负责：{item.role}</p> : null}
                  {item.brief ? <p className="mt-0.5 text-[11px] text-slate-500">写作要求：{item.brief}</p> : null}
                </li>
              ))}
            </ul>
            {plan.notes.length ? (
              <ul className="mt-2 grid gap-1">
                {plan.notes.map((note, index) => (
                  <li key={index} className="text-[11px] text-amber-700">
                    {note}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-2 text-[11px] text-slate-400">
              方案只是建议，不改库。要真的生成，点左边的「一键成套生成」。
            </p>
          </div>
        ) : null}
      </section>

      {/* ── 册子：按阶段摊开 ── */}
      {groups.map((group) => (
        <section key={group.stageKey} className="soft-card overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-2.5">
            <h3 className="text-sm font-medium text-slate-800">{group.stageTitle}</h3>
            <span className="text-[11px] text-slate-400">{group.items.length} 份</span>
          </header>

          <div className="divide-y divide-slate-100">
            {group.items.map((item) => {
              const key = `${item.stageKey}|${item.mediumKey}`
              const Icon = CONTAINER_ICON[item.container] ?? FileText
              const status = STATUS_LABEL[item.status] ?? STATUS_LABEL.empty
              const expanded = openKey === key
              return (
                <div key={key} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm">
                        <Icon aria-hidden="true" size={13} className="shrink-0 text-slate-400" />
                        <span className="font-medium text-slate-900">{item.mediumName}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                          {CONTAINER_LABEL[item.container]}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] ${status.tone}`}>{status.text}</span>
                        {!item.preparable ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
                            课堂上现场生成
                          </span>
                        ) : null}
                      </p>
                      {item.role ? <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.role}</p> : null}
                      {item.brief ? (
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">写作要求：{item.brief}</p>
                      ) : null}
                      {!item.preparable ? (
                        <p className="mt-1 text-[11px] leading-relaxed text-amber-700">
                          这一份的内容来自学生自己的选择与结算结果，课前生成只能得到一份通用稿。
                        </p>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {item.instanceId ? (
                        <>
                          {/* 只有 HTML 产物能在这一页里嵌着看：JSON 简报与讲稿
                              要靠介质库那套阅读视图渲染，硬嵌一个只有源码的
                              空白框比不给预览更糟。 */}
                          {item.container === 'html' ? (
                            <button
                              type="button"
                              onClick={() => setOpenKey(expanded ? null : key)}
                              className="soft-btn soft-btn-secondary min-h-8 px-2.5 text-[11px]"
                            >
                              {expanded ? (
                                <ChevronDown aria-hidden="true" size={12} />
                              ) : (
                                <ChevronRight aria-hidden="true" size={12} />
                              )}
                              预览
                            </button>
                          ) : null}
                          <a
                            href={`/media/${item.instanceId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="soft-btn soft-btn-secondary min-h-8 px-2.5 text-[11px]"
                          >
                            <ExternalLink aria-hidden="true" size={12} />
                            新窗
                          </a>
                        </>
                      ) : null}

                      {canPrep && item.preparable ? (
                        <form action={oneAction}>
                          <input type="hidden" name="topicId" value={topicId} />
                          <input type="hidden" name="stageKey" value={item.stageKey} />
                          <input type="hidden" name="mediumKey" value={item.mediumKey} />
                          <input type="hidden" name="brief" value={item.brief} />
                          <button
                            type="submit"
                            disabled={item.status === 'generating' || item.status === 'pending'}
                            className="soft-btn soft-btn-secondary min-h-8 px-2.5 text-[11px]"
                          >
                            <RefreshCw aria-hidden="true" size={12} />
                            {item.status === 'generated' ? '重做' : '生成'}
                          </button>
                        </form>
                      ) : null}

                      {canPrep && item.instanceId ? (
                        <form action={rmAction}>
                          <input type="hidden" name="topicId" value={topicId} />
                          <input type="hidden" name="stageKey" value={item.stageKey} />
                          <input type="hidden" name="mediumKey" value={item.mediumKey} />
                          <button
                            type="submit"
                            className="soft-btn min-h-8 px-2 text-[11px] text-slate-500 hover:text-red-600"
                          >
                            <Trash2 aria-hidden="true" size={12} />
                            撤掉
                          </button>
                        </form>
                      ) : null}
                    </div>
                  </div>

                  {item.status === 'failed' ? (
                    <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800">
                      上一次没生成成功：{item.error ?? '没有记录下原因，通常是模型返回的内容没过门禁'}。
                      可以「重做」一次；同一份连续失败，就该去看这条介质的生成器提示词。
                    </p>
                  ) : null}

                  {/* HTML 容器：只嵌地址，不把产物塞进 props */}
                  {expanded && item.instanceId && item.container === 'html' ? (
                    <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-slate-100">
                      {/* 嵌的是地址不是产物：一册八份，全都塞进 props 就是几兆的页面。
                          sandbox 不给 allow-same-origin——生成出来的页面不属于本站。 */}
                      <iframe
                        title={item.mediumName}
                        src={`/embed/media/${item.instanceId}`}
                        className="h-[68vh] w-full bg-white"
                        sandbox="allow-scripts"
                      />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

const toView = (item: KitItem): ItemView => ({
  stageKey: item.stageKey,
  stageTitle: item.stageTitle,
  mediumKey: item.mediumKey,
  mediumName: item.mediumName,
  container: item.container,
  role: item.role,
  brief: item.brief,
  styleKey: item.styleKey,
  preparable: item.preparable,
  status: item.status,
  instanceId: item.instanceId,
  error: item.error,
})
