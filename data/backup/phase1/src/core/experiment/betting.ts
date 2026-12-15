// ---------------------------------------------------------------------------
// 判断下注课 · 下注与偏差
//
// 这一课不给结算引擎加任何东西：定价引擎与营销方案引擎照原样跑。
// 它只在两处插进去：
//
//   1. 提交决策之前 —— 必须先有一注（赌哪一群人、转化率落在哪个区间）
//   2. 结算之后     —— 把这一注与实际结果对上，记成一条偏差记录
//
// 偏差的计算是纯函数，不经过模型：
//
//   actual  这一注对应的实际转化率（总体，或该分层）
//   hit     actual 是否落在 [low, high]
//   bias    区间中点 - actual（正数 = 押高了，负数 = 押低了）
//   width   high - low（越小越自信）
//
// 为什么记录 width：区间宽度本身是一项判断。押得太宽（0.4 以上）
// 等于没押，押得太窄（0.05）几乎不可能命中——而一个不敢押的人，
// 恰恰是最需要被这一课看见的人。
// ---------------------------------------------------------------------------

import { asc, eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { newId } from '../util/id'
import {
  BET_WIDTH_MAX, BET_WIDTH_MIN, BETTING_MODE_KEY,
  type Bet, type BetRecord,
} from '../../content/belief-betting-seed'

export { BETTING_MODE_KEY }

/** 一轮的下注是否已登记 */
export interface BetState {
  /** 已结算的下注记录（按轮次） */
  records: BetRecord[]
  /** 当前轮是否已下注（未结算） */
  pending: Bet | null
}

function readBets(session: typeof schema.sessions.$inferSelect): { records: BetRecord[]; pending: Bet | null } {
  const scenario = (session.scenario ?? {}) as { bets?: { records?: BetRecord[]; pending?: Bet | null } }
  const bets = scenario.bets ?? {}
  return {
    records: Array.isArray(bets.records) ? bets.records : [],
    pending: bets.pending ?? null,
  }
}

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

export function validateBet(bet: Bet): string | null {
  if (!Number.isFinite(bet.low) || !Number.isFinite(bet.high)) return '请填写区间的上下界。'
  if (bet.low < 0 || bet.high > 1) return '转化率区间必须在 0% 到 100% 之间。'
  if (bet.high <= bet.low) return '区间上界必须大于下界。'
  const width = bet.high - bet.low
  if (width < BET_WIDTH_MIN) {
    return `区间宽度不得小于 ${(BET_WIDTH_MIN * 100).toFixed(0)} 个百分点——这么窄的区间几乎不可能命中。`
  }
  if (width > BET_WIDTH_MAX) {
    return `区间宽度不得超过 ${(BET_WIDTH_MAX * 100).toFixed(0)} 个百分点——这么宽的区间等于没押。`
  }
  return null
}

// ---------------------------------------------------------------------------
// 登记下注（结算前）
// ---------------------------------------------------------------------------

export async function placeBet(sessionId: string, bet: Bet): Promise<{ ok: boolean; error?: string; bet?: Bet }> {
  const problem = validateBet(bet)
  if (problem) return { ok: false, error: problem }

  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
  if (!session) return { ok: false, error: '会话不存在' }
  if (session.status !== 'active') return { ok: false, error: '会话已结束。' }

  const [mode] = await db.select({ key: schema.modes.key }).from(schema.modes).where(eq(schema.modes.id, session.mode_id)).limit(1)
  if (mode?.key !== BETTING_MODE_KEY) return { ok: false, error: '这一局不是判断下注课。' }

  const scenario = (session.scenario ?? {}) as Record<string, unknown>
  const bets = (scenario.bets ?? {}) as { records?: BetRecord[]; pending?: Bet | null }
  const next = { ...scenario, bets: { ...bets, pending: bet } }
  await db.update(schema.sessions).set({ scenario: next, updated_at: new Date() }).where(eq(schema.sessions.id, sessionId))

  return { ok: true, bet }
}

/**
 * 提交决策前的闸门：这一轮没有下注就不许结算。
 *
 * 这条闸门是这一课成立的前提——如果下注是可选的，
 * 学生会先看结果再回头补一注，偏差恒为零，整堂课失效。
 */
export async function requireBetBeforeRound(sessionId: string, round: number): Promise<string | null> {
  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
  if (!session) return '会话不存在'
  const [mode] = await db.select({ key: schema.modes.key }).from(schema.modes).where(eq(schema.modes.id, session.mode_id)).limit(1)
  if (mode?.key !== BETTING_MODE_KEY) return null
  const { records, pending } = readBets(session)
  if (records.some((record) => record.round === round)) return null
  if (!pending) return '这一轮必须先下注：写下你赌哪一群人、转化率会落在哪个区间，再提交决策。'
  return validateBet(pending)
}

// ---------------------------------------------------------------------------
// 结算下注（结算后）
// ---------------------------------------------------------------------------

/**
 * 把 pending 的那一注与实际结果对上，写成记录。
 *
 * actualStrata 来自结算：总体转化率 + 各分层的转化率。
 * 赌总体（stratum 为 null）就比总体；赌某一层就比那一层——
 * 分层没出现在结算里时退回总体，并在记录里记下「这一层本轮没有数据」。
 */
export async function settlePendingBet(input: {
  sessionId: string
  round: number
  overall: number
  strata: { key: string; label: string; rate: number }[]
}): Promise<BetRecord | null> {
  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, input.sessionId)).limit(1)
  if (!session) return null
  const { records, pending } = readBets(session)
  if (!pending) return null
  if (records.some((record) => record.round === input.round)) return null

  const matched = pending.stratum
    ? input.strata.find((item) => item.key === pending.stratum || item.label === pending.stratum)
    : null
  const actual = matched ? matched.rate : input.overall
  const mid = (pending.low + pending.high) / 2
  const record: BetRecord = {
    round: input.round,
    stratum: pending.stratum,
    low: pending.low,
    high: pending.high,
    actual,
    hit: actual >= pending.low && actual <= pending.high,
    bias: round4(mid - actual),
    width: round4(pending.high - pending.low),
  }

  const scenario = (session.scenario ?? {}) as Record<string, unknown>
  const next = { ...scenario, bets: { records: [...records, record], pending: null } }
  await db.update(schema.sessions).set({ scenario: next, updated_at: new Date() }).where(eq(schema.sessions.id, input.sessionId))

  await db.insert(schema.messages).values({
    id: newId(),
    session_id: input.sessionId,
    stage_key: 'decide',
    role: 'system',
    speaker: 'bet',
    content:
      `第 ${record.round} 轮下注核对：你赌${record.stratum ? `「${labelOf(input.strata, record.stratum)}」` : '总体'}转化率落在 ` +
      `${(record.low * 100).toFixed(1)}%–${(record.high * 100).toFixed(1)}%，实际 ${(record.actual * 100).toFixed(1)}%，` +
      `${record.hit ? '落在区间内' : '没落在区间内'}；区间中点偏差 ${formatBias(record.bias)}，区间宽度 ${(record.width * 100).toFixed(1)} 个百分点。`,
    kind: 'event',
    payload: { bet: record },
  })

  return record
}

function labelOf(strata: { key: string; label: string }[], key: string): string {
  return strata.find((item) => item.key === key)?.label ?? key
}

function formatBias(bias: number): string {
  const points = bias * 100
  if (Math.abs(points) < 0.05) return '几乎为零'
  return `${points > 0 ? '押高' : '押低'} ${Math.abs(points).toFixed(1)} 个百分点`
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

// ---------------------------------------------------------------------------
// 读偏差序列（页面与课程总结共用）
// ===========================================================================

export async function loadBetState(sessionId: string): Promise<BetState> {
  const db = await getDb()
  const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)).limit(1)
  if (!session) return { records: [], pending: null }
  const { records, pending } = readBets(session)
  return { records: [...records].sort((a, b) => a.round - b.round), pending }
}

export interface BetSummary {
  rounds: number
  hits: number
  /** 平均偏差：正数 = 系统性押高 */
  meanBias: number
  /** 偏差绝对值的平均：越小越准 */
  meanAbsError: number
  meanWidth: number
  /** 宽度变化：后一轮减前一轮的绝对值之和，衡量他有没有在调整 */
  widthMovement: number
  /** 一句话结论 */
  reading: string
}

/** 把偏差序列压成一句可核对的结论（确定性，不经过模型） */
export function summarizeBets(records: BetRecord[]): BetSummary {
  if (!records.length) {
    return { rounds: 0, hits: 0, meanBias: 0, meanAbsError: 0, meanWidth: 0, widthMovement: 0, reading: '还没有下注记录。' }
  }
  const hits = records.filter((record) => record.hit).length
  const meanBias = records.reduce((acc, r) => acc + r.bias, 0) / records.length
  const meanAbsError = records.reduce((acc, r) => acc + Math.abs(r.bias), 0) / records.length
  const meanWidth = records.reduce((acc, r) => acc + r.width, 0) / records.length
  let widthMovement = 0
  for (let index = 1; index < records.length; index += 1) {
    widthMovement += Math.abs(records[index].width - records[index - 1].width)
  }

  const direction = Math.abs(meanBias) < 0.02 ? '基本没有系统性偏差' : meanBias > 0 ? '系统性押高' : '系统性押低'
  const widthNote =
    records.length > 1 && widthMovement < 0.02
      ? '区间宽度四轮几乎没变——说明你没有按偏差调整过自信程度。'
      : `区间宽度累计调整 ${(widthMovement * 100).toFixed(1)} 个百分点。`
  const reading =
    `${records.length} 轮里命中 ${hits} 轮，${direction}（平均 ${formatBias(meanBias)}），` +
    `平均绝对误差 ${(meanAbsError * 100).toFixed(1)} 个百分点，平均区间宽度 ${(meanWidth * 100).toFixed(1)} 个百分点。${widthNote}`

  return { rounds: records.length, hits, meanBias: round4(meanBias), meanAbsError: round4(meanAbsError), meanWidth: round4(meanWidth), widthMovement: round4(widthMovement), reading }
}

/** 供教练与课程总结引用的偏差文本 */
export function betsToText(records: BetRecord[], strata: { key: string; label: string }[] = []): string {
  if (!records.length) return '（还没有下注记录）'
  return records
    .map((record) => {
      const target = record.stratum ? `「${labelOf(strata, record.stratum)}」` : '总体'
      return `第 ${record.round} 轮｜${target}｜押 ${(record.low * 100).toFixed(1)}%–${(record.high * 100).toFixed(1)}%｜实际 ${(record.actual * 100).toFixed(1)}%｜${record.hit ? '命中' : '未中'}｜偏差 ${formatBias(record.bias)}｜宽度 ${(record.width * 100).toFixed(1)}`
    })
    .join('\n')
}

/** 读下注相关消息（页面刷新后重建） */
export async function listBetMessages(sessionId: string) {
  const db = await getDb()
  return db.select().from(schema.messages).where(eq(schema.messages.session_id, sessionId)).orderBy(asc(schema.messages.created_at))
}
