# 介质库与成品查看

`/media` 与 `/media/[id]` —— 已经生成的教学介质，按介质定义分组；点进去按形态渲染（HTML / 判分练习 / 概念图 / 讲稿 / 听书）。

## Sub-features

- 介质列表：按 `medium_defs` 分组，标 HTML 或 JSON
- HTML 成品：iframe 内渲染，带「训练什么」标签
- JSON 成品视图：判分练习、概念图、讲稿、听书章节
- 配音：合成按钮 → 落盘 `data/audio/` → 分段播放器

## How to get to it (user POV)

「备课」工作线侧栏点「介质库」；或从 `/demo` 的「已生成的介质」点进去；或从备课台材料册点成品链接。

## 怎么验证

- 打开 `/media`，确认有成品条目；点进任意一份 `/media/[id]`，页面 200 且内容非空。
- HTML：iframe 里能看到完整页面，首尾没有 Markdown 围栏或说明文字；无外链、无嵌套 iframe。
- 音频：点「合成」后查 `medium_instances.content.audio.segments` 有分段，`data/audio/` 有文件，播放器出现。
- 跑 `npm run prep:verify` 核验内置 24 份备课成品：存在性、HTML 门禁、是否引用了本次课的理论。

## Gotchas

- HTML 门禁曾放过被说明文字包裹的页面（`validateHtmlMedium` 只做全文包含检查），学生看到 Markdown。现在有 `preamble` / `epilogue` 硬门禁。
- `messages.media_ids` 列从未被写入；介质与会话的关联靠 `sessions.media_map`，别去查错列。
- iframe 只给 `sandbox="allow-scripts"`，外链会被拦；不要以为页面坏了。
