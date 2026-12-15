# 营小理 · 智能体驱动的市场营销教学平台

一套**开放的教学平台**：平台供给能力（介质生成、角色扮演、人群模拟、后果结算），模式只是把这些能力按阶段编排成一节课。

虚拟教学实验（定价决策）是平台上跑通的**一个**模式，不是平台本身。同一个平台里还有理论对话课、方案评审课，各自的入口、结算、评分逻辑完全不同。

- 设计文档：[`docs/系统设计文档.md`](docs/系统设计文档.md)（架构、数据模型、设计决策、交付状态）
- 演示流程：[`docs/演示脚本.md`](docs/演示脚本.md)

---

## 一、跑起来

要求：Node.js ≥ 20，npm。

```bash
npm install
npm run db:push           # 建表（23 张表，PGlite 嵌入式 Postgres，无需装数据库）
npm run db:seed           # 播种：平台租户 / 示范学校 / 首批账号 / 59 条理论 / 12 个案例 / 19 种介质 / 19 个生成器 / 31 套风格 / 三种模式
npm run model:setup       # 可选：从 .env.local 写入模型端点并探活
npm run demo:media        # 可选：批量预生成约 30 份演示介质（20–40 分钟，只补缺）
npm run build
PORT=3100 npm start       # 打开 http://localhost:3100
```

> 想快速看效果：跑完 `db:seed` 就能打开所有页面与三种模式；`demo:media` 只是让介质库先有东西可看，不跑也不影响功能。

> **不要用 `npm run dev`**：本机 Turbopack 下 postcss 子进程会 exit 5 崩溃，表现为页面样式全丢。开发也用 `build` + `start`。

Windows 下 `PORT=3100` 若不被识别，用 `set PORT=3100 && npm start`（cmd）或 `$env:PORT=3100; npm start`（PowerShell）。

### 初始账号从哪来

`db:seed` 会创建两个账号并在控制台打印密码（**只打印一次**）：

| 身份 | 默认邮箱 | 作用 |
|---|---|---|
| 平台运营方 | `admin@yingxiaoli.cn` | 开通学校、调配额、看全站用量；不读任何学校的课堂内容 |
| 示范学校管理员 | `teacher@ouc.edu.cn` | 示范学校「中国海洋大学管理学院」的管理员 |

密码默认随机生成并打印。想固定下来，用环境变量指定后再跑 seed：

```bash
YXL_ADMIN_EMAIL=admin@your.edu.cn YXL_ADMIN_PASSWORD='YourPassword2026' \
YXL_TEACHER_EMAIL=teacher@your.edu.cn YXL_TEACHER_PASSWORD='Teacher2026x' \
npm run db:seed
```

学生**不需要账号**：示范学校已内置班级码 `MKT2026` 与三条名册（`demo01` 陈同学 / `demo02` 周同学 / `demo03` 吴同学），
打开 `/join` 输入即可进入。

### 数据库：独立 Postgres 优先，PGlite 兜底

| 情形 | 行为 |
|---|---|
| 设置了 `DATABASE_URL` | 连独立 PostgreSQL（面向全国使用时的生产形态） |
| 未设置 | 用 `data/pgdata` 下的 PGlite 嵌入式库（本机零部署） |

两者都是真 Postgres 引擎、同一份 schema。`db:push` 与 `db:seed` 都支持两种驱动。

### 配模型（可选，不配也能跑完整个流程）

平台在**没有模型**的情况下照常打开、照常结算、照常计算分数——只是角色不会开口、评委会缺席、复盘退回模板，界面会明确标注。这属于设计选择：宁可不说话，不说假话。

配模型的两种方式：

1. **环境变量**（最快）：每个能力一组，`YXL_<能力>_BASE_URL` / `_MODEL` / `_API_KEY`。能力取值为 `LLM` / `TTS` / `ASR` / `IMAGE`。
   ```bash
   YXL_LLM_BASE_URL=https://api.example.com/v1
   YXL_LLM_MODEL=your-model
   YXL_LLM_API_KEY=sk-xxx
   ```
2. **管理端**（推荐，可配回退链）：`/admin/models`，每个能力可排多个端点、按优先级回退，密钥支持 `env:NAME` 引用环境变量（不落库明文）。

### 账号、角色与班级

平台是**多校 SaaS**：一套部署服务多所学校，`tenant_id` 贯穿资产与会话，学校之间看不到彼此的数据。

| 角色 | 登录后落地页 | 能做什么 |
|---|---|---|
| 平台运营方 `platform_admin` | `/ops` | 开通学校、调配额、看全站用量。**不读任何学校的课堂内容与学生数据** |
| 学校管理员 `tenant_admin` | `/admin` | 本校成员与角色、班级、本校资产、本校数据与配额 |
| 课程负责人 `course_lead` | `/teach` | 建课建班、编排模式、看所辖班级数据；不能改成员角色 |
| 教师 `teacher` | `/teach` | 建自己的班、开课、生成介质、看自己班级数据 |
| 助教 `assistant` | `/teach` | 只读：看被指派班级的数据 |

学生不是账号：`/join` 输入班级码 + 学号 + 姓名即进入，教师在其中管理名册与批准。

| 环境变量 | 作用 |
|---|---|
| `YXL_ADMIN_EMAIL` / `YXL_ADMIN_PASSWORD` | 首次 seed 时固定平台管理员账号（不设则随机生成并打印） |
| `YXL_TEACHER_EMAIL` / `YXL_TEACHER_PASSWORD` | 演示学校管理员账号 |
| `YXL_SEED_DEMO=0` | 不创建示范学校与班级 |
| `YXL_WORKSHOP_TOKEN` | 教师介质工坊（`/workshop`）的生成口令；不设即开放 |
| `YXL_DATA_DIR` | PGlite 数据库目录，默认 `data/pgdata` |
| `YXL_AUDIO_DIR` | 配音片段目录，默认 `data/audio` |
| `YXL_PG_POOL_MAX` | 走独立 Postgres 时的连接池上限，默认 10 |

> 旧的 `YXL_ADMIN_TOKEN`（单个环境变量口令）已被账号体系取代：它无法区分「谁」，也无法按校隔离。

---

## 二、三种入口

| 入口 | 模式 | 确定性部分 | 模型部分 |
|---|---|---|---|
| `/experiment` | 定价决策实验（四轮 + 复盘画像） | 结算引擎、理论最优网格、能力画像 | 角色发声、人群发声、理论解释、复盘点评 |
| `/seminar` | 理论对话课 | 阶段推进计数 | 导师追问 |
| `/case` | 方案评审课 | 六条硬检查、五维加权、等级判定 | 四位评审打分与意见、主持人汇总 |
| `/me` | 学生档案（无登录，学号即身份） | 按学号汇总全部会话 | — |

教师视角：

| 入口 | 用途 |
|---|---|
| `/demo` | 演示台：三条主线各一场现成情境 + 已生成介质清单 + 一条十分钟路线 |
| `/workshop` | 介质工坊：19 种介质 × 31 套风格，任意组合生成；带六组一键演示组合 |
| `/admin` | 概览与自检（编排体检 / 近期调用 / 平台设置三卡） |
| `/admin/agents` | 智能体三段提示词、版本派生、回滚到旧版本 |
| `/admin/models` | 五类模型能力与回退链（密钥支持 `env:NAME`） |
| `/admin/media` | 介质定义与生成器换绑、风格 |
| `/admin/roles` | 角色与人群画像（含代表性校验） |
| `/admin/modes` | 教学模式清单 + 可视化装配器（新建/复制/编排/基本信息/删除） |
| `/admin/sessions` | 课堂会话：谁开了、走到第几轮、复盘生成了没（只读） |
| `/admin/logs` | 调用审计：契约失败率、failover、耗时，按智能体与端点聚合 |
| `/admin/settings` | 平台设置：名称、定位、语音开关、字数上限、每日开局上限 |

---

## 三、验证它没坏

```bash
npm test                # 73 项确定性单测：结算、人群、介质、评审、编排、设置、运行时
npm run ts-check        # 类型检查
npm run smoke:modes     # 真库：所有模式编排体检零 error；新建模式能开局
npm run smoke:agents    # 真库：会话级智能体版本锁定（开一局 → 后台改版 → 仍用旧版）
npm run smoke:platform  # 真库：设置生效/夹取、每日上限拦截、资产导出完整性
curl localhost:3100/api/health   # 部署自检：数据库 / 编排 / 模型端点
```

三个不变量值得单独说明，因为它们决定了这套系统「可不可信」：

1. **数值先于语言**：转化率、利润、代表性偏离、评审综合分全部由确定性函数算出，模型只负责解释结果。
2. **一旦开局，人格不漂移**：会话把用到的智能体版本钉在 `sessions.agent_versions` 里，教师中途改提示词不会串进进行中的一局；每一局的真实调用（端点、版本、耗时）在会话页底部可查。
3. **编排坏了看得见**：装配器体检规则（前端实时 + 服务器二次校验 + `/api/health` 第三道）挡住引用不存在的资产、全部停用、带世界却没人群等坏编排。
4. **设置不许假生效**：平台设置只接受定义表里的键，数字越界自动夹取，缺行即默认值——不存在「设置了但没人读」的键。

---

## 四、目录速览

```
src/
  core/            纯逻辑：结算、人群、介质、评审、复盘、编排、运行时
  content/         种子内容：智能体提示词、模式编排、人群画像、案例与理论
  db/              schema（16 表）+ PGlite 客户端
  app/             Next.js App Router 页面与 server actions
    admin/         管理端（智能体 / 模型 / 介质 / 角色人群 / 模式装配器）
    experiment/    定价实验工作台 + 复盘页
    seminar/       理论对话课
    case/          方案评审课
    media/         介质查看（HTML iframe / 判分练习 / 概念图 / 讲稿 / 听书章节）+ 配音播放
    demo/          演示台
    me/            学生档案
scripts/           db:push / db:seed / model:setup / demo:media / 单测 / 冒烟
docs/              设计文档、演示脚本、人群模拟对接说明
data/              PGlite 数据文件与配音片段（不入库、不进 git）
```

---

## 五、已知约束

1. **单机规模**：PGlite 单文件适合一班一课；规模化换独立 Postgres，只需改 `src/db/client.ts` 的 driver。
2. **结算引擎不是配置项**：`pricing` 引擎是确定性代码。新增引擎要写函数，配置界面变不出来——这是刻意的，否则「数值先于语言」不成立。
3. **TTS / ASR 只验过链路**：分段合成、落盘、片段路由、录音上传、转写回填都通了，实际音质与识别准确率取决于你配的端点。
4. **不设学生登录**：学号即身份，页面与 README 都写明了这一点，不做权限假象。教师归档走 `/api/student/[id]` 直接导出原始数据。
5. **资产能导出但还不能导入**：`/api/admin/export` 打包全部资产（不含学生学习记录），迁移时人工导入；导入界面要处理版本冲突与被引用资产，尚未做。
