# 上课台（/class）

`/class` —— 课堂中与课后的总控台：发码、看谁卡住、进会话。

## Sub-features

- 按班级列课次
- 发码 / 关码，生成二维码（`/checkin/[code]`）
- 可扫码课次：直接发码
- 不可扫码课次（理论对话、方案评审）：显示说明区与入口，不沉默
- 进入课堂会话、跳到开课向导

## How to get to it (user POV)

顶部切到「上课」，落地 `/class`；侧栏有「上课台」「开课向导」「课堂会话」「班级数据」。

## 怎么验证

- 跑 `npx tsx scripts/shoot-workspaces.ts` 看三线切换与侧栏。
- 跑 `npx tsx scripts/shoot-checkin.ts`：发码 → 全新浏览器扫码 → 进课堂。
- 跑 `npx tsx scripts/check-qr-origin.ts`：二维码内容必须是局域网绝对地址，不能是 localhost。
- 断言 12 次课里不可扫码的第 4、7 次有说明区和入口，而不是从列表消失。

## Gotchas

- 上课台曾漏掉 2 次课且页面沉默，教师以为排课丢了；不可扫码必须写明「为什么没码、从哪进、材料同样已备好」。
- 二维码编 localhost 手机扫不开；必须取局域网地址。
- `next start` 跑的是构建产物，改代码不重新 build + 重启看不到变化。
