// ---------------------------------------------------------------------------
// 已废弃：单一管理口令
//
// 这套机制原先用 YXL_ADMIN_TOKEN 保护管理端写操作。引入账号体系后它被取代：
//   1. 它回答不了「谁做的」——审计里只能写「有人带着口令」
//   2. 它无法按校隔离——一个口令能改所有学校
//   3. 它是一条比账号更弱的旁路——留着就等于留了一个降级攻击面
//
// 现在保留两个空实现，只为了让既有页面不必一次性改掉 tokenRequired 属性。
// 它们不再影响任何行为：口令永远视为未配置，校验永远通过。
// 真正的闸门在 core/auth/guard.ts（denyUnless）与各工作台的 requireRole。
// ---------------------------------------------------------------------------

/** 恒为 false：不再有「管理口令」这回事 */
export function adminTokenConfigured(): boolean {
  return false
}

/** 恒为 null（通过）：真正的权限判定在 denyUnless */
export function verifyAdminToken(_input: FormDataEntryValue | null): string | null {
  return null
}
