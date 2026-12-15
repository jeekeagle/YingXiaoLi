# 平台设置

`/admin/settings` —— 平台名称、定位、语音开关、字数上限、每日开局上限。

## Sub-features

- 设置表单：平台名称、定位、语音开关、字数上限、每日开局上限
- 只接受定义表里的键，数字越界自动夹取
- 缺行即默认值
- 保存需要 `settings.manage` 权限

## How to get to it (user POV)

配置线侧栏点「平台设置」进入 `/admin/settings`。

## 怎么验证

- 跑 `npm run smoke:platform`：设置写入 → 读回 → 未知键被忽略 → 越界夹取 → 每日上限拦截 → 资产导出 → 跨校隔离。
- 手改一个值保存，查库 `system_configs`，刷新后读回一致。
- 把数字填到越界值（如负数），保存后应被夹到合法范围而不是原样写入。

## Gotchas

- 只接受定义表里的键；「设置了但没人读」的键不存在，别新加不读的配置。
- 保存权限是 `settings.manage`；模型能力那页是 `settings.manage_platform`，两回事。
- `smoke:platform` 跑完会恢复原状；收尾必须 `closeDb()`，硬退出会坏 WAL。
