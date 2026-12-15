import { readSegment } from '@/core/medium/audio'

export const dynamic = 'force-dynamic'

/** 播放某一句的音频。文件在 data/audio 下，不进数据库 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; seg: string }> }) {
  const { id, seg } = await params
  const index = Number(seg)
  if (!Number.isInteger(index) || index < 0 || index > 999) return new Response('片段序号不合法', { status: 400 })

  const segment = await readSegment(id, index)
  if (!segment) return new Response('音频片段不存在', { status: 404 })

  return new Response(new Uint8Array(segment.data), {
    headers: {
      'Content-Type': segment.mimeType,
      'Content-Length': String(segment.data.byteLength),
      // 音频文件名固定、内容只在重新合成时变，因此可以短缓存
      'Cache-Control': 'private, max-age=300',
    },
  })
}
