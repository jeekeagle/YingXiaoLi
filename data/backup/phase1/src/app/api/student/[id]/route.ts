import { exportStudentRecords } from '@/core/student/service'

export const dynamic = 'force-dynamic'

/**
 * 学号归档导出。
 *
 * 用途只有一个：学期末教师要把某位学生的全部记录拿走存档。
 * 因此这里给的是原始数据（会话 + 全部消息），不是排版好的报告；
 * 报告在 /experiment/[id]/review 里导出，两者不要混为一谈。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const studentId = decodeURIComponent(id).trim()
  if (!studentId) return new Response('学号为空', { status: 400 })

  let records
  try {
    records = await exportStudentRecords(studentId)
  } catch (error) {
    return new Response(error instanceof Error ? error.message : '读取失败', { status: 500 })
  }

  const body = JSON.stringify(
    { exportedAt: new Date().toISOString(), ...records },
    (_key, value) => (typeof value === 'bigint' ? Number(value) : value),
    2,
  )
  const filename = encodeURIComponent(`营小理-${studentId}-全部记录.json`)

  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
      'Cache-Control': 'no-store',
    },
  })
}
