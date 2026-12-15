// ---------------------------------------------------------------------------
// campaign 引擎的世界变量表（唯一一份）
//
// campaign_lab / belief_betting / case1 / case2 四个模式此前各抄了一遍，
// 只有 rounds 不同。变量表必须一致，否则同一个引擎在不同模式里读到的刻度不一样。
// ---------------------------------------------------------------------------

import type { WorldConfig } from '../core/types'

const CAMPAIGN_WORLD_VARIABLES: WorldConfig['variables'] = [
  { key: 'price', label: '定价', unit: '元', init: 100, min: 1, max: 100000 },
  { key: 'conversionRate', label: '转化率', init: 0 },
  { key: 'meShare', label: '买我占比', init: 0 },
  { key: 'rivalShare', label: '买竞品占比', init: 0 },
  { key: 'exitShare', label: '都不买占比', init: 0 },
  { key: 'units', label: '销量', unit: '件', init: 0 },
  { key: 'revenue', label: '收入', unit: '元', init: 0 },
  { key: 'profit', label: '利润', unit: '元', init: 0 },
  { key: 'campaignSpend', label: '投放花费', unit: '元', init: 0 },
  { key: 'awareness', label: '认知度', init: 0 },
]

/** 造一个 campaign 引擎的世界配置；各模式只差轮次 */
export function campaignWorld(rounds: number): WorldConfig {
  return {
    engine: 'campaign',
    rounds,
    variables: CAMPAIGN_WORLD_VARIABLES.map((variable) => ({ ...variable })),
  }
}
