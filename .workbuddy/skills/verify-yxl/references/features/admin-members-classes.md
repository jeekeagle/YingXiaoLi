# 成员、班级与名册

`/admin/members` 与 `/admin/classes` —— 全校视角的成员角色管理与班级名册。

## Sub-features

- 成员与角色：列表、改角色、邀请/移除
- 班级与名册：全校班级、导入名册、批准入班
- 跨校隔离：只能看到本校成员与班级

## How to get to it (user POV)

配置线侧栏点「成员与角色」「班级与名册」分别进入 `/admin/members`、`/admin/classes`。

## 怎么验证

- 改一个成员的角（如教师 → 助教），查库 `memberships` 更新；该成员重新登录后落地页与菜单随之变化。
- 在 `/join` 用不在名册的学号入场，`/admin/classes` 里出现待批准，批准后 `enrollments` 状态变化。
- 用另一所学校的账号登录，确认看不到这所学校的成员与班级。

## Gotchas

- 课程负责人不能改成员角色；成员管理是校管权限。
- 跨校隔离靠 `tenant_id` 贯穿，查库时别漏 `where tenant_id = ...`。
- `npm run smoke:platform` 会造一个假学校验证隔离，跑完自己删掉。
