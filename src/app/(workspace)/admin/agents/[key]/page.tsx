import Link from 'next/link'
import { and, desc, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { adminTokenConfigured } from '@/core/auth/admin'
import { AgentEditor } from './editor'

export const dynamic = 'force-dynamic'

export default async function AgentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>
  searchParams: Promise<{ version?: string }>
}) {
  const { key } = await params
  const { version } = await searchParams
  const isNew = key === 'new'

  const db = await getDb()
  const versions = isNew
    ? []
    : await db
        .select()
        .from(schema.agents)
        .where(eq(schema.agents.key, key))
        .orderBy(desc(schema.agents.version))

  const selectedVersion = version ? Number(version) : versions[0]?.version
  const current = versions.find((row) => row.version === selectedVersion) ?? versions[0]

  return (
    <main>
      <header className="mb-6">
        <Link href="/admin/agents" className="text-sm text-indigo-700 hover:underline">
          ← 智能体列表
        </Link>
        <h1 className="mt-2 text-2xl">{isNew ? '新建智能体' : current?.name ?? key}</h1>
        {!isNew && versions.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-500">版本：</span>
            {versions.map((row) => (
              <Link
                key={row.id}
                href={`/admin/agents/${key}?version=${row.version}`}
                className={`rounded-lg px-2.5 py-1 text-xs ${
                  row.version === current?.version
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-indigo-50'
                }`}
              >
                v{row.version}
                {row.status === 'active' ? ' · 启用' : ''}
              </Link>
            ))}
          </div>
        ) : null}
      </header>

      <AgentEditor
        tokenRequired={adminTokenConfigured()}
        agent={
          current
            ? {
                key: current.key,
                name: current.name,
                kind: current.kind as 'platform' | 'teaching' | 'role' | 'crowd' | 'generator',
                version: current.version,
                isActive: current.status === 'active',
                systemPrompt: current.system_prompt,
                userPrompt: current.user_prompt,
                forcePrompt: current.force_prompt,
                contract: current.contract_schema ? JSON.stringify(current.contract_schema, null, 2) : '',
                temperature: Number((current.params as { temperature?: number } | null)?.temperature ?? 0.7),
                maxTokens: Number((current.params as { maxTokens?: number } | null)?.maxTokens ?? 1200),
              }
            : null
        }
        isNew={isNew}
        newKey={isNew ? '' : key}
      />
    </main>
  )
}
