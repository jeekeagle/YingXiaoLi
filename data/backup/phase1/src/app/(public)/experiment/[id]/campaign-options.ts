// ---------------------------------------------------------------------------
// 营销方案模式：客户端可读的方案选项
//
// 为什么单独拆一个文件：workbench 是 client component，直接 import
// core/settle/campaign 会把整个结算引擎（含 node 侧的哈希与类型）打进客户端包。
// 这里只放学生要选的选项与说明文字，服务端与客户端共用同一份，不会两边不一致。
// ---------------------------------------------------------------------------

export interface PlanOption {
  key: string
  label: string
  hint: string
}

export const CHANNEL_OPTIONS: PlanOption[] = [
  { key: 'convenience', label: '便利店', hint: '即饮即走，覆盖价格敏感与学生客群' },
  { key: 'delivery', label: '外卖/线上', hint: '触达白领与尝鲜客群，但履约成本高' },
  { key: 'supermarket', label: '商超', hint: '覆盖家庭与忠诚客群，周转慢但稳定' },
]

export const CLAIM_OPTIONS: PlanOption[] = [
  { key: 'health', label: '控糖与健康', hint: '打配料表与控糖。主动控糖的人会被说服，不在意健康的人几乎无感。' },
  { key: 'value', label: '高性价比', hint: '强调便宜量足。对价格敏感、低收入的人最有效，对高收入的人几乎没有说服力。' },
  { key: 'quality', label: '原料与品质', hint: '讲原料、工艺与口感。高收入与控糖人群买单，价格敏感人群会觉得不值。' },
  { key: 'trend', label: '潮流与社交', hint: '做联名、话题与分享。年轻人和从众的人吃这一套，成熟客群反应平淡。' },
]

/** 三向流向的配色与名字。买我用红（中文语境下「涨/好」为红），竞品用灰，退出用琥珀。 */
export const FLOW_STYLES: Record<'me' | 'rival' | 'exit', { label: string; bar: string; text: string }> = {
  me: { label: '买我', bar: 'bg-rose-500', text: 'text-rose-700' },
  rival: { label: '买竞品', bar: 'bg-slate-400', text: 'text-slate-600' },
  exit: { label: '都不买', bar: 'bg-amber-400', text: 'text-amber-700' },
}

/** 归因原因 → 给学生的下一步提示。归因的价值全在这里：说出下一步该动什么。 */
export const REASON_HINTS: Record<string, string> = {
  price: '他们不是不想要，是这个价位超出预期。考虑降价，或分层定价。',
  awareness: '他们根本没听说过你。加投放——但注意前三分之一的预算买到大部分认知。',
  claim: '你说的不是他们关心的。换个价值主张试试，别急着加钱。',
  channel: '他们想买也买不到。换一条他们常买的渠道，或者把主力渠道改回他们去的地方。',
  service: '服务低于行业平均把他们劝退了。服务质量直接作用在选择上。',
  rival: '各项都不差，是竞品更强。拼价格或拼差异化，别在同样的地方硬碰。',
  no_need: '他们本来就不喝这个品类。这部分人不该再追加预算——把钱花在别人身上。',
}

// ---------------------------------------------------------------------------
// 每一轮方案的一键预设
//
// 演示时不该停下来手打五个字段。这四组不是「随便填的默认值」，
// 而是四条互相能对照的路线——每一条都对应课上一个要讲清的判断：
//   · 基准     —— 对照组：什么都不特别做，转化有多少
//   · 只加投放 —— 「知道 ≠ 买得到」：认知上去了，渠道是漏斗底
//   · 渠道优先 —— 「先让人买得到」：渠道换掉，归因立刻转
//   · 低价走量 —— 「份额不是目的」：转化最高而利润可能是负的
//
// 注意：这些预设**不自动提交**。提交会真的结算并推进世界状态，
// 退不回来——点错一下这一轮就过去了，所以必须由主持人自己点。
// ---------------------------------------------------------------------------

export interface PlanPreset {
  key: string
  title: string
  /** 一句话说明这一组要让人看到什么 */
  note: string
  price: number
  campaignSpend: number
  serviceQuality: number
  channel: string
  claim: string
}

export const PLAN_PRESETS: PlanPreset[] = [
  {
    key: 'baseline',
    title: '基准：什么都不特别做',
    note: '价格贴着市场、投放三分之一预算、讲性价比。这一轮是后面所有对比的参照——先建立一个「不改会怎样」的基线。',
    price: 100,
    campaignSpend: 20000,
    serviceQuality: 0.5,
    channel: 'convenience',
    claim: 'value',
  },
  {
    key: 'spend-only',
    title: '只加投放：知道 ≠ 买得到',
    note: '投放拉满、其余不动。认知会明显上去，「没认知到」的流失掉得很快——但「渠道买不到」会顶上来，变成新的漏斗底。',
    price: 100,
    campaignSpend: 60000,
    serviceQuality: 0.5,
    channel: 'convenience',
    claim: 'value',
  },
  {
    key: 'channel-first',
    title: '渠道优先：先让人买得到',
    note: '主力渠道换成外卖（这批人四成靠外卖下单），投放给到 4 万。渠道类流失会掉下来，转化跟着上去。',
    price: 100,
    campaignSpend: 40000,
    serviceQuality: 0.5,
    channel: 'delivery',
    claim: 'value',
  },
  {
    key: 'low-price',
    title: '低价走量：份额不是目的',
    note: '降到 92 元、渠道铺便利店、讲性价比、投放拉满。这一轮转化最高，但让利润和转化一起看上屏——这是全课最值得停一下的地方。',
    price: 92,
    campaignSpend: 40000,
    serviceQuality: 0.7,
    channel: 'convenience',
    claim: 'value',
  },
]
