// ---------------------------------------------------------------------------
// 演示剧本：整堂课预先编排好，主持人只点「下一步」
//
// 解决的是一个很具体的现场问题：演示时没人愿意替学生填表。
// 一堂四幕的课要提交四轮方案、读诊断、写判断——真按学生的流程走，
// 主持人要在台上填二十多个字段，演示就变成了填表比赛。
//
// 所以这里把整堂课写成一条剧本：每一步是什么类型、提交什么方案、
// 这一步要让观众看到什么。主持人的唯一操作是点「下一步」。
//
// 三条规矩：
//   1. 剧本里的方案必须是真实会被引擎结算的方案，不能是摆拍。
//      演示的价值就在于「数字真的是算出来的」——所以每一轮都照常走结算、照常调模型发声。
//   2. 剧本必须故意包含一个错误判断。演示一堂课怎么教思维，
//      只演「做对了」是演不出来的：必须让学生看见「读错归因 → 改错方案 → 结果更差」。
//   3. 每一步都要写清「这一步看什么」。主持人不是系统，他需要知道此刻该讲什么。
// ---------------------------------------------------------------------------

/** 一步的种类：决定点「下一步」时系统去做什么 */
export type DemoStepKind =
  /** 开局：建会话、登记第一幕介质 */
  | 'start'
  /** 交接到下一幕 */
  | 'advance'
  /** 提交一轮方案并结算（方案由剧本给定，不接受输入） */
  | 'submit'
  /** 教练问答：剧本里预写的学生判断 */
  | 'coach'
  /** 停在这里讲解，不做任何动作 */
  | 'talk'
  /** 全部结束 */
  | 'done'

export interface DemoStep {
  kind: DemoStepKind
  /** 这一步在演示里的标题 */
  title: string
  /** 此刻该让观众看什么——给主持人的提示，会显示在演示台上 */
  lookAt: string
  /** 提交轮的方案（kind = submit） */
  plan?: {
    price: number
    campaignSpend: number
    serviceQuality: number
    channel?: string
    claim?: string
  }
  /** 教练问答里学生写下的判断（kind = coach） */
  studentText?: string
  /** 这一步预计要等多久（秒），用于提示主持人别以为卡住了 */
  expectSeconds?: number
}

export interface DemoScript {
  key: string
  title: string
  /** 一句话说清这堂课在争什么 */
  tension: string
  /** 用哪个模式 */
  modeKey: string
  /** 以谁的身份开局 */
  studentId: string
  studentName: string
  /** 开局时可选覆盖的市场刻度；不填就用模式自带的 */
  scenario?: Record<string, number | string>
  steps: DemoStep[]
}

// ---------------------------------------------------------------------------
// 剧本一 · 茶饮新品上市（营销方案实验，四幕四轮）
//
// 这是平台的第一堂完整示范课，也是演示的首选：它同时用到四种能力。
//
// 剧本故意设计成「先犯一次典型的错」：
//   第 1 轮  选错渠道（商超）→ 渠道覆盖率只有 23%，大量「渠道买不到」
//   第 2 轮  读错归因（把渠道问题当成投放不够）→ 加满投放，利润转负
//   第 3 轮  读对归因 → 换到覆盖率更高的便利店，转化率与利润同时回升
//   第 4 轮  再修正主张与服务质量 → 利润创新高
//
// 中间那一次「读错」是整堂课的教学核心：归因给的是「为什么没买」，
// 学生却常把它读成「知名度不够」。演示必须把这个错演出来，
// 否则观众只会看到一个人一路做对，学不到任何判断。
//
// 注意：渠道覆盖率最高也只有 40%，因为人群的渠道是三元的（便利店 218 / 外卖 242 / 商超 140）。
// 所以「换渠道」只能把覆盖率从 23% 提到 36%，真正拉开差距的是主张与服务质量。
// 这一点剧本必须如实呈现——把渠道说成决定性变量，就是把课教错。
// ---------------------------------------------------------------------------

export const SCRIPT_TEA_LAUNCH: DemoScript = {
  key: 'tea-launch',
  title: '案例一 · 茶饮新品上市',
  tension: '同一份 6 万预算，先解决「没人知道」还是「想买买不到」？读错归因，钱会白花。',
  modeKey: 'case1_tea_launch',
  studentId: 'demo01',
  studentName: '演示学生 A',
  steps: [
    {
      kind: 'start',
      title: '开局：进入第一幕「情境与约束」',
      lookAt: '注意左侧的步骤条——教师在装配器里排的顺序，学生真的会按这个顺序走。',
      expectSeconds: 5,
    },
    {
      kind: 'advance',
      title: '进入第二幕「四轮方案」',
      lookAt: '这一幕挂了三类资产：600 人的人群、五个角色（竞品/渠道商/三个理论体）、一份速查卡介质。',
      expectSeconds: 3,
    },
    {
      kind: 'submit',
      title: '第 1 轮 · 故意选错渠道',
      lookAt: '方案看着很合理：定价 100、投 3 万、主张「高性价比」。但渠道选了商超——只有 23% 的人在那儿买。',
      plan: { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'supermarket', claim: 'value' },
      expectSeconds: 90,
    },
    {
      kind: 'submit',
      title: '第 2 轮 · 典型的读错：把渠道问题当成投放不够',
      lookAt: '上一轮的归因明明写着「渠道买不到」是最大的一类，这一轮却把预算加满、渠道不变。转化率只涨了几个点，利润直接转负——钱白花了。',
      plan: { price: 100, campaignSpend: 60000, serviceQuality: 0.6, channel: 'supermarket', claim: 'value' },
      expectSeconds: 90,
    },
    {
      kind: 'submit',
      title: '第 3 轮 · 读对归因：换渠道',
      lookAt: '同样的钱，只把渠道换成便利店。「渠道买不到」少了一大截，转化率与利润同时回升——归因真的能指导动作。',
      plan: { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'convenience', claim: 'value' },
      expectSeconds: 90,
    },
    {
      kind: 'submit',
      title: '第 4 轮 · 修正主张与服务质量',
      lookAt: '渠道换对之后，剩下的流失主要是「主张不对路」。换成「控糖与健康」并把服务提上去，利润创新高。',
      plan: { price: 100, campaignSpend: 30000, serviceQuality: 0.9, channel: 'convenience', claim: 'health' },
      expectSeconds: 90,
    },
    {
      kind: 'advance',
      title: '进入第三幕「归因诊断」',
      lookAt: '这一幕不接收决策——学生的工作是读诊断、写判断。',
      expectSeconds: 3,
    },
    {
      kind: 'coach',
      title: '教练问答：学生写下一个读错的判断',
      lookAt: '教练不纠正答案，只指出他把哪个归因读成了哪个。这就是「思维培养」落到界面上的样子。',
      studentText: '最后一轮还有一百多人「渠道买不到」，主要是我知名度不够，应该继续加投放。',
      expectSeconds: 60,
    },
    {
      kind: 'coach',
      title: '教练问答：学生重读一遍',
      lookAt: '同一个教练、同样的事实，换一个判断，判定从「读偏了」变成「读对了」。教练读的是事实，不是标准答案。',
      // 剧本不写死人数：同一步每次结算的人数会随种子变化，写死就会与教练读到的数字对不上。
      // 教练对数字要求很严——学生写「大约一百多人」可以，写具体数字就必须准。
      studentText: '我重读了最新一轮的归因：「渠道买不到」是最大的一类，「主张不对路」次之。这两类人加投放都救不了——前者换渠道，后者换主张。',
      expectSeconds: 60,
    },
    {
      kind: 'advance',
      title: '进入第四幕「复盘与迁移」',
      lookAt: '最后一幕：把四轮放在一起看，哪一轮诊断读对了、哪一轮照着错误的诊断改了方案。',
      expectSeconds: 3,
    },
    {
      kind: 'done',
      title: '演示结束',
      lookAt: '整堂课走完：四轮结算、三次交接、两次教练问答，全程零输入。',
    },
  ],
}

// ---------------------------------------------------------------------------
// 剧本二 · 便利店自有品牌（小样本 + 效度）
//
// 这堂课教的是「怀疑数字本身」：240 人的样本能不能代表市场。
// 剧本的重点不在方案做得多好，而在第三幕的效度教练——
// 它会拿真实的偏离值（TVD）告诉学生，这个结论的适用边界在哪。
//
// 但前两轮也有一课要上，而且只能在这个案例里上：
// **案例一的经验不能照搬**。两堂课用同一个引擎、同一套渠道与主张，
// 而人群的渠道结构正好相反——
//   案例一 600 人：便利店 218 / 外卖 242 / 商超 140（外卖覆盖 40% 最高）
//   案例二 240 人：便利店 113 / 外卖 92  / 商超 35 （便利店覆盖 47% 最高）
// 所以案例一里「换到外卖」是涨，案例二里同样的动作是掉。
// 第三轮剧本故意只改渠道这一个变量，让这个对照干干净净。
//
// 剧本里的数字都来自引擎实测（scripts/probe-case-plans.ts，5 个种子取均值），不是推测：
// 换渠道、换主张、加投放、加服务各自的转化率与利润都扫过。
// ---------------------------------------------------------------------------

export const SCRIPT_CONVENIENCE: DemoScript = {
  key: 'convenience-brand',
  title: '案例二 · 便利店自有品牌',
  tension: '只有 240 人、只有三轮。这个样本能代表谁？案例一的经验搬过来还成立吗？',
  modeKey: 'case2_convenience_brand',
  studentId: 'demo02',
  studentName: '演示学生 B',
  steps: [
    {
      kind: 'start',
      title: '开局：进入第一幕「情境与约束」',
      lookAt: '注意约束：只有三轮，而人群的渠道是三元的——铺错渠道的人根本不会遇见你。',
      expectSeconds: 5,
    },
    {
      kind: 'advance',
      title: '进入第二幕「三轮方案」',
      lookAt: '与案例一同一个引擎、同一套主张与渠道，只有市场结构与人群不同。换资产就是换课。',
      expectSeconds: 3,
    },
    {
      kind: 'submit',
      title: '第 1 轮 · 照搬案例一读对归因后的那一轮',
      lookAt: '便利店 + 高性价比 + 3 万，和案例一第 3 轮一模一样。看归因：「渠道买不到」和「主张不对路」几乎一样多。',
      plan: { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'convenience', claim: 'value' },
      expectSeconds: 90,
    },
    {
      kind: 'submit',
      title: '第 2 轮 · 换主张',
      lookAt: '这批人价格敏感型只占四分之一，同一句「高性价比」在这里的效果远不如在大众市场里。换成「控糖与健康」后，「主张不对路」少了一半多。',
      plan: { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'convenience', claim: 'health' },
      expectSeconds: 90,
    },
    {
      kind: 'submit',
      title: '第 3 轮 · 只改渠道做对照：案例一的经验在这里失效',
      lookAt: '只改一个变量——渠道从便利店换成外卖。转化率与利润都掉了，「渠道买不到」反而更多。因为这 240 人的渠道结构与案例一相反：便利店覆盖 47%，外卖只有 38%。',
      plan: { price: 100, campaignSpend: 30000, serviceQuality: 0.6, channel: 'delivery', claim: 'health' },
      expectSeconds: 90,
    },
    {
      kind: 'advance',
      title: '进入第三幕「这个样本能代表谁」',
      lookAt: '这一幕的教练不是诊断教练，是样本效度教练——它读的是偏离值与卡方检验。',
      expectSeconds: 3,
    },
    {
      kind: 'coach',
      title: '效度问答：学生想外推',
      lookAt: '教练不会说「对」或「错」，只会说「这个结论能支撑到哪一步」。',
      studentText: '这三轮证明：主张比渠道重要，这条经验可以推广到所有便利店。',
      expectSeconds: 60,
    },
    {
      kind: 'coach',
      title: '效度问答：学生把边界说清楚',
      lookAt: '同一个样本、同样的偏离值，结论从「可以推广」变成「需要限定条件」。',
      studentText: '这个样本的平均偏离是 0.053，偏差最大的是月可支配收入（0.1033）。结论只适用于收入结构相近的客群，不能当成全国便利店。',
      expectSeconds: 60,
    },
    {
      kind: 'advance',
      title: '进入第四幕「复盘与迁移」',
      lookAt: '最后一幕对照案例一：同一套方案放到 600 人大众市场里还成立吗。',
      expectSeconds: 3,
    },
    {
      kind: 'done',
      title: '演示结束',
      lookAt: '这堂课教的是怀疑数字本身——与案例一教的「读懂数字」是两种不同的判断。',
    },
  ],
}

// ---------------------------------------------------------------------------
// 剧本三 · 涨价与流失（定价实验）
//
// 这堂课的价值恰恰在于它「少给了一样东西」：只有转化率，没有流失归因。
// 剧本故意让主持人演示「不涨价微利、小涨更赚、涨过头崩掉、回到最优」的完整曲线。
//
// 四轮价格按引擎实测扫出来（unitCost 82、投放 2 万、服务 0.6，5 个种子取均值）：
//    90 → 93.9% / -4981（降价即亏损）
//   100 → 78.6% /  8292
//   110 → 58.8% / 12950
//   120 → 44.7% / 13949 ← 实测最优
//   160 → 15.2% /  3743（比不涨价还低）
// 剧本取 100 → 110 → 160 → 120，四轮连起来就是一条完整的需求曲线。
//
// 早期版本第三轮用的是 140 并写「利润掉回原点以下」——实测 140 的利润是 9974，
// 比不涨价的 8292 还高，文案与引擎对着干。涨到 160 才真的掉回原点以下。
// ---------------------------------------------------------------------------

export const SCRIPT_PRICE_HIKE: DemoScript = {
  key: 'price-hike',
  title: '案例三 · 涨价与流失',
  tension: '原料涨了 12%，单位成本抬到 82 元。涨不涨？涨多少？——这堂课只告诉你有多少人买，不告诉你为什么。',
  modeKey: 'case3_price_hike',
  studentId: 'demo03',
  studentName: '演示学生 C',
  steps: [
    {
      kind: 'start',
      title: '开局：进入第一幕「情境与约束」',
      lookAt: '注意市场刻度：单位成本 82、基准价 100。这个刻度决定了这堂课有没有张力。',
      expectSeconds: 5,
    },
    {
      kind: 'advance',
      title: '进入第二幕「四轮定价」',
      lookAt: '这堂课没有人群发声者的归因——发声者被明确禁止编造「太贵了」这类原因，因为平台没给。',
      expectSeconds: 3,
    },
    {
      kind: 'submit',
      title: '第 1 轮 · 不涨价',
      lookAt: '定价 100 卖得动，转化率很高，但单位成本 82——每件只赚 18 元，利润很薄。',
      plan: { price: 100, campaignSpend: 20000, serviceQuality: 0.6 },
      expectSeconds: 90,
    },
    {
      kind: 'submit',
      title: '第 2 轮 · 小涨',
      lookAt: '涨到 110，转化率掉了一截，利润反而明显上去了——这就是取舍。',
      plan: { price: 110, campaignSpend: 20000, serviceQuality: 0.6 },
      expectSeconds: 90,
    },
    {
      kind: 'submit',
      title: '第 3 轮 · 涨过头',
      lookAt: '涨到 160，转化率崩到十几个点，利润比不涨价还低。涨过头了。',
      plan: { price: 160, campaignSpend: 20000, serviceQuality: 0.6 },
      expectSeconds: 90,
    },
    {
      kind: 'submit',
      title: '第 4 轮 · 回到最优',
      lookAt: '回到 120：转化率与利润的平衡点。四轮连起来就是一条完整的需求曲线——不涨价微利、小涨更赚、涨过头崩掉。',
      plan: { price: 120, campaignSpend: 20000, serviceQuality: 0.6 },
      expectSeconds: 90,
    },
    {
      kind: 'advance',
      title: '进入第三幕「复盘与对照」',
      lookAt: '对照问题：同样的市场，如果每轮多告诉你「他们为什么没买」，你的第四轮会怎么改。',
      expectSeconds: 3,
    },
    {
      kind: 'done',
      title: '演示结束',
      lookAt: '这堂课教的是「信息不够用时怎么做判断」——少掉的那部分信息有多重要。',
    },
  ],
}

export const DEMO_SCRIPTS: DemoScript[] = [SCRIPT_TEA_LAUNCH, SCRIPT_CONVENIENCE, SCRIPT_PRICE_HIKE]

export function findScript(key: string): DemoScript | null {
  return DEMO_SCRIPTS.find((script) => script.key === key) ?? null
}
