# 理论对话课（theory_seminar）

`/seminar` 与 `/seminar/[id]` —— 把模糊的困惑逼成可以被理论回答的问题，导师按阶段追问。

## Sub-features

- 对话课入口页：模式卡片与开局
- 阶段推进：按编排逐幕前进，计数推进
- 导师追问（模型）：每次学生发言后追问
- 自定义对话模式：`/seminar?mode=<key>`

## How to get to it (user POV)

打开 `/seminar`，选理论对话课开局进入 `/seminar/[id]`；或从 `/modes` 点「理论对话课」入口。

## 怎么验证

- 跑 `npm run smoke:modes`：`createSeminar` 能开局、`loadSeminar` 能读回。
- 真开一局，发一条学生消息，等导师追问出现；查库 `messages` 新增学生与智能体两条记录。
- 刷新页面，对话历史回读一致；阶段推进后计数变化。
- 无模型时导师不开口，界面要明确标注，不能假装在思考。

## Gotchas

- `/seminar?mode=<key>` 是教师新建的无世界模式入口；别把它当固定模式。
- 导师追问依赖模型，端点 429 会表现为「导师不说话」；先跑 `curl /api/health` 看模型状态。
- 理论对话课没有扫码入口（`scannableKeys` 过滤），上课台要写明原因和入口，不能沉默。
