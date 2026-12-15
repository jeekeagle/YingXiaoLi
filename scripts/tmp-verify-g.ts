// 临时验证脚本：任务 G（教学设计语音/附件/自动备课 + 介质丰富 + 简报/教学页重构）
// 用法：YXL_BASE=http://127.0.0.1:3001 PHASE=design|kit|page|student|all npx tsx scripts/tmp-verify-g.ts
import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const BASE = process.env.YXL_BASE ?? 'http://127.0.0.1:3001'
const TOPIC = '44444444-4444-4444-8444-444444444411'
const OLD_BRIEF = '936983e1-db41-4710-9e57-720eb8611e66'
const PHASE = process.env.PHASE ?? 'all'
const outDir = path.join(process.cwd(), 'data', 'shots', 'g')
fs.mkdirSync(outDir, { recursive: true })
const tmpDir = path.join(process.cwd(), 'data', 'tmp')
const DOCX = path.join(tmpDir, '定价与边际成本-上课本.docx')
const PDF = path.join(tmpDir, 'handout-pricing.pdf')

function chromiumPath(): string {
  const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
  const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]
  return path.join(root, dir, 'chrome-win64', 'chrome.exe')
}

async function login(page: any) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await Promise.all([
    page.waitForURL((url: URL) => !url.pathname.startsWith('/login'), { timeout: 30000 }),
    page.getByRole('button', { name: '一键演示登录' }).click(),
  ])
}

async function shot(page: any, name: string, fullPage = true) {
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage })
  console.log(`  · 截图 ${name}.png`)
}

// ── A 教学设计：语音提示 + 上传附件 + 智能体自动备课 + 保存回读 + 移除附件 ──
async function phaseDesign(page: any) {
  console.log('\n== A 教学设计页 ==')
  const url = `${BASE}/prep/${TOPIC}/design`
  await page.goto(url, { waitUntil: 'networkidle' })
  const h1 = await page.locator('h1').first().innerText()
  console.log(`  页面标题：${h1.replace(/\s+/g, ' ')}`)

  // A1 语音按钮存在、可点、给出可读反馈
  const voiceBtn = page.locator('button[aria-label="语音输入想法"]')
  assert.equal(await voiceBtn.count(), 1, '没有找到语音输入按钮')
  await voiceBtn.click()
  await page.waitForTimeout(3000)
  const statusTexts: string[] = await page.locator('[role="status"]').allInnerTexts()
  console.log('  语音点击后的提示：', statusTexts.map((t: string) => t.replace(/\s+/g, ' ').trim()).filter(Boolean))
  const stopBtn = page.locator('button', { hasText: /停止|说完了/ })
  if (await stopBtn.count()) {
    await stopBtn.first().click().catch(() => {})
    await page.waitForTimeout(400)
  }
  await shot(page, 'A1-design-initial', false)

  // A2 上传 docx 与 pdf
  const fileInput = page.locator('input[type="file"]')
  const uploadForm = page.locator('form:has(input[type="file"])')
  const uploadBtn = uploadForm.locator('button[type="submit"]')
  for (const file of [DOCX, PDF]) {
    const name = path.basename(file)
    await fileInput.setInputFiles(file)
    await uploadBtn.click()
    const msgLoc = page.locator('[role="status"]', { hasText: name }).first()
    await msgLoc.waitFor({ timeout: 60000 })
    const msg = (await msgLoc.innerText()).trim()
    console.log(`  上传 ${name} → ${msg}`)
    assert.match(msg, /已添加/, `上传 ${name} 没有成功：${msg}`)
    const row = page.locator('li', { hasText: name }).first()
    const rowText = (await row.innerText()).replace(/\s+/g, ' ').trim()
    console.log(`    列表行：${rowText}`)
    assert.match(rowText, /约 [\d,]+ 字|未提取到文字/, '附件行没有字数信息')
  }
  await shot(page, 'A2-attachments', false)

  // 刷新后附件仍在（真落库）
  await page.reload({ waitUntil: 'networkidle' })
  const afterReload = await page.locator('ul li').allInnerTexts()
  assert.ok(afterReload.some((t: string) => t.includes('定价与边际成本-上课本.docx')), '刷新后 docx 附件丢失')
  assert.ok(afterReload.some((t: string) => t.includes('handout-pricing.pdf')), '刷新后 pdf 附件丢失')
  console.log('  ✓ 刷新后两份附件仍在（已写入 design_inputs）')

  // A3 填写想法 → 让智能体自动备课
  const intent = '这是这门课的第一次课，学生上次把涨价当成一定会掉利润。我想先用《定价与边际成本》上课本里奶茶店从 12 元涨到 15 元的例子，让学生算边际成本和需求弹性，再进实验试两轮；第三轮前留 8 分钟复盘。'
  await page.locator('textarea[name="intent"]').fill(intent)
  const draftBtn = page.getByRole('button', { name: /让智能体自动备课|让智能体重写一版/ })
  await draftBtn.click()
  console.log('  已点「让智能体自动备课」，等真实模型起草（最长 300s）…')
  await page.getByText(/智能体草稿：|规则草稿：/).first().waitFor({ state: 'visible', timeout: 300000 })
  await page.waitForTimeout(800)
  const body1 = await page.locator('body').innerText()
  const noticeMatch = body1.match(/(智能体草稿|规则草稿)：[\s\S]{0,260}/)
  console.log('  草稿提示：', noticeMatch ? noticeMatch[0].replace(/\s+/g, ' ').slice(0, 260) : '(未匹配)')
  const materialNote = body1.match(/起草时读了 \d+ 份附件（约 [\d,]+ 字）。/)
  console.log('  附件使用说明：', materialNote ? materialNote[0] : '(未出现)')
  assert.ok(noticeMatch, '没有出现草稿提示')
  assert.match(noticeMatch![0], /智能体草稿/, `模型没有生效，降级成了规则草稿：${noticeMatch![0].slice(0, 120)}`)
  assert.ok(materialNote, '草稿提示里没有「起草时读了 N 份附件」')

  const objVals: string[] = await page.locator('section:has(h2:has-text("教学目标")) ol > li textarea').evaluateAll((els: HTMLTextAreaElement[]) => els.map((el) => el.value))
  const procTitles: string[] = await page.locator('section:has(h2:has-text("教学过程")) ol > li input').evaluateAll((els: HTMLInputElement[]) => els.map((el) => el.value))
  const taskTitles: string[] = await page.locator('section:has(h2:has-text("需要同学们做的事")) ol > li input').evaluateAll((els: HTMLInputElement[]) => els.map((el) => el.value))
  console.log(`  草稿回填：目标 ${objVals.length} 条 / 环节 ${procTitles.length} 个 / 任务 ${taskTitles.length} 条`)
  console.log('  目标1：', (objVals[0] ?? '').slice(0, 70))
  console.log('  环节：', procTitles.filter(Boolean).slice(0, 8).join(' | '))
  console.log('  任务：', taskTitles.filter(Boolean).slice(0, 6).join(' | '))
  assert.ok(objVals.length >= 2 && objVals.every((v) => v.trim()), '教学目标没有完整回填')
  assert.ok(procTitles.length >= 3, '教学过程没有回填')
  assert.ok(taskTitles.length >= 1, '学生任务没有回填')
  const bodyAll = await page.locator('body').innerText()
  const usedMaterial = /奶茶|边际成本|需求弹性|12\s*元|15\s*元/.test(bodyAll)
  console.log('  草稿是否落到附件内容（奶茶/边际成本/弹性/12元/15元）：', usedMaterial ? '是' : '未直接出现')
  await shot(page, 'A3-draft-filled', true)

  // A4 保存 → 刷新回读
  await page.getByRole('button', { name: '保存教学设计' }).click()
  await page.getByText('教学设计已保存。').first().waitFor({ state: 'visible', timeout: 30000 })
  await page.reload({ waitUntil: 'networkidle' })
  const body2 = await page.locator('body').innerText()
  assert.match(body2, /已保存。/, '刷新后没有显示已保存')
  const objAfter: string[] = await page.locator('section:has(h2:has-text("教学目标")) ol > li textarea').evaluateAll((els: HTMLTextAreaElement[]) => els.map((el) => el.value))
  assert.ok(objAfter.length >= 2 && objAfter[0].trim(), '刷新后教学目标丢失')
  const footer = body2.match(/最近一次起草：[^\n]+/)
  console.log('  ✓ 保存并刷新回读：目标', objAfter.length, '条；', footer ? footer[0].trim() : '(无 generatedBy)')
  assert.match(footer ? footer[0] : '', /design_planner v2/, 'generatedBy 没有记录 design_planner v2')
  await shot(page, 'A4-saved', false)

  // A5 移除一份附件 → 刷新确认
  await page.locator('button[aria-label="移除附件 定价与边际成本-上课本.docx"]').click()
  await page.getByText('已移除附件。').first().waitFor({ state: 'visible', timeout: 30000 })
  await page.reload({ waitUntil: 'networkidle' })
  const rows = await page.locator('ul li').allInnerTexts()
  assert.ok(!rows.some((t: string) => t.includes('定价与边际成本-上课本.docx')), '移除后 docx 还在')
  assert.ok(rows.some((t: string) => t.includes('handout-pricing.pdf')), '移除 docx 时把 pdf 也删了')
  console.log('  ✓ 移除附件生效，刷新后另一份仍在')
  await shot(page, 'A5-after-remove', false)
}

// 在材料册里找到某一份介质的行
function kitRow(page: any, mediumName: string) {
  return page.locator('div.px-5.py-3\\.5').filter({ hasText: mediumName }).first()
}

async function waitRowGenerated(row: any, label: string, timeoutMs = 300000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    const text = await row.innerText().catch(() => '')
    if (/已备好/.test(text)) return Date.now() - t0
    if (/没备上/.test(text)) {
      const m = text.match(/上一次没生成成功：[\s\S]{0,160}/)
      throw new Error(`${label} 生成失败：${m ? m[0].replace(/\s+/g, ' ') : text.slice(0, 200)}`)
    }
    await row.page().waitForTimeout(3000)
  }
  throw new Error(`${label} 生成超时（${timeoutMs}ms）`)
}

async function regenerate(page: any, mediumName: string, timeoutMs = 300000) {
  const row = kitRow(page, mediumName)
  assert.ok(await row.count(), `材料册里没有找到「${mediumName}」这一行`)
  const btn = row.locator('button', { hasText: /^(生成|重做)$/ }).first()
  assert.ok(await btn.count(), `「${mediumName}」没有生成/重做按钮`)
  const label = (await btn.innerText()).trim()
  await btn.click()
  console.log(`  「${mediumName}」点了${label}，等生成…`)
  const ms = await waitRowGenerated(row, mediumName, timeoutMs)
  const href = await row.locator('a', { hasText: '新窗' }).first().getAttribute('href')
  console.log(`  ✓ 「${mediumName}」已备好（${Math.round(ms / 1000)}s），实例 ${href}`)
  assert.ok(href && href.startsWith('/media/'), `「${mediumName}」没有拿到阅读链接`)
  return { href: href!, row }
}

// ── B 材料册：首幕 4 份新清单 + 学习单生成 + 简报重做（新结构）+ 旧简报兼容 ──
async function phaseKit(page: any) {
  console.log('\n== B 材料册 ==')
  await page.goto(`${BASE}/prep/${TOPIC}`, { waitUntil: 'networkidle' })
  const body = await page.locator('body').innerText()
  const head = body.match(/这一册共 \d+ 份[\s\S]{0,40}/)
  console.log('  册子概况：', head ? head[0].replace(/\s+/g, ' ') : '(未匹配)')
  for (const name of ['教学简报', '教学页', '课堂学习单', '板书设计']) {
    assert.ok(body.includes(name), `首幕介质清单里没有「${name}」`)
  }
  console.log('  ✓ 首幕出现：教学简报 / 教学页 / 课堂学习单 / 板书设计')
  await shot(page, 'B1-kit-overview', true)

  // B1 生成「课堂学习单」（新 HTML 介质）
  const ws = await regenerate(page, '课堂学习单', 300000)
  const wsRow = kitRow(page, '课堂学习单')
  await wsRow.locator('button', { hasText: '预览' }).first().click()
  const frame = wsRow.locator('iframe')
  await frame.first().waitFor({ state: 'visible', timeout: 15000 })
  const src = await frame.first().getAttribute('src')
  console.log('  ✓ 课堂学习单预览 iframe src =', src)
  const embed = await page.request.get(`${BASE}${src}`)
  const html = await embed.text()
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i)
  console.log(`  embed 状态 ${embed.status()}，${html.length} 字节，title=${titleMatch ? titleMatch[1].trim() : '(无)'}`)
  assert.equal(embed.status(), 200)
  assert.ok(html.length > 4000, '学习单 HTML 太短，疑似占位')
  fs.writeFileSync(path.join(tmpDir, 'worksheet.html'), html)
  await page.waitForTimeout(1500)
  await shot(page, 'B2-worksheet-preview', true)

  // B2 重做「教学简报」→ 新结构 → /media/<id>
  const br = await regenerate(page, '教学简报', 300000)
  await page.goto(`${BASE}${br.href}`, { waitUntil: 'networkidle' })
  const article = page.locator('article[aria-label^="教学简报："]')
  await article.first().waitFor({ state: 'visible', timeout: 15000 })
  const briefText = (await article.first().innerText()).replace(/\n+/g, ' | ')
  const sections = ['关键数字', '情境背景', '关键观察', '不同角色的看法', '带着问题读', '你的任务'].filter((s) => briefText.includes(s))
  console.log(`  新简报 ${br.href}：`, briefText.slice(0, 160))
  console.log('  出现的区块：', sections.join(' / ') || '(无)')
  assert.ok(sections.includes('关键观察') && sections.includes('带着问题读') && sections.includes('你的任务'), `新简报区块不全：${sections.join(',')}`)
  await shot(page, 'B3-brief-new', true)

  // B3 旧三字段简报兼容渲染
  await page.goto(`${BASE}/media/${OLD_BRIEF}`, { waitUntil: 'networkidle' })
  const oldArticle = page.locator('article[aria-label^="教学简报："]')
  await oldArticle.first().waitFor({ state: 'visible', timeout: 15000 })
  const oldText = (await oldArticle.first().innerText()).replace(/\n+/g, ' | ')
  console.log('  旧简报兼容渲染：', oldText.slice(0, 140))
  assert.ok(oldText.includes('你的任务'), '旧简报没有渲染出任务区块')
  await shot(page, 'B4-brief-legacy', true)
}

// ── C 教学页 v2 重做 ──
async function phasePage(page: any) {
  console.log('\n== C 教学页（lesson_page v2）==')
  await page.goto(`${BASE}/prep/${TOPIC}`, { waitUntil: 'networkidle' })
  const r = await regenerate(page, '教学页', 600000)
  const embed = await page.request.get(`${BASE}/embed/media/${r.href.split('/').pop()}`)
  const html = await embed.text()
  console.log(`  embed 状态 ${embed.status()}，${html.length} 字节`)
  assert.equal(embed.status(), 200)
  assert.ok(html.length > 15000, '教学页 HTML 太短，疑似未按 v2 生成')
  fs.writeFileSync(path.join(tmpDir, 'lesson-page.html'), html)
  const marks: Record<string, boolean> = {
    '翻页脚本(keydown)': /keydown/i.test(html),
    '进度条/页码': /(progress|进度|page-dot|dot)/i.test(html),
    'SVG 可视化': /<svg/i.test(html),
    '舞台 16:9': /(16\s*\/\s*9|aspect-ratio)/i.test(html),
  }
  console.log('  HTML 特征：', Object.entries(marks).map(([k, v]) => `${k}=${v ? '有' : '无'}`).join(' '))
  const slideCount = (html.match(/class="[^"]*\bslide\b[^"]*"/g) ?? []).length
  console.log('  slide 节点数：', slideCount)
  await page.goto(`${BASE}${r.href}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  await shot(page, 'C1-lesson-page-media', true)
  await page.goto(`${BASE}/embed/media/${r.href.split('/').pop()}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  await page.setViewportSize({ width: 1280, height: 720 })
  await shot(page, 'C2-lesson-page-embed-cover', false)
  // 按方向键翻一页，看内容页是否出现
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(900)
  await shot(page, 'C3-lesson-page-embed-p2', false)
}

// ── D 学生端阶段卡片：compact BriefView ──
async function phaseStudent(page: any) {
  console.log('\n== D 学生端阶段材料（compact 简报）==')
  await page.goto(`${BASE}/experiment`, { waitUntil: 'networkidle' })
  const preset = page.getByRole('button', { name: '同样的钱，先砸广告还是先铺货' })
  assert.ok(await preset.count(), '实验入口页没有营销方案的一键情境')
  await Promise.all([
    page.waitForURL((url: URL) => /\/experiment\/[0-9a-f-]{36}/.test(url.pathname), { timeout: 30000 }),
    preset.click(),
  ])
  const sessionUrl = page.url()
  console.log('  已开局：', new URL(sessionUrl).pathname)
  const article = page.locator('article[aria-label^="教学简报："]')
  const t0 = Date.now()
  let found = false
  while (Date.now() - t0 < 240000) {
    await page.waitForLoadState('networkidle').catch(() => {})
    if (await article.count()) {
      found = true
      break
    }
    const text = await page.locator('body').innerText()
    const m = text.match(/这份材料没能生成：[^\n]{0,120}/)
    if (m) throw new Error(`学生端简报生成失败：${m[0]}`)
    await page.waitForTimeout(8000)
    await page.reload({ waitUntil: 'networkidle' })
  }
  assert.ok(found, '学生端阶段面板 240s 内没有出现 compact 简报')
  const txt = (await article.first().innerText()).replace(/\n+/g, ' | ')
  console.log(`  ✓ 学生端出现 compact 简报（${Math.round((Date.now() - t0) / 1000)}s）：`, txt.slice(0, 180))
  const hasSections = ['关键观察', '带着问题读', '你的任务'].filter((s) => txt.includes(s))
  console.log('  出现的区块：', hasSections.join(' / ') || '(无)')
  await shot(page, 'D1-student-stage-brief', true)
}

async function main() {
  const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e: any) => {
    errors.push(String(e).slice(0, 200))
    console.log('  [pageerror]', String(e).slice(0, 200))
  })
  page.on('console', (m: any) => {
    if (m.type() === 'error') console.log('  [console]', m.text().slice(0, 200))
  })
  try {
    await login(page)
    if (PHASE === 'all' || PHASE === 'design') await phaseDesign(page)
    if (PHASE === 'all' || PHASE === 'kit') await phaseKit(page)
    if (PHASE === 'all' || PHASE === 'page') await phasePage(page)
    if (PHASE === 'all' || PHASE === 'student') await phaseStudent(page)
    console.log('\n页面运行时报错：', errors.length ? errors.join(' | ') : '无')
    assert.equal(errors.length, 0, `页面报错：${errors.join(' | ')}`)
    console.log('\n✓ 任务 G 验证通过（阶段：' + PHASE + '）')
  } finally {
    await ctx.close()
    await browser.close()
  }
}

main().catch((e) => {
  console.error('\n✗ 验证失败：', e?.message ?? e)
  process.exitCode = 1
})
