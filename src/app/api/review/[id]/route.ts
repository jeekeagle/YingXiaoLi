import { loadSessionBundle } from '@/core/experiment/session-service'
import { buildReview } from '@/core/evaluate/service'
import { exportFileName, toJson, toMarkdown, type ExportMeta } from '@/core/evaluate/export'

export const dynamic = 'force-dynamic'

/**
 * 复盘导出。
 * 导出时若还没有点评，先就地生成一次——学生点「导出」通常是为了交作业，
 * 这时候弹一句「请先去生成复盘」是最差的体验。
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const format = new URL(request.url).searchParams.get('format') === 'json' ? 'json' : 'md'

  let bundle
  try {
    bundle = await loadSessionBundle(id)
  } catch {
    return new Response('会话不存在', { status: 404 })
  }

  let review
  try {
    review = await buildReview(id)
  } catch (error) {
    return new Response(error instanceof Error ? error.message : '复盘生成失败', { status: 400 })
  }

  const meta: ExportMeta = {
    modeName: bundle.mode.name,
    studentName: bundle.session.student_name ?? bundle.session.student_id,
    studentId: bundle.session.student_id,
    sessionId: bundle.session.id,
    seed: bundle.session.seed,
    problem: bundle.session.problem,
    startedAt: bundle.session.created_at?.toISOString?.() ?? undefined,
    finishedAt: bundle.session.updated_at?.toISOString?.() ?? undefined,
  }

  const body = format === 'json' ? toJson(meta, review) : toMarkdown(meta, review)
  const filename = encodeURIComponent(exportFileName(meta, format))

  return new Response(body, {
    headers: {
      'Content-Type': format === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
      'Cache-Control': 'no-store',
    },
  })
}
