import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const BASE = 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots', 'classes')
fs.mkdirSync(outDir, { recursive: true })
const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]
const exe = path.join(root, dir, 'chrome-win64', 'chrome.exe')

async function shoot(page: any, name: string, full = false) {
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(600)
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: full })
  console.log('✓', name)
}

async function login(page: any, email: string, password: string) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.fill('input[name="email"]', email)
  await page.fill('input[name="password"]', password)
  await Promise.all([
    page.waitForURL((u: URL) => !u.pathname.startsWith('/login')),
    page.click('button[type="submit"]'),
  ])
}

async function run() {
  const browser = await chromium.launch({ executablePath: exe, headless: true })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await login(page, 'teacher@ouc.edu.cn', 'Ouc@2026teacher')
    console.log('login ok ->', page.url())

    // 1. 班级列表：应能看到班级名链接 + 布置状态徽标 + 两个入口按钮
    await page.goto(`${BASE}/teach/classes`, { waitUntil: 'networkidle' })
    await shoot(page, '01-classes-list')

    // 把班级卡片区域单独截一张，便于看清按钮
    const card = page.locator('article, li, div').filter({ hasText: '布置模式' }).first()
    if (await card.count()) {
      await card.screenshot({ path: path.join(outDir, '02-class-card.png') }).catch(() => {})
      console.log('✓ 02-class-card')
    }

    // 2. 点「布置模式」→ 应落到 /teach/classes/<id>#assign
    const assignBtn = page.getByRole('link', { name: '布置模式' }).first()
    console.log('布置模式 链接数:', await page.getByRole('link', { name: '布置模式' }).count())
    await assignBtn.click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    console.log('after click ->', page.url())
    await shoot(page, '03-assign-anchor')

    // 3. 单独看布置区块
    const section = page.locator('#assign')
    if (await section.count()) {
      await section.screenshot({ path: path.join(outDir, '04-assign-section.png') }).catch(() => {})
      console.log('✓ 04-assign-section')
    }

    // 4. 开课向导第③步
    await page.goto(`${BASE}/teach/guide`, { waitUntil: 'networkidle' })
    await shoot(page, '05-guide', true)

    await ctx.close()
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(e)
  process.exitCode = 2
})
