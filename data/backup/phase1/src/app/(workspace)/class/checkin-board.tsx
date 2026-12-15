'use client'

// ---------------------------------------------------------------------------
// 上课台（客户端）
//
// 这一屏是给「已经站在讲台前」的老师用的，所以它只做三件事：
//   1. 找到今天要上的那个班、那门课
//   2. 把码发出来，并且能投到投影上让学生扫
//   3. 下课时把码关掉
//
// 三个刻意的取舍：
//
// · 二维码内联成 SVG 而不是图片。投影仪把 150px 的码拉宽到两米，
//   位图会糊成一片，学生要举着手机来回找角度；矢量放大多少都清楚。
//
// · 「全屏投影」是一个真正的全屏层，不是把页面上的码放大。
//   教室里的实际动作是：点一下，二维码退到右上角，主体显示这一堂课此刻的
//   进度、关键讨论问题、当堂互动与要形成的理论内容——学生扫完码，抬头仍有东西可看。
//
// · 复制链接有兜底。教室里多半是 http://192.168.x.x:3100，
//   这不是安全上下文，navigator.clipboard 是 undefined ——
//   不兜底的话老师点「复制」什么都不会发生，也不会报错。
// ---------------------------------------------------------------------------

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowUpRight,
  Check,
  Copy,
  Loader2,
  Maximize2,
  MessageSquare,
  QrCode,
  Radio,
  TriangleAlert,
  UserCheck,
  X,
} from 'lucide-react'
import { closeCheckinAction, openCheckinAction, type CheckinPayload } from './actions'
import { ProjectionScreen } from './projection-screen'

export interface LiveCheckin extends CheckinPayload {
  qrSvg: string
  url: string
}

export interface CheckinSlot {
  classId: string
  /** 这一次课（topics.id）。发码绑的是课次，不是模式 */
  topicId: string
  /** 「第 3 次课 · 价格与销量」这样的标签 */
  lessonLabel: string
  modeName: string
  live: LiveCheckin | null
}

/**
 * 排了课但发不了码的课次（理论对话、方案评审）。
 *
 * 它们不在发码列表里，但必须出现在页面上：教师排了 8 次课、这里只看到 6 次，
 * 只会以为排课丢了——「看不见」和「不能发码」是两件事，不该混成一件。
 */
export interface UnscannableLesson {
  topicId: string
  lessonLabel: string
  modeName: string
  /** 学生端入口：这类课要学生自己带东西进来（一个问题 / 一份方案），扫码进来是空表单 */
  entryHref: string
}

export interface ClassEnvelope {
  id: string
  name: string
  courseName: string | null
  term: string | null
  code: string
  slots: CheckinSlot[]
  /** 这门课里排了、但不能扫码直通的课次 */
  unscannable: UnscannableLesson[]
  /** 待批准入班申请：不批，学生扫了也进不来 */
  pending: number
  /** 待认领的访客：课后要把他们并到真实学生身上 */
  guests: number
  /** 进行中的局（sessions.status = active） */
  running: number
}

/** 复制到剪贴板。非安全上下文（局域网 http）下 clipboard 不存在，退回 execCommand。 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 落到下面的兜底：用户拒绝了权限、或浏览器不支持
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export function CheckinBoard({ classes, canOpen }: { classes: ClassEnvelope[]; canOpen: boolean }) {
  // key = `${classId}|${modeKey}`；本地覆盖服务端下发的 live，发码后不刷新整页就能看到二维码
  const [opened, setOpened] = useState<Record<string, LiveCheckin | null>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState<string | null>(null)
  const [projecting, setProjecting] = useState<LiveCheckin | null>(null)

  // 投影层开着的时候按 Esc 退出：老师手上可能只有遥控笔
  useEffect(() => {
    if (!projecting) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProjecting(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [projecting])

  const keyOf = (slot: CheckinSlot) => `${slot.classId}|${slot.topicId}`

  // opened 里存过就认本地那份——发码之后不刷新整页也要立刻看到二维码；
  // 关码后存的是 null，不能写成 `?? slot.live`，否则关掉之后码会从服务端快照里「复活」。
  const liveOf = (slot: CheckinSlot): LiveCheckin | null => {
    const key = keyOf(slot)
    return key in opened ? opened[key] : slot.live
  }

  const handleOpen = async (slot: CheckinSlot) => {
    const key = keyOf(slot)
    setBusy(key)
    setErrors((prev) => ({ ...prev, [key]: '' }))
    const result = await openCheckinAction({ classId: slot.classId, topicId: slot.topicId })
    setBusy(null)
    if (result.error || !result.checkin) {
      setErrors((prev) => ({ ...prev, [key]: result.error ?? '发码失败' }))
      return
    }
    setOpened((prev) => ({
      ...prev,
      [key]: {
        ...result.checkin!,
        qrSvg: result.qrSvg ?? '',
        url: result.url ?? '',
      },
    }))
  }

  const handleClose = async (slot: CheckinSlot, checkin: LiveCheckin) => {
    const key = keyOf(slot)
    setBusy(key)
    const result = await closeCheckinAction({ classId: slot.classId, checkinId: checkin.id })
    setBusy(null)
    if (result.error) {
      setErrors((prev) => ({ ...prev, [key]: result.error! }))
      return
    }
    setOpened((prev) => ({ ...prev, [key]: null }))
    setProjecting(null)
  }

  const handleCopy = async (slot: CheckinSlot, checkin: LiveCheckin) => {
    const ok = await copyText(checkin.url)
    const key = keyOf(slot)
    if (!ok) {
      setErrors((prev) => ({ ...prev, [key]: `复制失败，请手动复制：${checkin.url}` }))
      return
    }
    setCopied(key)
    setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800)
  }

  return (
    <>
      <div className="grid gap-5">
        {classes.map((item) => (
          <section key={item.id} className="soft-card p-5">
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="flex flex-wrap items-center gap-2 text-base">
                  <Link href={`/teach/classes/${item.id}`} className="hover:text-indigo-700 hover:underline">
                    {item.name}
                  </Link>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-normal text-slate-500">
                    {item.code}
                  </code>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {[item.courseName, item.term].filter(Boolean).join(' · ') || '未填课程信息'}
                </p>
              </div>

              {/* 三个数字都是「不做就会卡住这节课」的事，所以放在班里而不是页面顶部汇总：
                  老师站在这节课面前，要看的是这个班现在有几个人没进来。 */}
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                {item.pending ? (
                  <Link
                    href={`/teach/classes/${item.id}`}
                    className="flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-amber-800 hover:bg-amber-100"
                  >
                    <UserCheck aria-hidden="true" size={12} />
                    待批准 {item.pending}
                  </Link>
                ) : null}
                {item.guests ? (
                  <Link
                    href={`/teach/classes/${item.id}#guests`}
                    className="flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-indigo-800 hover:bg-indigo-100"
                  >
                    <Radio aria-hidden="true" size={12} />
                    待认领访客 {item.guests}
                  </Link>
                ) : null}
                <span className="text-slate-500">
                  {item.running ? `进行中 ${item.running} 局` : '还没有进行中的局'}
                </span>
              </div>
            </header>

            <div className="mt-4 grid gap-3">
              {item.slots.map((slot) => {
                const key = keyOf(slot)
                const live = liveOf(slot)
                const working = busy === key
                const error = errors[key]

                return (
                  <div key={key} className="rounded-xl border border-slate-200/80 bg-white/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{slot.lessonLabel}</p>
                        <p className="truncate text-[11px] text-slate-500">{slot.modeName}</p>
                        <p className="text-[11px] text-slate-500">
                          {live ? `签到码 ${live.code} · 学生在扫` : '还没有发码'}
                        </p>
                      </div>

                      {canOpen ? (
                        live ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setProjecting(live)}
                              className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                            >
                              <Maximize2 aria-hidden="true" size={13} />
                              全屏投影
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopy(slot, live)}
                              className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs"
                            >
                              {copied === key ? (
                                <Check aria-hidden="true" size={13} className="text-emerald-600" />
                              ) : (
                                <Copy aria-hidden="true" size={13} />
                              )}
                              {copied === key ? '已复制' : '复制链接'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleClose(slot, live)}
                              disabled={working}
                              className="soft-btn min-h-9 px-3 text-xs text-red-700"
                            >
                              {working ? <Loader2 aria-hidden="true" size={13} className="animate-spin" /> : <X aria-hidden="true" size={13} />}
                              下课关码
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpen(slot)}
                            disabled={working}
                            className="soft-btn soft-btn-primary min-h-9 px-3 text-xs"
                          >
                            {working ? (
                              <Loader2 aria-hidden="true" size={13} className="animate-spin" />
                            ) : (
                              <QrCode aria-hidden="true" size={13} />
                            )}
                            发码上课
                          </button>
                        )
                      ) : (
                        <span className="text-xs text-slate-400">只读</span>
                      )}
                    </div>

                    {live ? (
                      <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3">
                        {/* 码本身也给老师看一眼：投影出问题的时候，可以让班长对着这张图扫 */}
                        <div
                          className="w-[104px] shrink-0 [&_svg]:h-auto [&_svg]:w-full"
                          dangerouslySetInnerHTML={{ __html: live.qrSvg }}
                        />
                        <div className="min-w-0">
                          <p className="font-mono text-2xl tracking-[0.3em] text-slate-900">{live.code}</p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            学生扫码，或打开{' '}
                            <span className="font-mono text-slate-700">{live.url}</span> 手输这 6 位码。
                          </p>
                          {live.expiresAt ? (
                            <p className="mt-1 text-[11px] text-slate-400">
                              {new Date(live.expiresAt).toLocaleString('zh-CN', {
                                month: 'numeric',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              自动失效
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ) : null}

                    {error ? (
                      <p className="mt-2 flex items-start gap-1.5 text-[11px] text-red-700" role="alert">
                        <TriangleAlert aria-hidden="true" size={12} className="mt-0.5 shrink-0" />
                        {error}
                      </p>
                    ) : null}
                  </div>
                )
              })}
            </div>

            {/* 排了课但发不了码的课次：不能藏起来。教师看到「8 次课只列了 6 次」
                只会以为排课丢了；写清楚为什么没有码、学生从哪进，才是真的在帮忙。 */}
            {item.unscannable.length ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <MessageSquare aria-hidden="true" size={13} />
                  这门课里还有 {item.unscannable.length} 次课不发码
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  这几种课要学生自己带东西进来（先提一个问题、先交一份方案），扫码进来只会看到一个空表单。
                  上课时把下面的入口发给学生即可，材料同样已经备好。
                </p>
                <ul className="mt-2.5 grid gap-2">
                  {item.unscannable.map((lesson) => (
                    <li
                      key={lesson.topicId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-2"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-slate-800">{lesson.lessonLabel}</span>
                        <span className="block truncate text-[11px] text-slate-500">{lesson.modeName}</span>
                      </span>
                      <span className="flex items-center gap-3">
                        <Link
                          href={`/prep/${lesson.topicId}`}
                          className="text-[11px] text-slate-500 hover:text-indigo-700 hover:underline"
                        >
                          看材料册
                        </Link>
                        <Link
                          href={lesson.entryHref}
                          className="soft-btn soft-btn-secondary min-h-8 px-2.5 text-[11px]"
                        >
                          学生端入口
                          <ArrowUpRight aria-hidden="true" size={12} />
                        </Link>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ))}
      </div>

      {/* 投影屏：二维码退到右上角，主体是这一堂课此刻该看的内容。
          码与内容一起投在教室大屏上：学生扫完码，抬头仍有东西可看。 */}
      {projecting ? <ProjectionScreen live={projecting} onClose={() => setProjecting(null)} /> : null}
    </>
  )
}
