// ---------------------------------------------------------------------------
// 教学设计附件：把教师上传的资料（教材 PDF / 上课本 Word / 文本）读成纯文本
//
// 教师备课最自然的一步是把上课要用的那一章、那一节直接丢进来，让智能体照着
// 资料写目标与环节。这里只做一件事：把文件变成可读的文字，交给 design_planner。
//
// 三条边界：
//   · 读不出来就如实说读不出来（扫描版 PDF、图片），不假装读过——
//     否则智能体会按「没给资料」写一份通用稿，教师却以为它读过了教材。
//   · 只存提取出来的正文，不存原始二进制：课堂备课不需要回放原文件，
//     存一份正文够起草、够教师回看，也不会把数据目录撑大。
//   · 长度有上限：单份 20000 字、送进模型前再按总预算裁剪，超出时在
//     note 里写明「已节选」，教师知道模型看到的是哪一段。
// ---------------------------------------------------------------------------

import mammoth from 'mammoth'
import { extractText, getDocumentProxy } from 'unpdf'
import type { DesignAttachmentKind } from '../types'

/** 单个附件上限 15MB：一本教材的一章足够，再大就该拆章上传 */
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
/** 一次课最多保留 8 份附件 */
export const MAX_ATTACHMENTS = 8
/** 单份附件提取正文的保留上限 */
export const MAX_TEXT_PER_FILE = 20_000
/** 送进设计智能体的资料总预算（按附件顺序分配） */
export const MAX_MATERIALS_FOR_AGENT = 9_000
/** 每份附件送进智能体的上限 */
export const MAX_TEXT_PER_MATERIAL = 3_000

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|html?|xml|rtf)$/i
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|heic)$/i

export function attachmentKind(name: string, mime: string): DesignAttachmentKind {
  const lower = name.toLowerCase()
  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'pdf'
  if (lower.endsWith('.docx') || mime.includes('wordprocessingml')) return 'docx'
  if (TEXT_EXT.test(lower) || mime.startsWith('text/')) return 'txt'
  if (IMAGE_EXT.test(lower) || mime.startsWith('image/')) return 'image'
  return 'other'
}

/** 把零碎的换行、多余空白收敛成适合阅读与送模型的段落 */
function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export interface ExtractedAttachment {
  kind: DesignAttachmentKind
  text: string
  chars: number
  note: string | null
}

export async function extractAttachmentText(input: {
  name: string
  mime: string
  data: Uint8Array
}): Promise<ExtractedAttachment> {
  const kind = attachmentKind(input.name, input.mime)

  if (kind === 'txt') {
    const decoded = cleanText(new TextDecoder('utf-8').decode(input.data))
    return withCap(kind, decoded)
  }

  if (kind === 'docx') {
    try {
      const result = await mammoth.extractRawText({ buffer: Buffer.from(input.data) })
      return withCap(kind, cleanText(result.value ?? ''))
    } catch (error) {
      return {
        kind,
        text: '',
        chars: 0,
        note: `这份 Word 读不出来（${error instanceof Error ? error.message.slice(0, 60) : '格式异常'}），请另存为 PDF 或 TXT 再上传。`,
      }
    }
  }

  if (kind === 'pdf') {
    try {
      const pdf = await getDocumentProxy(new Uint8Array(input.data))
      const result = await extractText(pdf, { mergePages: true })
      const raw = Array.isArray(result.text) ? result.text.join('\n') : result.text
      const cleaned = cleanText(raw ?? '')
      if (cleaned.length < 20) {
        return {
          kind,
          text: '',
          chars: 0,
          note: '这份 PDF 没有提取到文字（可能是扫描图片或特殊字体编码），请把要用的段落复制成文字，或换一份可复制文字的 PDF / Word。',
        }
      }
      return withCap(kind, cleaned)
    } catch (error) {
      return {
        kind,
        text: '',
        chars: 0,
        note: `这份 PDF 解析失败（${error instanceof Error ? error.message.slice(0, 60) : '文件可能损坏'}），请另存为 TXT 或换一份文件再试。`,
      }
    }
  }

  if (kind === 'image') {
    return {
      kind,
      text: '',
      chars: 0,
      note: '图片暂不支持自动识别文字：如果图里有教材内容，请把关键段落打出来，或上传 PDF / Word 版本。',
    }
  }

  return {
    kind,
    text: '',
    chars: 0,
    note: '暂不支持这种文件格式，请上传 PDF、Word（.docx）、TXT / Markdown 或 CSV。',
  }
}

function withCap(kind: DesignAttachmentKind, cleaned: string): ExtractedAttachment {
  if (!cleaned) {
    return { kind, text: '', chars: 0, note: '文件里没有读到文字内容。' }
  }
  if (cleaned.length > MAX_TEXT_PER_FILE) {
    return {
      kind,
      text: cleaned.slice(0, MAX_TEXT_PER_FILE),
      chars: cleaned.length,
      note: `全文约 ${cleaned.length.toLocaleString('zh-CN')} 字，已保留前 ${MAX_TEXT_PER_FILE.toLocaleString('zh-CN')} 字用于备课；后面的章节请拆分后再上传。`,
    }
  }
  return { kind, text: cleaned, chars: cleaned.length, note: null }
}

/**
 * 把附件列表拼成设计智能体的「参考资料」变量。
 *
 * 每份最多 3000 字、总计 9000 字：教材一章常常上万字，整本塞给模型既超预算
 * 又会淹没这次课真正要用的那一段。按上传顺序分配预算，并在被截断的文件上
 * 标明「节选」，让模型知道它看到的是节选、别假装读完了全书。
 */
export function describeMaterials(
  attachments: { name: string; text: string; chars: number; note?: string | null }[],
): { text: string; usedFiles: number; usedChars: number } {
  if (!attachments.length) return { text: '（没有上传附加文件）', usedFiles: 0, usedChars: 0 }

  const blocks: string[] = []
  let budget = MAX_MATERIALS_FOR_AGENT
  let usedFiles = 0
  let usedChars = 0

  attachments.forEach((file, index) => {
    if (budget <= 0) return
    const body = file.text.trim()
    if (!body) {
      blocks.push(`附件 ${index + 1}《${file.name}》：未提取到文字${file.note ? `（${file.note}）` : ''}`)
      return
    }
    const limit = Math.min(MAX_TEXT_PER_MATERIAL, budget)
    const excerpt = body.slice(0, limit)
    const cut = excerpt.length < body.length
    blocks.push(
      `附件 ${index + 1}《${file.name}》（${cut ? `节选前 ${excerpt.length} 字 / 全文约 ${file.chars} 字` : `全文 ${file.chars} 字`}）：\n${excerpt}`,
    )
    budget -= excerpt.length
    usedFiles += 1
    usedChars += excerpt.length
  })

  return { text: blocks.join('\n\n'), usedFiles, usedChars }
}
