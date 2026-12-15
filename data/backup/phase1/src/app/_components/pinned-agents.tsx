// ---------------------------------------------------------------------------
// 本局锁定的人格版本
//
// 会话创建时钉住的版本表：告诉教师和学生「这一局到底是谁在说话」。
// 默认收起——它是证据，不是主内容。
// ---------------------------------------------------------------------------

import { describeSessionAgents, type AgentVersionMap } from '@/core/runtime/session-agents'
import { loadSessionInvocations } from '@/core/audit/service'

export async function PinnedAgents({
  versions,
  sessionId,
  className = '',
}: {
  versions: unknown
  /** 传了就顺带展示这一局真实发生过的模型调用（端点 / 版本 / 耗时） */
  sessionId?: string
  className?: string
}) {
  const rows = await describeSessionAgents((versions ?? null) as AgentVersionMap | null)
  if (!rows.length) return null
  const calls = sessionId ? await loadSessionInvocations(sessionId, 8) : []

  return (
    <details className={`soft-card p-4 text-sm ${className}`}>
      <summary className="cursor-pointer text-gray-600">
        本局锁定的人格版本（{rows.length} 位）
        <span className="ml-2 text-xs text-gray-400">开始后不再随后台改版漂移</span>
      </summary>
      <ul className="mt-3 flex flex-wrap gap-2">
        {rows.map((row) => (
          <li key={row.key} className="soft-badge bg-gray-50 text-gray-700">
            {row.name}
            <span className="ml-1 text-xs text-gray-400">
              v{row.version} · {row.key}
            </span>
          </li>
        ))}
      </ul>
      {calls.length ? (
        <div className="mt-3 border-t border-gray-100 pt-3">
          <p className="text-xs text-gray-500">这一局最近 {calls.length} 次模型调用（版本来自审计记录，不是配置表）</p>
          <ul className="mt-2 space-y-1 text-[11px] text-gray-500">
            {calls.map((call, index) => (
              <li key={index} className="flex flex-wrap items-center gap-x-2">
                <span className="text-gray-700">
                  {call.agentKey ?? '—'}
                  {call.agentVersion ? ` v${call.agentVersion}` : ''}
                </span>
                <span>{call.endpointName ?? '—'}</span>
                <span>{call.durationMs ?? 0} ms</span>
                <span className={call.contractResult === 'degraded' ? 'text-rose-700' : 'text-gray-400'}>
                  {call.contractResult ?? '—'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </details>
  )
}
