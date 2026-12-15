// ---------------------------------------------------------------------------
// 导出：把复盘变成可以交出去的东西
//
// 两个格式就够了：
//   JSON  —— 给教师做数据分析、做跨学生对比
//   Markdown —— 给学生写进作业、给教师打印归档
// 不引 PDF 依赖：Markdown 粘进任何编辑器都能排版，比锁死一个渲染器更耐用。
// ---------------------------------------------------------------------------

import type { SessionReview } from './service'

export interface ExportMeta {
  modeName: string
  studentName: string
  studentId: string
  sessionId: string
  seed: number
  problem?: string | null
  startedAt?: string
  finishedAt?: string
}

const pct = (value: number, digits = 0) => `${(value * 100).toFixed(digits)}%`

export function toJson(meta: ExportMeta, review: SessionReview): string {
  return JSON.stringify({ meta, review }, null, 2)
}

export function toMarkdown(meta: ExportMeta, review: SessionReview): string {
  const { profile } = review
  const lines: string[] = []

  lines.push(`# 实验复盘 · ${meta.modeName}`)
  lines.push('')
  lines.push(`- 学生：${meta.studentName}（${meta.studentId}）`)
  lines.push(`- 会话：${meta.sessionId}｜种子：${meta.seed}`)
  if (meta.problem) lines.push(`- 原始问题：${meta.problem}`)
  lines.push(`- 生成时间：${new Date(review.generatedAt).toLocaleString('zh-CN')}`)
  lines.push(`- 点评来源：${review.source === 'llm' ? '模型生成（基于下方事实包）' : '纯计算兜底（未配置模型）'}`)
  lines.push('')

  lines.push('## 一句话结论')
  lines.push('')
  lines.push(review.review.headline || '—')
  lines.push('')

  lines.push('## 结果概览')
  lines.push('')
  lines.push('| 指标 | 你的结果 | 参照 |')
  lines.push('| --- | --- | --- |')
  lines.push(`| 累计利润 | ${Math.round(profile.totals.profit)} 元 | 最优上界 ${Math.round(profile.totals.optimalProfit)} 元 |`)
  lines.push(`| 利润效率 | ${pct(profile.totals.efficiency)} | 100% = 每轮都用最优决策 |`)
  lines.push(`| 累计收入 | ${Math.round(profile.totals.revenue)} 元 | — |`)
  lines.push(`| 累计销量 | ${profile.totals.units} 件 | — |`)
  lines.push(`| 累计投放 | ${Math.round(profile.totals.spend)} 元 | 最优每轮 ${profile.optimum.campaignSpend} 元 |`)
  lines.push(`| 最优价格区间 | ${profile.band.low}–${profile.band.high} 元 | 利润不低于最优 92% |`)
  lines.push('')

  lines.push('## 逐轮明细')
  lines.push('')
  lines.push('| 轮次 | 定价 | 投放 | 服务 | 实际转化 | 期望转化 | 利润 | 达最优 | 分层转化 |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const round of profile.rounds) {
    lines.push(
      `| ${round.round} | ${round.decision.price} | ${round.decision.campaignSpend} | ${round.decision.serviceQuality} | ${pct(round.actualConversion, 1)} | ${pct(round.expectedConversion, 1)} | ${Math.round(round.profit)} | ${pct(round.efficiency)} | ${round.segments.map((segment) => `${segment.label} ${pct(segment.conversion)}`).join('；')} |`,
    )
  }
  lines.push('')

  lines.push('## 能力分数（有客观基准）')
  lines.push('')
  for (const score of profile.scores) {
    lines.push(`### ${score.label}：${score.value} / 100`)
    lines.push('')
    lines.push(`依据：${score.basis}`)
    lines.push('')
    lines.push(`改进方向：${score.hint}`)
    lines.push('')
  }

  lines.push('## 倾向画像（无好坏之分）')
  lines.push('')
  for (const tendency of profile.tendencies) {
    lines.push(`- **${tendency.label}：${tendency.verdict}** — ${tendency.description}`)
  }
  lines.push('')

  lines.push('## 亮点')
  lines.push('')
  for (const item of review.review.wins) lines.push(`- ${item.point}（依据：${item.evidence}）`)
  lines.push('')

  lines.push('## 待改进')
  lines.push('')
  for (const item of review.review.gaps) lines.push(`- ${item.point}（依据：${item.evidence}）`)
  lines.push('')

  lines.push('## 下一步')
  lines.push('')
  lines.push(review.review.nextStep)
  lines.push('')

  if (review.review.theory.name) {
    lines.push('## 相关理论')
    lines.push('')
    lines.push(`**${review.review.theory.name}** — ${review.review.theory.why}`)
    lines.push('')
  }

  lines.push('## 事实包（点评的输入，用于核对是否有编造）')
  lines.push('')
  lines.push('```')
  lines.push(review.facts)
  lines.push('```')
  lines.push('')

  return lines.join('\n')
}

/** 文件名安全化：中文保留，去掉路径与引号类字符 */
export function exportFileName(meta: ExportMeta, extension: 'md' | 'json'): string {
  const base = `${meta.modeName}-${meta.studentName}-${meta.sessionId.slice(0, 8)}`.replace(/[\\/:*?"<>|]/g, '')
  return `${base}.${extension}`
}
