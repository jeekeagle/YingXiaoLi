import Link from 'next/link'
import { Activity, AlertTriangle, CornerDownRight, Gauge } from 'lucide-react'
import { loadAuditSummary } from '@/core/audit/service'

export const dynamic = 'force-dynamic'

const CONTRACT_LABEL: Record<string, string> = {
  ok: '守契约',
  retried: '重试后守约',
  degraded: '降级',
  skipped: '无契约',
  '—': '—',
}

function percent(value: number) {
  return `${(value * 100).toFixed(1)}%`
}

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const { days: daysRaw } = await searchParams
  const days = daysRaw && /^[0-9]{1,2}$/.test(daysRaw) ? Math.min(30, Math.max(1, Number(daysRaw))) : 7
  const summary = await loadAuditSummary(days)

  const cards = [
    { label: `近 ${days} 天调用`, value: summary.total, hint: '一次 runAgent 可能含 1–2 次端点调用', Icon: Activity },
    { label: '平均耗时', value: `${summary.avgDuration} ms`, hint: '学生实际等待的时间', Icon: Gauge },
    { label: '发生 failover', value: summary.failovers, hint: '主端点没应答，靠后面的端点接住', Icon: CornerDownRight },
    { label: '契约失败率', value: percent(summary.contractFailRate), hint: '输出没按格式来，占比越低越好', Icon: AlertTriangle },
  ]

  return (
    <main>
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">系统配置</p>
        <h1 className="mt-2 text-2xl">调用审计</h1>
        <p className="mt-3 max-w-3xl leading-relaxed">
          平台的质量指标不是「生成得像不像」，而是能算出来的数：契约守不守、端点有没有偷偷挂、学生等多久、多少内容是兜底产物。
          这里只读不写，数据来自每次智能体调用的旁路记录——审计写失败不会影响学生那次回答。
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {[1, 7, 30].map((option) => (
            <Link
              key={option}
              href={`/admin/logs?days=${option}`}
              className={`rounded-lg px-3 py-1.5 ${
                option === days ? 'bg-indigo-600 text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-indigo-50'
              }`}
            >
              近 {option} 天
            </Link>
          ))}
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map(({ label, value, hint, Icon }) => (
          <div key={label} className="soft-card p-4">
            <p className="flex items-center gap-1.5 text-xs text-gray-500">
              <Icon aria-hidden="true" size={13} />
              {label}
            </p>
            <p className="mt-2 text-2xl text-gray-800">{value}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-gray-400">{hint}</p>
          </div>
        ))}
      </section>

      {summary.total === 0 ? (
        <p className="mt-6 soft-card p-6 text-gray-600">
          这段时间没有调用记录。配置模型能力后跑一局实验或一次评审，这里就会出现数据；
          没有模型时结算照算，但没有模型调用，所以这里会是空的。
        </p>
      ) : (
        <>
          <section className="mt-6 grid gap-4 lg:grid-cols-2">
            <div className="soft-card p-5">
              <h2 className="text-base">按智能体</h2>
              <p className="mt-1 text-xs text-gray-500">谁在消耗调用、谁在降级，一眼能看出来</p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-gray-500">
                      <th className="py-2 font-normal">智能体</th>
                      <th className="py-2 text-right font-normal">调用</th>
                      <th className="py-2 text-right font-normal">failover</th>
                      <th className="py-2 text-right font-normal">降级</th>
                      <th className="py-2 text-right font-normal">均耗时</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byAgent.map((row) => (
                      <tr key={row.key} className="border-t border-gray-100">
                        <td className="py-2">
                          <span className="text-gray-800">{row.name}</span>
                          <code className="ml-1.5 text-[11px] text-gray-400">{row.key}</code>
                        </td>
                        <td className="py-2 text-right text-gray-700">{row.calls}</td>
                        <td className={`py-2 text-right ${row.failovers ? 'text-amber-700' : 'text-gray-400'}`}>{row.failovers}</td>
                        <td className={`py-2 text-right ${row.degraded ? 'text-rose-700' : 'text-gray-400'}`}>{row.degraded}</td>
                        <td className="py-2 text-right text-gray-500">{row.avgDuration} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="soft-card p-5">
              <h2 className="text-base">按端点</h2>
              <p className="mt-1 text-xs text-gray-500">兜底产物会标成「确定性模拟」，那是演示态不是真模型</p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-gray-500">
                      <th className="py-2 font-normal">端点</th>
                      <th className="py-2 text-right font-normal">调用</th>
                      <th className="py-2 text-right font-normal">failover</th>
                      <th className="py-2 text-right font-normal">均耗时</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byEndpoint.map((row) => (
                      <tr key={row.name} className="border-t border-gray-100">
                        <td className="py-2 text-gray-800">{row.name}</td>
                        <td className="py-2 text-right text-gray-700">{row.calls}</td>
                        <td className={`py-2 text-right ${row.failovers ? 'text-amber-700' : 'text-gray-400'}`}>{row.failovers}</td>
                        <td className="py-2 text-right text-gray-500">{row.avgDuration} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <section className="mt-6 soft-card p-5">
            <h2 className="text-base">最近调用</h2>
            <p className="mt-1 text-xs text-gray-500">最近 {summary.recent.length} 条（最多 120 条）</p>
            <div className="mt-3 max-h-96 overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-white">
                  <tr className="text-left text-gray-500">
                    <th className="py-2 font-normal">时间</th>
                    <th className="py-2 font-normal">智能体</th>
                    <th className="py-2 font-normal">端点</th>
                    <th className="py-2 text-right font-normal">尝试</th>
                    <th className="py-2 font-normal">契约</th>
                    <th className="py-2 text-right font-normal">耗时</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.recent.map((row) => (
                    <tr key={row.id} className="border-t border-gray-100">
                      <td className="py-1.5 text-gray-500">
                        {new Date(row.createdAt).toLocaleString('zh-CN', { hour12: false })}
                      </td>
                      <td className="py-1.5 text-gray-700">
                        {row.agentName}
                        <code className="ml-1 text-[10px] text-gray-400">{row.agentKey}</code>
                      </td>
                      <td className="py-1.5 text-gray-600">{row.endpointName}</td>
                      <td className={`py-1.5 text-right ${row.attempts > 1 ? 'text-amber-700' : 'text-gray-400'}`}>{row.attempts}</td>
                      <td className={`py-1.5 ${row.contractResult === 'degraded' ? 'text-rose-700' : 'text-gray-600'}`}>
                        {CONTRACT_LABEL[row.contractResult] ?? row.contractResult}
                      </td>
                      <td className="py-1.5 text-right text-gray-500">{row.durationMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  )
}
