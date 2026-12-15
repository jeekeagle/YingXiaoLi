// ---------------------------------------------------------------------------
// HTML 介质生成管线
//
// 为什么单独一条管线：JSON 介质可以用契约校验字段，HTML 介质没有字段可校验，
// 只能校验"这个产物能不能安全地放进 iframe 里给学生看"。
// 所以这里的校验是硬门禁，不是建议：
//   必须是完整单文件（有 doctype / html 根）
//   必须自带样式（有 <style），不依赖外链
//   禁止外链资源、iframe、fetch、storage、表单提交
// 任一条不过就带原因重试一次，再不过就不保存——宁可这节课没有介质，
// 也不把一个会请求外网的页面塞给学生。
// ---------------------------------------------------------------------------

import type { CallMeta, ChatMessage, InvokeResult, ResolvedAgent } from '../types'
import { composeAgentMessages } from '../runtime/agent-runner'

export interface HtmlMediumInput {
  source: unknown
  style: string
  params?: Record<string, unknown>
  /** 介质定义里的容器契约 { intent, requirements }；给了就追加到用户提示词后面 */
  contract?: { intent: string; requirements: string[] } | null
}

/**
 * 把容器契约拼成给模型看的一段话。
 *
 * 为什么契约单独追加而不是写进智能体提示词：契约属于「介质定义」，
 * 智能体属于「生成器」，两者在管理端是分开配置的两件资产。
 * 同一条理论换介质，契约跟着换；换生成器，契约不动。
 */
export function renderContract(contract: { intent: string; requirements: string[] }): string {
  return [
    '【本介质展示需求】',
    `定位：${contract.intent}`,
    '版式与结构要求：',
    ...contract.requirements.map((item, index) => `${index + 1}. ${item}`),
  ].join('\n')
}

export interface HtmlMediumResult {
  html: string
  calls: CallMeta[]
  /** 命中的重试次数：0 = 一次过 */
  retries: number
}

export interface HtmlIssue {
  code: string
  message: string
}

const MAX_BYTES = 400_000
const MIN_BYTES = 1200

const FORBIDDEN: { pattern: RegExp; code: string; message: string }[] = [
  { pattern: /<iframe[\s>]/i, code: 'iframe', message: '不允许使用 iframe 嵌套外部页面' },
  { pattern: /<(object|embed)[\s>]/i, code: 'embed', message: '不允许使用 object/embed 插件' },
  { pattern: /<form[\s>]/i, code: 'form', message: '不允许使用表单提交' },
  { pattern: /\bfetch\s*\(/i, code: 'fetch', message: '不允许发起网络请求（fetch）' },
  { pattern: /XMLHttpRequest/i, code: 'xhr', message: '不允许发起网络请求（XMLHttpRequest）' },
  { pattern: /localStorage|sessionStorage|indexedDB/i, code: 'storage', message: '不允许使用浏览器存储' },
  { pattern: /\b(import|require)\s*\(/i, code: 'module', message: '不允许加载外部模块' },
]

/** 外链资源：src/href 指向 http(s):// 或 // 一律拒绝；data: 与 #锚点放行 */
function findExternalRefs(html: string): string[] {
  const found: string[] = []
  const attr = /(?:src|href)\s*=\s*["']([^"']+)["']/gi
  let match: RegExpExecArray | null
  while ((match = attr.exec(html))) {
    const value = match[1].trim()
    if (/^(https?:)?\/\//i.test(value) || /^javascript:/i.test(value)) found.push(value)
  }
  return found
}

export function validateHtmlMedium(html: string): HtmlIssue[] {
  const issues: HtmlIssue[] = []
  const trimmed = html.trim()
  const bytes = Buffer.byteLength(trimmed, 'utf8')

  if (bytes < MIN_BYTES) issues.push({ code: 'too-short', message: `产物过短（${bytes} 字节），不像完整页面` })
  if (bytes > MAX_BYTES) issues.push({ code: 'too-long', message: `产物过大（${bytes} 字节），超出单文件上限` })
  if (!/<!doctype html>/i.test(trimmed)) issues.push({ code: 'doctype', message: '缺少 <!DOCTYPE html>' })
  if (!/<html[\s>]/i.test(trimmed) || !/<\/html>/i.test(trimmed)) issues.push({ code: 'root', message: '缺少完整的 <html> 根元素' })
  if (!/<style[\s>]/i.test(trimmed)) issues.push({ code: 'style', message: '缺少内联 <style>，页面会没有样式' })
  if (!/<body[\s>]/i.test(trimmed)) issues.push({ code: 'body', message: '缺少 <body>' })

  // 开头必须就是文档声明。
  //
  // 旧门禁只做「全文包含」检查，于是模型在 HTML 前面加一段「这是可直接投屏的
  // 教学 HTML 文档…」也能通过——而学生看到的是那段说明文字，页面根本没渲染出来。
  // 实测有一份教学页就是这样落库的：门禁全绿，打开是一堆 Markdown。
  // 这类失败不报错、只是把课教坏，所以必须在这里拦住。
  if (!/^<!doctype html>/i.test(trimmed)) {
    issues.push({ code: 'preamble', message: '产物开头不是 <!DOCTYPE html>：模型在页面前面加了说明文字或代码围栏' })
  }
  // 结尾必须闭合：允许尾随空白，不允许 </html> 之后还有内容。
  // 「后面跟一段优化建议」是模型最常见的坏习惯，页面上会多出半截讲解。
  if (!/<\/html>\s*$/i.test(trimmed)) {
    issues.push({ code: 'epilogue', message: '产物在 </html> 之后还有内容：模型在页面后面加了讲解或优化建议' })
  }

  for (const rule of FORBIDDEN) {
    if (rule.pattern.test(trimmed)) issues.push({ code: rule.code, message: rule.message })
  }
  const external = findExternalRefs(trimmed)
  if (external.length) {
    issues.push({ code: 'external', message: `引用了外部资源：${external.slice(0, 3).join('、')}` })
  }
  return issues
}

/**
 * 把模型输出收敛成「只有 HTML」的那一段。
 *
 * 模型有三种常见坏习惯，都能让一份正确的页面无法直接渲染：
 *   · 整段包在 ```html 代码围栏里
 *   · 前面加一句「这是可直接投屏的教学 HTML 文档…」
 *   · 后面补一段「优化建议」
 *
 * 抽取是补救，不是纵容：抽完之后仍然要过 validateHtmlMedium，
 * 而门禁现在会检查首尾——抽不干净（说明文字里也有 html 字样）就照旧判失败。
 *
 * 顺序上先找围栏：模型一旦用了围栏，围栏外的内容就都是说明文字，
 * 不该再参与「从 doctype 到 </html>」的定位。
 */
function stripFences(raw: string): string {
  const trimmed = raw.trim()

  // 围栏：允许围栏前后有说明文字，取围栏里最长的那一段（模型偶尔会写两个围栏）
  const fenced = [...trimmed.matchAll(/```(?:html)?\s*([\s\S]*?)\s*```/gi)].map((match) => match[1].trim())
  const candidates = fenced.length ? fenced : [trimmed]

  let best = ''
  for (const candidate of candidates) {
    const start = candidate.search(/<!doctype html>/i)
    if (start === -1) continue
    const closeAt = candidate.toLowerCase().lastIndexOf('</html>')
    if (closeAt === -1 || closeAt < start) continue
    const extracted = candidate.slice(start, closeAt + '</html>'.length).trim()
    if (extracted.length > best.length) best = extracted
  }
  return best || trimmed
}

/**
 * 修复消息：告诉模型上一次哪里不合格。
 *
 * 「缺 </html>」几乎总是截断而不是格式错——模型写得太长，撞上 maxTokens。
 * 这时只说「补上 </html>」没用：它会再写一遍同样长的页面，再被砍一次。
 * 所以一旦判定为截断，就明确要求砍篇幅：宁可少几个模块，也要完整闭合。
 */
export function buildRepairMessage(issues: HtmlIssue[]): string {
  // 截断的判据是「缺结构」：root / doctype / body。
  // preamble / epilogue 不是截断——页面是完整的，只是被说明文字包住了。
  // 把这两类混在一起，会让模型去砍篇幅，而它真正要做的只是别写前后缀。
  const truncated = issues.some((issue) => issue.code === 'root' || issue.code === 'doctype' || issue.code === 'body')
  const wrapped = issues.some((issue) => issue.code === 'preamble' || issue.code === 'epilogue')
  return [
    '上一次输出无法通过平台门禁，必须修正后重新输出完整页面。',
    '问题清单：',
    ...issues.map((issue) => `- ${issue.message}`),
    truncated
      ? '注意：这一次的输出被截断了，不是格式写错。请把篇幅压到上一次的一半以内——删掉次要模块与条目，保留核心结构与关键数字，</body></html> 必须出现在结尾。'
      : wrapped
        ? '注意：页面本身是完整的，问题只在于你多写了前后说明。请原样重发这份 HTML，第一个字符必须是 <!DOCTYPE html>，最后一个字符必须是 </html>，不要任何开场白、代码围栏、结尾讲解或优化建议。'
        : '要求：仍只输出完整 HTML 单文件，不要解释，不要代码围栏，不要引用任何外部地址。',
  ].join('\n')
}

export async function generateHtmlMedium(
  agent: ResolvedAgent,
  input: HtmlMediumInput,
  invoke: (messages: ChatMessage[], params: { temperature?: number; maxTokens?: number }) => Promise<InvokeResult>,
): Promise<HtmlMediumResult> {
  const messages = composeAgentMessages(agent, {
    source: typeof input.source === 'string' ? input.source : JSON.stringify(input.source, null, 2),
    style: input.style,
    params: input.params ? JSON.stringify(input.params) : '{}',
  })
  // 契约追加在用户消息末尾：它是本次介质的版式要求，优先级高于生成器的通用倾向
  if (input.contract) {
    const last = messages[messages.length - 1]
    if (last && last.role === 'user') last.content = `${last.content}\n\n${renderContract(input.contract)}`
  }

  const calls: CallMeta[] = []
  let conversation = messages
  let lastIssues: HtmlIssue[] = []
  let repairBudget = agent.params.maxTokens ?? 4096

  for (let attempt = 0; attempt < 2; attempt++) {
    // 修复轮的额度按「上一次实际用掉的量」重新给，而不是沿用 agent 的上限。
    // 沿用上限时，修复轮会重写同样长的页面，再撞一次同样的墙——
    // 实测案例二第三幕的速查卡就是这样两次都被砍在 </html> 之前。
    const result = await invoke(conversation, {
      temperature: agent.params.temperature,
      maxTokens: attempt === 0 ? agent.params.maxTokens ?? 4096 : repairBudget,
    })
    calls.push({ endpointName: result.endpointName, endpointAttempts: result.endpointAttempts, durationMs: result.durationMs })
    const html = stripFences(result.content)
    const issues = validateHtmlMedium(html)
    if (issues.length === 0) {
      return { html, calls, retries: attempt }
    }
    lastIssues = issues
    repairBudget = Math.max(4096, Math.min(agent.params.maxTokens ?? 4096, Math.round(result.content.length * 1.5)))
    conversation = [
      ...conversation,
      { role: 'assistant', content: result.content },
      { role: 'user', content: buildRepairMessage(issues) },
    ]
  }

  throw new Error(
    `HTML 介质未通过门禁，本次不保存：${lastIssues.map((issue) => issue.message).join('；')}`,
  )
}
