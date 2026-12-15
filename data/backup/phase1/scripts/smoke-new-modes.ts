import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const BASE = process.env.YXL_SHOOT_BASE || 'http://localhost:3001'
const outDir = path.join(process.cwd(), 'data', 'shots', 'new-modes')
fs.mkdirSync(outDir, { recursive: true })
const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]
const exe = path.join(root, dir, 'chrome-win64', 'chrome.exe')

async function main() {
  const browser = await chromium.launch({ executablePath: exe, headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } })
  page.on('pageerror', (e: any) => console.log('  [pageerror]', String(e).slice(0, 300)))
  page.on('console', (m: any) => { if (m.type() === 'error') console.log('  [console]', m.text().slice(0, 200)) })

  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.fill('input[name="email"]', 'demo@ouc.edu.cn')
  await page.fill('input[name="password"]', 'Ouc@2026demo')
  await Promise.all([
    page.waitForURL((u: URL) => !u.pathname.startsWith('/login')),
    page.click('button[type="submit"]'),
  ])
  console.log('✓ 登录成功')

  // ── 一、证据质证课 ──
  console.log('\n── 证据质证课 ──')
  await page.goto(`${BASE}/trial`, { waitUntil: 'networkidle' })
  await page.fill('input[name="studentId"]', 'smoke-trial-01')
  await Promise.all([
    page.waitForURL(/\/trial\/[0-9a-f-]{36}/),
    page.click('button:has-text("开始质证")'),
  ])
  const trialUrl = page.url()
  console.log('  开局：', trialUrl)
  await page.waitForLoadState('networkidle')
  const reportText = await page.locator('section:has(h2:has-text("结论报告"))').innerText()
  console.log('  报告含 S2：', reportText.includes('A 店销量最高，是因为它把定价降了 2 元'))
  console.log('  报告未泄露缺陷标注：', !reportText.includes('为什么站不住') && !reportText.includes('把观察当成了推断'))
  await page.screenshot({ path: path.join(outDir, 'trial-start.png'), fullPage: true })

  // 指认 S2（causal_leap）与 S5（weak_sample）
  const selects = page.locator('select')
  await selects.nth(0).selectOption('S2')
  await selects.nth(1).selectOption('causal_leap')
  await page.locator('textarea').first().fill('B 店同期也降价了，销量却下降，降价导致销量高不成立。')
  await page.click('button:has-text("再指认一条")')
  const selects2 = page.locator('select')
  await selects2.nth(2).selectOption('S5')
  await selects2.nth(3).selectOption('weak_sample')
  await page.locator('textarea').nth(1).fill('31 份回收，拦访只在 A 店一家，问法是假设句式，撑不起 78%。')
  const t0 = Date.now()
  await page.click('button:has-text("提交本回合")')
  await page.waitForSelector('text=作者反驳：', { timeout: 120000 })
  console.log(`  提交指认并收到作者反驳（${Math.round((Date.now() - t0) / 1000)}s）`)
  const rebuttalText = await page.locator('text=作者反驳：').first().innerText()
  console.log('  反驳片段：', rebuttalText.replace(/\s+/g, ' ').slice(0, 60))
  await page.screenshot({ path: path.join(outDir, 'trial-rebuttal.png'), fullPage: true })

  // 进入交叉质证：两条都坚持
  const keepButtons = page.locator('button:has-text("坚持这条指认")')
  const keepCount = await keepButtons.count()
  for (let i = 0; i < keepCount; i += 1) await keepButtons.nth(i).click()
  await page.click('button:has-text("确认这些决定")')
  await page.waitForSelector('button:has-text("判分")', { timeout: 30000 })
  console.log(`  交叉质证：${keepCount} 条全部坚持，进入判分`)
  await page.click('button:has-text("判分")')
  await page.waitForSelector('text=/判分：/', { timeout: 120000 })
  const verdictText = await page.locator('section:has(h2:has-text("判分："))').innerText()
  console.log('  判分：', verdictText.replace(/\s+/g, ' ').slice(0, 120))
  await page.screenshot({ path: path.join(outDir, 'trial-verdict.png'), fullPage: true })

  // ── 二、反事实拆解课 ──
  console.log('\n── 反事实拆解课 ──')
  await page.goto(`${BASE}/counterfactual`, { waitUntil: 'networkidle' })
  await page.fill('input[name="studentId"]', 'smoke-cf-01')
  await Promise.all([
    page.waitForURL(/\/counterfactual\/[0-9a-f-]{36}/),
    page.click('button:has-text("开始反事实实验")'),
  ])
  console.log('  开局：', page.url())
  await page.waitForLoadState('networkidle')
  await page.screenshot({ path: path.join(outDir, 'cf-start.png'), fullPage: true })
  await page.click('button:has-text("在两个世界里结算")')
  await page.waitForSelector('text=结构性差值', { timeout: 120000 })
  const diffText = await page.locator('section:has(h2:has-text("两条曲线与它们的差"))').innerText()
  console.log('  差值：', diffText.replace(/\s+/g, ' ').slice(0, 200))
  await page.screenshot({ path: path.join(outDir, 'cf-diff.png'), fullPage: true })

  // 写归因
  await page.locator('textarea[name="judgment"]').fill('我以为 100 元定价对应的是价格敏感型为主的客群，成本上涨后我没有把成本转嫁出去。')
  await page.locator('input[name="structuralNote"]').fill('单位成本 +8 元直接吃掉了每件 8 元毛利。')
  await page.locator('input[name="decisionNote"]').fill('我仍按 100 元卖，没有提价，这是我自己的决策。')
  await page.click('button:has-text("提交归因")')
  await page.waitForSelector('text=你已经写下的归因', { timeout: 60000 })
  console.log('  归因已写入')

  // 追问者
  await page.locator('textarea[name="message"]').fill('成本涨了 8 元，利润就少了这么多，这不是很明显吗？')
  const t1 = Date.now()
  await page.click('button:has-text("让追问者看看")')
  await page.waitForSelector('text=追问记录', { timeout: 120000 })
  console.log(`  追问者已回应（${Math.round((Date.now() - t1) / 1000)}s）`)
  const probeText = await page.locator('section:has(h2:has-text("追问记录"))').innerText()
  console.log('  回应片段：', probeText.replace(/\s+/g, ' ').slice(0, 140))
  await page.screenshot({ path: path.join(outDir, 'cf-probe.png'), fullPage: true })

  // ── 三、判断下注课 ──
  console.log('\n── 判断下注课 ──')
  await page.goto(`${BASE}/experiment`, { waitUntil: 'networkidle' })
  await page.selectOption('select[name="mode"]', 'belief_betting')
  await page.fill('input[name="studentId"]', 'smoke-bet-01')
  await Promise.all([
    page.waitForURL(/\/experiment\/[0-9a-f-]{36}/),
    page.click('button:has-text("开始实验")'),
  ])
  console.log('  开局：', page.url())
  await page.waitForLoadState('networkidle')
  await page.screenshot({ path: path.join(outDir, 'bet-brief.png'), fullPage: true })
  // 进入下一阶段：情境 → 四轮下注与决策
  const advance = page.locator('button:has-text("进入下一阶段")')
  if (await advance.count()) {
    await advance.first().click()
    await page.waitForSelector('text=先下注', { timeout: 60000 })
  }
  const hasPanel = await page.locator('text=先下注').count()
  console.log('  下注面板出现：', hasPanel > 0)
  await page.screenshot({ path: path.join(outDir, 'bet-panel.png'), fullPage: true })

  // 不下注直接提交：应被服务层拒绝
  await page.fill('input[name="price"]', '100')
  await page.locator('input[name="channel"]').first().check()
  await page.locator('input[name="claim"]').first().check()
  await page.fill('input[name="campaignSpend"]', '20000')
  await page.fill('input[name="serviceQuality"]', '0.5')
  await page.click('button:has-text("提交方案并结算")')
  await page.waitForTimeout(1500)
  const gateText = await page.locator('section:has(h2:has-text("先下注"))').innerText()
  const gateBlocked = gateText.includes('必须先下注')
  console.log('  未下注提交被拦截：', gateBlocked)

  // 下注：总体 30%–45%
  await page.locator('input[name="low"]').fill('0.30')
  await page.locator('input[name="high"]').fill('0.45')
  await page.click('button:has-text("下这一注")')
  await page.waitForSelector('text=本轮已下注', { timeout: 60000 })
  console.log('  已下注 30%–45%（总体）')
  await page.screenshot({ path: path.join(outDir, 'bet-placed.png'), fullPage: true })

  // 再提交方案并结算
  await page.fill('input[name="price"]', '100')
  await page.locator('input[name="channel"]').first().check()
  await page.locator('input[name="claim"]').first().check()
  await page.fill('input[name="campaignSpend"]', '20000')
  await page.fill('input[name="serviceQuality"]', '0.5')
  const t2 = Date.now()
  await page.click('button:has-text("提交方案并结算")')
  await page.waitForSelector('text=已结算的下注', { timeout: 180000 })
  console.log(`  结算并核对下注（${Math.round((Date.now() - t2) / 1000)}s）`)
  const betText = await page.locator('section:has(h2:has-text("先下注"))').innerText()
  console.log('  下注核对：', betText.replace(/\s+/g, ' ').slice(betText.length - 200))
  await page.screenshot({ path: path.join(outDir, 'bet-settled.png'), fullPage: true })

  await browser.close()
  console.log('\n✓ 三个新模式端到端实测完成')
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
