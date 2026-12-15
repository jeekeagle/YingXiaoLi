/** 情境参数默认值（客户端与服务端共用，不能引入数据库依赖） */
export interface SessionScenario {
  basePrice: number
  baseDemand: number
  unitCost: number
  budget: number
  competitorStrength: number
  /**
   * 竞品定价（元）。只有营销方案模式用它——定价实验的竞品只有一个强度系数。
   * 不填时按基准价的 95% 取，市场惯例是竞品略微压价。
   */
  rivalPrice?: number
  industry?: string
  product?: string
}

export const DEFAULT_SCENARIO: SessionScenario = {
  basePrice: 100,
  baseDemand: 2000,
  unitCost: 45,
  budget: 60000,
  competitorStrength: 0.5,
  rivalPrice: 95,
  industry: '新消费饮品',
  product: '气泡茶饮',
}
