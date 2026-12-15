// ---------------------------------------------------------------------------
// 契约校验器（Contract Validator）
//
// 强制提示词不是「写进提示词就完事」——必须有一个校验层兜住大模型的不确定性：
//
//   LLM 返回
//     → 提取 JSON（容忍 markdown 代码围栏、前后缀文字、中文引号）
//     → 按 contract_schema 校验
//        ├─ 通过 → 结构化数据
//        └─ 失败 → 带错误信息重试 1 次
//             ├─ 通过 → 结构化数据（标记 retried）
//             └─ 失败 → 降级（标记 degraded，永不崩前端）
//
// 降级次数计入 invocation_logs，作为平台质量指标，而非日志细节。
// ---------------------------------------------------------------------------
import type { JsonSchema } from '../types'

/** 校验失败的原因列表（给 LLM 的重试提示用，要具体） */
export interface ValidationIssue {
  path: string
  message: string
}

export interface ValidationResult {
  ok: boolean
  value?: unknown
  issues: ValidationIssue[]
}

/**
 * 从 LLM 输出中提取 JSON。
 * 容忍：```json 代码围栏、前后缀说明文字、对象/数组两种顶层形态。
 */
export function extractJson(raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const text = raw.trim()
  if (!text) return { ok: false, error: '输出为空' }

  // ① 直接尝试解析
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    /* 继续 */
  }

  // ② 剥离 markdown 代码围栏
  const fence = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/)
  const candidate = fence ? fence[1].trim() : text

  try {
    return { ok: true, value: JSON.parse(candidate) }
  } catch {
    /* 继续 */
  }

  // ③ 截取第一个完整对象/数组（处理「好的，结果如下：{...}」这类前后缀）
  const firstObj = candidate.indexOf('{')
  const firstArr = candidate.indexOf('[')
  const start = firstObj === -1 ? firstArr : firstArr === -1 ? firstObj : Math.min(firstObj, firstArr)
  if (start === -1) return { ok: false, error: '未找到 JSON 结构' }

  const open = candidate[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < candidate.length; i += 1) {
    const ch = candidate[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === open) depth += 1
    else if (ch === close) {
      depth -= 1
      if (depth === 0) {
        const slice = candidate.slice(start, i + 1)
        try {
          return { ok: true, value: JSON.parse(slice) }
        } catch (err) {
          return { ok: false, error: `JSON 解析失败：${(err as Error).message}` }
        }
      }
    }
  }

  return { ok: false, error: 'JSON 结构不完整（括号未闭合）' }
}

/** 按 schema 校验（只支持平台实际用到的关键字，错误信息要具体到字段） */
export function validateAgainstSchema(value: unknown, schema: JsonSchema, path = '$'): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  switch (schema.type) {
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        issues.push({ path, message: `应为对象，实际是 ${describe(value)}` })
        return issues
      }
      const obj = value as Record<string, unknown>
      for (const req of schema.required ?? []) {
        if (!(req in obj) || obj[req] === undefined || obj[req] === null) {
          issues.push({ path: `${path}.${req}`, message: `缺少必填字段「${req}」` })
        }
      }
      for (const [k, sub] of Object.entries(schema.properties ?? {})) {
        if (k in obj && obj[k] !== undefined && obj[k] !== null) {
          issues.push(...validateAgainstSchema(obj[k], sub, `${path}.${k}`))
        }
      }
      break
    }
    case 'array': {
      if (!Array.isArray(value)) {
        issues.push({ path, message: `应为数组，实际是 ${describe(value)}` })
        return issues
      }
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        issues.push({ path, message: `数组至少要有 ${schema.minItems} 项（实际 ${value.length}）` })
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        issues.push({ path, message: `数组最多 ${schema.maxItems} 项（实际 ${value.length}）` })
      }
      if (schema.items) {
        value.forEach((item, i) => {
          issues.push(...validateAgainstSchema(item, schema.items!, `${path}[${i}]`))
        })
      }
      break
    }
    case 'string': {
      if (typeof value !== 'string') {
        issues.push({ path, message: `应为字符串，实际是 ${describe(value)}` })
        return issues
      }
      if (schema.minLength !== undefined && value.trim().length < schema.minLength) {
        issues.push({ path, message: `字符串长度不足 ${schema.minLength}（实际 ${value.trim().length}）` })
      }
      if (schema.maxLength !== undefined && value.trim().length > schema.maxLength) {
        issues.push({ path, message: `字符串长度超过 ${schema.maxLength}（实际 ${value.trim().length}）` })
      }
      if (schema.enum && !schema.enum.includes(value)) {
        issues.push({ path, message: `取值必须是 ${schema.enum.join(' / ')} 之一，实际是「${value}」` })
      }
      break
    }
    case 'number': {
      if (typeof value !== 'number' || Number.isNaN(value)) {
        issues.push({ path, message: `应为数字，实际是 ${describe(value)}` })
        return issues
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        issues.push({ path, message: `数值不能小于 ${schema.minimum}（实际 ${value}）` })
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        issues.push({ path, message: `数值不能大于 ${schema.maximum}（实际 ${value}）` })
      }
      break
    }
    case 'boolean': {
      if (typeof value !== 'boolean') {
        issues.push({ path, message: `应为布尔值，实际是 ${describe(value)}` })
      }
      break
    }
  }

  return issues
}

function describe(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return `数组（${value.length} 项）`
  return typeof value
}

/** 把校验问题转成给 LLM 的重试提示（具体、可执行） */
export function buildRetryPrompt(issues: ValidationIssue[], schema: JsonSchema): string {
  const list = issues.map((i) => `- ${i.path}：${i.message}`).join('\n')
  return `你上一次的输出未通过格式校验，问题如下：
${list}

请严格按以下 JSON Schema 重新输出，**只输出 JSON 本身**，不要任何解释文字、不要 markdown 代码围栏：
${JSON.stringify(schema, null, 2)}`
}

/**
 * 契约执行：解析 + 校验 + 一次重试 + 降级。
 *
 * @param raw         LLM 首次输出
 * @param schema      契约 schema（null = 纯文本，不校验）
 * @param retry       重试函数（带错误提示重新调用模型）
 * @param fallback    降级兜底（规则生成 or 友好错误）
 */
export async function enforceContract<T = unknown>(opts: {
  raw: string
  schema: JsonSchema | null
  retry?: (prompt: string) => Promise<string>
  fallback?: () => T
}): Promise<{ data: T | null; result: 'ok' | 'retried' | 'degraded' | 'skipped'; raw: string; issues: ValidationIssue[] }> {
  // 无契约：纯文本产出，原样返回
  if (!opts.schema) {
    return { data: opts.raw as unknown as T, result: 'skipped', raw: opts.raw, issues: [] }
  }

  // 首次校验
  const first = tryParse(opts.raw, opts.schema)
  if (first.ok) {
    return { data: first.value as T, result: 'ok', raw: opts.raw, issues: [] }
  }

  // 重试一次
  if (opts.retry) {
    try {
      const retryRaw = await opts.retry(buildRetryPrompt(first.issues, opts.schema))
      const second = tryParse(retryRaw, opts.schema)
      if (second.ok) {
        return { data: second.value as T, result: 'retried', raw: retryRaw, issues: first.issues }
      }
      // 重试仍失败 → 降级
      return {
        data: opts.fallback ? opts.fallback() : null,
        result: 'degraded',
        raw: retryRaw,
        issues: second.issues,
      }
    } catch (err) {
      return {
        data: opts.fallback ? opts.fallback() : null,
        result: 'degraded',
        raw: opts.raw,
        issues: [...first.issues, { path: '$', message: `重试调用失败：${(err as Error).message}` }],
      }
    }
  }

  // 无重试能力 → 直接降级
  return {
    data: opts.fallback ? opts.fallback() : null,
    result: 'degraded',
    raw: opts.raw,
    issues: first.issues,
  }
}

function tryParse(raw: string, schema: JsonSchema): { ok: true; value: unknown } | { ok: false; issues: ValidationIssue[] } {
  const extracted = extractJson(raw)
  if (!extracted.ok) {
    return { ok: false, issues: [{ path: '$', message: extracted.error }] }
  }
  const issues = validateAgainstSchema(extracted.value, schema)
  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, value: extracted.value }
}
