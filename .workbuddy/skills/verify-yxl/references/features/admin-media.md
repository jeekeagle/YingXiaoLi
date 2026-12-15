# 介质与风格

`/admin/media` —— 介质定义与生成器换绑、表达风格清单。

## Sub-features

- 介质定义清单（19 种：现行 10 + 旧版 9）
- 生成器换绑（`generator_agent_key`）
- 表达风格清单（31 套：表达 1 / 默认 1 / 平台原生 2 / 迁移 27）

## How to get to it (user POV)

配置线侧栏点「介质与风格」进入 `/admin/media`。

## 怎么验证

- 打开页面，确认介质定义与风格分组都在。
- 把某个介质的生成器换绑到另一个智能体，去 `/workshop` 或 `/prep` 生成一次，查 `medium_instances.generator_agent_key` 与版本号是否用了新绑定的。
- 刷新后换绑仍在。

## Gotchas

- 换绑只影响之后新生成的成品，不改已生成记录的 `generator_agent_key`。
- 风格的 `palette` 四个真实色值不参与生成，链路只注入 `design_spec` 文本（已知落差）。
- 旧版系统确定性合成路径 `compose.ts` + `gate.ts` 当前不存在，别去找。
