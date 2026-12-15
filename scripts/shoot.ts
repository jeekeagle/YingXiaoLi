import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
const BASE = 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots')
fs.mkdirSync(outDir, { recursive: true })
const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]
const exe = path.join(root, dir, 'chrome-win64', 'chrome.exe')

async function shoot(page: any, name: string, full = false) {
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: full })
  console.log('✓', name)
}
async function login(page: any, email: string, password: string) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.fill('input[name="email"]', email)
  await page.fill('input[name="password"]', password)
  await Promise.all([page.waitForURL((u: URL) => !u.pathname.startsWith('/login')), page.click('button[type="submit"]')])
}

async function run() {
  const browser = await chromium.launch({ executablePath: exe, headless: true })
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' }); await shoot(page, 'new-login')
    await ctx.close()
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await login(page, 'teacher@ouc.edu.cn', 'Ouc@2026teacher')
    await shoot(page, 'new-admin')
    await page.goto(`${BASE}/teach`, { waitUntil: 'networkidle' }); await shoot(page, 'new-teach')
    await page.goto(`${BASE}/workshop`, { waitUntil: 'networkidle' }); await shoot(page, 'new-workshop')
    await ctx.close()
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await login(page, 'admin@yingxiaoli.cn', 'Yingxiaoli@2026')
    await shoot(page, 'new-ops')
    await page.goto(`${BASE}/ops/models`, { waitUntil: 'networkidle' }); await shoot(page, 'new-ops-models')
    await ctx.close()
  }
  await browser.close(); process.exit(0)
}
run().catch((e) => { console.error(e); process.exit(2) })
