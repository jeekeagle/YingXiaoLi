// ---------------------------------------------------------------------------
// 演示执行器：把剧本的一步变成真实动作
//
// 这里不复制任何结算逻辑——每一步都调用学生端用的同一套服务：
// createSession / submitRound / advanceStage / askCoach。
// 演示和上课走的是同一条路，所以演示时看到的数字就是真实结算出来的数字。
//
// 演示状态存在 system_configs 里，不寄生在会话上。
//
// 第一版把进度塞进 sessions.scenario._demo，结果「从头再来」删掉会话时，
// 进度跟着一起没了——演示台再点「下一步」，状态回到第 0 步却以为已经走完，
// 直接报「剧本已经走完」。演示台是现场用的，不能有这种自锁。
//
// 放进系统配置表还有个好处：刷新页面、换浏览器都能接着上一步继续。
// ---------------------------------------------------------------------------

import { eq } from 'drizzle-orm'
import { getDb, schema } from '../../db/client'
import { createSession, submitRound, advanceStage, loadSessionBundle } from './session-service'
import { askCoach } from './coach'
import { PLATFORM_TENANT_ID } from '../../db/schema'
import type { DemoScript, DemoStep } from '../../content/demo-scripts'

/** 演示进度：第几步、对应哪个会话 */
export interface DemoState {
  scriptKey: string
  stepIndex: number
  sessionId?: string
  /** 已执行步骤的简短回执，演示台上显示「刚才发生了什么」 */
  log: string[]
  /** 最后一次执行的结果摘要 */
  lastResult?: string
  error?: string
}

const stateKey = (scriptKey: string) => `demo:${scriptKey}`

async function readDemoState(scriptKey: string): Promise<DemoState | null> {
  const db = await getDb()
  const [row] = await db
    .select({ value: schema.systemConfigs.value })
    .from(schema.systemConfigs)
    .where(eq(schema.systemConfigs.key, stateKey(scriptKey)))
    .limit(1)
  const raw = row?.value
  if (!raw || typeof raw !== 'object') return null
  return raw as DemoState
}

async function writeDemoState(state: DemoState): Promise<void> {
  const db = await getDb()
  await db
    .insert(schema.systemConfigs)
    .values({
      id: crypto.randomUUID(),
      tenant_id: PLATFORM_TENANT_ID,
      key: stateKey(state.scriptKey),
      value: state,
      description: '演示台进度',
    })
    .onConflictDoUpdate({
      target: [schema.systemConfigs.tenant_id, schema.systemConfigs.key],
      set: { value: state, updated_at: new Date() },
    })
}

/** 演示进度：按剧本 key 读 */
export async function findDemoState(scriptKey: string): Promise<DemoState | null> {
  return readDemoState(scriptKey)
}

/** 重新开始：删掉旧会话与进度，下一步从 start 走 */
export async function resetDemo(scriptKey: string): Promise<void> {
  const existing = await readDemoState(scriptKey)
  const db = await getDb()

  if (existing?.sessionId) {
    const sessionId = existing.sessionId
    // 阶段介质没有 session_id 外键，是靠 sessions.media_map 指向的，
    // 所以要先把 id 读出来再删，否则介质会变成谁也找不到的孤儿。
    const [session] = await db
      .select({ mediaMap: schema.sessions.media_map })
      .from(schema.sessions)
      .where(eq(schema.sessions.id, sessionId))
      .limit(1)
    const map = (session?.mediaMap ?? {}) as Record<string, string>
    for (const instanceId of Object.values(map)) {
      await db.delete(schema.mediumInstances).where(eq(schema.mediumInstances.id, instanceId))
    }
    await db.delete(schema.messages).where(eq(schema.messages.session_id, sessionId))
    await db.delete(schema.sessions).where(eq(schema.sessions.id, sessionId))
  }

  await db.delete(schema.systemConfigs).where(eq(schema.systemConfigs.key, stateKey(scriptKey)))
}

export interface StepOutcome {
  ok: boolean
  error?: string
  /** 这一步执行后发生了什么（演示台显示） */
  summary: string
  /** 下一状态 */
  state: DemoState
}

/**
 * 执行剧本的当前一步。
 *
 * 每种 kind 走真实服务：
 *   start    → createSession（开局、登记第一幕介质）
 *   advance  → advanceStage（交接、登记下一幕介质）
 *   submit   → submitRound（结算、发声、理论、归因）
 *   coach    → askCoach（教练问答）
 *   talk/done → 什么都不做，只推进进度
 *
 * 失败时**不推进** stepIndex：演示台上点「下一步」还能重试，不会因为一次网络抖动
 * 就把整场演示卡死在半路。
 */
export async function runDemoStep(script: DemoScript): Promise<StepOutcome> {
  const existing = await findDemoState(script.key)
  const state: DemoState = existing ?? { scriptKey: script.key, stepIndex: 0, log: [] }
  const step = script.steps[state.stepIndex]
  if (!step) return { ok: false, error: '剧本已经走完。', summary: '演示结束。', state }

  const advance = (summary: string, sessionId?: string): StepOutcome => ({
    ok: true,
    summary,
    state: {
      ...state,
      sessionId: sessionId ?? state.sessionId,
      stepIndex: state.stepIndex + 1,
      log: [...state.log, `${step.title}｜${summary}`],
      lastResult: summary,
      error: undefined,
    },
  })

  const fail = (error: string): StepOutcome => ({
    ok: false,
    error,
    summary: error,
    state: { ...state, error, lastResult: error },
  })

  try {
    switch (step.kind) {
      case 'start': {
        const sessionId = await createSession({
          modeKey: script.modeKey,
          studentId: script.studentId,
          studentName: script.studentName,
          scenario: script.scenario,
        })
        const next = advance('已开局，进入第一幕。', sessionId)
        await writeDemoState(next.state)
        return next
      }

      case 'advance': {
        if (!state.sessionId) return fail('还没有开局，先执行第一步。')
        const result = await advanceStage(state.sessionId)
        if (!result.ok) return fail(result.error ?? '交接失败。')
        const warnings = result.warnings?.length ? `（${result.warnings.join('；')}）` : ''
        const next = advance(`已进入「${result.stageKey}」。${warnings}`)
        await writeDemoState(next.state)
        return next
      }

      case 'submit': {
        if (!state.sessionId) return fail('还没有开局，先执行第一步。')
        if (!step.plan) return fail('这一步的剧本没有配方案。')
        const result = await submitRound(state.sessionId, step.plan)
        if (!result.ok) return fail(result.error ?? '提交失败。')
        const conversion = result.metrics ? `${(result.metrics.conversionRate * 100).toFixed(1)}%` : '—'
        const profit = result.metrics ? result.metrics.profit : 0
        const reasons = result.campaign?.reasons?.length
          ? `流失归因：${result.campaign.reasons.slice(0, 3).map((item) => `${item.label} ${item.count} 人`).join('、')}`
          : ''
        const next = advance(`转化率 ${conversion}，利润 ${profit}。${reasons}`)
        await writeDemoState(next.state)
        return next
      }

      case 'coach': {
        if (!state.sessionId) return fail('还没有开局，先执行第一步。')
        if (!step.studentText) return fail('这一步的剧本没有配学生判断。')
        const result = await askCoach({ sessionId: state.sessionId, studentText: step.studentText })
        if (!result.ok || !result.turn) return fail(result.error ?? '教练没有回应。')
        const next = advance(`教练判定：${result.turn.verdict}。${result.turn.degraded ? '（降级回应）' : ''}`)
        await writeDemoState(next.state)
        return next
      }

      case 'talk':
      case 'done': {
        if (!state.sessionId) return fail('还没有开局，先执行第一步。')
        const next = advance(step.kind === 'done' ? '演示结束。' : '停在这里讲解。')
        await writeDemoState(next.state)
        return next
      }
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : '执行失败')
  }
}

/** 演示台渲染用：当前进度 + 下一步是什么 */
export async function loadDemoView(script: DemoScript): Promise<{
  state: DemoState
  currentStep: DemoStep | null
  session: Awaited<ReturnType<typeof loadSessionBundle>> | null
}> {
  const state = (await findDemoState(script.key)) ?? { scriptKey: script.key, stepIndex: 0, log: [] }
  const session = state.sessionId ? await loadSessionBundle(state.sessionId).catch(() => null) : null
  return { state, currentStep: script.steps[state.stepIndex] ?? null, session }
}
