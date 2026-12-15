# 教学模式清单

`/modes` —— 把库里每个教学模式摊开，说明它是什么、由哪几层构成、从哪个入口进。

## Sub-features

- 模式卡片：名称、说明、阶段列表、入口链接
- 谱系判定徽章：构成虚拟教学实验 / 有世界但缺结算层 / 不构成实验
- 入口映射（`MODE_ROUTES`）：`/trial`、`/experiment`、`/counterfactual`、`/seminar`、`/case`
- 空态与停用模式的提示

## How to get to it (user POV)

首页顶部导航点「教学模式」，或直接打开 `/modes`。登录后的工作台里也有回到公共区的入口。

## 怎么验证

- 跑 `npx tsx scripts/check-new-modes.ts`：库里应列出 10 个模式，且 `evidence_trial`、`belief_betting`、`counterfactual_lab` 的阶段键正确。
- 跑 `npm run smoke:modes`：所有启用模式编排体检零 error。
- 打开 `/modes`，确认三个新模式都在，点它们的入口分别到 `/trial`、`/experiment`、`/counterfactual`，页面不是空态。
- 副作用：读库即可；模式是数据，页面不写库。

## Gotchas

- 新模式没在 `MODE_ROUTES` 登记就没有专属入口，会落到 `/experiment` 或 `/seminar?mode=`。
- `modeNature` 只看有没有 `world` 与 key，不读引擎名；无 world 但有评分的模式会被标成「纯对话」。
- 模式 key 不能叫 `new`（`/admin/modes/new` 静态段优先）。
- 页面会按 `currentTenantId` 与可见范围过滤，跨校看不到彼此模式。
