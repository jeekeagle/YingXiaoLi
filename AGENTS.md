<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## 改完功能后的验证约定（verify-yxl）

每次改完功能，先读 `.workbuddy/skills/verify-yxl/SKILL.md` 与 `references/features/` 下对应功能区的小文件，按里面的「怎么验证」走完真实用户路径并检查副作用（数据库写入、状态变化、刷新/重开回读），同步更新功能地图，再向用户汇报。

- 入口：`.workbuddy/skills/verify-yxl/SKILL.md`
- 功能地图：`.workbuddy/skills/verify-yxl/references/features/README.md`
- 每个功能区一份 30–40 行小文件，固定四节：`Sub-features` / `How to get to it (user POV)` / `怎么验证` / `Gotchas`
- 证据标准（Proof bar）：不只截屏，要查真实副作用；走不通的路径要点名原因并说明改走了哪条最接近的真实路径
