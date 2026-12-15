'use client'

// ---------------------------------------------------------------------------
// 全屏投影屏（预设计版式，不依赖智能体）
//
// 这一屏是教室里唯一会被几十个人同时盯几分钟的界面，所以它必须是**定稿**：
// 版式事先排好，内容来自教师配置与真实会话统计，点开即显，不等待、不重写。
//
// 为什么不再让模型生成：
//   过去每次投影都要等它想十几秒，同一幕刷新两次措辞还不一样。
//   教师按一下「换一版」，投影上的话就变了——学生看到的不是课堂结构，
//   是「系统在即兴发挥」。投影要的是稳定与可预期，这两件事与生成相反。
//
// 版式固定为六格（为什么是六格而不是一列长文）：
//   教室里后排看不清 12px 的字，所以每格内容必须能在 3 米外被读成一个整体。
//   六格分别是「这是第几次课 / 本幕要做什么 / 既定目标 / 会用到哪个理论 /
//   世界刻度 / 现在有多少人在」——覆盖学生此刻需要知道的全部。
//
// 二维码固定在右上角：开场就要能扫，它不能因为内容加载而晚出现。
// ---------------------------------------------------------------------------

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Loader2, RefreshCw, X, ExternalLink } from 'lucide-react'
import type { ClassroomProgress } from '@/core/classroom/board'
import type { ProjectionBoard } from '@/core/classroom/projection'
import { readClassroomProgressAction, readProjectionAction } from './actions'
import type { LiveCheckin } from './checkin-board'

const LEVEL_LABEL: Record<string, string> = {
  theory: '说清一条理论',
  method: '会做一个思考动作',
  transfer: '能换场景判断',
}

export function ProjectionScreen({ live, onClose }: { live: LiveCheckin; onClose: () => void }) {
  const [board, setBoard] = useState<ProjectionBoard | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const stageRef = useRef<number | null>(null)
  const enteredFullscreen = useRef(false)
  const closedRef = useRef(false)

  const close = useCallback(() => {
    if (closedRef.current) return
    closedRef.current = true
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined)
    }
    onClose()
  }, [onClose])

  const load = useCallback(
    async (soft = false) => {
      if (soft) setRefreshing(true)
      else setLoading(true)
      setError(null)
      const result = await readProjectionAction({ classId: live.classId, modeKey: live.modeKey })
      if (soft) setRefreshing(false)
      else setLoading(false)
      if (result.error || !result.board) {
        setError(result.error ?? '投影屏读取失败')
        return
      }
      stageRef.current = result.board.stageIndex
      setBoard(result.board)
    },
    [live.classId, live.modeKey],
  )

  useEffect(() => {
    void load()
    const root = document.documentElement
    if (root.requestFullscreen && !document.fullscreenElement) {
      root
        .requestFullscreen()
        .then(() => {
          enteredFullscreen.current = true
        })
        .catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    const onFullscreen = () => {
      if (enteredFullscreen.current && !document.fullscreenElement) close()
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('fullscreenchange', onFullscreen)
    }
  }, [close])

  // 轻量轮询：只刷人数与轮次，不重排版式。
  // 学生推进到下一幕时才整屏重读一次——那一幕的目标与理论确实变了。
  useEffect(() => {
    let alive = true
    const timer = setInterval(async () => {
      const currentStage = stageRef.current
      if (currentStage === null) return
      const result = await readClassroomProgressAction({ classId: live.classId, modeKey: live.modeKey })
      if (!alive || result.error || !result.progress) return
      const progress: ClassroomProgress = result.progress
      setBoard((prev) => (prev ? { ...prev, ...progress } : prev))
      if (progress.stageIndex !== currentStage) {
        stageRef.current = progress.stageIndex
        await load(true)
      }
    }, 8000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [live.classId, live.modeKey, load])

  const stageObjectives = board?.objectives.filter((item) => item.inThisStage) ?? []
  const otherObjectives = board?.objectives.filter((item) => !item.inThisStage) ?? []

  /**
   * 目标按幕归组，用于「本幕不练判断」时告诉学生往后哪里练。
   *
   * 阶段 key 是代码标识符（decide / review），投到教室大屏上学生看不懂；
   * 用 board.progress 里的 stage.title 翻译，与顶部进度条同一套名字。
   * 不在这里另起一套文案——两处各写一份，改一处就会对不上。
   */
  const titleOfStage = new Map(board?.progress.map((stage) => [stage.key, stage.title]) ?? [])
  const stageGroups = (() => {
    const counter = new Map<string, number>()
    for (const item of otherObjectives) {
      for (const stageKey of item.stages) {
        // 目标可能挂在当前幕之外的任意一幕；只统计存在的阶段
        if (!titleOfStage.has(stageKey)) continue
        counter.set(stageKey, (counter.get(stageKey) ?? 0) + 1)
      }
    }
    return [...counter.entries()]
      .map(([stage, count]) => ({ stage: titleOfStage.get(stage) ?? stage, count }))
      .sort((a, b) => a.stage.localeCompare(b.stage, 'zh-CN'))
  })()

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#fbfaf8] text-[#101317]">
      {/* ── 顶栏 ── */}
      <header className="flex items-start justify-between gap-6 px-10 pb-2 pt-7">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-[#6e737b]">
            <span className="inline-block size-1.5 rounded-full bg-[#4f46e5]" />
            营小理 · 课堂投影
            {board?.modeName ? <span className="normal-case tracking-normal text-[#4a4f57]">· {board.modeName}</span> : null}
          </p>
          <h1 className="mt-2 truncate text-[clamp(1.3rem,2vw,1.85rem)] font-semibold tracking-tight">
            {live.title}
          </h1>
          {board ? (
            <nav aria-label="课程进度" className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2">
              {board.progress.map((stage, index) => (
                <div key={stage.key} className="flex items-center gap-2">
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${
                      stage.state === 'done'
                        ? 'bg-[#101317] text-white'
                        : stage.state === 'current'
                          ? 'bg-[#4f46e5] text-white'
                          : 'bg-white text-[#6e737b] ring-1 ring-[#ddd8cf]'
                    }`}
                  >
                    {stage.state === 'done' ? '✓' : index + 1}
                  </span>
                  <span
                    className={`text-[clamp(0.8rem,1vw,0.95rem)] ${
                      stage.state === 'current'
                        ? 'font-semibold text-[#101317]'
                        : stage.state === 'done'
                          ? 'text-[#4a4f57]'
                          : 'text-[#6e737b]'
                    }`}
                  >
                    {stage.title}
                  </span>
                  {index < board.progress.length - 1 ? (
                    <span className="mx-1.5 h-px w-5 bg-[#ddd8cf] sm:w-8" aria-hidden="true" />
                  ) : null}
                </div>
              ))}
            </nav>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-[#ddd8cf] bg-white px-4 py-3 shadow-[0_2px_12px_rgba(16,19,23,0.05)]">
          <div
            className="size-[clamp(88px,13vh,156px)] shrink-0 [&_svg]:h-full [&_svg]:w-full"
            dangerouslySetInnerHTML={{ __html: live.qrSvg }}
          />
          <div className="w-[clamp(104px,9vw,148px)]">
            <p className="text-[11px] tracking-[0.12em] text-[#4f46e5]">扫码入场</p>
            <p className="mt-1 font-mono text-[clamp(1.35rem,1.8vw,1.85rem)] font-semibold leading-none tracking-[0.16em] text-[#101317]">
              {live.code}
            </p>
            <p className="mt-2 text-[11px] leading-snug text-[#6e737b]">
              或手输 6 位码
              {live.expiresAt ? (
                <>
                  <br />
                  {new Date(live.expiresAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 自动失效
                </>
              ) : null}
            </p>
          </div>
        </div>
      </header>

      {/* ── 主体：六格定稿版式 ── */}
      {loading && !board ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-3 px-10 text-center">
          <Loader2 aria-hidden="true" size={22} className="animate-spin text-[#4f46e5]" />
          <p className="text-[clamp(1rem,1.4vw,1.25rem)] font-medium text-[#101317]">正在读这一节课的安排…</p>
          <p className="max-w-md text-sm leading-relaxed text-[#6e737b]">
            投影内容来自你在课上编排好的阶段配置，不经过智能体，点开即显。
          </p>
        </main>
      ) : error && !board ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-3 px-10 text-center">
          <p className="text-base font-medium text-[#101317]">这一屏没能读出来</p>
          <p className="max-w-lg text-sm leading-relaxed text-[#6e737b]">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-2 rounded-xl border border-[#ddd8cf] bg-white px-4 py-2 text-sm text-[#101317] transition hover:bg-slate-50"
          >
            再试一次
          </button>
        </main>
      ) : board ? (
        <main className="grid min-h-0 flex-1 grid-cols-1 gap-x-8 gap-y-5 overflow-auto px-10 py-4 lg:grid-cols-[1.6fr_1fr]">
          {/* 左列：本幕标题 + 三格（目标 / 理论 / 刻度） */}
          <section className="flex min-h-0 flex-col">
            <div className="rounded-2xl border border-[#ddd8cf] bg-white/70 px-7 py-6">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#4f46e5]">
                第 {board.stageIndex + 1} / {board.stageCount} 幕
                {board.lessonLabel ? ` · ${board.lessonLabel}` : ''}
              </p>
              <h2 className="mt-2.5 text-[clamp(2rem,4.4vw,3.9rem)] font-semibold leading-[1.08] tracking-tight">
                {board.stageTitle}
              </h2>
              {board.guidance ? (
                <p className="mt-3 max-w-4xl text-[clamp(0.95rem,1.3vw,1.35rem)] leading-relaxed text-[#4a4f57]">
                  {board.guidance}
                </p>
              ) : (
                <p className="mt-3 max-w-4xl text-[clamp(0.9rem,1.1vw,1.05rem)] leading-relaxed text-[#8b8578]">
                  这一幕还没有写导言。在「配置 · 教学模式」里给这一阶段补一句说明，投影上就会显示。
                </p>
              )}

              {/* 这一幕的构成：用一行等宽小字交代清楚，教师核对用 */}
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-[#6e737b]">
                <span>角色 {board.roleCount}</span>
                <span>介质 {board.mediumCount}</span>
                <span>{board.hasCrowd ? '带人群' : '无人群'}</span>
                {board.world ? <span>{board.world.engine} 引擎</span> : null}
              </div>
            </div>

            {/* 交接条件：投影上最该被教师盯住的一格。
                学生不知道什么时候能往下走会一直问；写在这里就不必反复口头说。
                规则与引擎里的交接闸门是同一件事，不是文案——写错会误导学生。 */}
            <div className="mt-4 rounded-2xl border border-[#ddd8cf] bg-white/70 px-7 py-5">
              <h3 className="text-[11px] uppercase tracking-[0.2em] text-[#6e737b]">怎么算这一幕结束</h3>
              <p className="mt-2.5 text-[clamp(1rem,1.4vw,1.35rem)] font-medium leading-snug text-[#101317]">
                {board.hasCrowd && board.world?.rounds
                  ? `带人群的这一幕必须跑满 ${board.world.rounds} 轮才允许交接，中途不能跳。`
                  : board.hasCrowd
                    ? '带人群的这一幕要跑满轮次才允许交接，中途不能跳。'
                    : '这一幕不涉及结算，讨论到位即可进入下一幕。'}
              </p>
              <p className="mt-1.5 text-[clamp(0.8rem,0.95vw,0.95rem)] leading-relaxed text-[#6e737b]">
                这是教学约束，不是技术限制：跳过轮次，后面的复盘就没有可对账的决策序列。
              </p>
            </div>

            {/* 本幕在追的目标：这是投影上最该被学生读到的一格。
                有些幕（如「情境与约束」）本来就不练判断——它建立约束，
                判断要到下一幕才发生。此时不能说「没有目标」，那会让学生
                以为这一幕可以跳；要说清这一幕在做什么、目标从哪一幕开始。 */}
            <div className="mt-4 rounded-2xl border border-[#ddd8cf] bg-white/70 px-7 py-5">
              <h3 className="text-[11px] uppercase tracking-[0.2em] text-[#6e737b]">这一幕在追什么</h3>
              {stageObjectives.length ? (
                <ol className="mt-3 grid gap-3">
                  {stageObjectives.map((item, index) => (
                    <li key={item.key} className="flex gap-4">
                      <span className="mt-0.5 font-mono text-[clamp(0.8rem,1vw,1rem)] text-[#4f46e5]">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[clamp(1.05rem,1.6vw,1.55rem)] font-medium leading-snug">
                          {item.statement}
                        </p>
                        <p className="mt-0.5 text-[clamp(0.75rem,0.9vw,0.9rem)] text-[#6e737b]">
                          {LEVEL_LABEL[item.level] ?? item.level}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : board.objectives.length ? (
                <div className="mt-2.5">
                  <p className="text-[clamp(0.95rem,1.2vw,1.15rem)] leading-relaxed text-[#2c3138]">
                    这一幕不练判断，先把处境与约束交代清楚。判断从后面的幕开始。
                  </p>
                  <p className="mt-2 text-[clamp(0.8rem,0.95vw,0.95rem)] leading-relaxed text-[#6e737b]">
                    本课共 {board.objectives.length} 条目标，其中 {otherObjectives.length} 条在后面的幕里练到：
                  </p>
                  <ul className="mt-2 grid gap-1.5">
                    {stageGroups.map((group) => (
                      <li key={group.stage} className="text-[clamp(0.78rem,0.92vw,0.92rem)] leading-relaxed text-[#4a4f57]">
                        <span className="font-mono text-[11px] text-[#4f46e5]">{group.stage}</span>
                        <span className="mx-1.5 text-[#ddd8cf]">|</span>
                        {group.count} 条
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-[#8b8578]">
                  这个模式还没有声明学习目标。目标写在「配置 · 教学模式」的 objectives 里，
                  按阶段 key 挂到每一幕上。
                </p>
              )}
            </div>
          </section>

          {/* 右列：理论 / 世界刻度 / 实时统计 / 课前材料 */}
          <aside className="flex min-h-0 flex-col gap-4">
            <div className="rounded-2xl border border-[#ddd8cf] bg-white/70 px-6 py-5">
              <h3 className="text-[11px] uppercase tracking-[0.2em] text-[#6e737b]">这一幕会用到</h3>
              {board.theory.length ? (
                <ul className="mt-3 grid gap-3">
                  {board.theory.map((item) => (
                    <li key={item.roleName}>
                      <p className="flex items-center gap-2 text-[clamp(0.95rem,1.2vw,1.2rem)] font-semibold leading-snug">
                        <span className="size-1.5 shrink-0 rounded-full bg-[#4f46e5]" />
                        {item.theoryName ?? item.roleName}
                      </p>
                      {item.coreQuestion ? (
                        <p className="mt-1 pl-3.5 text-[clamp(0.78rem,0.95vw,0.98rem)] leading-relaxed text-[#4a4f57]">
                          {item.coreQuestion}
                        </p>
                      ) : null}
                      {item.concepts.length ? (
                        <p className="mt-1 pl-3.5 font-mono text-[11px] tracking-[0.04em] text-[#8b8578]">
                          {item.concepts.join(' · ')}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm leading-relaxed text-[#6e737b]">
                  本幕没有挂理论体角色——先把问题讨论清楚，再回到理论上对号。
                </p>
              )}
            </div>

            {/* 世界刻度：数字先于语言，学生要能当场看到这局的初始条件 */}
            {board.world && board.world.variables.length ? (
              <div className="rounded-2xl border border-[#ddd8cf] bg-white/70 px-6 py-5">
                <h3 className="text-[11px] uppercase tracking-[0.2em] text-[#6e737b]">这局的初始刻度</h3>
                <dl className="mt-3 grid grid-cols-2 gap-x-5 gap-y-2 text-[clamp(0.8rem,1vw,0.95rem)]">
                  {board.world.variables.slice(0, 8).map((item) => (
                    <div key={item.label} className="flex items-baseline justify-between gap-2">
                      <dt className="text-[#4a4f57]">{item.label}</dt>
                      <dd className="font-mono font-semibold tabular-nums text-[#101317]">
                        {item.init}
                        {item.unit ? <span className="ml-0.5 text-[11px] font-normal text-[#6e737b]">{item.unit}</span> : null}
                      </dd>
                    </div>
                  ))}
                </dl>
                {board.world.rounds ? (
                  <p className="mt-3 border-t border-[#e6e1d8] pt-2.5 text-[11.5px] text-[#8b8578]">
                    共 {board.world.rounds} 轮，跑满才能交接
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* 课前材料：投影时可直接打开给学生看 */}
            {board.prep ? (
              <div className="rounded-2xl border border-[#ddd8cf] bg-white/70 px-6 py-5">
                <h3 className="text-[11px] uppercase tracking-[0.2em] text-[#6e737b]">这一幕的课前材料</h3>
                <p className="mt-2.5 text-[clamp(0.9rem,1.1vw,1.05rem)] font-medium leading-snug">{board.prep.title}</p>
                {board.prep.isHtml ? (
                  <Link
                    href={`/embed/media/${board.prep.mediumInstanceId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#101317] px-3.5 py-2 text-[12px] text-white transition hover:bg-[#4f46e5]"
                  >
                    打开给学生看
                    <ExternalLink aria-hidden="true" size={12} />
                  </Link>
                ) : (
                  <p className="mt-2 text-[11.5px] leading-relaxed text-[#8b8578]">
                    这份材料不是网页形态，请从备课台打开。
                  </p>
                )}
              </div>
            ) : null}

            {/* 实时统计：全屏唯一在动的数字。
                不做成黑块——投影仪的对比度普遍偏软，深底白字在大屏上反而比
                浅底深字更糊（尤其是教室后排在开着灯的时候）。
                用一块同色系的浅卡 + 一个大号靛蓝数字，投影上更清楚。 */}
            <div className="mt-auto rounded-2xl border border-[#4f46e5]/25 bg-[#4f46e5]/[0.06] px-6 py-5">
              <h3 className="text-[11px] uppercase tracking-[0.2em] text-[#4f46e5]">此刻</h3>
              <div className="mt-3 grid grid-cols-2 gap-y-3">
                <div>
                  <p className="font-mono text-[clamp(1.7rem,2.8vw,2.6rem)] font-semibold leading-none text-[#4f46e5]">
                    {board.stats.joined}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#4a4f57]">已入场</p>
                </div>
                <div>
                  <p className="font-mono text-[clamp(1.7rem,2.8vw,2.6rem)] font-semibold leading-none text-[#4f46e5]">
                    {board.stats.active}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#4a4f57]">进行中</p>
                </div>
                {board.stats.totalRounds ? (
                  <div className="col-span-2 border-t border-[#4f46e5]/15 pt-3">
                    <p className="font-mono text-[clamp(1.2rem,1.8vw,1.7rem)] font-semibold leading-none text-[#101317]">
                      {board.stats.round} / {board.stats.totalRounds}
                    </p>
                    <p className="mt-1.5 text-[11px] text-[#4a4f57]">多数人所在的轮次</p>
                  </div>
                ) : null}
              </div>
            </div>
          </aside>
        </main>
      ) : null}

      {/* ── 底栏 ── */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eee9e1] px-10 py-3.5 text-[11px] text-[#6e737b]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {board ? (
            <span>
              {board.className}
              {board.courseName ? ` · ${board.courseName}` : ''} · 版式固定，内容来自阶段配置
            </span>
          ) : (
            <span>正在准备…</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing || loading}
            className="flex items-center gap-1.5 rounded-lg border border-[#ddd8cf] bg-white px-3 py-1.5 text-[11px] text-[#101317] transition hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw aria-hidden="true" size={12} className={refreshing ? 'animate-spin' : ''} />
            {refreshing ? '正在重读…' : '重读配置'}
          </button>
          <button
            type="button"
            onClick={close}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] text-[#4a4f57] transition hover:bg-[#f1eee8]"
          >
            <X aria-hidden="true" size={12} />
            退出投影（Esc）
          </button>
        </div>
      </footer>
    </div>
  )
}