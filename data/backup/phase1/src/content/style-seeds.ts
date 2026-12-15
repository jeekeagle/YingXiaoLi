// ---------------------------------------------------------------------------
// 风格资产：视觉规范 + 表达风格
//
// 视觉风格的 design_spec 是一段自含六维（色彩/边框/层级/字体/留白/动效）的自然语言规范，
// 生成 HTML 介质时整体注入容器契约，替换默认设计规范段。
// 为什么用自然语言而不是 CSS 变量表：模型生成的是整页版面而不是套壳模板，
// 「留白宁空勿挤」这类排版气质只有自然语言能表达。
//
// 为什么整体替换而不是逐维合并：半套规范合并会产生视觉精神分裂，
// 整体替换保证语义完整、结果可预期。
//
// 27 套视觉规范迁移自原「营小理」系统 src/lib/system-config.ts 的
// DEFAULT_HTML_STYLE_PRESETS，文本一字未改；配色由人工逐套校对。
// ---------------------------------------------------------------------------

export interface StyleSeed {
  key: string
  name: string
  description: string
  palette: { primary: string; background: string; text: string; accent?: string }
  design_spec: string
  is_default?: boolean
}

const EXPRESSIVE_STYLES: StyleSeed[] = [
  {
    key: 'seminar',
    name: "研讨导向",
    description: "表达风格：语言简洁，以待论证的问题组织内容。",
    palette: {"primary":"#475569","background":"#f8fafc","text":"#1f2937"},
    design_spec: `语言简洁，以待论证的问题组织内容。先列证据再提出任务，不预设唯一结论。`,
  },
]

const SOFT_UI_STYLE: StyleSeed = {
  key: 'soft-ui',
  name: 'Soft UI · 柔和界面',
  description: '浅灰蓝页面、白色卡片、大圆角、柔和有色阴影。适合投屏讲授。',
  palette: { primary: '#6366f1', background: '#f8fafc', text: '#1f2937', accent: '#a5b4fc' },
  design_spec: [
    '色彩：浅灰蓝页面底（#f8fafc），白色卡片，主强调色靛蓝 #6366f1，辅助色 #a5b4fc，正文 #1f2937。',
    '形状：卡片 16–24px 圆角，无硬边框；阴影用带色柔和阴影（0 8px 24px rgba(99,102,241,0.08)），不用纯黑阴影。',
    '层级：靠留白、字号与卡片分组建立层级，不靠粗边框。',
    '字体：系统字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif）；正文 16px、行高 1.75；标题字重 600。',
    '留白：区块间留白 24px 以上，宁可空，不要挤。',
    '动效：仅 opacity / transform 的轻过渡（200ms），不得自动播放强干扰动画。',
  ].join('\n'),
  is_default: true,
}

/** 平台原生的高信息密度风格：与 27 套迁移风格不同，它是为「速查卡 / 信息图」这类
 *  内容专门写的——原系统没有对应预设。 */
const PLATFORM_VISUAL_STYLES: StyleSeed[] = [
  {
    key: 'swiss-grid',
    name: '瑞士网格 · 高信息密度',
    description: '白底黑字、细线分栏、严格网格。适合信息图与速查卡。',
    palette: { primary: '#111827', background: '#ffffff', text: '#111827', accent: '#e11d48' },
    design_spec: [
      '色彩：白底（#ffffff）黑字（#111827）为主，唯一强调色朱红 #e11d48，每屏至多一处强调级重点。',
      '形状：直角、零圆角、零阴影、零渐变；分隔用 1px 细线（#e5e7eb）与留白，不用色块堆叠。',
      '层级：通过字号对比（标题 32px / 小标题 18px / 正文 15px）、线条粗细与网格对齐建立层级。',
      '网格：12 列网格，栏间距 24px；模块严格对齐到网格线，不允许随意偏移。',
      '字体：系统字体栈；数字使用等宽字体（ui-monospace）并右对齐，便于横向比较。',
      '留白：模块间 32px 以上；信息密度高但每个模块内部保持呼吸。',
    ].join('\n'),
  },
  {
    key: 'blackboard',
    name: '板书风 · 手写感',
    description: '深色底、粉笔色字、手绘感框线。适合白话解读与课堂推导。',
    palette: { primary: '#fde68a', background: '#1f2937', text: '#f3f4f6', accent: '#fca5a5' },
    design_spec: [
      '色彩：深墨绿/深灰底（#1f2937），正文粉白 #f3f4f6，重点粉黄 #fde68a，警示粉红 #fca5a5；整体低饱和。',
      '形状：框线用 2px 虚线或手绘感不规则圆角（如 border-radius: 255px 15px 225px 15px / 15px 225px 15px 255px 这类不对称值），不要标准圆角。',
      '层级：靠粉笔色区分与框线粗细建立层级，不用阴影与渐变。',
      '字体：优先手写感字体栈（"Kaiti SC", "STKaiti", "KaiTi", cursive），正文 17px、行高 1.9。',
      '留白：像黑板一样留大片空白，重点处才画框。',
      '动效：不做自动动画。',
    ].join('\n'),
  },
]

const LEGACY_VISUAL_STYLES: StyleSeed[] = [
  {
    key: 'minimalist_flat',
    name: "极简平面（默认）",
    description: "全站默认视觉语言：白底黑字 + 品红强调、2px 直角黑边、零阴影零渐变",
    palette: {"background":"#ffffff","primary":"#ff3366","text":"#111111","accent":"#000000"},
    design_spec: `【容器设计规范（Minimalist Flat，全站统一视觉语言）】
- 色彩：白底黑字为主，唯一强调色 #ff3366（品红），强调有节制——每屏至多一处品红级重点。
- 边框：2px 实线黑边（border: 2px solid #000），直角、零圆角、零阴影、零渐变。
- 层级：通过边框粗细、留白与字号建立层级，不依赖色彩与阴影。
- 字体：系统字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif），正文 15-17px、行高 1.7。
- 留白：区块间留白充足（24px+），宁可空，不要挤。
- 动效（如有）：仅 opacity/transform 的轻过渡，不得自动播放强干扰动画。`,
  },
  {
    key: 'academic_paper',
    name: "学术纸感",
    description: "米白纸面 + 衬线标题 + 脚注式标注，像一份严谨的讲义/论文排版",
    palette: {"background":"#faf9f5","primary":"#8b2500","text":"#1a1a1a","accent":"#1f3a5f"},
    design_spec: `【容器设计规范（学术纸感）】
- 色彩：米白纸面底色（#faf9f5 附近），墨黑正文（#1a1a1a），强调色用深红（#8b2500）或藏蓝（#1f3a5f）二选一，全文统一。
- 边框：细分隔线（1px solid #d8d4c8）与双线分隔（章节级），零圆角、零阴影；引用块用左侧竖线 + 浅底。
- 层级：靠字号阶梯（标题显著大于正文）与编号体系（1. / 1.1 / 图 1）建立，克制使用颜色。
- 字体：标题用衬线字体栈（Georgia, "Songti SC", "SimSun", serif），正文系统字体栈；正文 15-17px、行高 1.8，段落首行可缩进。
- 留白：页边距感强（内容区左右留白 32px+），章节间距大，像翻页的呼吸感。
- 动效（如有）：几乎不用动效，仅悬停态的极轻下划线/底色变化。`,
  },
  {
    key: 'editorial_magazine',
    name: "杂志编辑",
    description: "大字标题 + 分栏网格 + 高对比图文块，像一本主题杂志的专题页",
    palette: {"background":"#ffffff","primary":"#ff5c00","text":"#111111","accent":"#ffd400"},
    design_spec: `【容器设计规范（杂志编辑）】
- 色彩：高对比双色调（如 #111 底/字 + 单一亮色 #ffd400 或 #ff5c00），可用大面积色块分章；黑底段落与白底段落交替制造节奏。
- 边框：粗黑分割线（3-4px）+ 细线辅助，直角为主，个别元素可用大圆角色块（一个页面至多一处）。
- 层级：超大号标题（正文 3-4 倍）+ 章节眉标（编号 + 小标签）+ 正文三级；利用栏宽变化（宽图/窄文）制造版面张力。
- 字体：标题用重磅无衬线（system-ui 粗体，font-weight 800+），正文系统字体栈；正文 15-17px、行高 1.7。
- 留白：标题四周大量留白（48px+），正文分栏（两栏 column 布局）时栏间距 32px+。
- 动效（如有）：仅 hover 的位移/底色切换，克制不抢戏。`,
  },
  {
    key: 'editorial',
    name: "编辑杂志风",
    description: "编辑风杂志版面：衬线大标题 + 中性纸色 + 图文长文节奏，像一本严肃刊物的深度专题",
    palette: {"background":"#f7f5f2","primary":"#a63d2f","text":"#1c1b19","accent":"#22456e"},
    design_spec: `【容器设计规范（Editorial 编辑杂志风）】
- 色彩：米白纸底（#f7f5f2 或 #faf9f7），正文近黑（#1c1b19，次要文字 rgba(28,27,25,0.62)）；唯一强调色深红（#a63d2f）或墨蓝（#22456e）二选一全文统一，只用于章节编号、引文竖线、关键术语与链接；分隔线用暖灰（#d9d5cd）；禁止高饱和荧光色与渐变背景。
- 边框：印刷感的细结构线——1px solid rgba(28,27,25,0.18) 顶部横线分章（每章以「大号衬线编号 + 顶部细线」开头）；引文块左侧 3px 强调色竖线 + 浅暖灰底；图片/图表框 1px 边框 + 下方图注；圆角一律 0（直角），阴影几乎不用（唯一例外：大幅图像可有 0 12px 32px rgba(28,27,25,0.10) 的纸面浮起感）。
- 层级：杂志编辑语法——超大号衬线标题（Hero 44-64px，字号阶梯到正文 16-17px）；章节以大号衬线编号（01/02/03）+ 小号大字距眉标（letter-spacing 0.25em，如 "CHAPTER 01 · 章节名"）；段落首字下沉（::first-letter 放大 2.5-3 行高、强调色）；两栏正文（column-count: 2，栏间距 32px+，移动端退化为单栏）；图文交错制造翻页节奏。
- 字体：标题衬线展示字体栈（Georgia, "Songti SC", "SimSun", serif）；正文同族衬线或系统栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif）；正文 16-17px、行高 1.75-1.85、测度控制在 65-75 字符/行（max-width 约 68ch）；小字图注 12-13px、大字距眉标 10-11px。
- 留白：长文呼吸节奏——区块 py-16 至 py-24（64-96px），段落间距充足；标题四周留白 48px+；内容最大宽度 1152px 内居中，正文列更窄（约 720px）营造阅读专注感；整页宁松勿紧。
- 动效：印刷静止——几乎不用动效；仅悬停时链接下划线从左滑入（200ms ease-out）、图片极缓放大（scale 1.02，500ms ease-in-out）；章节标题进入视口时轻微上浮淡入（200ms，prefers-reduced-motion 下禁用）；禁止大面积动画、弹跳与自动播放。`,
  },
  {
    key: 'terminal_dark',
    name: "暗夜终端",
    description: "深色底 + 等宽字体 + 代码高亮式配色，像一份技术备忘录/终端输出",
    palette: {"background":"#0d1117","primary":"#3fb950","text":"#c9d1d9","accent":"#d29922"},
    design_spec: `【容器设计规范（暗夜终端）】
- 色彩：深底（#0d1117 附近），浅灰正文（#c9d1d9），强调色用终端绿（#3fb950）或警示橙（#d29922）；代码/术语用等宽字体 + 高亮底色块。
- 边框：1px 半透明亮边（rgba(255,255,255,0.15)）分区，圆角 6px 以内，零阴影；重点块可用全边框 + 底色微亮。
- 层级：靠亮色标签、命令行前缀符号（$ / >）与缩进表达，像终端里的结构化输出。
- 字体：正文与代码均用等宽字体栈（ui-monospace, "SF Mono", "Cascadia Mono", Consolas, monospace），正文 14-16px、行高 1.75。
- 留白：紧凑而有节奏（区块 16-24px），保持终端的密度感但不拥挤。
- 动效（如有）：仅 hover 亮度变化与光标闪烁式细节，禁止大面积动画。`,
  },
  {
    key: 'glassmorphism_nocturne',
    name: "夜航玻璃拟态",
    description: "深墨夜景 + 无色毛玻璃面板 + 香槟金唯一强调，安静的奢华感与电影感",
    palette: {"background":"#0b1322","primary":"#e4b863","text":"#ffffff","accent":"#7c9cc4"},
    design_spec: `【容器设计规范（Nocturne Glassmorphism 夜航玻璃拟态）】
- 色彩：深墨蓝夜景底色 #0B1322（页面边缘可向近黑 #060A13 过渡），背景必须叠 2-3 个大半径柔和光源光斑（radial-gradient，如 rgba(124,156,196,0.28) 与 rgba(51,81,122,0.35)，可选一处 rgba(228,184,99,0.12) 暖点缀）；正文标题 #FFFFFF、正文 rgba(255,255,255,0.8)、说明文字 rgba(255,255,255,0.5)；唯一强调色香槟金 #E4B863（亮部 #F3DCA8），只用于主 CTA、关键数字与高亮词语，绝不大面积铺色。
- 边框：玻璃面板一律 1px rgba(255,255,255,0.15) 边框（hover 提升至 0.30-0.35）；圆角 16-24px（rounded-2xl/3xl 等效）；阴影必须三层有方向——外层深阴影 0 16px 40px rgba(3,7,18,0.5) + 顶边受光 inset 0 1px 0 rgba(255,255,255,0.22) + 底边背光 inset 0 -1px 0 rgba(2,6,16,0.35)；全屏叠 2%-3% SVG feTurbulence 噪点（内联 data URI）保留颗粒感。
- 层级：玻璃面板背景 rgba(255,255,255,0.05-0.12)（禁止超过 15%、禁止给玻璃本身上色——颜色属于夜景背景），配 backdrop-filter: blur(40-60px) saturate(180%)（移动端可降至 30px）；面板内叠一层从 rgba(255,255,255,0.12) 到透明的顶部内发光渐变；层级靠玻璃叠放深浅与字号阶梯建立。
- 字体：系统字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif），标题 font-weight 600 白色，正文 15-17px、行高 1.7。
- 留白：区块间距 py-16 至 py-24 节奏（64-96px），卡片内边距 24-40px，卡片间距 24-32px；内容最大宽度约束在 6xl 等效（1152px）内。
- 动效：所有过渡 500ms cubic-bezier(0.16,1,0.3,1) spring 缓动；卡片 hover 轻微上浮（translateY -4px）+ 边框提亮 + 阴影加深，按钮 hover 上浮 2px，按下 scale 0.97（150ms ease-out）；禁止 duration-100/150 快速过渡与 bounce 弹跳。`,
  },
  {
    key: 'natural_organic',
    name: "自然有机风",
    description: "温暖米色大地色系 + 有机圆角 + 衬线标题，自然纹理与手工质感",
    palette: {"background":"#faf6f1","primary":"#8b9d77","text":"#5c4033","accent":"#d4a373"},
    design_spec: `【容器设计规范（Natural Organic 自然有机风）】
- 色彩：温暖米色底 #faf6f1，主文字深棕 #5c4033（正文辅色 #78716c，禁止纯黑 #000000）；强调色鼠尾草绿 #8b9d77 与暖棕褐 #d4a373 双辅（绿为植物生机、褐为大地温度），冷色（蓝/紫/青）禁止出现；整页无高饱和霓虹色，像被阳光晒暖的亚麻织物。
- 边框：1px #e7e5e4（stone-200）细边框，卡片用不规则大圆角 border-radius 2rem（约 32px，可各角微差制造 blob 有机感）；阴影克制（shadow-sm 等效以内，禁止 lg/xl 重阴影）；禁止尖锐直角与完美矩形。
- 层级：靠衬线标题的字号阶梯（H1 36-48px → H3 20-24px）与留白呼吸建立，辅以鼠尾草绿小标签、暖褐编号点缀；卡片网格 1/2/3 列自适应，像手作摊开的一桌自然物。
- 字体：标题衬线字体栈（Georgia, "Songti SC", serif, 字距略收紧），正文系统无衬线栈；正文 15-17px、行高 1.8 的舒适阅读节奏。
- 留白：区块 py-16 至 py-24（64-96px），卡片内边距 24-32px，卡片间距 24-32px；内容最大宽度 1152px 内居中；整体宁松勿紧，模拟自然生长的空间感。
- 动效：Botanical Slowness——过渡 500ms 以上 ease-in-out，模拟植物生长速度；hover 时轻微下沉 2px（Soft Earth Press，土被按压的踏实感）并加深土色底色，文字/图标向深绿缓慢过渡（Verdant Tint，被光照唤醒的生命感）；禁止弹跳漂浮与快速闪烁。`,
  },
  {
    key: 'frutiger_aero',
    name: "Frutiger Aero",
    description: "Vista/7 时代玻璃美学：天蓝渐变 + 半透明面板 + 果冻按压，清新通透的数字自然感",
    palette: {"background":"#38bdf8","primary":"#6ee7b7","text":"#075985","accent":"#bae6fd"},
    design_spec: `【容器设计规范（Frutiger Aero）】
- 色彩：整页天空蓝垂直渐变（linear-gradient to bottom，#7dd3fc → #38bdf8 → #0ea5e9）；文字深天蓝 #075985 为主（玻璃面板上），深色区域可用白字 #FFFFFF + 轻文字投影；强调色用自然极光绿 #6ee7b7 与水色天蓝 #bae6fd；禁止深色/黑色背景、霓虹高饱和色、纯黑 #000000。
- 边框：玻璃面板 1px rgba(255,255,255,0.4) 亮边；圆角 16-24px（卡片 rounded-3xl 等效、按钮全胶囊 rounded-full，禁止直角/小圆角）；阴影方向性柔和（0 10px 30px rgba(2,132,199,0.25) 一档），禁止生硬深阴影。
- 层级：面板用半透明白玻璃 rgba(255,255,255,0.3-0.5) + backdrop-filter: blur(20px+)（禁止无玻璃感的纯哑光平面）；每个按钮和主要卡片必须叠一层绝对定位的上半部光泽渐变（从 rgba(255,255,255,0.6) 到 rgba(255,255,255,0.1)，占元素上半 h-1/2，顶角随容器圆角），模拟 Web 2.0 玻璃反光；卡片另叠两个 blur(60px+) 光斑（右上极光绿 rgba(110,231,183,0.2)、左下水色 rgba(56,189,248,0.2)，hover 时放大 1.5 倍）；层级靠玻璃叠放与光泽强弱表达。
- 字体：干净无衬线系统字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif，禁止等宽字体）；标题加粗 + 轻投影（text-shadow 0 1px 2px rgba(255,255,255,0.4)）；正文 15-17px、行高 1.7。
- 留白：通透轻盈——区块 py-16 至 py-24（64-96px），卡片内边距 24-32px，卡片间距 24px；内容最大宽度 1152px 内居中；可点缀自然元素装饰（气泡/水珠/叶片的模糊圆形 div）漂浮在背景，不挤占内容。
- 动效：果冻物理——按下 scale(0.95)（5% 压缩的果冻挤压感，禁止 0.98 的硬感）；卡片 hover 上浮 8px + scale(1.02)（玻璃轻盈感）+ 阴影扩展为 0 16px 48px 水色光晕；按钮 hover 呈明亮光晕（0 8px 20px rgba(2,132,199,0.6) + 0 0 30px rgba(125,211,252,0.3) 双重阴影）；缓动按钮 200ms ease-out、卡片 300ms ease-out、光斑 500ms（像云朵缓慢舒展）。`,
  },
  {
    key: 'victorian_botanical',
    name: "维多利亚植物",
    description: "19 世纪植物学插画美学：暗绿与金、羊皮纸底、衬线体与精细线描，博物馆标本室般的优雅",
    palette: {"background":"#faf5ef","primary":"#8b6914","text":"#2d4a2d","accent":"#6b3a3a"},
    design_spec: `【容器设计规范（Victorian Botanical 维多利亚植物）】
- 色彩：仿旧羊皮纸底色 #faf5ef（辅色区块 #f4ede3），正文暗绿 #2d4a2d（弱化用 rgba(45,74,45,0.5)）；强调色古典金 #8b6914（辅助点缀干玫瑰 #6b3a3a、蕨绿 #3d5c3d）；禁止霓虹/高饱和荧光色、纯黑背景、彩虹渐变；深绿 #2d4a2d 可作整块底色的章节区（配米白文字 #faf5ef）。
- 边框：细线风格 1px rgba(45,74,45,0.2-0.3)（呼应铜版画线描插画），交互态过渡到金色 rgba(139,105,20,0.6)；圆角适度 8px（rounded-lg 等效，禁止全胶囊圆角）；阴影暖调极轻（0 2px 8px rgba(45,74,45,0.08)，hover 至 0 4px 12px rgba(139,105,20,0.12)），禁止 xl/2xl 重阴影；卡片间可用精细装饰分隔线（细线 + 中心菱形/花饰符号）。
- 层级：靠衬线标题的字号阶梯（Hero 36-72px，带 tracking-wide 大字距）与学名式斜体标注建立；标签用超大字距（letter-spacing 0.3em）的小号衬线；层级像标本卡上的钢笔手写分层——克制、精确、有仪式感。
- 字体：全文衬线字体栈（Georgia, "Songti SC", "SimSun", serif，禁止粗犷无衬线标题）；学名与引文用斜体；正文 14-16px、行高 1.8，小字 12-13px；正文字色一律暗绿系（禁纯黑）。
- 留白：博物馆标本室的从容——区块 py-12 至 py-28（48-112px）渐进节奏，卡片内边距 20-24px，卡片间距 16-24px；内容最大宽度 1152px 内居中；可加极微妙的纸张噪点纹理背景（内联 data URI，透明度 3% 以内）。
- 动效：标本静止——严禁上浮/位移效果，一切交互保持在二维纸面上；悬停时仅允许内部元素极缓放大（scale 1.05，600ms 以上，学者手持放大镜检视标本之感）与镀金显影（暗绿/细边框以 700ms 缓慢过渡到金色 #8b6914，如烛光下的金箔反光）；按下时不缩小，而是加深墨色（蘸水笔在旧纸上重落笔做标记的质感）；禁止一切动感强的动画。`,
  },
  {
    key: 'parallax_editorial',
    name: "视差杂志",
    description: "印刷质感的杂志长页：暖纸墨字 + 衬线章节编号 + 首字下沉 + sticky 图文交错，把长内容读成有节奏的翻页",
    palette: {"background":"#f5f0e6","primary":"#b3401f","text":"#1a1712","accent":"#c9bba0"},
    design_spec: `【容器设计规范（Parallax Editorial 视差杂志）】
- 色彩：暖纸底色 #F5F0E6（辅以深纸色 #EBE3D3 做分章色带），正文近黑墨 #1A1712（次要文字 rgba(26,23,18,0.7)，弱化 0.5）；唯一强调色砖红 #B3401F——只用于首字下沉、章节编号、引文竖线与链接，绝不大面积铺色；分隔线用沙色 #C9BBA0；禁止冷色调与纯白背景。
- 边框：印刷时代的锐利直角（border-radius 0，禁止一切圆角）；结构线为 1px rgba(26,23,18,0.2) 顶部细横线（每个章节以「大号衬线编号 + 顶部细线」开头）；阴影几乎不用（唯一例外：大幅图像可有 0 24px 60px rgba(26,23,18,0.12) 的纸面浮起感）；禁止渐变背景——景深靠层叠，不靠渐变。
- 层级：杂志式编辑语法——超大号衬线标题（Hero 60px 以上，字号阶梯到正文 16-18px）；章节以大号衬线数字编号（01/02/03）+ 顶部细横线分隔；段落首字下沉（::first-letter 浮动、放大 3-4 行高、砖红色）；引文用大号斜体衬线 + 左侧砖红竖线；图文交错区用 position: sticky 钉住图像列（top: 0、height: 100vh），文字列在其旁继续滚动，形成跨页咬合——纯 CSS 实现的层叠景深，无需任何脚本。
- 字体：标题衬线展示字体栈（Georgia, "Songti SC", "SimSun", serif，追求 Fraunces/Playfair 的杂志气质）；正文同族衬线或系统栈；正文 16-18px、行高 1.6-1.75、测度严格控制在 65-75 字符/行（max-width 约 70ch）——排版先于一切，正文永远不是视差的主角。
- 留白：长篇叙事的呼吸节奏——区块 py-20 至 py-32（80-128px），段落间留白充足；视差段落之间必须穿插安静的纯文字段落；内容最大宽度 1152px 内居中，正文栏可收窄至 70ch 制造杂志的分栏感。
- 动效：克制的印刷感——悬停仅颜色过渡（链接/按钮 300ms ease-out 过渡到砖红）；按下 opacity 0.8；层叠景深全部由 CSS sticky 承担（静态、无动画、不引起重排），移动端保持 sticky 结构不变；禁止弹跳、漂浮与快速闪烁动画。`,
  },
  {
    key: 'blueprint',
    name: "工程蓝图",
    description: "氰版蓝图工艺：蓝图蓝底 + 白色线稿 + 网格坐标 + 橙色标注，等宽字体的工程制图感",
    palette: {"background":"#1e3a5f","primary":"#ff6b35","text":"#ffffff","accent":"#a0c4e8"},
    design_spec: `【容器设计规范（Blueprint 工程蓝图）】
- 色彩：全页深蓝图蓝底 #1e3a5f（辅色区块 #1e3a5f/60 半透明 + backdrop-blur），文字与线条一律白 #FFFFFF 或浅蓝 #a0c4e8（弱化 text-white/40）；唯一强调标注橙 #ff6b35——只用于高亮标记、标注引出与确认态，绝不大面积铺色；禁止暖色背景、渐变填充（线条填充皆纯色）、发光/霓虹阴影。
- 边框：白色/浅蓝细线 1px border-white/30；直角 rounded-none（禁止 xl/2xl/3xl/full 圆角）；阴影一律不用（唯一例外 0 2px 10px rgba(0,0,0,0.3)）；虚线 border-dashed 模拟辅助线；背景必须叠网格线（linear-gradient 双向 20px 间距、rgba(255,255,255,0.05) 1px 细线）。
- 层级：靠边框线型（实线/虚线）、等宽字号阶梯（Hero 30-72px 大写宽字距 → 正文 14-16px）与角标括号建立；容器四角可加 corner bracket 角括号标记、尺寸线与端点标记、坐标小标签（如 A1/B2）作为装饰导航语言；卡片如同图纸局部放大框。
- 字体：全文等宽字体栈（ui-monospace, "SF Mono", "Cascadia Mono", Consolas, monospace），标题 font-mono tracking-wider uppercase；正文 14-16px、行高 1.7；禁止衬线字体。
- 留白：区块 py-16 至 py-24（64-96px），卡片内边距 24px、间距 24px；内容最大宽度 1152px 内居中；网格背景铺满全页，页面像摊开的一张图纸。
- 动效：CAD 精密——过渡 100ms 左右（75-150ms 内，禁止拖沓 ease-in-out）；悬停仅底色提亮 hover:bg-white/5 或 hover:bg-white/10（无位移无缩放）；active/确认态可短暂点亮工程橙 #ff6b35；容器 hover 可轻微提高网格线可见度（白线到浅蓝）作为测量反馈；按下 active:scale-95；禁止情绪化动画。`,
  },
  {
    key: 'latex_paper',
    name: "论文排版风",
    description: "LaTeX 学术排版语言：居中标题与 Abstract、层级编号小节、定理环境、booktabs 三线表与悬挂缩进参考文献",
    palette: {"background":"#ffffff","primary":"#0b5394","text":"#111111","accent":"#d4d4d0"},
    design_spec: `【容器设计规范（LaTeX Paper 论文排版风）】
- 色彩：纸白 #FFFFFF 唯一背景（定理环境浅底 #F5F5F0），正文墨黑 #111111（次要 #6B6B66）；hyperref 蓝 #0B5394 只用于链接与交叉引用（上标引用 [1]、脚注编号、DOI）；操作元素仅墨黑实底或细边框；细线灰 #D4D4D0。禁止彩色大按钮、渐变、暖色背景、彩色装饰。
- 边框：一律 rounded-none 直角（纸上没有圆角）；零阴影 shadow-none（层次靠横线与留白）；定理环境用浅底 bg-[#F5F5F0] 或左粗线 border-l-2 border-[#111111]；表格 booktabs 三线表——上下 2px 墨横线 + 表头下 1px 细线，禁止竖线与斑马纹底色；输入框细边框 focus:border-[#111111]（禁止 ring 光圈）。
- 层级：编号即导航——小节 1 / 1.1 / 1.2（粗体编号 + 标题同行，编号与标题间 gap-3 双空格感）、公式 (1) (2)（独立成行居中 + 右侧编号）、Theorem 1 / Figure 1 / Table 1 / 参考文献 [n] 全部有唯一坐标；文档头部居中仪式感：标题 text-3xl md:text-4xl → 作者行 text-sm（上标机构角标）→ 斜体日期，依次垂直排列；Abstract 用两侧缩进窄块（max-w-xl mx-auto px-8）+ 顶部居中粗体小标题；图注在图下方居中、表注在表上方（"Figure 1: ..." / "Table 1: ..."，text-sm）。
- 字体：全文衬线 font-serif + 标题 tracking-tight（模拟 Computer Modern 字感），代码用 font-mono 放在 #F5F5F0 底块；公式用斜体衬线模拟数学体；正文 15-16px、行高 leading-relaxed；禁止正文无衬线字体。
- 留白：正文栏宽严格收窄 max-w-2xl 或 max-w-3xl（约 65-75 字符/行）居中，大屏像可打印 PDF 的页边距；区块 py-10 至 py-14（40-56px），定理块 px-6 py-5；宽表格容器 overflow-x-auto 横向滚动。
- 动效：纸面静止——仅颜色过渡 transition-colors duration-200；链接 hover 加下划线 underline-offset-2 不变色；主按钮墨黑实底 hover 反转为白底墨字；按下 active:bg-[#F5F5F0]；禁止位移、缩放、阴影动画。`,
  },
  {
    key: 'distill_style',
    name: "学术科普风",
    description: "Distill.pub 式学术科普：窄列衬线正文 + 边注旁白 + 突破版心的编号图表，期刊级严谨的网页化",
    palette: {"background":"#ffffff","primary":"#2a7ae2","text":"#1f2933","accent":"#e4572e"},
    design_spec: `【容器设计规范（Distill Style 学术科普风）】
- 色彩：纯白 #FFFFFF 背景（唯一辅助面 #F3F4F6），正文墨灰 #1F2933（次要 #6B7280、弱化 #9CA3AF）；学术蓝 #2A7AE2 只用于链接、编号上标引用与关键强调（蓝色即可点击）；图表橙 #E4572E 只用于图表内数据强调；按钮墨灰实底 #1F2933。禁止任何渐变 bg-gradient-*、多彩装饰与大面积色块（色彩只服务于信息）。
- 边框：hairline 细线 1px border-[#E5E7EB] 分隔一切元信息区（粗细不超过 1px）；圆角上限 rounded-md（正文与图表容器优先直角）；阴影上限 shadow-sm（禁止 lg/2xl 与彩色阴影）。
- 层级：层级靠字号、字重、间距与 hairline 建立，不靠色块阴影；标题 font-serif font-semibold tracking-tight；三层信息带宽——正文窄列承载论证、边注承载旁白、突破版心图表承载证据；byline 元信息块（作者/机构/日期/DOI）用 hairline 分隔的网格 + 小号大写字距 tracking-[0.12em] 标签；表格 booktabs 风（上下 2px #1F2933 横线 + 表头 1px 细线，无竖线无斑马纹）。
- 字体：正文必须衬线 font-serif text-[#1F2933]（无衬线只用于 UI 控件标签与元信息；禁止 sans-serif 正文）；代码/元数据 font-mono text-sm；正文 16-17px、行高 leading-[1.75]；标题字号阶梯 Hero 30-48px → H3 18-20px。
- 留白：正文列宽锁定 max-w-[42rem]（约 65-75 字符/行）mx-auto 居中；figure 突破版心 max-w-4xl mx-auto，figcaption text-[13px] 灰字以「图 N：」开头；页面壳 max-w-5xl；区块 py-12 至 py-16（48-64px），卡片 p-5 md:p-6。
- 边注（sidenote）：大屏 xl:absolute 悬浮到右缘的小号灰字（text-xs text-[#6B7280]）；小屏折叠为内联浅灰块 asides（bg-[#F3F4F6]）；编号引用上标 <sup>[1]</sup> 学术语蓝，页脚给出编号参考文献列表（每条引用都能解析）。
- 动效：克制到论文级——仅 transition-colors duration-150；悬停只做下划线与浅灰底 hover:bg-[#F3F4F6]（无位移无缩放）；按下 active:bg-[#E5E7EB]；输入框 focus:border-[#2A7AE2] + focus:ring-1 ring-[#2A7AE2]/30；宽表格小屏横向滚动 overflow-x-auto；禁止炫技动效。`,
  },
  {
    key: 'ghibli_style',
    name: "吉卜力风格",
    description: "吉卜力式治愈美学：奶油底 + 鼠尾草绿 + 圆润卡片 + 水彩柔光阴影 + 微风感动效，温暖诗意",
    palette: {"background":"#f4e4bc","primary":"#7cb9a8","text":"#3a3226","accent":"#e8a87c"},
    design_spec: `【容器设计规范（Ghibli Style 吉卜力风格）】
- 色彩：奶油色 #f4e4bc 为主背景（输入面 #faf5eb），鼠尾草绿 #7cb9a8 为强调主色（辅以天空蓝 #85cdca、珊瑚橙 #e8a87c、玫瑰粉 #c38d94 少量点缀），文字深棕 #3a3226（次要 #5a4f42、弱化 #8a7a6a，禁纯黑）；禁止霓虹高饱和色（如 #ff006e/#ff71ce/#01cdfe）、冰冷的深色科技背景、高对比刺眼配色。
- 边框：圆润柔和——一律 rounded-2xl 大圆角（禁止 rounded-none 锐利直角）；边框 1px 鼠尾草绿半透明 border-[#7cb9a8]/40（禁止 border-black 与粗硬边框）；阴影用本体色水彩式柔和扩散 shadow-[0_4px_16px_rgba(124,185,168,0.2)]（hover 0 8px 24px rgba(124,185,168,0.3)），禁止厚重黑影与硬边投影。
- 层级：靠柔和色块的深浅（奶油 → 鼠尾草绿章节区）、字号阶梯（Hero 30-60px → 正文 14-16px）与水彩阴影强弱建立；可融入手绘感自然元素——云朵形状、柔和圆形、花与叶图案、天空到大地式柔和渐变背景（linear-gradient 梦幻过渡）；卡片像绘本里的木牌，圆润敦厚。
- 字体：圆润无衬线系统字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif），标题 font-semibold（禁止 font-black 特粗压迫感）；正文 14-16px、行高 1.7；禁止冰冷科技感字体气质。
- 留白：治愈的松弛感——区块 py-12 至 py-28（48-112px）渐进节奏，卡片内边距 p-5 md:p-8（20-32px），卡片间距 gap-4 md:gap-6；内容最大宽度 1152px（max-w-6xl）内居中；整体像午后草地上摊开的一本绘本。
- 动效：微风感（Gentle Breeze）——交互动效 500-700ms ease-in-out，悬停轻微浮动与 1deg 内小角度旋转（hover:scale-[1.02]，模拟被风吹拂）；点击温和按压 active:scale-[0.98]（Soft Cushion，禁止机械式快速收缩）；过渡基准 transition-all duration-300 ease-out；禁止快速硬切、高频闪烁与复杂炫技动效；动画需尊重 prefers-reduced-motion。`,
  },
  {
    key: 'watercolor_style',
    name: "水彩画风",
    description: "水彩画美学：温暖纸张底 + 半透明水彩色晕染 + 大圆角柔边 + 衬线细字重，艺术诗意",
    palette: {"background":"#faf8f5","primary":"#4a6fa5","text":"#3a3a3a","accent":"#e8a87c"},
    design_spec: `【容器设计规范（Watercolor Style 水彩画风）】
- 色彩：温暖纸张色 #faf8f5 为背景（辅色 #f0ebe3），文字深灰 #3a3a3a（主元素蓝灰 #4a6fa5、次要 #8a8a8a）；水彩色一律以半透明方式使用——蜜桃 #e8a87c、青绿 #85cdca、玫瑰 #c38d94、沙色 #d4a373（如 /20 透明度叠加），模拟颜料在湿纸上的层层渗透；禁止纯黑背景、硬黑文字、过于饱和刺眼的颜色。
- 边框：柔和渐隐——一律大圆角 rounded-2xl 至 rounded-3xl（可 rounded-full 柔化，禁止 rounded-none 直角）；边框细而透明 1px border-[#4a6fa5]/20（禁止 border-2/border-4/border-black 硬边框）；阴影用蓝灰本体色低透明度柔和扩散 shadow-[0_4px_20px_rgba(74,111,165,0.12)]（hover 扩散至 0_8px_30px_rgba(74,111,165,0.2)），禁止硬边投影。
- 层级：靠水彩晕染的深浅与字号阶梯建立——背景叠加多个 radial-gradient 晕染色块 + blur-3xl 大色块扩散（色彩扩散感）；卡片像颜料落在纸上的留白框，半透明渐变背景（bg-gradient-to-* 模拟渗透）；输入面用 bg-white/60 半透明；整页像一幅未干的水彩画，一切边界都是渐隐的。
- 字体：标题衬线细体 font-serif font-light tracking-wide（艺术感），正文无衬线细体 font-sans font-light（禁止 font-bold/font-black 粗字重）；正文 14-16px、行高 1.7；斜体用于诗意强调。
- 留白：画面的呼吸——区块 py-12 至 py-28（48-112px），卡片内边距 p-5 md:p-8（20-32px），卡片间距 gap-4 md:gap-6；内容最大宽度 1152px 内居中；纸张纹理可用暖色底 + 微妙噪点（内联 data URI，3% 以内）。
- 动效：水彩流动（Liquid Slowness）——过渡一律 duration-500 ease-in-out（禁止 duration-150 快速缓动与 ease-linear）；悬停颜料晕开（Pigment Bloom）：不做生硬上浮，而是同色系彩色大阴影向外大幅扩散（hover:shadow-[0_10px_40px_rgba(74,111,165,0.35)]）+ 背景微提亮（湿纸吸水感，如 from-[#e8a87c]/20 加深至 /30），可配 hover:scale-[1.02] 轻微舒展；点击柔和按压 active:scale-[0.98] + 内阴影加深；禁止剧烈弹簧回弹与快速硬切。`,
  },
  {
    key: 'hand_drawn_doodle',
    name: "手绘涂鸦风",
    description: "笔记本涂鸦美学：奶白纸张 + 虚线手绘边框 + 标记笔三色硬偏移阴影 + 微旋转错位，温暖趣味的手工感",
    palette: {"background":"#fffef5","primary":"#ff6b6b","text":"#2c2c2c","accent":"#4ecdc4"},
    design_spec: `【容器设计规范（Hand-Drawn Doodle 手绘涂鸦风）】
- 色彩：奶白纸张底 #fffef5（辅色 #f8f7f0），墨黑 #2c2c2c 承载文字与边框（弱化 text-[#2c2c2c]/45）；标记笔三色点缀——红 #ff6b6b（强调高亮）、蓝绿 #4ecdc4（阴影描边）、黄 #ffd93d（胶带/荧光标记）；禁止渐变、玻璃模糊、精确柔和阴影；纯色马克笔平涂即可。
- 边框：手绘虚线——一律 border-2 border-dashed border-[#2c2c2c]（禁止 border-solid 实线与精确几何直角）；圆角仅 rounded-sm 模拟手绘的不精确感（禁止 rounded-lg 及以上大圆角与 rounded-none 直角）；阴影只用硬边偏移 shadow-[4px_4px_0px_#4ecdc4]（按钮 3px 3px 红色偏移，禁止 shadow-md 精确模糊阴影）；虚线偏移阴影共同模拟"二次描边"。
- 层级：靠标记笔色块、字号阶梯（Hero 36-96px → 正文 14-16px）与错位旋转建立；卡片可带纸张装饰——胶带条（半透明黄色矩形贴角）、图钉圆点、回形针（内联 SVG）、咖啡渍圆环、螺旋装订孔；背景可叠笔记本横线（repeating-linear-gradient 浅蓝横线 + 红色页边竖线）；标题可加 text-decoration: wavy 波浪下划线与荧光笔划重点（黄色半透明底块）；元素可带 ±1-2deg 微旋转制造手绘不规则感。
- 字体：随意感无衬线字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif，禁止 font-mono 等宽技术感）；标题 font-bold 粗马克笔感；正文 14-16px、行高 1.7。
- 留白：笔记本的松散节奏——区块 py-12 至 py-28（48-112px），卡片内边距 p-5 md:p-8（20-32px），卡片间距 gap-4 md:gap-6；内容最大宽度 1152px 内居中；像随手摊开的一页笔记，允许适度错位但不拥挤。
- 动效：定格颤动（Stop-Motion Jitter）——hover 用微小位移与旋转制造手绘颤动（hover:translate-x-[1px] hover:translate-y-[1px] + 阴影扩展 hover:shadow-[6px_6px_0px_#4ecdc4]，模拟补笔加深），禁止平滑机械滑动；按下纸张按压 active:translate-x-[2px] active:translate-y-[2px] active:shadow-none（压平阴影，手指按纸反馈）；过渡 200ms ease-in-out；禁止弹跳与高频闪烁。`,
  },
  {
    key: 'japanese_fresh',
    name: "日系清新风",
    description: "Ma 留白哲学与侘寂美学：米白底 + 发丝级细边 + 极轻字重 + 植物线描点缀，沉静治愈的呼吸感",
    palette: {"background":"#fafaf8","primary":"#64b5f6","text":"#4a5568","accent":"#98d8c8"},
    design_spec: `【容器设计规范（Japanese Fresh 日系清新风）】
- 色彩：米白 #fafaf8 为背景（卡片纯白 #FFFFFF），文字柔和蓝灰 #4a5568（次要 #7a8a9e、弱化 #b0b8c4）；点缀色轻柔——天空蓝 #64b5f6、薄荷绿 #98d8c8、樱粉 #ffb7c5、粉蓝 #b8d4e3（均低饱和小面积使用）；边框暖中性灰 #d4d4cf；禁止深色/黑色背景、高饱和刺眼色、大面积色块。
- 边框：发丝级细线——一律 0.5-1px border-[#d4d4cf]（30-40% 透明度更佳，禁止 border-2 及以上粗边框）；圆角柔和 rounded-lg/rounded-xl（禁止 rounded-none 直角与 rounded-sm）；阴影几乎不存在——最多 shadow-[0_2px_6px_rgba(0,0,0,0.04)]（禁止 shadow-lg/xl 重阴影，元素靠留白悬浮，无重量感）；输入框只用底线（border-b）+ 浮动标签，无包围框。
- 层级：留白即层级（Ma 間）——区块间距极大 py-24 至 py-40（96-160px），靠空间呼吸与字号阶梯（Hero 30-60px 极轻字重 → 正文 14-16px）建立层级；每个大区块至多一处精致的植物线描 SVG 点缀（一枝一叶，绝不堆叠）；布局可不对称错位（侘寂的有机感，勿机械对齐）；背景可叠亚麻/和纸纹理（内联 data URI，3% 以内）。
- 字体：极轻字重——全文只用 font-extralight / font-light（禁止 font-bold/semibold 粗字重），标题带 tracking-wide 宽字距；禁止 uppercase 大写（过于强势）；系统无衬线字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif）；正文 14-16px、行高 leading-relaxed。
- 留白：Ma 是第一设计工具——容器 px-8 至 px-20，卡片内边距 p-8 md:p-10（32-40px），卡片间距 gap-8 md:gap-12（32-48px）；内容最大宽度 1152px 内居中；宁空勿挤，每个区块都像晨雾中的独立存在。
- 动效：晨雾显现——过渡一律 duration-500 ease-in-out（禁止 200ms 以下快速生硬切换）；悬停失重上浮（Weightless Float）仅 hover:-translate-y-px（约 0.5px 极轻上浮）+ 亮度微调 hover:brightness-[1.02]，禁止重阴影与大位移；表单 focus 只调发丝级边框颜色（focus:shadow-[0_0_0_2px_rgba(100,181,246,0.08)]，禁止粗 ring 强 glow）；点击 active:scale-[0.99] 微调透明度与背景（禁止明显缩放）；动画需尊重 prefers-reduced-motion。`,
  },
  {
    key: 'solarpunk',
    name: "太阳朋克",
    description: "乐观生态未来主义：叶绿主色 + 太阳能金 + 暖奶油底 + 有机大圆角与暖色渐变，自然与科技和谐共生",
    palette: {"background":"#f0fdf4","primary":"#4ade80","text":"#1f2937","accent":"#fbbf24"},
    design_spec: `【容器设计规范（Solarpunk 太阳朋克）】
- 色彩：温暖浅色底——green-50 #f0fdf4 或暖奶油 #fef3c7；主色叶绿 #4ade80（green-400，正文辅色 green-700），强调色太阳能金 #fbbf24（amber-400），点缀天蓝 #38bdf8；正文深灰 #1f2937（gray-800，弱化 gray-500）；主按钮用温暖渐变 bg-gradient-to-r from-green-400 to-emerald-500；禁止纯黑/暗色背景（bg-gray-900/950）、灰暗压抑配色、反乌托邦废土元素。
- 边框：有机大圆角——rounded-2xl（按钮/输入）至 rounded-3xl（卡片）（禁止 rounded-none 直角与 rounded-sm）；边框 1px 柔绿 border-green-200；卡片半透明白 bg-white/80 + backdrop-blur 轻薄深度；阴影柔和带色温——shadow-lg shadow-green-200/50（hover 提至 shadow-xl shadow-green-300/50），禁止霓虹发光（shadow-[0_0_20px...]）。
- 层级：靠有机色温与留白建立——温暖渐变装饰斑块（bg-gradient-to-br from-green-400 to-amber-400 的叶形/圆形装饰）点缀背景；卡片可带植物主题装饰元素（Lucide 的 Leaf/Sun/Sprout 图标、叶脉纹样）；进度条用绿到金渐变；标题 font-bold 明快有力；整体像一座阳光下的垂直花园，明亮清新有生命力。
- 字体：无衬线系统字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif），标题 font-bold（乐观的宣言感），正文 font-sans；正文 14-16px、行高 1.7。
- 留白：花园的呼吸——区块 py-16 至 py-24（64-96px），卡片内边距 p-6（24px），卡片间距 gap-6（24px）；内容最大宽度 1152px 内居中；装饰元素不挤占内容空间。
- 动效：向光生长——悬停（Phototropic Lift）轻微上浮 + 微倾斜模拟向光生长（hover:scale-105 或 hover:-translate-y-1，幅度轻微避免失稳）+ 阴影增强；主按钮（Solar Flare）hover 时从绿向暖金提亮 + 释放更大暖色光晕；装饰斑块与叶形元素展开动画用 duration-700 ease-in-out（Organic Unfolding，像叶片舒展）；点击（Soft Glass Resonance）通过透明度与阴影密度变化反馈 active:scale-95，避免机械硬压感；过渡基准 transition-all duration-300；禁止高对比霓虹闪烁；动画需尊重 prefers-reduced-motion。`,
  },
  {
    key: 'wabi_sabi',
    name: "侘寂风",
    description: "侘寂美学：暖纸底 + 墨色衬线轻字重 + 苔绿茶褐点缀 + 极致留白与墨迹式缓显，禅意的诗意",
    palette: {"background":"#f7f3ec","primary":"#8a9a7b","text":"#3a3a3a","accent":"#b5a78c"},
    design_spec: `【容器设计规范（Wabi-Sabi 侘寂风）】
- 色彩：温暖纸张色底 #f7f3ec（辅色 #f2ede4），墨色文字 #3a3a3a（次要 #8a8278、弱化 #b5a78c）；自然色系点缀只以低透明度使用——苔绿 #8a9a7b、茶褐 #b5a78c、深褐 #8b6f4e（均 /10 级别背景块）；禁止鲜艳色彩、高饱和度、纯黑/深灰背景、渐变。
- 边框：极细分隔——1px border-[#d4cdc5]/30（30% 透明度更佳）；直角 rounded-none（陶瓷器物的素朴）；禁止 border-2 及以上粗边框与厚重阴影（最多 shadow-sm，层次靠留白与细线）；按钮用底线式 border-b border-[#3a3a3a]/30 + 透明底。
- 层级：留白即层级（間）——区块间距极大 py-24 至 py-40（96-160px）；靠衬线字号阶梯（Hero 30-60px 极轻字重 → 正文 14-16px）与不对称布局建立层级（拥抱不完美，勿机械对称）；无装饰元素堆叠，最多一处岁月质感的纹理（内联 data URI 噪点，3% 以内，像旧纸的纤维）。
- 字体：全文衬线 font-serif + 轻字重（font-light / extralight，禁止 font-bold 及以上粗字重），标题带 tracking-wide 宽字距（墨迹的从容）；正文 14-16px、行高 leading-relaxed。
- 留白：极致呼吸——容器 px-8 至 px-24，卡片内边距 p-8 md:p-10（32-40px），卡片间距 gap-10 至 gap-16（40-64px）；内容最大宽度 1152px 内居中；禁止密集排列，每个元素都像禅园里被冥想摆放的一块石头。
- 动效：静谧（Absolute Stillness）——绝对禁止 translate 位移、scale 缩放、rotate 旋转与弹簧/弹跳动画，元素必须像石头一样静在原处；尘息（Dust Breathing）所有过渡极缓：duration-1000 甚至 1500ms、ease-in-out，像自然光线缓慢变暗；墨显（Ink Fading）悬停不用颜色突变，而是透明度缓慢浮现（opacity-60 → opacity-100，墨迹在时间中显现）；点击 active:opacity-80；仅 transition-colors/transition-opacity，动画需尊重 prefers-reduced-motion。`,
  },
  {
    key: 'zen_garden',
    name: "枯山水",
    description: "禅宗枯山水庭园：沙白底 + 苔绿石灰色调 + 衬线轻字重 + 极致留白与冥想式缓动，静谧内省",
    palette: {"background":"#f5f3ee","primary":"#8a9a7b","text":"#4a5548","accent":"#c4bba8"},
    design_spec: `【容器设计规范（Zen Garden 枯山水）】
- 色彩：沙白底 #f5f3ee（辅色 #ede9e1），苔绿主文字 #4a5548（次要石灰 #7a7062、弱化沙色 #c4bba8）；自然色点缀只以低透明度使用——苔绿 #8a9a7b、沙 #c4bba8、石灰 #7a7062（均 /10 级别背景块）；禁止明亮鲜艳色彩（bg-red-500 级别高饱和色一律不用）、纯黑/深灰背景、渐变。
- 边框：纤细自然——1px border-[#c4bba8]/30（禁止 border-2 及以上粗线条，粗线破坏庭园的 delicate 平衡）；直角 rounded-none（禁止 rounded-2xl/3xl/full 大圆角）；阴影极轻或无（最多 shadow-sm，层次靠留白）；按钮用底线式 border-b border-[#4a5548]/25 + 透明底。
- 层级：留白即核心——区块间距极大 py-24 至 py-40（96-160px）；靠衬线字号阶梯（Hero 30-60px 轻字重 → 正文 14-16px）建立层级；元素如石组般以冥想意图精心摆放——宁少勿多、以少胜多；背景可用极淡的砂纹意象（repeating-linear-gradient 同心弧线或直线耙痕，3% 以内透明度，像白砂上的水纹）。
- 字体：全文衬线 font-serif + 轻字重（font-light，禁止 font-bold 及以上），标题 tracking-wide 宽字距（冥想的从容）；正文 14-16px、行高 leading-relaxed。
- 留白：慷慨到极致——容器 px-8 至 px-24，卡片内边距 p-8 md:p-10（32-40px），卡片间距 gap-10 至 gap-16（40-64px）；内容最大宽度 1152px 内居中；禁止密集排列，空间本身即是表达。
- 动效：冥想之缓（Meditative Slowness）——过渡 duration-700 至 1000 ease-in-out，禁止 700ms 以下快速动画与 bounce/spin/pulse；零位移（Zero Displacement）禁止 translate/rotate/物理位移动效，焦点通过显隐与色阶变化表达；虚淡浮现（Ephemeral Fades）仅用低对比度颜色加深、透明度浮现（text-[#4a5548]/70 hover 趋于清晰）与极淡阴影淡入淡出；点击 active:opacity-80；动画需尊重 prefers-reduced-motion。`,
  },
  {
    key: 'ink_wash',
    name: "水墨画风",
    description: "中国传统水墨美学：宣纸底 + 墨分五色层次 + 书法衬线 + 计白当黑的留白与墨晕缓动，气韵生动",
    palette: {"background":"#f8f5f0","primary":"#a89279","text":"#2c2c2c","accent":"#6b7b6e"},
    design_spec: `【容器设计规范（Ink Wash 水墨画风）】
- 色彩：宣纸暖底 #f8f5f0（辅色 #f3efe8），墨色主文字 #2c2c2c（辅助茶褐 #a89279、弱化沙灰 #c4b9a8）；自然灰调点缀——苔绿 #6b7b6e、茶褐 #a89279、沙 #c4b9a8（均 /10 级别低透明度块，墨分五色的淡墨层次）；禁止鲜艳饱和色（red/blue/green-500 级别一律不用）、纯黑背景、渐变（水墨是平的灰调，不是渐变）。
- 边框：毛笔式纤细——1px border-[#2c2c2c]/20（墨线如毛笔般细，禁止 border-4 及以上粗边框）；直角 rounded-none（禁止 rounded-2xl/3xl/full）；阴影极轻（最多 shadow-md，且应如墨晕般微弱扩散，厚重阴影破坏空灵意境）；按钮用底线式 border-b border-[#2c2c2c]/30 + 透明底（笔锋收笔的利落）。
- 层级：墨色浓淡即层级——焦浓重淡清，靠文字透明度阶梯（#2c2c2c → /75 → #a89279 → #c4b9a8）与字号阶梯（Hero 30-60px 轻字重 → 正文 14-16px）建立；计白当黑——留白不是空缺而是意境延伸，布局可不对称（以形写神，勿机械对称）；背景可用极淡水墨意象（径向灰调晕染或山影剪影，5% 以内透明度）。
- 字体：全文衬线 font-serif + 轻字重（font-light，禁止 font-bold 及以上，呼应书法笔意），标题 tracking-wide 宽字距（章法气韵）；正文 14-16px、行高 leading-relaxed（行气贯通）。
- 留白：气韵流动的空间——区块间距极大 py-24 至 py-40（96-160px）；容器 px-8 至 px-24，卡片内边距 p-8 md:p-10，卡片间距 gap-10 至 gap-16；内容最大宽度 1152px 内居中；禁止密集排列，留白即设计。
- 动效：墨晕扩散（Ink Bleed）——悬停用颜色渐深与微弱扩散阴影模拟墨迹晕染，禁止明显位移；落笔压纸（Calligraphic Press）active 用深色内阴影而非机械缩放；气之流动（Flow of Qi）过渡 duration-700 至 1000 ease-in-out，禁止 spring/bounce 弹性曲线；低语文字（Whispering Text）文本从低对比缓慢过渡到清晰墨色，禁止跳变式强化；点击 active:opacity-80；动画需尊重 prefers-reduced-motion。`,
  },
  {
    key: 'terracotta',
    name: "赤陶暖调",
    description: "地中海赤陶工艺：奶油底 + 赤陶主色 + 橄榄绿点缀 + 圆润陶器边角与暖色光晕，日晒陶土的温润",
    palette: {"background":"#faf5ef","primary":"#b5654a","text":"#7a6350","accent":"#8b9d77"},
    design_spec: `【容器设计规范（Terracotta 赤陶暖调）】
- 色彩：温暖奶油底 #faf5ef（卡片可纯白 #FFFFFF），主强调赤陶 #b5654a（泥土经火淬炼的温暖），大地色层次——沙 #d4a373、土 #7a6350（正文主色，禁纯黑）；生命点缀橄榄绿 #8b9d77（植物生机，少量）；禁止一切冷色调（blue/purple/cyan/indigo/violet）、霓虹荧光色、厚重的纯黑 text-black/bg-black。
- 边框：手工陶器质感——圆润 rounded-lg（按钮/输入）至 rounded-xl（卡片）（禁止 rounded-none 直角与 rounded-sm 锐利）；边框 1px border-[#d4a373]/25-40（沙色暖边）；阴影温暖柔和 shadow-md shadow-[#b5659a]/10（赤陶染色阴影，hover 提至 shadow-lg shadow-[#b5654a]/15，禁止 shadow-2xl 重阴影与冷色阴影）。
- 层级：靠大地色深浅与暖阴影建立——主按钮赤陶实底 bg-[#b5654a] 配奶油字；辅按钮透明底 + 赤陶细边；标题 font-medium/semibold（手作的温度感，不过分粗重）；背景可用大地色低透明度块（#d4a373、#7a6350 的 /10 层次）营造陶土的层叠肌理；整体像阳光洒落的橄榄园与陶器工坊。
- 字体：系统无衬线字体栈（-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif），标题 font-semibold、按钮 font-medium（手工的稳重）；正文 14-16px、行高 1.7。
- 留白：自然舒适的松弛——区块 py-16 至 py-24（64-96px），容器 px-6 至 px-12，卡片内边距 p-6 md:p-8（24-32px），卡片间距 gap-6 md:gap-8（24-32px）；内容最大宽度 1152px 内居中。
- 动效：日晒光晕（Sun-Baked Glow）——悬停用暖色光晕与背景加深（hover:bg-[#d4a373]/10），模拟陶土被阳光加热的温润光感；陶土按压（Clay Press）active 禁止弹性缩放，用 active:translate-y 下沉 + inset shadow 呈现坚硬材质的下压阻力；手工节奏（Handcrafted Slowness）过渡 duration-300 ease-out，禁止 bounce/spring 轻飘弹性；大地焦点（Earthy Focus）表单 focus 用赤陶/橄榄绿边框 focus:border-[#b5654a] + focus:ring-2 ring-[#b5654a]/20，禁止刺眼的冷色蓝外圈；动画需尊重 prefers-reduced-motion。`,
  },
  {
    key: 'brutalist_web',
    name: "网页粗野主义",
    description: "1990 年代原始 HTML 质感：纯白底 + 蓝色下划线链接 + 系统字体 + 1px 直角边框 + 零动画，内容优先于形式",
    palette: {"background":"#ffffff","primary":"#0000ff","text":"#000000","accent":"#551a8b"},
    design_spec: `【容器设计规范（Brutalist Web 网页粗野主义）】
- 色彩：所有区块一律纯白背景 #FFFFFF（唯一例外是按钮银灰 #dfdfdf 与 focus 黄 #ffffcc），正文纯黑 #000000；经典浏览器语义色——链接蓝 #0000ff（下划线）、已访问紫 #551a8b、hover 红 #ff0000、成功绿 #008000；禁止白色以外的背景色、渐变、背景图。
- 边框：绝对直角 rounded-none（任何圆角都禁止）；1px solid 纯黑细线做结构分隔（水平分割线 hr 式）；零阴影零文字阴影；按钮用 Windows 95 式斜面边框：border-2 border-t-white border-l-white border-r-[#808080] border-b-[#808080]，active 时四边反转（border-t/l 变 #808080、border-r/b 变 white），无阴影无缩放无位移。
- 层级：文档结构即层级——靠 h1 > h2 > h3 > p 语义标签的浏览器默认大小建立，不做视觉层级技巧；线性单栏文档流布局优先；内容贴边、间距紧凑（py-6 px-4 级别）；像用记事本写完直接 FTP 上传的页面（参照早期 Craigslist、学术个人主页、W3C 规范页）。
- 字体：标题 Times New Roman / Georgia 衬线栈 font-serif font-bold；正文等宽或系统栈 font-mono text-sm / system-ui sans-serif；禁止自定义 web 字体与图标字体。
- 留白：极简紧凑——区块 py-6 至 py-8（24-32px），容器 px-4，卡片 p-4，间距 gap-2 至 gap-4；禁止大 padding 与过度留白，密度是常态。
- 动效：零过渡——所有状态变化瞬时发生，每个可交互元素加 transition-none（禁止任何 transition/duration/animate class）；链接 hover 只有颜色变化（蓝→红）与原生下划线；focus 用 focus:outline-dotted focus:outline-1 focus:outline-black focus:outline-offset-1（禁止 focus:ring）；输入框 focus:bg-[#ffffcc] 黄色高亮模拟 90 年代浏览器选中感；页面完全静态。`,
  },
  {
    key: 'kinetic_constructivism',
    name: "动力学构成主义",
    description: "会动的构成主义海报：米白纸+暖墨+红蓝黄三色几何，圆公转、三角钟摆、方块行进的机械动效",
    palette: {"background":"#efe9dc","primary":"#e0231b","text":"#17130e","accent":"#1c4a87"},
    design_spec: `【容器设计规范（Kinetic Constructivism 动力学构成主义）】
- 色彩：米白纸底 #EFE9DC，主体暖墨黑 #17130E（正文 /80 辅色、/50 弱化）；只允许三个强调色——构成红 #E0231B、群青蓝 #1C4A87、金黄 #F4B301，绝不引入第四色、禁止低饱和 pastel 与调浑的原色；实色平涂，像纸面印刷的海报。
- 边框：刀切硬边——一律 rounded-none（禁止一切圆角），零阴影（禁止 shadow-md 以上/发光/模糊 blur-*），零渐变（禁止 bg-gradient-*）；关键块用 2px 或 4px 墨色实线描边 border-2 border-[#17130E]。
- 层级：几何图元即主角——只用圆、三角、方、粗对角线、弧五种图元机械拼装（禁止插画、照片、3D 拟物抢戏）；重要构图沿 -30°/-45° 对角线组织，标题字块可 -rotate-3 至 -rotate-6 旋转、色带沿对角线切入，正交网格只做稳定骨架；色块层叠制造深度（不靠阴影）。
- 字体：超粗无衬线大写标题（"Archivo","Anton","Helvetica Neue",sans-serif 栈，wght 800-900、uppercase、tracking-tight、leading-[0.9]）；标签与数字用等宽（"Space Mono",ui-monospace 栈、大写、letter-spacing 0.2-0.3em、tabular-nums）；Hero 可用 clamp(3rem,11vw,9rem) 的海报级字号。
- 留白：海报的构图密度——区块 py-20 至 py-28（80-112px），容器 px-6 至 px-10，卡片 p-6，间距 gap-3 至 gap-10；内容最大宽度 1152px 内居中。
- 动效：几何真的机械运动——圆做公转/自转（rotate 360deg linear 8-18s，父转子骑轮缘）、三角做钟摆（transform-origin: top center，rotate -24deg..24deg ease-in-out）、方块做节拍行进（translateX steps(3)）、对角块做扫入（translateX(-110%) skewX(-12deg) → 0）；入场一律 expo-out cubic-bezier(0.16,1,0.3,1) 0.6-0.9s，循环 3-12s（越大的轮越慢）；性能红线：只动 transform/opacity（禁止 top/left/width/height 动画）；节奏红线：一个视口只有一组主导运动，其余保持静态骨架；hover 反馈 0.3s、active:scale-[0.98]；回弹最多 cubic-bezier(0.34,1.4,0.64,1)，禁止弹跳卖萌；必须有 prefers-reduced-motion 降级——所有循环停在构成终态，画面仍是一张完整海报。`,
  },
  {
    key: 'oversized_typography',
    name: "超大字体排版",
    description: "文字即布局：视口级 fluid 巨字 + 双声部字号 + 近黑/暖白/国际橙三色，2026 作品集趋势",
    palette: {"background":"#fafaf8","primary":"#ff4d00","text":"#0a0a0a","accent":"#71717a"},
    design_spec: `【容器设计规范（Oversized Typography 超大字体排版）】
- 色彩：暖白底 #FAFAF8（辅色近黑 #0A0A0A 反转区），正文近黑 #0A0A0A（辅色 #71717A、弱化 /70）；唯一强调色国际橙 #FF4D00——只用于关键动作、hover 与巨字中的个别词，因稀缺而锋利；禁止第二种彩色、任何渐变（bg-gradient-*）。
- 边框：直角锐利——rounded-none 或最多 rounded-sm（禁止 md 以上圆角与 rounded-full）；零阴影（禁止一切 shadow-*/drop-shadow，层次只靠字号、字重和留白）；区块间用 hairline 细线 border-t border-[#0A0A0A]/15 分隔。
- 层级：文字即布局——hero 必须是视口级巨字（姓名/标语），text-[clamp(3rem,12vw,10rem)] 随视口连续缩放顶满宽度（禁止"中等标题+大图"的传统 hero）；巨字统一 font-black uppercase tracking-tighter leading-[0.85]（笔画几乎相触、行间咬合成黑色块面）；字号只有两个声部：视口级巨字 + font-mono text-xs uppercase tracking-widest 小标注（正文 text-sm/base 仅少量）；章节配巨大序号 01/02/03（text-[clamp(2rem,6vw,5rem)] font-black）；outline 空心字用 -webkit-text-stroke 做 hover 反转或次要行；图像只做小尺寸点缀（不超过视口宽 1/3），永不与巨字争主体；可加 marquee 无限滚动字条作动态排版元素（居中仅留给 marquee）。
- 字体：巨字系统无衬线栈 font-black（-apple-system, "Helvetica Neue", "PingFang SC", sans-serif）；标注用等宽 font-mono uppercase tracking-widest；禁止装饰图标代替文字（箭头只作文字从属）。
- 留白：巨字的呼吸空间——区块 py-16 至 py-32（64-128px），容器 px-4 至 px-12；内容最大宽度 1152px 内居中；左对齐为主（巨字左缘形成强悍垂直轴线，禁止居中小字号标题）。
- 动效：排版本身即动效——hover 只用下划线（underline underline-offset-8 decoration-2）、文字变橙 #FF4D00 或 outline/实心反转（-webkit-text-stroke），transition-colors duration-200；禁止阴影浮现与缩放位移；marquee 用匀速 CSS 动画（需 prefers-reduced-motion 降级为静态）；触控目标不小于 44px。`,
  },
  {
    key: 'warm_organic',
    name: "暖感有机风",
    description: "大地色系作品集：未漂纸底 + 陶土红与橄榄绿双强调 + 鹅卵石圆角 + 暖褐软阴影，手工陶器质感",
    palette: {"background":"#f5f0eb","primary":"#c86a4a","text":"#2d2a24","accent":"#7a8b5e"},
    design_spec: `【容器设计规范（Warm Organic 暖感有机风）】
- 色彩：未漂纸底 #F5F0EB（卡片用沙色 #E8DED1 或 bg-white/60 半透叠加），正文深褐 #2D2A24（辅色 /65、弱化 /40，禁止纯黑 #000000）；唯二强调色——陶土红 #C86A4A（链接、CTA、主按钮）与橄榄绿 #7A8B5E（二级标签、自然元素）；中性面用黏土色 #D4BFA5；禁止冷灰（bg-gray-*/text-gray-* 系一律不用，所有中性色必须偏暖）、高饱和霓虹与冷调蓝。
- 边框：鹅卵石圆角——统一 rounded-lg（禁止 rounded-none/sm 的工业冷感与 xl/2xl/3xl/full 的人工气泡感；rounded-full 只允许用于极小装饰圆点）；边框 1px 暖色 border-[#D4BFA5]；阴影一律暖褐半透 shadow-[0_4px_20px_-4px_rgba(45,42,36,0.10)]（hover 0_8px_30px_-6px_rgba(45,42,36,0.15)，禁止冷灰 #000 阴影与重阴影）；禁止玻璃拟态（backdrop-blur），有机质感来自暖色分层与软阴影。
- 层级：靠暖色明暗分层与衬线标题字号阶梯建立——温润的对比（深褐与暖白之间是阳光透过亚麻窗帘的柔和反差）；卡片像轻压在纸面上（claymorphism-lite 软阴影）；装饰分隔用有机形状——圆形小点（w-2 h-2 rounded-full，陶土或橄榄色）与黏土色有机圆形；分割线用 warm hairline border-t border-[#D4BFA5] opacity-60。
- 字体：标题衬线 font-serif font-medium tracking-tight（手作的温度），正文无衬线 font-sans leading-relaxed；正文 14-16px；等宽仅元数据（font-mono /60）。
- 留白：呼吸感——区块 py-16 至 py-24（64-96px），卡片内边距 p-5 md:p-6（20-24px），卡片间距 gap-6（24px）；散文列 max-w-3xl 居中，页面容器 max-w-5xl；像一件印在纹理纸上的手作。
- 动效：温和从容——过渡 transition-all duration-200；hover 只做底色深化（hover:bg-[#E8DED1]）与阴影微增（禁止位移缩放）；点击 active:scale-[0.98] 轻按；输入框 focus:border-[#C86A4A] + focus:ring-1 ring-[#C86A4A]/20（陶土暖色焦点，禁止冷色高亮）；动画需尊重 prefers-reduced-motion。`,
  },
  {
    key: 'split_screen',
    name: "分屏布局",
    description: "对比式分屏：一屏视觉一屏文字，Grid 双栏响应式堆叠 + 黑白高对比 + 编辑式锐利切换",
    palette: {"background":"#ffffff","primary":"#ff4757","text":"#18181b","accent":"#2ed573"},
    design_spec: `【容器设计规范（Split Screen 分屏布局）】
- 色彩：高对比双面板——一侧黑底白字 bg-black text-white、一侧白底黑字 bg-white text-zinc-900（或以强调色面板 #ff4757/#2ed573/#1e90ff/#ffa502 点缀视觉侧）；正文弱化 text-zinc-500；按钮黑白反色（bg-black text-white / bg-white text-black border-2 border-black）；对比色或互补内容制造张力，禁止两侧内容完全相同（无意义分屏）。
- 边框：锐利边缘——rounded-none 直角（禁止 rounded-lg 及以上圆角，分屏靠硬边分割）；零阴影（禁止一切 shadow，层级靠面板对比而非阴影）；分割线是结构本身（接缝），不画突兀装饰线。
- 层级：布局即层级——核心是 grid grid-cols-1 lg:grid-cols-2 分屏结构：50/50 等分（lg:grid-cols-2）、60/40 不对称（lg:grid-cols-[60fr_40fr] 突出一侧）；一侧视觉面板（满铺图/色块/视频 + 极少文字叠加 + 居中），一侧内容面板（p-8 lg:p-16 充足内边距 + 左对齐 + 清晰层级）；可做粘性分屏（一侧 sticky top-0 钉住、另一侧滚动）；面板最小高度移动端 min-h-[50vh]、桌面 min-h-screen；两侧视觉重量必须平衡（不等宽时以色彩/密度补偿）。
- 字体：无衬线系统字体栈，标题 font-bold tracking-tight（编辑式的确定感），正文 font-sans；正文 16-18px；Hero 36-72px 大字号。
- 留白：面板即容器——区块 py-0（分屏不吃纵向 padding），面板内边距 p-8 lg:p-16（32-64px），行间 gap-2 至 gap-8；移动端垂直堆叠时视觉面板在前（阅读顺序：先看后读）。
- 动效：编辑式锐利——按钮 hover 直接黑白反色，transition-colors 短促不拖沓；反向配重聚焦：hover 一侧面板时另一侧轻微降低饱和度/存在感（hover:opacity-90 级别）；贯穿全屏的分割线：焦点变化时中央接缝可短暂增强，幅度极简；静止的文字：说明性文字块禁止 translate/scale 位移；点击 active:scale-95；过渡基准 transition-all duration-500；移动端必须堆叠（grid-cols-1，禁止窄屏强行分屏）；动画需尊重 prefers-reduced-motion。`,
  },
]

export const STYLE_SEEDS: StyleSeed[] = [
  ...EXPRESSIVE_STYLES,
  SOFT_UI_STYLE,
  ...PLATFORM_VISUAL_STYLES,
  ...LEGACY_VISUAL_STYLES,
]
