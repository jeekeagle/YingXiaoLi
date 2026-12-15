# 课程与课次

`/courses` 与 `/courses/[id]` —— 课程 → 课次是备课线的骨架：课程页排课次，备课台按课次列进度。

## Sub-features

- 课程列表（两门内置课程）
- 课程详情与课次列表
- 课次内容：主题、理论、案例、目标能力
- 排课次 / 课次摘要
- 每个课次行上的「教学设计」入口（`/prep/[topicId]/design`）

## How to get to it (user POV)

备课线侧栏点「课程与课次」进入 `/courses`，点一门课程进入 `/courses/[id]`。

## 怎么验证

- 跑 `npx tsx scripts/shoot-course.ts`（基址读 `YXL_SHOOT_BASE`；用固定种子 id，不查库）。
- 查库 `courses` / `topics` 行数与页面一致；刷新后仍在。
- 课程详情里应看到 12 次课，且每次课都有绑定的理论。

## Gotchas

- 服务开着时 PGlite 被独占，验收脚本不能去查库；用固定种子 id 或接口取数。
- 班级 id 必须显式声明；由课程 id 推导会与历史值不同，重灌留孤儿班。
- 课次 id 用两位后缀（`…4401`）保持稳定，重灌原地覆盖。
- 课程内容独立在 `src/content/course-seeds.ts`，种子只负责写库。
