# 认证、角色与权限

跨页面 —— 谁是谁、能去哪、看不到谁的数据。

## Sub-features

- 登录 / 一键演示登录（`/api/auth/login`、`/api/auth/demo`）
- 角色：platform_admin / tenant_admin / course_lead / teacher / assistant
- 权限矩阵 `can(role, permission)` 与 `ROLE_HOME` 落地页
- 导航按角色与权限裁剪（`workspacesFor`）
- 跨校隔离（`tenant_id` 贯穿资产与会话）
- 无权限页 `/no-access`

## How to get to it (user POV)

未登录访问受限页会被重定向到 `/login`；登录后按角色落到 `/ops`、`/admin`、`/class`、`/teach` 等；越权时进 `/no-access` 或 403。

## 怎么验证

- 跑 `npx tsx scripts/e2e-roles.ts`：五种角色登录、落地页、菜单裁剪。
- 跑 `npm test`（`tenant.test.ts`、`settings.test.ts`）与 `npm run smoke:platform`（跨校隔离）。
- 用教师账号访问 `/admin/settings`，应被拦；用运营方账号访问学校课堂内容，应看不到。
- 登录接口看 `Location` 是相对路径。

## Gotchas

- 菜单只是权限的投影，菜单没有不代表后端没拦；后端守卫是另一道，两边都要验。
- 平台运营方不读任何学校的课堂内容与学生数据。
- 登录逻辑抽在 `core/auth/login.ts`，表单与接口两条入口共用；只改一边会不一致。
- 学号即身份，学生没有账号，别把 `/me`、`/join` 当受保护页面。
