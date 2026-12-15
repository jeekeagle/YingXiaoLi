# 教学模式装配器

`/admin/modes`、`/admin/modes/new`、`/admin/modes/[key]` —— 教学模式清单与可视化装配器：新建、复制、编排、基本信息、删除。

## Sub-features

- 模式清单（状态、阶段数、入口链接）
- 新建 / 复制成新模式（独立编排，不影响原模式与已开局会话）
- 可视化装配器：阶段增删、每幕挂智能体/角色/人群/介质
- 前端实时体检 + 服务器二次校验
- 删除（被会话引用时拒绝）

## How to get to it (user POV)

配置线侧栏点「教学模式」进入 `/admin/modes`，点「新建」或某个模式进入装配器。

## 怎么验证

- 跑 `npm run smoke:modes`：所有启用模式编排体检零 error，新建模式能开局。
- 跑 `npx tsx scripts/check-new-modes.ts` 清点库里 10 个模式与阶段键。
- 新建一个模式 → 查库 `modes` 新增一行；引用一个不存在的资产 → 体检必须报 error 并拦住保存。
- 删除一个已被会话引用的模式 → 应被拒绝。

## Gotchas

- 模式 key 不能叫 `new`（`/admin/modes/new` 静态段优先），service 里要挡掉。
- 复制模式时 `db.insert` 必须显式 `id: crypto.randomUUID()`，漏了会报一个误导性的类型错。
- `stage.presentation` 五值在运行时没有分派逻辑（三个入口页各自写死布局），装配器改它学生界面不变。
- `modes.event_strategy` 管理端可读写可展示，但运行时零读取点（已知落差）。
