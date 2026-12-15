'use server'

// ---------------------------------------------------------------------------
// 教学设计的服务端动作
//
// 四件：保存教师编辑后的设计、让智能体起草一份（只读不写）、
// 上传附加资料（教材 / 上课本）、移除一份附件。
//
// 为什么起草不直接落库：模型写的稿子必须经过教师过目——他点「保存」才写进
// topics.design。起草动作只回一份收口后的草稿，界面把它填进编辑器，
// 教师改完再保存。这样库里永远只存教师认可过的版本。
//
// 附件单独存 topics.design_inputs：换一份资料重新起草，不会冲掉已保存的设计。
// 附件提取出的正文随每次起草送进 design_planner，教师不用把教材抄进输入框。
//
// 四个动作都要 medium.generate：助教（只读角色）能看这一页，不能改。
// ---------------------------------------------------------------------------

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/core/auth/context'
import { logAdminAction } from '@/core/auth/audit'
import {
  addDesignAttachment,
  draftDesign,
  removeDesignAttachment,
  saveDesign,
} from '@/core/course/design'
import { MAX_ATTACHMENT_BYTES } from '@/core/course/attachments'
import type { DesignAttachment, LessonDesign } from '@/core/types'

export interface DesignState {
  ok?: string
  error?: string
  /** 收口后的设计（保存结果或智能体草稿）；界面据此替换编辑器内容 */
  design?: LessonDesign
  /** 草稿来源；保存结果不带 */
  source?: 'agent' | 'rule'
  /** 一句话说明这份草稿怎么来的 */
  notice?: string
  /** 降级等补充说明 */
  notes?: string[]
  /** 起草时读了几份附件、多少字 */
  materialNote?: string
  /** 动作后的附件列表（上传 / 移除后回填界面） */
  attachments?: DesignAttachment[]
  /** 每次动作的唯一标记：内容相同的两次动作也能触发界面同步 */
  token?: number
}

const parseDesign = (raw: string): unknown => {
  if (!raw) throw new Error('没有收到要保存的设计内容')
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error('提交的设计稿格式不对，请刷新页面重试')
  }
}

export async function saveDesignAction(_prev: DesignState, formData: FormData): Promise<DesignState> {
  const topicId = String(formData.get('topicId') ?? '')
  try {
    const auth = await requirePermission('medium.generate')
    const design = await saveDesign({
      tenantId: auth.tenant.id,
      topicId,
      design: parseDesign(String(formData.get('design') ?? '')),
      updatedBy: auth.user.id,
    })

    await logAdminAction({
      tenantId: auth.tenant.id,
      userId: auth.user.id,
      actorName: auth.user.name,
      action: 'lesson.design.save',
      targetType: 'topic',
      targetId: topicId,
      detail: {
        objectives: design.objectives.length,
        process: design.process.length,
        studentTasks: design.studentTasks.length,
        generatedBy: design.generatedBy?.source ?? null,
      },
    })

    revalidatePath('/prep')
    revalidatePath(`/prep/${topicId}`)
    revalidatePath(`/prep/${topicId}/design`)
    return { ok: '教学设计已保存。', design, token: Date.now() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '保存失败' }
  }
}

export async function draftDesignAction(_prev: DesignState, formData: FormData): Promise<DesignState> {
  const topicId = String(formData.get('topicId') ?? '')
  const intent = String(formData.get('intent') ?? '').trim()
  try {
    const auth = await requirePermission('medium.generate')
    const draft = await draftDesign({ tenantId: auth.tenant.id, topicId, intent })

    await logAdminAction({
      tenantId: auth.tenant.id,
      userId: auth.user.id,
      actorName: auth.user.name,
      action: 'lesson.design.draft',
      targetType: 'topic',
      targetId: topicId,
      detail: {
        source: draft.source,
        agentKey: draft.agentKey,
        agentVersion: draft.agentVersion,
        intent: intent.slice(0, 80),
        materialFiles: draft.materialFiles,
        materialChars: draft.materialChars,
      },
    })

    return {
      design: draft.design,
      source: draft.source,
      notice: draft.summary,
      notes: draft.notes,
      materialNote: draft.materialFiles
        ? `起草时读了 ${draft.materialFiles} 份附件（约 ${draft.materialChars.toLocaleString('zh-CN')} 字）。`
        : undefined,
      token: Date.now(),
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '智能体起草失败' }
  }
}

export async function uploadAttachmentAction(_prev: DesignState, formData: FormData): Promise<DesignState> {
  const topicId = String(formData.get('topicId') ?? '')
  try {
    const auth = await requirePermission('medium.generate')
    const file = formData.get('file')
    if (!(file instanceof File) || !file.name) return { error: '先选一份文件再点上传。' }
    if (file.size === 0) return { error: '这个文件是空的，换一份再试。' }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      return { error: `文件超过 ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)}MB，请拆分后再上传。` }
    }

    const data = new Uint8Array(await file.arrayBuffer())
    const { attachment, inputs } = await addDesignAttachment({
      tenantId: auth.tenant.id,
      topicId,
      name: file.name,
      mime: file.type || '',
      data,
    })

    await logAdminAction({
      tenantId: auth.tenant.id,
      userId: auth.user.id,
      actorName: auth.user.name,
      action: 'lesson.design.attachment.add',
      targetType: 'topic',
      targetId: topicId,
      detail: { name: attachment.name, kind: attachment.kind, bytes: attachment.bytes, chars: attachment.chars },
    })

    revalidatePath(`/prep/${topicId}/design`)
    const ok = attachment.note
      ? `已添加《${attachment.name}》：${attachment.note}`
      : `已添加《${attachment.name}》，提取到 ${attachment.chars.toLocaleString('zh-CN')} 字，起草时智能体会读它。`
    return { ok, attachments: inputs.attachments, token: Date.now() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '上传失败' }
  }
}

export async function removeAttachmentAction(_prev: DesignState, formData: FormData): Promise<DesignState> {
  const topicId = String(formData.get('topicId') ?? '')
  const attachmentId = String(formData.get('attachmentId') ?? '')
  try {
    const auth = await requirePermission('medium.generate')
    if (!attachmentId) return { error: '没有指定要移除的附件。' }
    const inputs = await removeDesignAttachment({ tenantId: auth.tenant.id, topicId, attachmentId })

    await logAdminAction({
      tenantId: auth.tenant.id,
      userId: auth.user.id,
      actorName: auth.user.name,
      action: 'lesson.design.attachment.remove',
      targetType: 'topic',
      targetId: topicId,
      detail: { attachmentId },
    })

    revalidatePath(`/prep/${topicId}/design`)
    return { ok: '已移除附件。', attachments: inputs.attachments, token: Date.now() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '移除失败' }
  }
}
