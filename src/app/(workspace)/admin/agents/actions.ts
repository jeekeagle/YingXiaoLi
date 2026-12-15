'use server'

import { revalidatePath } from 'next/cache'
import { and, desc, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import { getDb, schema } from '@/db/client'
import { newId } from '@/core/util/id'
import { denyUnless } from '@/core/auth/guard'
import type { JsonSchema } from '@/core/types'

export type AgentSaveState = { status: 'idle' | 'ok' | 'error'; message: string; version?: number }

const request = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/i, '标识只能用小写字母、数字与下划线'),
  name: z.string().trim().min(1, '名称不能为空').max(64),
  kind: z.enum(['platform', 'teaching', 'role', 'crowd', 'generator']),
  systemPrompt: z.string().trim().min(1, '系统提示词不能为空').max(8000),
  userPrompt: z.string().trim().min(1, '用户提示词不能为空').max(8000),
  forcePrompt: z.string().trim().min(1, '格式契约提示词不能为空').max(4000),
  contract: z.string().trim().max(8000).default(''),
  temperature: z.number().min(0).max(2),
  maxTokens: z.number().int().min(64).max(32000),
})

export async function saveAgentVersion(_previous: AgentSaveState, form: FormData): Promise<AgentSaveState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }

  const parsed = request.safeParse({
    key: form.get('key'),
    name: form.get('name'),
    kind: form.get('kind'),
    systemPrompt: form.get('systemPrompt'),
    userPrompt: form.get('userPrompt'),
    forcePrompt: form.get('forcePrompt'),
    contract: form.get('contract') ?? '',
    temperature: Number(form.get('temperature') ?? 0.7),
    maxTokens: Number(form.get('maxTokens') ?? 1200),
  })
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    return { status: 'error', message: first ? `${first.path.join('.')}：${first.message}` : '填写内容不完整' }
  }
  const value = parsed.data

  let contractSchema: JsonSchema | null = null
  if (value.contract) {
    try {
      const parsedContract = JSON.parse(value.contract)
      if (!parsedContract || typeof parsedContract !== 'object' || !('type' in parsedContract)) {
        return { status: 'error', message: '契约必须是含 type 字段的 JSON 对象' }
      }
      contractSchema = parsedContract as JsonSchema
    } catch {
      return { status: 'error', message: '契约 JSON 无法解析' }
    }
  }

  const db = await getDb()
  const [latest] = await db
    .select({ version: schema.agents.version })
    .from(schema.agents)
    .where(eq(schema.agents.key, value.key))
    .orderBy(desc(schema.agents.version))
    .limit(1)
  const version = (latest?.version ?? 0) + 1

  await db.transaction(async (tx) => {
    await tx
      .update(schema.agents)
      .set({ status: 'archived', updated_at: new Date() })
      .where(and(eq(schema.agents.key, value.key), ne(schema.agents.status, 'archived')))
    await tx.insert(schema.agents).values({
      id: newId(),
      key: value.key,
      name: value.name,
      kind: value.kind,
      version,
      system_prompt: value.systemPrompt,
      user_prompt: value.userPrompt,
      force_prompt: value.forcePrompt,
      contract_schema: contractSchema,
      contract_version: contractSchema ? 1 : 0,
      params: { temperature: value.temperature, maxTokens: value.maxTokens },
      status: 'active',
    })
  })

  revalidatePath('/admin/agents')
  revalidatePath(`/admin/agents/${value.key}`)
  return { status: 'ok', message: `已创建 v${version}，并设为当前启用版本。历史版本仍可被进行中的会话引用。`, version }
}

export async function activateVersion(_previous: AgentSaveState, form: FormData): Promise<AgentSaveState> {
  const denied = await denyUnless('asset.manage')
  if (denied) return { status: 'error', message: denied }
  const key = String(form.get('key') ?? '')
  const version = Number(form.get('version') ?? 0)
  if (!key || !Number.isInteger(version) || version < 1) return { status: 'error', message: '参数不合法' }

  const db = await getDb()
  await db.transaction(async (tx) => {
    await tx.update(schema.agents).set({ status: 'archived' }).where(eq(schema.agents.key, key))
    await tx
      .update(schema.agents)
      .set({ status: 'active', updated_at: new Date() })
      .where(and(eq(schema.agents.key, key), eq(schema.agents.version, version)))
  })
  revalidatePath(`/admin/agents/${key}`)
  revalidatePath('/admin/agents')
  return { status: 'ok', message: `v${version} 已设为启用版本` }
}
