import Link from 'next/link'
import { notFound } from 'next/navigation'
import { listMessages, loadSessionBundle, stageAcceptsDecision, CAMPAIGN_ENGINE } from '@/core/experiment/session-service'
import { loadBetState, summarizeBets } from '@/core/experiment/betting'
import { BETTING_MODE_KEY } from '@/content/belief-betting-seed'
import { listCoachTurns } from '@/core/experiment/coach'
import { listSummaryTakeaways, resolveObjectives } from '@/core/summary/course-summary'
import { SUMMARY_STAGE_KEY } from '@/content/learning-objectives'
import type { CourseSummary, SummaryTakeaway } from '@/core/summary/course-summary'
import type { WorldState } from '@/core/types'
import { PinnedAgents } from '@/app/_components/pinned-agents'
import { Workbench } from './workbench'
import { CampaignWorkbench } from './campaign-workbench'
import { StagePanel } from './stage-panel'
import { ObjectivesCard } from './objectives-card'
import { CourseSummaryView } from './course-summary'
import { BetPanel, BetSummaryView } from './bet-panel'

export const dynamic = 'force-dynamic'

export default async function ExperimentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let bundle
  try {
    bundle = await loadSessionBundle(id)
  } catch {
    notFound()
  }
  const messages = await listMessages(id)
  const coachTurns = await listCoachTurns(id).catch(() => [])
  const state = (bundle.session.world_state ?? { round: 0, variables: {}, history: [] }) as WorldState
  const totalRounds = bundle.world?.rounds ?? 4
  const isCampaign = bundle.world?.engine === CAMPAIGN_ENGINE

  const finished = bundle.session.status === 'completed' || state.round >= totalRounds
  const acceptsDecision = stageAcceptsDecision(bundle.stage)
  // 轮次是全局的（world_state 不按阶段重置），所以「还差几轮」按总轮次算：
  // 带人群的阶段跑满全部轮次才能交接。
  const roundsLeft = Math.max(0, totalRounds - state.round)

  // 学习目标：模式里声明的，课前就摆出来；课程总结那一幕要拿它逐条回扣
  const objectives = resolveObjectives(bundle.mode as { key?: string; objectives?: unknown })
  const isSummaryStage = bundle.stage?.key === SUMMARY_STAGE_KEY
  const summary = (bundle.session.summary ?? null) as CourseSummary | null
  const takeaways: SummaryTakeaway[] = isSummaryStage ? await listSummaryTakeaways(id).catch(() => []) : []

  // 判断下注课：下注面板与偏差结论。
  // 面板只在本阶段真的能提交决策时出现——情境页让学生读题，那一幕不该逼他先押一注。
  const isBetting = bundle.mode.key === BETTING_MODE_KEY
  const betState = isBetting ? await loadBetState(id).catch(() => ({ records: [], pending: null })) : null
  const betSummary = betState ? summarizeBets(betState.records) : null
  const betStrata = Object.entries(bundle.strataLabels).map(([key, label]) => ({ key, label }))

  const view = {
    sessionId: id,
    status: bundle.session.status,
    scenario: bundle.scenario,
    state,
    totalRounds,
    crowdSize: bundle.crowd.length,
    stageGuidance: bundle.stage?.guidance ?? '',
    acceptsDecision,
    messages: messages
      // 教练问答由 StagePanel 单独渲染（要连学生的原文一起显示），这里不重复进时间线
      .filter((message) => message.kind !== 'coach')
      .map((message) => ({
        id: message.id,
        role: message.role,
        speaker: message.speaker,
        content: message.content,
        kind: message.kind,
        payload: message.payload as Record<string, unknown> | null,
      })),
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 lg:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/experiment" className="text-sm text-indigo-700 hover:underline">
            ← 虚拟教学实验
          </Link>
          <h1 className="mt-2 text-2xl">{bundle.mode.name}</h1>
          <p className="mt-2 text-sm text-gray-500">
            学生 {bundle.session.student_name ?? bundle.session.student_id} · 种子 {bundle.session.seed} ·{' '}
            {bundle.session.status === 'completed' ? '已完成' : '进行中'}
          </p>
        </div>
        <div className="soft-badge bg-indigo-50 text-indigo-800">
          第 {Math.min(state.round + 1, totalRounds)} / {totalRounds} 轮
        </div>
      </header>

      {/* 学习目标：课一开始就摆出来，学生才知道这场实验的任务不是「把利润调高」。
          课程总结那一幕不显示——那一幕要的是回扣目标，不是再读一遍。 */}
      {!isSummaryStage ? (
        <ObjectivesCard
          objectives={objectives}
          stageKey={bundle.stage?.key ?? null}
          stageTitle={bundle.stage?.title ?? ''}
          defaultOpen={bundle.session.current_stage === 0}
        />
      ) : null}

      {/* 阶段面板：步骤条、阶段介质、教练问答、阶段交接。
          单阶段模式（只有一步）不显示——一条只有一项的步骤条是纯噪音。 */}
      {bundle.stages.length > 1 ? (
        <StagePanel
          sessionId={id}
          currentIndex={bundle.session.current_stage}
          stages={bundle.stages.map((stage) => ({
            key: stage.key,
            title: stage.title,
            guidance: stage.guidance ?? '',
            presentation: stage.presentation ?? 'chat',
            transition: stage.transition ?? 'student',
            media: stage.media ?? [],
          }))}
          media={bundle.media.map((item) => ({
            id: item.id,
            stageKey: item.stageKey,
            mediumKey: item.mediumKey,
            mediumName: item.mediumName,
            title: item.title,
            container: item.container,
            status: item.status,
            error: item.error,
            html: item.html,
            json: item.json,
            generatedAt: item.generatedAt,
            agentKey: item.agentKey,
            styleKey: item.styleKey,
          }))}
          coachAgentKey={bundle.coachAgentKey}
          coachTurns={coachTurns}
          acceptsDecision={acceptsDecision}
          roundsLeft={roundsLeft}
          finished={finished}
        />
      ) : null}

      {/* 判断下注课：下注必须在决策之前，所以这块面板排在工作台上面。
          轮次用 state.round + 1 —— 第几轮的下注还没结算，就是当前这一轮。 */}
      {isBetting && betState && acceptsDecision && !finished ? (
        <BetPanel
          sessionId={id}
          round={state.round + 1}
          totalRounds={totalRounds}
          strata={betStrata}
          pending={betState.pending}
          records={betState.records}
        />
      ) : null}

      {/* 偏差序列：只要有已结算的记录就摆出来，复盘与总结两幕都要看它 */}
      {isBetting && betSummary && betState && betState.records.length ? (
        <BetSummaryView reading={betSummary.reading} />
      ) : null}

      {isSummaryStage ? (
        <CourseSummaryView
          sessionId={id}
          modeName={bundle.mode.name}
          objectives={objectives}
          summary={summary}
          takeaways={takeaways}
        />
      ) : isCampaign ? (
        <CampaignWorkbench {...view} />
      ) : (
        <Workbench {...view} />
      )}

      <PinnedAgents versions={bundle.session.agent_versions} sessionId={id} className="mt-6" />
    </main>
  )
}
