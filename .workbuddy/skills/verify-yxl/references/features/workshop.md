# 介质工坊

`/workshop` 与 `/workshop/manual` —— 一次课一册材料：19 种介质 × 31 套风格任意组合生成。

## Sub-features

- 介质 × 风格组合生成
- 六组一键演示组合
- 生成口令 `YXL_WORKSHOP_TOKEN`（不设即开放）
- 手册页 `/workshop/manual`

## How to get to it (user POV)

备课线侧栏点「介质工坊」进入 `/workshop`；手册从页面链接进入 `/workshop/manual`。

## 怎么验证

- 选一种介质与风格点生成，等成品出现；查库 `medium_instances` 新增一行，点成品能跳 `/media/[id]` 并正常渲染。
- 设了 `YXL_WORKSHOP_TOKEN` 后，不带口令的请求应被拒；带口令能生成。
- HTML 类成品要过 `validateHtmlMedium` 门禁（无围栏、无说明文字包裹、无外链）。

## Gotchas

- 没设口令就是开放状态，别以为默认有保护。
- 生成可能很慢，失败要能重试；不要用固定等待赌结果。
- 风格资产的 `palette` 四个色值不参与生成，链路只注入 `design_spec` 文本（已知落差）。
- 生成失败若静默，页面会看起来「点了没反应」；要看错误提示与日志。
