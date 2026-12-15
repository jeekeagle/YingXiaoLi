# 智能体与提示词版本

`/admin/agents` 与 `/admin/agents/[key]` —— 智能体的三段提示词、版本派生、回滚到旧版本。

## Sub-features

- 智能体清单（按 kind 分组：crowd / teaching / role / platform / generator）
- 三段提示词查看与编辑
- 版本派生（v1 → v2）
- 回滚到旧版本
- 会话级版本锁定（已开局的局不受中途改版影响）

## How to get to it (user POV)

配置线侧栏点「智能体」进入 `/admin/agents`，点某个智能体进入详情。

## 怎么验证

- 跑 `npm run smoke:agents`：开一局钉住版本 → 派生新版本 → 该会话仍用旧版 → 空表回写补钉。
- 查库：`agents` 与 `agent_versions` 行；会话的 `sessions.agent_versions` 里钉的是旧版本号。
- 在管理端改提示词保存，刷新后新版本在；进行中的会话页底部调用记录仍显示旧版本。

## Gotchas

- 一旦开局，人格不漂移：版本钉在 `sessions.agent_versions`，中途改提示词不会串进进行中的局。
- 派生新版本不要覆盖旧版本；回滚是切 active 指向。
- 智能体不是角色：教学者职能由 `kind='teaching'` 的智能体承担，`roles` 表里没有 pedagogy 角色。
