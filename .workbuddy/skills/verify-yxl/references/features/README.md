# 营小理功能地图

改完功能先读这里，找到对应的功能区小文件，按它的「怎么验证」走完，再更新它。

每份小文件都只回答四个问题：这个区域有哪些功能（`Sub-features`）、用户从哪里点进来（`How to get to it (user POV)`）、怎么验证才算真的通过（`怎么验证`）、以前在哪里假通过过（`Gotchas`）。

## 基线前提

验证前先确认实例是干净的，否则后面所有绿灯都不算数：

```bash
npm run db:verify          # 库能打开、每张表可读、关键资产没被清空
curl localhost:3001/api/health   # 数据库 / 编排 / 模型端点三项自检
npm run ts-check && npm test     # 类型与确定性单测
```

- 用 `npm run build` + `npm start` 起服务，**不要用 `npm run dev`**。
- 需要隔离库时用 `YXL_DATA_DIR=data/pgdata-fresh`（先 `db:push`、`db:seed`、`model:setup`）。
- 演示账号：`demo@ouc.edu.cn / Ouc@2026demo`；学生走 `/join`，班级码 `MKT2026`。
- 没配模型也能跑完流程，但角色不开口、评委缺席、复盘退回模板；汇报时要标明是在哪种状态下验证的。

## 汇报口径（Proof and skip reporting）

- **「能打开」不算证据**：要从用户入口走完整条路径，拿出可见结果，并核对副作用（数据库行、会话状态、刷新回读）。
- **模拟只允许出现在真实外部依赖的边界之外**：本项目里无模型兜底是明确设计，但要在汇报里说明。
- **走不通的路径要点名**：写清是账号、权限、平台还是外部依赖挡住了，并说明改走了哪条最接近的真实路径。

## 全量回归顺序（从上到下）

1. 公共区：`home` → `login` → `modes` → 各教学模式 → `media-library` → `student-profile` → `demo-stage`
2. 学生入场：`student-entry`（`/join`、`/checkin/[code]`）
3. 教师三条线：`workspace-setup` → `workspace-prep` → `lesson-design` → `courses-lessons` → `workspace-class` → `teach-classes` → `teach-data` → `teach-guide` → `workshop`
4. 管理与平台：`admin-overview` → `admin-modes` → `admin-agents` → `admin-media` → `admin-roles-crowds` → `admin-members-classes` → `admin-sessions` → `admin-audit` → `admin-settings` → `ops-models` → `auth-permissions`
5. 最后走跨面链路：`multi-surface-journeys`

## 索引

### 公共区与学生端

- [home](home.md) —— 首页：教学主张、600 点阵账本、四策略切换
- [login](login.md) —— 登录页、一键演示登录、303 跳转
- [modes](modes.md) —— 教学模式清单与谱系判定
- [experiment-pricing](experiment-pricing.md) —— 定价决策实验（`pricing_lab`）
- [experiment-campaign](experiment-campaign.md) —— 营销方案实验（`campaign_lab`）
- [experiment-review](experiment-review.md) —— 复盘画像与点评
- [betting](betting.md) —— 判断下注课（`belief_betting`）
- [seminar](seminar.md) —— 理论对话课（`theory_seminar`）
- [case-review](case-review.md) —— 方案评审课（`case_review`）
- [trial](trial.md) —— 证据质证课（`evidence_trial`）
- [counterfactual](counterfactual.md) —— 反事实拆解课（`counterfactual_lab`）
- [media-library](media-library.md) —— 介质库与成品查看
- [student-profile](student-profile.md) —— 学生档案（`/me`）
- [demo-stage](demo-stage.md) —— 演示台（`/demo`、`/demo/run`）
- [student-entry](student-entry.md) —— 班级码入场与扫码入场

### 教师工作区

- [workspace-setup](workspace-setup.md) —— 配置总览（`/setup`）
- [workspace-prep](workspace-prep.md) —— 备课台（`/prep`）
- [lesson-design](lesson-design.md) —— 每个课次的教学设计文档（`/prep/[topicId]/design`）
- [workspace-class](workspace-class.md) —— 上课台（`/class`）
- [courses-lessons](courses-lessons.md) —— 课程与课次
- [teach-classes](teach-classes.md) —— 我的班级与名册
- [teach-data](teach-data.md) —— 班级数据
- [teach-guide](teach-guide.md) —— 开课向导
- [workshop](workshop.md) —— 介质工坊

### 管理与平台

- [admin-overview](admin-overview.md) —— 学校概览与自检
- [admin-modes](admin-modes.md) —— 教学模式装配器
- [admin-agents](admin-agents.md) —— 智能体与提示词版本
- [admin-media](admin-media.md) —— 介质定义与风格
- [admin-roles-crowds](admin-roles-crowds.md) —— 角色与模拟人群
- [admin-members-classes](admin-members-classes.md) —— 成员、班级与名册
- [admin-sessions](admin-sessions.md) —— 课堂会话
- [admin-audit](admin-audit.md) —— 调用审计与操作审计
- [admin-settings](admin-settings.md) —— 平台设置
- [ops-models](ops-models.md) —— 模型能力与回退链、全站概览
- [auth-permissions](auth-permissions.md) —— 认证、角色与权限、跨校隔离

### 跨面

- [multi-surface-journeys](multi-surface-journeys.md) —— 跨页面、跨身份的整条链路

## 每份文件的固定契约

每份 feature 文件必须有且只有这四个 H2，顺序不变：

1. `## Sub-features`
2. `## How to get to it (user POV)`
3. `## 怎么验证`
4. `## Gotchas`

控制在 30–40 行；用大白话，不写代码注释腔。新功能就新建一份文件，并把它加进上面的索引与全量回归顺序。
