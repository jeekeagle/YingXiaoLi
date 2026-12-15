import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildRepairMessage, generateHtmlMedium, renderContract, validateHtmlMedium } from '../src/core/medium/html'
import type { ResolvedAgent } from '../src/core/types'

const filler = 'x'.repeat(1400)

const goodHtml = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>定价</title><style>body{font-family:system-ui;background:#f8fafc}</style></head><body><h1>涨价前先看谁在付钱</h1><p>${filler}</p><script>let i=0;document.addEventListener('keydown',(e)=>{if(e.key==='ArrowRight')i++})</script></body></html>`

const agent: ResolvedAgent = {
  key: 'lesson_page', name: '教学页', kind: 'generator', version: 1, source: 'db',
  systemPrompt: '你是设计者', userPrompt: '{{source}}|{{style}}|{{params}}', forcePrompt: '只输出 HTML',
  contractVersion: 0, contractSchema: null, params: { temperature: 0.7 },
}

test('HTML 门禁：合规页面通过', () => {
  assert.deepEqual(validateHtmlMedium(goodHtml), [])
})

test('HTML 门禁：外链、iframe、表单、网络请求一律拒绝', () => {
  const cases: [string, string][] = [
    [goodHtml.replace('<style>', '<link rel="stylesheet" href="https://cdn.example.com/a.css"><style>'), 'external'],
    [goodHtml.replace('<body>', '<body><iframe src="about:blank"></iframe>'), 'iframe'],
    [goodHtml.replace('<body>', '<body><form action="/x"></form>'), 'form'],
    [goodHtml.replace('<body>', '<body><script>fetch("/api")</script>'), 'fetch'],
    [goodHtml.replace('<body>', '<body><script>localStorage.setItem("a","1")</script>'), 'storage'],
  ]
  for (const [html, code] of cases) {
    const issues = validateHtmlMedium(html)
    assert.equal(issues.some((issue) => issue.code === code), true, `应检出 ${code}`)
  }
})

test('HTML 门禁：缺少结构与过短产物被拒', () => {
  const issues = validateHtmlMedium('<div>短</div>')
  const codes = issues.map((issue) => issue.code)
  assert.equal(codes.includes('doctype'), true)
  assert.equal(codes.includes('root'), true)
  assert.equal(codes.includes('too-short'), true)
})

test('产物不合规时带问题清单重试一次，第二次通过则保存', async () => {
  let calls = 0
  const result = await generateHtmlMedium(agent, { source: '价格歧视理论', style: 'Soft UI' }, async (messages) => {
    calls++
    if (calls === 1) {
      return { content: '<html><body>没样式也没 doctype</body></html>', endpointName: 't', endpointAttempts: 1, durationMs: 1 }
    }
    // 第二次必须收到上一次的问题清单
    assert.match(messages[messages.length - 1].content, /问题清单/)
    return { content: '```html\n' + goodHtml + '\n```', endpointName: 't', endpointAttempts: 1, durationMs: 9 }
  })
  assert.equal(calls, 2)
  assert.equal(result.retries, 1)
  assert.match(result.html, /^<!DOCTYPE html>/)
})

test('两次都不合规则不保存，并说明原因', async () => {
  await assert.rejects(
    () =>
      generateHtmlMedium(agent, { source: '案例', style: '研讨' }, async () => ({
        content: goodHtml.replace('<body>', '<body><iframe src="https://x.test"></iframe>'),
        endpointName: 't',
        endpointAttempts: 1,
        durationMs: 1,
      })),
    /未通过门禁/,
  )
})

// ── 容器契约注入 ──────────────────────────────────────────────────────────

test('容器契约拼成一段可读的要求清单', () => {
  const text = renderContract({
    intent: '单文件教学页，用于课堂投屏',
    requirements: ['完整 HTML 单文件', '键盘左右翻页', '右下角页码'],
  })
  assert.match(text, /本介质展示需求/)
  assert.match(text, /定位：单文件教学页，用于课堂投屏/)
  assert.match(text, /1\. 完整 HTML 单文件/)
  assert.match(text, /3\. 右下角页码/)
})

test('给了容器契约就追加到用户消息末尾，不给则原样发送', async () => {
  const withoutContract: string[] = []
  await generateHtmlMedium(agent, { source: '价格歧视理论', style: 'Soft UI' }, async (messages) => {
    withoutContract.push(messages[messages.length - 1].content)
    return { content: goodHtml, endpointName: 't', endpointAttempts: 1, durationMs: 1 }
  }).catch(() => undefined)
  assert.equal(/本介质展示需求/.test(withoutContract[0] ?? ''), false)

  const withContract: string[] = []
  await generateHtmlMedium(
    agent,
    { source: '价格歧视理论', style: 'Soft UI', contract: { intent: '信息图速查卡', requirements: ['12 列网格对齐'] } },
    async (messages) => {
      withContract.push(messages[messages.length - 1].content)
      return { content: goodHtml, endpointName: 't', endpointAttempts: 1, durationMs: 1 }
    },
  ).catch(() => undefined)
  assert.equal(/本介质展示需求/.test(withContract[0] ?? ''), true)
  assert.equal(/12 列网格对齐/.test(withContract[0] ?? ''), true)
})

test('契约里的需求条目不落进系统提示词，只进用户消息', async () => {
  const seen: { role: string; content: string }[] = []
  await generateHtmlMedium(
    agent,
    { source: '案例', style: '研讨', contract: { intent: '案例复盘长页', requirements: ['按时间顺序分节'] } },
    async (messages) => {
      seen.push(...messages.map((message) => ({ role: message.role, content: message.content })))
      return { content: goodHtml, endpointName: 't', endpointAttempts: 1, durationMs: 1 }
    },
  ).catch(() => undefined)
  const systemText = seen.filter((message) => message.role === 'system').map((message) => message.content).join('\n')
  assert.equal(/按时间顺序分节/.test(systemText), false)
})

// ── 前后缀包裹：门禁必须拦住，抽取必须救回来 ──────────────────────────────
//
// 这组测试来自一次实测事故：模型在教学页前面写了「这是可直接投屏的教学 HTML
// 文档…」、后面补了一段「优化建议」，旧的「全文包含」门禁全绿放行，
// 落库后学生打开看到的是一堆 Markdown 而不是页面。这类失败不报错，
// 只是把课教坏，所以必须被拦住。

test('HTML 门禁：页面被说明文字包住时判失败（前后缀都查）', () => {
  const preamble = `这是可直接投屏的教学 HTML 文档。\n${goodHtml}`
  assert.equal(validateHtmlMedium(preamble).some((issue) => issue.code === 'preamble'), true)

  const epilogue = `${goodHtml}\n\n**优化建议：** 可以替换各页标题。`
  assert.equal(validateHtmlMedium(epilogue).some((issue) => issue.code === 'epilogue'), true)

  // 末尾只有空白是允许的：不少模型会在 </html> 后多打一个换行
  assert.deepEqual(validateHtmlMedium(`${goodHtml}\n  `), [])
})

test('HTML 门禁：整段包在代码围栏里判失败', () => {
  const fenced = `\`\`\`html\n${goodHtml}\n\`\`\``
  assert.equal(validateHtmlMedium(fenced).some((issue) => issue.code === 'preamble'), true)
})

test('生成管线：带前后说明或围栏的输出被抽取成纯 HTML 后可用', async () => {
  const variants = [
    `这是可直接投屏的教学 HTML 文档。\n\`\`\`html\n${goodHtml}\n\`\`\``,
    `说明文字\n${goodHtml}\n\n**优化建议：** 可替换标题。`,
    `\`\`\`html\n${goodHtml}`,
  ]
  for (const raw of variants) {
    const result = await generateHtmlMedium(agent, { source: 'x', style: 's' }, async () => ({
      content: raw, endpointName: 't', endpointAttempts: 1, durationMs: 1,
    }))
    assert.equal(result.html.startsWith('<!DOCTYPE html>'), true, '应从 doctype 开始')
    assert.equal(/<\/html>$/.test(result.html), true, '应以 </html> 结束')
    assert.deepEqual(validateHtmlMedium(result.html), [])
    assert.equal(result.retries, 0, '抽取能救回来的不该重试')
  }
})

test('修复消息：包裹与截断给的是不同的修正要求', () => {
  // 截断 → 要求砍篇幅；包裹 → 要求原样重发、别写前后缀。
  // 混在一起会让模型去砍一份本来就完整的页面。
  const truncated = buildRepairMessage([{ code: 'root', message: '缺少完整的 <html> 根元素' }])
  assert.equal(/压到上一次的一半以内/.test(truncated), true)

  const wrapped = buildRepairMessage([{ code: 'preamble', message: '产物开头不是 <!DOCTYPE html>' }])
  assert.equal(/原样重发/.test(wrapped), true)
  assert.equal(/压到上一次的一半以内/.test(wrapped), false)
})
