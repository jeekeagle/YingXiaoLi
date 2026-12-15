# 登录

`/login` —— 邮箱口令登录与一键演示登录；成功写 cookie 并按角色跳落地页。

## Sub-features

- 邮箱口令登录（普通 POST 表单，不走 Next-Action 协议）
- 一键演示登录（`/api/auth/demo`，直接进 demo 教师账号）
- 错误口令提示，不跳转
- 按角色落地：`ROLE_HOME`（运营方 `/ops`、校管 `/admin`、教师 `/class` 等）
- 登录接口统一在 `src/core/auth/login.ts`，表单与接口两条入口共用

## How to get to it (user POV)

直接打开 `/login`；或在未登录时访问受限页面被重定向过来。演示登录按钮就在登录页表单下方。

## 怎么验证

- 跑 `npx tsx scripts/e2e-roles.ts` 与 `npx tsx scripts/e2e-demo.ts`，确认五种角色都能登录并落到正确落地页。
- 直接打接口看跳转头：`curl -i -X POST localhost:3001/api/auth/login -d 'email=demo@ouc.edu.cn&password=Ouc@2026demo'`，必须是 `303`，且 `Location` 是相对路径（不是 `localhost` 或内网地址）。
- 错误口令：页面停在 `/login` 并显示错误文案；查不到 cookie 写入。
- 副作用：`user_sessions` 有记录、浏览器拿到会话 cookie，刷新后仍登录。

## Gotchas

- 线上登录曾「服务端日志正常、浏览器白屏」：303 的 `Location` 指向内网 localhost。一律用相对路径 Location。
- 表单与接口两条入口共用 `core/auth/login.ts`；只改一边会出现「一边限流一边不限流」。
- `e2e-demo.ts` 依赖登录页的「一键演示登录」按钮，改文案会打断演示链路。
