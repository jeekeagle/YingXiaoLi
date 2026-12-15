# 我的班级与名册

`/teach/classes`、`/teach/classes/[id]`、`/teach/classes/[id]/prep` —— 教师自己带的班：建班、导名册、批准入班、班级备课。

## Sub-features

- 我的班级列表
- 新建班级
- 班级详情：名册、待批准学生
- 导入名册 / 批准入班
- 班级备课入口

## How to get to it (user POV)

配置线侧栏点「我的班级」进入 `/teach/classes`，点班级进入详情。

## 怎么验证

- 跑 `npx tsx scripts/shoot-classes.ts`（BASE 写死 `http://localhost:3100`）。
- 建一个班 → 查库 `classes` 新增一行；导名册 → `enrollments` 出现学生；批准 → 状态变化。
- 用名册里的学号去 `/join` 能进；不在名册的进待批准。

## Gotchas

- 教师可以建自己的班，但进不了 `/admin/*`（那层布局只放行校管与课程负责人）。
- 名册学号必须与 `/join` 输入一致；学号即身份，没有账号体系。
- 助教只读，不能建班或改角色。
