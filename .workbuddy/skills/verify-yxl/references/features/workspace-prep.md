# 备课台（/prep）

`/prep` 与 `/prep/[topicId]` —— 每堂课前：按课程 → 课次列出进度，把这一次课要用的材料备好。

## Sub-features

- 课程 → 课次列表与材料册进度（已备 / 未备）
- 进入单次课备课页 `/prep/[topicId]`
- 每个课次的教学设计入口（`/prep/[topicId]/design`，已写过的文案是「教学设计」，没写过是「写教学设计」）
- 空态：你还没有课程 / 课程还没排课次
- 材料槽位：介质定义 + 风格，生成后落 `medium_instances`

## How to get to it (user POV)

顶部切到「备课」，落地 `/prep`；侧栏有「备课台」「课程与课次」「介质工坊」「介质库」。

## 怎么验证

- 跑 `npx tsx scripts/shoot-prep.ts`（基址读 `YXL_SHOOT_BASE`，默认 3200）。
- 跑 `npm run prep:verify`（只读）：确认 24 份备课成品存在、HTML 过门禁、内容引用了本次课绑定的理论。
- 查库 `lesson_preps` 状态与 `medium_instances` 行；刷新页面进度与库一致。
- 空态：新租户没有课程时显示「你还没有课程」，不是报错。

## Gotchas

- 备课脚本报「已备 24 份、失败 0」只说明状态字段是 generated，不说明材料能用；必须再跑 `prep:verify`。
- 同一模式的两次课不能备出同一份材料；`topics` 的五列内容必须真的被生成链路读到。
- 材料册重灌要按（课次 + 阶段 + 介质）唯一键覆盖，按 id 覆盖会产生重复槽位。
- 生成是串行的（单份 9000–16000 token），并发只会让每条更容易被砍断。
