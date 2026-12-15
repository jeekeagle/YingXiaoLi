# 介质与风格

`/admin/media` —— 介质定义与生成器换绑、表达风格清单。

## Sub-features

- 介质定义清单（24 种 = 现行 12 + 旧版 9 + 扩展 4：`worksheet` 课堂学习单 / `board_plan` 板书设计 / `debate_card` 观点辩论卡 / `preview_guide` 预习导学单）
- 现行 12 种：`lesson_brief`（教学简报，JSON）、`audio_script`、`lesson_page`（教学页，HTML，8–10 页演示稿）、`infographic`、`cheat_sheet`、`question_deck`、`case_debrief`、`plain_language`、`concept_graph`、`quiz`、`podcast_script`、`reading`
- 生成器换绑（`generator_agent_key`）；种子在 `medium-seeds.ts`（现行）、`medium-extra-seeds.ts`（扩展 4 种）、`experiment-seeds.ts`（旧版 9 种）
- 表达风格清单（31 套：表达 1 / 默认 1 / 平台原生 2 / 迁移 27；新介质默认风格：worksheet/preview_guide = soft-ui、board_plan = blackboard、debate_card = editorial、lesson_brief = seminar）

## How to get to it (user POV)

配置线侧栏点「介质与风格」进入 `/admin/media`。

## 怎么验证

- 打开页面，确认 24 种介质定义与风格分组都在；`npm run db:seed` 后查 `medium_defs` 共 24 行。
- 查 `agents` 表：`lesson_page` / `lesson_brief` / `design_planner` 有 v1、v2 两行（active），`worksheet` / `board_plan` / `debate_card` / `preview_guide` 有 v1 一行。
- 把某个介质的生成器换绑到另一个智能体，去 `/workshop` 或 `/prep` 生成一次，查 `medium_instances.generator_agent_key` 与版本号是否用了新绑定的。
- 刷新后换绑仍在。

## Gotchas

- 升级内置提示词靠递增种子里的 `version`（`AgentSeed.version` / `MediumAgentSeed.version`，缺省 1）：`agents` 唯一索引是 `(tenant_id, key, version)`，生成器插入用 `onConflictDoNothing`——只改文本不升版本不会生效，旧版本也会留在库里。
- 介质定义本身用 `onConflictDoUpdate`（name/description/teaching_focus/container/html_contract/classroom），但**不含** `generator_agent_key` / `default_style_key`：后台换过绑不会被 seed 冲掉。
- 换绑只影响之后新生成的成品，不改已生成记录的 `generator_agent_key`。
- `lesson_brief` 已从 `db-seed.ts` 内联迁进 `medium-seeds.ts`，别在两处各写一份。
- 风格的 `palette` 四个真实色值不参与生成，链路只注入 `design_spec` 文本（已知落差）。
- 旧版系统确定性合成路径 `compose.ts` + `gate.ts` 当前不存在，别去找。
