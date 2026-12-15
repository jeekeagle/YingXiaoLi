// ---------------------------------------------------------------------------
// 学习目标 · 课程总结 —— 两个模式的"骨头"
//
// 这里解决的是平台设计上一直缺的一环：虚拟教学实验跑得很热闹，但
// 「这堂课到底要让学生带走什么」从来没有被声明过，也就无从检查。
// 学生做完四轮，记住的往往是「便宜一点卖得更多」这种直觉，而不是
// 「支付意愿分层」这种能迁移的判断。
//
// 所以补三样东西，顺序不能反：
//
//   1. 课一开始就把目标摆出来（objectives）
//      每条目标写清三件事：学生要能做出什么（statement）、凭什么判定达成
//      （evidence）、在哪几幕练到（stages）。学生在第一幕就看得见。
//
//   2. 每一幕都知道自己在追哪几条（由 objectives.stages 反查）
//      界面不说「请认真思考」，只说「这一幕在追：把模糊困惑翻译成可回答的问题」。
//
//   3. 课末必有一幕叫「课程总结」（withSummaryStage）
//      这是硬性结构，不是可选环节：没有这一幕，实验就只是一次操作练习。
//      总结交给 course_synth 智能体，它拿真实决策轨迹 + 理论体 + 学生原话，
//      逐条判定目标达成情况，并把"方法"单独拎出来——方法才是贯穿性的东西。
// ---------------------------------------------------------------------------

import type { LearningObjective, Stage } from '../core/types'

/** 课程总结这一幕的固定 key：运行时、投影、总结生成都靠它认人 */
export const SUMMARY_STAGE_KEY = 'summary'
/** 课程总结智能体的固定 key */
export const SUMMARY_AGENT_KEY = 'course_synth'

const CN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

/**
 * 给一个模式的阶段编排补上「课程总结」。
 *
 * 追加在末尾而不是替换最后一幕：复盘与迁移讲的是「你这一局做得怎么样」，
 * 课程总结讲的是「这一课你带走了什么」，两件事不该挤在一步里。
 * 追加也不改变既有会话的 current_stage 下标。
 */
export function withSummaryStage(stages: Stage[], guidance?: string): Stage[] {
  if (stages.some((stage) => stage.key === SUMMARY_STAGE_KEY)) return stages
  const index = stages.length + 1
  return [
    ...stages,
    {
      key: SUMMARY_STAGE_KEY,
      title: `${CN_NUM[index] ?? index}、课程总结`,
      agents: [SUMMARY_AGENT_KEY],
      presentation: 'workbench',
      transition: 'teacher',
      guidance:
        guidance ??
        '这一课在这里收口：先看智能体按学习目标给出的总结，再写下你自己的一句话带走，' +
          '最后回答一个迁移问题——把成本与人群换掉，你原来的判断还成不成立。',
      enabled: true,
    },
  ]
}

/** 某一条目标在这一幕是不是「正在被追」 */
export function objectivesForStage(objectives: LearningObjective[], stageKey: string): LearningObjective[] {
  return objectives.filter((objective) => objective.stages.includes(stageKey))
}

// ===========================================================================
// 定价决策实验
// ===========================================================================

export const PRICING_OBJECTIVES: LearningObjective[] = [
  {
    key: 'pricing_wtp_layers',
    statement: '能说清同一件商品为什么可以对不同支付意愿的人定不同的价，并指出本班人群里哪一层被你的报价放弃了',
    level: 'theory',
    evidence: '四轮的价格与分群转化率对比：价格敏感型 / 品质尝鲜型 / 品牌忠诚型在同一定价下的转化差异',
    stages: ['decide', 'review', 'summary'],
  },
  {
    key: 'pricing_anchor_order',
    statement: '能解释第一个报出的数字如何锚定后面三轮的所有比较',
    level: 'theory',
    evidence: '第 1 轮报价与后三轮报价的走向关系，以及每轮转化率相对第 1 轮的变化',
    stages: ['decide', 'review'],
  },
  {
    key: 'pricing_counterfactual',
    statement: '每一轮结算之后，先提出一个可检验的反事实，再决定下一轮改哪个变量',
    level: 'method',
    evidence: '教练问答里写下的判断，与下一轮实际改动的变量是否对得上（说改投放却只改了价格，就是没做到）',
    stages: ['decide', 'review'],
  },
  {
    key: 'pricing_transfer',
    statement: '把成本结构与人群结构换掉之后，能判断原来的定价结论还成不成立',
    level: 'transfer',
    evidence: '课程总结里写下的迁移判断：换成单位成本更高、人群更老的市场，结论的哪一部分会变',
    stages: ['summary'],
  },
]

// ===========================================================================
// 营销方案实验
// ===========================================================================

export const CAMPAIGN_OBJECTIVES: LearningObjective[] = [
  {
    key: 'campaign_segment',
    statement: '能用群体维度（城市、年龄、收入、渠道、健康关注）说清这一轮该对谁说话，而不是对所有人说同一句',
    level: 'theory',
    evidence: '每轮的渠道与主张选择，与该轮各分层的转化结果之间的对应关系',
    stages: ['decide', 'review', 'summary'],
  },
  {
    key: 'campaign_channel_fit',
    statement: '能解释渠道与人群错配为什么会让投放白花，并指出本班哪一次投放是错配的',
    level: 'theory',
    evidence: '投放花费与各渠道人群占比的对照、退出率（都不买）的变化',
    stages: ['decide', 'review'],
  },
  {
    key: 'campaign_hypothesis',
    statement: '每轮投放之前先写下「我赌哪一群人会动」，再用结算结果验证这个赌',
    level: 'method',
    evidence: '教练问答里写下的判断，与下一轮投放方向是否一致',
    stages: ['decide', 'review'],
  },
  {
    key: 'campaign_transfer',
    statement: '换一个人群结构（更老、更贵、人数更少），能判断原方案的哪一部分还成立、哪一部分要推翻',
    level: 'transfer',
    evidence: '课程总结里写下的迁移判断',
    stages: ['summary'],
  },
]

// ===========================================================================
// 案例一 · 气泡茶饮上市四轮方案
// ===========================================================================

export const CASE1_OBJECTIVES: LearningObjective[] = [
  {
    key: 'case1_attribution',
    statement: '能把没买的人分到具体原因上，而不是笼统说一句「需求不够」',
    level: 'method',
    evidence: '归因诊断那一幕写下的判断，与系统给出的流失归因分布是否对得上',
    stages: ['diagnose', 'review', 'summary'],
  },
  {
    key: 'case1_segment_positioning',
    statement: '能说清细分与定位的关系：先分人，再决定对谁只说哪一句',
    level: 'theory',
    evidence: '各细分人群的转化差异，与每轮选择的主张之间的对应关系',
    stages: ['decide', 'diagnose', 'review'],
  },
  {
    key: 'case1_sample_validity',
    statement: '能判断一次结算得出的结论能不能外推：这是一个人说的，还是一群人说的',
    level: 'method',
    evidence: '诊断里对证据强度的表述（个案 / 分层分布 / 全市场）',
    stages: ['diagnose', 'review'],
  },
  {
    key: 'case1_transfer',
    statement: '换一个品类与人群，能判断这套归因方法还够不够用',
    level: 'transfer',
    evidence: '课程总结里写下的迁移判断',
    stages: ['summary'],
  },
]

// ===========================================================================
// 案例二 · 便利店自有品牌（小样本、效度）
// ===========================================================================

export const CASE2_OBJECTIVES: LearningObjective[] = [
  {
    key: 'case2_small_sample',
    statement: '能说清这 240 人的样本代表得了谁、代表不了谁',
    level: 'theory',
    evidence: '效度校验给出的偏离值，与学生在「这个样本能代表谁」那一幕写下的判断',
    stages: ['decide', 'validity', 'review', 'summary'],
  },
  {
    key: 'case2_interval',
    statement: '能用区间而不是一个数来描述结果：600 人里的 31% 和 240 人里的 31% 不是同一件事',
    level: 'method',
    evidence: '复盘里对样本量与结构的表述：有没有把「这就是全部」改口成「这只说明这批人」',
    stages: ['validity', 'review'],
  },
  {
    key: 'case2_transfer',
    statement: '换一个样本规模，能判断自己原来的结论还能不能说出口',
    level: 'transfer',
    evidence: '课程总结里写下的迁移判断',
    stages: ['summary'],
  },
]

// ===========================================================================
// 案例三 · 涨价与流失（单变量、二元结果）
// ===========================================================================

export const CASE3_OBJECTIVES: LearningObjective[] = [
  {
    key: 'case3_elasticity',
    statement: '能说清价格与转化率之间的取舍：涨到多少会开始赶走本来会买的人',
    level: 'theory',
    evidence: '四轮的价格与转化率序列，以及涨价的边际在哪一轮掉头',
    stages: ['decide', 'review', 'summary'],
  },
  {
    key: 'case3_info_loss',
    statement: '能判断一个只有「买 / 不买」的数据源丢掉了什么信息',
    level: 'method',
    evidence: '复盘里对二元结果的表述，以及它与案例一三向选择（买你 / 买竞品 / 都不买）的对照',
    stages: ['review'],
  },
  {
    key: 'case3_transfer',
    statement: '能判断这套单变量结论在组合决策（渠道 + 主张 + 投放）里还成不成立',
    level: 'transfer',
    evidence: '课程总结里写下的迁移判断',
    stages: ['summary'],
  },
]

// ===========================================================================
// 方案评审课
// ===========================================================================

export const CASE_REVIEW_OBJECTIVES: LearningObjective[] = [
  {
    key: 'review_account',
    statement: '能把一份方案算成账：单位毛利、获客回本、预算拆分，算不回来的地方就是没想清楚的地方',
    level: 'method',
    evidence: '方案里的预算拆分与单位毛利，与财务评审判定的算不回来的那几项',
    stages: ['draft', 'panel', 'summary'],
  },
  {
    key: 'review_stance',
    statement: '能说清同一个方案为什么在四个立场里会得到四句不同的话',
    level: 'theory',
    evidence: '四位评审的分歧点，以及学生自己对分歧点的判断',
    stages: ['panel', 'verdict'],
  },
  {
    key: 'review_priority',
    statement: '能按可复算的权重排出改进顺序，而不是按印象排序',
    level: 'transfer',
    evidence: '复盘里三条改进的排序，与它们各自对应的扣分项',
    stages: ['verdict', 'summary'],
  },
]

// ===========================================================================
// 理论对话课
// ===========================================================================

export const SEMINAR_OBJECTIVES: LearningObjective[] = [
  {
    key: 'seminar_frame',
    statement: '能把自己的模糊困惑翻译成一条理论可以处理的问题',
    level: 'theory',
    evidence: '第一幕写下的原问题，与导师改写后的问题之间的差距',
    stages: ['frame', 'probe', 'summary'],
  },
  {
    key: 'seminar_evidence',
    statement: '能指出自己的表述里哪一步缺证据，而不是把不知道藏起来',
    level: 'method',
    evidence: '被追问之后学生补充的证据，或明确承认的缺口',
    stages: ['probe', 'land'],
  },
  {
    key: 'seminar_boundary',
    statement: '能把一条理论压成一句自己能用的判断，并说清它在什么条件下会失效',
    level: 'transfer',
    evidence: '第三幕压出的判断句，以及课程总结里写下的迁移判断',
    stages: ['land', 'summary'],
  },
]

// ===========================================================================
// 证据质证课
//
// 这一课的目标层与前七个模式都不同：它练的不是「做出好判断」，
// 而是「拆掉一个看起来很好的判断」。所以目标写得比别处更狠——
// 证据一栏必须指向「学生指认的那一句」与「库里那条可核对证据」，
// 不能写「理解了证据的重要性」这类无法验证的说法。
// ===========================================================================

export const EVIDENCE_TRIAL_OBJECTIVES: LearningObjective[] = [
  {
    key: 'trial_observation_inference',
    statement: '能指出一份报告里哪几句是把观察当成了推断，并说出这句话缺的是哪一个事实',
    level: 'theory',
    evidence: '学生指认的句子编号，与库里标注的缺陷类型是否一致；指认理由里有没有说出缺的那个事实',
    stages: ['read', 'challenge', 'verdict'],
  },
  {
    key: 'trial_causal_leap',
    statement: '能识别从「同时发生」跳到「因此导致」的因果跳跃，并说清要补上什么才能成立',
    level: 'method',
    evidence: '指认的因果跳跃句与库中该条缺陷的对应关系，以及学生写下的「要补什么」',
    stages: ['challenge', 'verdict'],
  },
  {
    key: 'trial_evidence_strength',
    statement: '能为一个结论标出证据强度：个案、分层分布、还是全市场；并据此决定这句话该不该被采信',
    level: 'method',
    evidence: '学生给每条结论打的强度标签，与该条结论实际依据的样本口径之间的差距',
    stages: ['challenge', 'cross', 'verdict'],
  },
  {
    key: 'trial_transfer',
    statement: '换成另一份结论报告，能判断自己这套质证顺序还够不够用',
    level: 'transfer',
    evidence: '课程总结里写下的迁移判断：换一份没有数字的报告，哪一步会失效',
    stages: ['summary'],
  },
]

// ===========================================================================
// 判断下注课
//
// 这一课把「判断检验」从评价端推到决策端：学生必须在结算之前
// 先把判断写成可结算的东西。所以目标的核心是「标定」——
// 不是押得对不对，而是押得准不准、以及他敢不敢押。
// ===========================================================================

export const BELIEF_BETTING_OBJECTIVES: LearningObjective[] = [
  {
    key: 'bet_commit',
    statement: '能在看到结果之前把「我觉得会怎样」写成可结算的形式：赌哪一群人、落在哪个区间',
    level: 'method',
    evidence: '每轮结算前提交的下注记录（人群 + 转化率区间），缺一轮即视为没做到',
    stages: ['decide', 'review'],
  },
  {
    key: 'bet_calibration',
    statement: '能看出自己的下注系统性地偏高还是偏低，并说清偏在哪一类人群上',
    level: 'theory',
    evidence: '四轮下注区间与实际转化率的偏差序列，以及课程总结里对偏差方向的表述',
    stages: ['decide', 'review', 'summary'],
  },
  {
    key: 'bet_width',
    statement: '能根据自己上一轮的偏差调整区间宽度，而不是每轮都押同一个宽度',
    level: 'method',
    evidence: '四轮区间宽度的变化序列，与前一轮偏差方向是否对应',
    stages: ['decide', 'review'],
  },
  {
    key: 'bet_transfer',
    statement: '换一个人群结构，能判断自己原来的下注习惯还准不准',
    level: 'transfer',
    evidence: '课程总结里写下的迁移判断：换一批更老更贵的人，哪一类下注会失准',
    stages: ['summary'],
  },
]

// ===========================================================================
// 反事实拆解课
//
// 这一课不给学生一个新市场，而是给他同一个市场的两个版本。
// 目标的核心是「把差值归到一条判断上」——这是因果推断里最难的一步，
// 也是唯一能检验「他到底懂不懂这个变量」的一步。
// ===========================================================================

export const COUNTERFACTUAL_OBJECTIVES: LearningObjective[] = [
  {
    key: 'cf_single_variable',
    statement: '能说清两个世界之间只差哪一个条件，并确认这个差别是自己造成的而不是别的因素',
    level: 'theory',
    evidence: '学生在拆解幕写下的「唯一变量」，与系统实际改动的那个条件是否一致',
    stages: ['run', 'diff'],
  },
  {
    key: 'cf_attribute_gap',
    statement: '能把两条曲线的差值归到自己判断里的某一条上，而不是笼统说「成本高了所以差了」',
    level: 'method',
    evidence: '归因幕写下的判断句，以及它指向的变量与差值方向的对应关系',
    stages: ['diff', 'attribute'],
  },
  {
    key: 'cf_magnitude',
    statement: '能说出差值有多大是结构性的、有多大是自己决策造成的',
    level: 'method',
    evidence: '归因幕里对差值的拆分：结构性部分与决策性部分各占多少',
    stages: ['attribute', 'summary'],
  },
  {
    key: 'cf_transfer',
    statement: '换一个被改动的条件，能判断自己原来的结论还成不成立',
    level: 'transfer',
    evidence: '课程总结里写下的迁移判断：把「单位成本上涨」换成「竞品降价」，结论的哪一部分要推翻',
    stages: ['summary'],
  },
]

/** 内容侧兜底：库里 modes.objectives 为空时按模式 key 取这份（老库升级后不至于没有目标） */
export const OBJECTIVES_BY_MODE: Record<string, LearningObjective[]> = {
  pricing_lab: PRICING_OBJECTIVES,
  campaign_lab: CAMPAIGN_OBJECTIVES,
  case1_tea_launch: CASE1_OBJECTIVES,
  case2_convenience_brand: CASE2_OBJECTIVES,
  case3_price_hike: CASE3_OBJECTIVES,
  theory_seminar: SEMINAR_OBJECTIVES,
  case_review: CASE_REVIEW_OBJECTIVES,
  evidence_trial: EVIDENCE_TRIAL_OBJECTIVES,
  belief_betting: BELIEF_BETTING_OBJECTIVES,
  counterfactual_lab: COUNTERFACTUAL_OBJECTIVES,
}

export const OBJECTIVE_LEVEL_LABEL: Record<LearningObjective['level'], string> = {
  theory: '理论',
  method: '方法',
  transfer: '迁移',
}
