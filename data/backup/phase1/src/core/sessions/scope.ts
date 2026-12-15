// ---------------------------------------------------------------------------
// 会话归属
//
// 会话必须知道自己属于哪所学校、哪个班、名册上哪一行：
// 成绩按班出、资产按校隔离、用量按校统计都依赖它。
//
// 为什么由调用方（Server Action）传入而不是服务内部读 cookie：
// core 层的服务也被脚本与单测直接调用，那些环境里没有 cookie。
// 让归属成为显式入参，比在服务里偷偷读请求上下文更可靠。
// ---------------------------------------------------------------------------

export interface SessionScope {
  tenantId?: string | null
  classId?: string | null
  enrollmentId?: string | null
}

/** 只挑出有值的字段，供 spread 进 insert（避免显式 undefined 覆盖默认值） */
export function scopeColumns(scope: SessionScope | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  if (scope?.tenantId) result.tenant_id = scope.tenantId
  if (scope?.classId) result.class_id = scope.classId
  if (scope?.enrollmentId) result.enrollment_id = scope.enrollmentId
  return result
}
