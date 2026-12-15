# 调用审计与操作审计

`/admin/logs` 与 `/admin/audit` —— 调用审计看模型契约失败率、failover、耗时；操作审计看管理动作。

## Sub-features

- 调用审计：按智能体聚合、按端点聚合、最近调用列表
- 操作审计：管理操作记录（改设置、改角色、删模式等）
- 需要 `audit.read` 权限

## How to get to it (user POV)

配置线侧栏点「调用审计」进入 `/admin/logs`，点「操作审计」进入 `/admin/audit`。

## 怎么验证

- 触发一次模型调用（如开局或对话），打开 `/admin/logs`，确认最近调用出现，端点与耗时合理。
- 在 `/admin/settings` 改一个值保存，打开 `/admin/audit`，确认新增一行操作记录。
- 查库 `invocation_logs` / `admin_audit_logs` 与页面一致。

## Gotchas

- 没有 `audit.read` 的角色看不到入口；后端也要拦。
- 审计页面只读，不要在这里做写验证。
- 契约失败率来自真实调用；无模型兜底时不产生调用记录，别把空表当故障。
