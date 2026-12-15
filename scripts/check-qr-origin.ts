import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

// 验证二维码里编的是局域网绝对地址（手机扫得开），而不是 localhost
const BASE = 'http://localhost:3100'
const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]
const exe = path.join(root, dir, 'chrome-win64', 'chrome.exe')

async function run() {
  const browser = await chromium.launch({ executablePath: exe, headless: true })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
    await page.fill('input[name="email"]', 'teacher@ouc.edu.cn')
    await page.fill('input[name="password"]', 'Ouc@2026teacher')
    await Promise.all([
      page.waitForURL((u: URL) => !u.pathname.startsWith('/login')),
      page.click('button[type="submit"]'),
    ])
    await page.goto(`${BASE}/class`, { waitUntil: 'networkidle' })

    const close = page.getByRole('button', { name: '下课关码' }).first()
    if (await close.count()) {
      await close.click()
      await page.waitForTimeout(1500)
    }
    await page.getByRole('button', { name: '发码上课' }).first().click()
    await page.waitForTimeout(2500)

    const text = await page.locator('text=/\\/checkin\\/[A-Z0-9]+/').first().innerText()
    console.log('二维码里编的地址：', text.trim())

    // 从二维码地址直接打开（模拟学生手机），确认能通
    const url = text.trim().replace(/[。，,].*$/, '')
    const res = await page.goto(url, { waitUntil: 'networkidle' })
    console.log('学生页状态：', res?.status(), '标题：', (await page.locator('h1').first().innerText()).trim())

    await page.screenshot({ path: path.join(process.cwd(), 'data', 'shots', 'workspaces', '07-student-page.png') })
    await ctx.close()
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(e)
  process.exitCode = 2
})
