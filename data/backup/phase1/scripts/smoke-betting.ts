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

  console.log('── 判断下注课 ──')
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

  const advance = page.locator('button:has-text("进入下一阶段")')
  if (await advance.count()) {
    await advance.first().click()
    await page.waitForSelector('text=先下注', { timeout: 60000 })
  }
  console.log('  下注面板出现：', (await page.locator('text=先下注').count()) > 0)
  await page.screenshot({ path: path.join(outDir, 'bet-panel.png'), fullPage: true })

  // 不下注直接提交：应被服务层拒绝
  await page.fill('input[name="price"]', '100')
  await page.locator('input[name="channel"]').first().check()
  await page.locator('input[name="claim"]').first().check()
  await page.fill('input[name="campaignSpend"]', '20000')
  await page.fill('input[name="serviceQuality"]', '0.5')
  await page.click('button:has-text("提交方案并结算")')
  await page.waitForTimeout(2500)
  const alerts = await page.locator('[role="alert"]').allInnerTexts()
  console.log('  未下注提交被拦截：', alerts.some((t) => t.includes('必须先下注')) || (await page.locator('text=必须先下注').count()) > 0)
  console.log('  提示：', alerts.filter(Boolean).join(' | ').slice(0, 80))
  await page.screenshot({ path: path.join(outDir, 'bet-blocked.png'), fullPage: true })

  // 宽度越界：只押 1 个百分点（0.30–0.31）→ 低于最小宽度 0.02，应被拒绝
  await page.locator('input[name="low"]').fill('0.30')
  await page.locator('input[name="high"]').fill('0.31')
  await page.click('button:has-text("下这一注")')
  await page.waitForTimeout(1500)
  const narrow = await page.locator('[role="alert"]').allInnerTexts()
  console.log('  过窄区间被拒：', narrow.filter(Boolean).join(' | ').slice(0, 90))

  // 合法下注：总体 30%–45%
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
  const t0 = Date.now()
  await page.click('button:has-text("提交方案并结算")')
  await page.waitForSelector('text=已结算的下注', { timeout: 180000 })
  console.log(`  结算并核对下注（${Math.round((Date.now() - t0) / 1000)}s）`)
  const panel = await page.locator('section:has(h2:has-text("先下注"))').innerText()
  const i = panel.indexOf('已结算的下注')
  console.log('  核对：', panel.slice(i).replace(/\s+/g, ' ').slice(0, 200))
  const summary = await page.locator('section:has(h2:has-text("偏差序列"))').innerText()
  console.log('  偏差序列：', summary.replace(/\s+/g, ' ').slice(0, 220))
  await page.screenshot({ path: path.join(outDir, 'bet-settled.png'), fullPage: true })

  await browser.close()
  console.log('✓ 判断下注课端到端实测完成')
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
