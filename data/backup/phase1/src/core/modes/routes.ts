// ---------------------------------------------------------------------------
// 模式 → 入口路由
//
// 模式是数据，路由是代码。这里只做一张最小的对照表：
// 新增一种模式时，要么在表里登记一个入口，要么它就没有入口——
// 好过让每个页面各自猜「有 world 就是 /experiment」。
// ---------------------------------------------------------------------------

export const MODE_ROUTES: Record<string, string> = {
  pricing_lab: '/experiment',
  // 营销方案模式与定价实验共用同一个工作台路由：页面按 world.engine 分派到不同组件
  campaign_lab: '/experiment',
  // 判断下注课也走实验工作台：它用的就是营销方案引擎，只是提交决策前多一道下注闸门
  belief_betting: '/experiment',
  theory_seminar: '/seminar',
  case_review: '/case',
  evidence_trial: '/trial',
  counterfactual_lab: '/counterfactual',
}

export function modeEntryHref(mode: { key: string; world?: unknown }): string {
  const known = MODE_ROUTES[mode.key]
  if (known) return known
  // 教师新建的模式没登记过路由：带世界的走实验入口（那里会列出所有定价引擎模式），
  // 纯对话的走研讨入口并带上自身 key——否则新建的课根本打不开。
  return mode.world ? '/experiment' : `/seminar?mode=${encodeURIComponent(mode.key)}`
}

/** 模式的交互性质，给页面上的徽章用 */
export function modeNature(mode: { key: string; world?: unknown }): { label: string; hint: string } {
  if (mode.world) return { label: '带结算世界', hint: '学生的决策会改变世界状态，数值由确定性引擎结算。' }
  if (mode.key === 'case_review') return { label: '无结算 · 有评分', hint: '没有世界状态，但分数由公开权重表汇总，可逐项复算。' }
  return { label: '纯对话', hint: '没有数值结算，交互全部落在语言上。' }
}
