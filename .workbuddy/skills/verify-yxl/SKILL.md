---
name: verify-yxl
description: 营小理（YXL）的功能地图与验证流程。改完任何功能后，先读 references/features/ 下对应的功能区小文件，按「怎么验证」跑真实用户路径并检查副作用（数据库写入、状态变化、重开回读），同步更新地图，再向用户汇报。用户要验证某功能、做回归、或说「改完了检查一下」时使用。
---

# verify-yxl

这套 Skill 只做一件事：让「改完了」这三个字有可核查的证据。

它由两部分组成：

- 本文件：证据标准（Proof bar）、启动与检查命令、驱动约定、汇报口径。
- `references/features/`：按功能区拆开的小文件。每份只回答四个问题——这个区域有哪些功能、用户从哪里点进来、怎么验证才算真的通过、以前在哪里假通过过。

## 改完功能后的固定流程

1. **对号入座**：把这次改动匹配到 `references/features/` 下的一到多个文件（看 `README.md` 的索引）。
2. **先读再动**：打开对应文件，按它的「How to get to it (user POV)」和「怎么验证」逐条走。不要凭印象验证。
3. **起一个干净实例**：`npm run build` 后 `PORT=<端口> npm start`；需要隔离库时设 `YXL_DATA_DIR`（见下文）。
4. **驱动真实路径**：从用户可见的入口点进去，把这次改动影响到的 success / cancel / error / empty / persistence 路径都走一遍。
5. **查副作用**：不只截屏。查数据库行、查会话状态、刷新/重开页面回读、查接口响应与服务端日志。
6. **同步地图**：行为、入口、验证方法、踩过的坑有任何变化，就地改对应的 feature 文件；新增功能区就新增一份文件并更新 `README.md` 索引。
7. **再汇报**：按「Proof and skip reporting」口径——走了什么、看到什么、跳过了什么以及为什么。

## 起实例

```bash
npm run db:push          # 建表
npm run db:seed          # 播种账号 / 课程 / 模式 / 介质
npm run model:setup      # 可选；但测模型相关功能前必做（新库 model_capabilities 为空时回退链不生效）
npm run build
PORT=3001 npm start      # 打开 http://localhost:3001
```

- **不要用 `npm run dev`**：本机 Turbopack 下 postcss 子进程会崩溃，表现为样式全丢。开发也用 `build` + `start`。
- **隔离库**：`YXL_DATA_DIR=data/pgdata-fresh npm run db:push` → `db:seed` → `model:setup`，然后 `YXL_DATA_DIR=data/pgdata-fresh PORT=3001 npx next start -p 3001`。
- **停服务要温和**：PGlite 的检查点异步落盘，硬杀进程会损坏 WAL（`data/pgdata` 已经因此损坏过一次）。不要用 `taskkill /F` 直接砍正在写库的 `next start`。
- **`next start` 跑的是构建产物**：改代码不会热更新，验证新代码必须重新 `npm run build` 并重启。

账号与身份：

| 身份 | 入口 | 账号 / 口令 |
|---|---|---|
| 演示教师（示范学校管理员） | `/login` | `demo@ouc.edu.cn` / `Ouc@2026demo` |
| 示范学校管理员 | `/login` | `teacher@ouc.edu.cn` / `Ouc@2026teacher` |
| 平台运营方 | `/login` | `admin@yingxiaoli.cn`（seed 时打印或由 `YXL_ADMIN_*` 指定） |
| 学生 | `/join` | 班级码 `MKT2026`，学号 `demo01` / `demo02` / `demo03` |

## 命令面

```bash
npm run ts-check          # tsc --noEmit
npm test                  # 147 项确定性单测（结算 / 人群 / 介质 / 评审 / 编排 / 设置 / 运行时）
npm run db:verify         # 数据体检：每张表可读、关键资产没被清空
npm run db:doctor         # 只诊断不改：库打不开时给出症状与可选动作
npm run smoke:modes       # 真库：所有启用模式编排体检零 error，新建模式能开局
npm run smoke:agents      # 真库：会话级智能体版本锁定
npm run smoke:platform    # 真库：设置生效/夹取、每日上限拦截、资产导出、跨校隔离
npm run prep:verify       # 只读：内置课程 24 份备课成品存在性 / HTML 门禁 / 是否引用本次课理论
npm run model:failover    # 真库：主端点失败时回退链真的切到备用端点
npm run smoke:campaign     # 营销方案：开局 → 两轮提交 → 归因落库
npm run smoke:new-modes    # 质证 / 反事实 / 下注 三模式端到端
npm run smoke:betting      # 下注课：未下注被拒、过窄区间被拒、命中判定
npm run check:new-modes    # PGlite 直读：模式 / 智能体 / 角色 / 人群清点
npm run e2e:demo           # 演示链路：一键登录 → 一键开局 → 预设方案 → 结果上屏
npm run e2e:nav            # 未登录/登录后导航可见性
npm run e2e:roles          # 五种角色落地页与菜单裁剪
npm run shoot:home | shoot:checkin | shoot:claim | shoot:classes | shoot:course | shoot:prep | shoot:workspaces | shoot  # 截图到 data/shots/
npm run probe:case-plans   # 案例二/三剧本方案数值探针（直打引擎）
npm run check:qr-origin    # 二维码/签到入口 origin 校验
npm run calibrate:campaign | sweep:campaign   # 营销方案引擎标定/扫参（一次性开发脚本）
curl localhost:3001/api/health        # 数据库 / 编排 / 模型端点三项自检
```

脚本的基址不统一：`e2e-demo.ts` 读 `YXL_BASE`，`shoot-prep.ts` / `shoot-course.ts` 读 `YXL_SHOOT_BASE`，其余多数写死 `http://localhost:3100`。跑之前先看脚本头两行，别拿 3001 的服务去跑写死 3100 的脚本然后说「全绿」。

## 证据标准（Proof bar）

照搬 `poteto/verification-skill-example` 的 SKILL.md，原文如下：

- Do not submit "look, it opens" captures. A proof must exercise the production user path and show the observable result a skeptical reviewer would accept.
- Drive the running build through user-visible UI, registered keybindings, menus, and normal backend plumbing. Use `eval` to inspect state after the user path ran, not to invoke internal handlers as the primary proof.
- Run `doctor` first. A video against a stale bundle is not evidence.
- Read the relevant file under `references/features/`. Exercise every reachable entry point, mode, enabled gated variant, and the success / cancel / error / empty / persistence paths the change can affect.
- For broad regression sweeps, walk `references/features/README.md` top to bottom, then `multi-surface-journeys.md`.
- Show the trigger and the stable end state in the same recording.
- Verify side effects, not just pixels: DOM attributes, clipboard, network/RPC log, file contents, or a reload / switch-away round trip.

落到本项目的口径：

- **「能打开」不算证据**。必须从用户真实入口点进去，拿出一个挑剔的评审也认可的可见结果。
- **用界面驱动，不用内部函数当主证据**。页面、按钮、表单、正常接口是主路径；PGlite 直读库、`/api/health`、服务端日志是事后核对副作用的手段。
- **先体检再验证**。`npm run db:verify`、`curl /api/health`、`npm run smoke:modes` 任一红灯，后面的绿都不算数。跑在旧构建产物上的截图不算证据。
- **读对应 feature 文件**。把该区域每个可达入口、每种模式、每个受影响的 success / cancel / error / empty / persistence 路径都走一遍。
- **大范围回归**按 `references/features/README.md` 从上到下走，最后走 `multi-surface-journeys.md`。
- **触发与稳定终态要在同一段记录里**：点了什么 → 界面变成什么 → 刷新后还在不在。
- **查副作用，不只看像素**：`aria-pressed` / `aria-current` 等 DOM 属性、URL、数据库行、会话状态、`sessions.agent_versions`、`invocation_logs`、文件落盘（`data/audio/`）、以及 reload / 切走再回来的回读。

## 驱动约定

- 浏览器自动化用 `playwright-core`，Chromium 路径按现有脚本的写法从 `~/AppData/Local/ms-playwright/chromium-*/chrome-win64/chrome.exe` 取。
- 等文本/元素出现，不要等固定毫秒数赌结果。模型调用可能 5–180 秒，超时要给足。
- 截图落 `data/shots/`（已在 `.gitignore`）。
- 脚本收尾走 `closeDb()`，**不要 `process.exit()` 硬退**；否则 PGlite 留下坏 WAL。
- **服务开着时 PGlite 被独占**：`next start` 持着库句柄，另一个进程用同一 `YXL_DATA_DIR` 直读会失败。要查库：要么停服务再读，要么另起一个 `YXL_DATA_DIR` 的实例，要么走接口/日志。验收脚本不要因为「服务在跑」就跑不了——用固定种子 id 或接口取数。
- 改完 `src/app` 里带 `'use server'` 的文件要特别小心：只能导出 async 函数，导出常量会让整页 500，而 `tsc` 与 `next build` 都不报。

## 功能区文件的四个小节

每份 feature 文件固定四个 H2，顺序不变：

1. `## Sub-features` —— 这个区域有哪些功能，统一叫法。
2. `## How to get to it (user POV)` —— 真实用户从哪里点进去。
3. `## 怎么验证` —— 跑哪条检查、确认什么副作用算真的通过。
4. `## Gotchas` —— 以前在哪里假通过过、最容易踩什么坑。

## Proof and skip reporting（汇报口径）

- Mocks count only behind the same production boundary an unavailable external dependency would use. 本项目里，没配模型时角色不开口、评委会缺席、复盘退回模板，界面必须明确标注——这是设计选择，不是缺陷；但汇报时要说明「这一段是在无模型兜底态验证的」。
- When a path is unreachable, name it, say whether account, OS, entitlement, or native driver blocks it, and cover the closest real path that remains. 比如：没有 `platform_admin` 账号就测不了 `/ops` 的跨校视图，要写明卡在账号，并说明改用什么最接近的真实路径。

## 什么时候必须更新地图

- 新增/删除页面、路由、入口按钮或导航项。
- 改了功能的行为、文案里的关键状态词、提交条件、校验规则。
- 改了数据库表/列、写入了新的副作用。
- 新发现一个「假通过」的坑，或旧坑已被修掉。
- 新增或改名一种教学模式（同步改 `modes.md` 与对应模式文件）。

更新与代码改动放在同一次汇报里，不要攒着。
