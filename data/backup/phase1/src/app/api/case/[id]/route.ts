import { loadCaseBundle, runCasePanel } from '@/core/casereview/service'

export const dynamic = 'force-dynamic'

/**
 * 评审报告导出。
 * 学生交作业时点导出，如果还没评审就就地跑一次——不要在导出按钮上拦人。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const bundle = await loadCaseBundle(id).catch(() => null)
  if (!bundle) return new Response('会话不存在', { status: 404 })

  let result = bundle.review
  if (!result) {
    const outcome = await runCasePanel(id)
    if (!outcome.ok || !outcome.result) return new Response(outcome.error ?? '评审失败', { status: 400 })
    result = outcome.result
  }

  const body = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      mode: bundle.mode.name,
      studentId: bundle.session.student_id,
      studentName: bundle.session.student_name,
      plan: result.plan,
      objective: result.objective,
      economics: result.economics,
      verdict: result.verdict,
      scored: result.scored,
      panel: result.panel,
      chair: result.chair,
      source: result.source,
    },
    null,
    2,
  )
  const filename = encodeURIComponent(`营小理-方案评审-${result.plan.brand}.json`)

  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
      'Cache-Control': 'no-store',
    },
  })
}
