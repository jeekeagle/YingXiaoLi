# 学生入场（班级码 / 扫码）

`/join` 与 `/checkin/[code]` —— 学生不需要账号，凭班级码 + 学号 + 姓名进入；教师发码后学生也可扫码直达。

## Sub-features

- 班级码入场：输入班级码、学号、姓名
- 名册校验：已在名册直接进；不在名册进待批准
- 扫码入场：教师上课台发码生成二维码，学生扫到 `/checkin/[code]`
- 课后认领：临时扫码身份转正，实验记录迁移、名册更新

## How to get to it (user POV)

学生打开 `/join`，填班级码 `MKT2026` 与学号 `demo01`（或 `demo02`、`demo03`）和姓名。扫码路径：教师在「上课台」点发码，学生用手机扫二维码进入 `/checkin/[code]`。

## 怎么验证

- 跑 `npx tsx scripts/shoot-checkin.ts`：教师发码 → 全新浏览器（无 cookie）扫码 → 直接进课堂。
- 跑 `npx tsx scripts/shoot-claim.ts`：课后认领，确认临时身份转正、实验迁移、名册更新。
- 查库：`enrollments` 出现对应学生行，`sessions` 的 student 绑定正确；刷新后仍能读回记录。
- 二维码内容必须是局域网绝对地址（`scripts/check-qr-origin.ts` 守），不能是 localhost。

## Gotchas

- 学生不是账号，学号即身份——不要给它做登录或权限假象。
- 学号不在名册会被挡在待批准，验证请用名册内的 `demo01/02/03`，或先加名册。
- 扫码进的是「可扫码的课次」；理论对话与方案评审没有码，页面必须写明原因和入口，不能沉默。
