# 跨面链路（整条路走一遍）

单页都绿不等于整条路通。全量回归最后走这几条，它们横跨身份、页面与数据库。

## Sub-features

- 主链路：教师建班 → 排课次 → 备课 → 上课台发码 → 学生扫码 → 提交 → 班级数据/学生档案回读
- 版本锁定：开一局 → 管理端改智能体提示词 → 进行中的会话仍用旧版本
- 登录跳转：表单登录 → 303 相对 Location → 按角色落地
- 三条新模式：证据质证（指认 → 反驳 → 坚持 → 判分）、判断下注（下注 → 方案 → 偏差）、反事实（结算 → 差值 → 归因 → 追问）
- 发布链路：构建 → 启动 → `/api/health` → 登录 → 首屏

## How to get to it (user POV)

不是从一个入口点进去，而是按真实上课顺序：教师登录（`/login`）→ 配置/备课/上课三条线 → 学生 `/join` 或扫码 → 回到教师端看数据。

## 怎么验证

- 主链路：`npx tsx scripts/shoot-checkin.ts`（发码 → 扫码 → 进课堂）与 `scripts/shoot-claim.ts`（课后认领）。
- 版本锁定：`npm run smoke:agents`。
- 登录跳转：`curl -i` 看 303 Location 是相对路径；`npx tsx scripts/e2e-roles.ts`。
- 三新模式：`npx tsx scripts/smoke-new-modes.ts` 与 `npx tsx scripts/smoke-betting.ts`。
- 发布：`npm run build && PORT=3001 npm start`，`curl /api/health` 三项 ok，再登录看首屏。
- 每一步都要有副作用证据：库行新增、轮次递增、刷新回读一致。

## Gotchas

- 服务开着时 PGlite 被独占，脚本别在同一数据目录上另开进程查库。
- 硬杀 `next start` 会损坏 PGlite WAL（`data/pgdata` 已因此损坏过一次）；停服务要温和。
- `next start` 跑的是构建产物，改了代码没重新 build，整条链验的是旧版本。
- 模型一轮可能 5–180 秒；等文本出现，不要等固定毫秒数。
