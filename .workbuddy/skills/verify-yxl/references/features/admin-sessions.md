# 课堂会话

`/admin/sessions` —— 谁开了课、走到第几轮、复盘生成了没；会话详情里能查真实调用。

## Sub-features

- 会话列表：模式、学生、轮次、状态、复盘是否生成
- 会话详情：`sessions.agent_versions`、调用记录（端点、版本、耗时）
- 只读

## How to get to it (user POV)

上课线侧栏点「课堂会话」进入 `/admin/sessions`，点一条会话看详情。

## 怎么验证

- 开一局后打开 `/admin/sessions`，确认新会话出现、轮次与数据库一致。
- 点进会话，底部能看到真实调用记录（端点、智能体版本、耗时）；刷新后仍在。
- 查库 `sessions` / `invocation_logs` 对照。

## Gotchas

- 只读页面，别在这里做写验证。
- 调用记录来自 `invocation_logs`；没有模型调用时这里为空是正常的。
- 会话版本锁定是另一条不变量：改智能体后旧会话仍显示旧版本。
