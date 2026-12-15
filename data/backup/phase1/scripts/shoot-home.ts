import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

// 首页改版后的桌面与移动端整页截图
const BASE = 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots', 'home')
fs.mkdirSync(outDir, { recursive: true })
const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]
const exe = path.join(root, dir, 'chrome-win64', 'chrome.exe')

async function run() {
  const browser = await chromium.launch({ executablePath: exe, headless: true })
  try {
    const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await desk.newPage()
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(800)
    await page.screenshot({ path: path.join(outDir, '01-home-desktop.png'), fullPage: true })
    console.log('✓ 01-home-desktop')

    const headings = await page.locator('h1, h2').allInnerTexts()
    console.log('标题结构:')
    for (const h of headings) console.log('  ·', h.trim().replace(/\s+/g, ' '))

    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    console.log('整页高度:', height, 'px')

    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const mp = await mobile.newPage()
    await mp.goto(`${BASE}/`, { waitUntil: 'networkidle' })
    await mp.waitForTimeout(800)
    await mp.screenshot({ path: path.join(outDir, '02-home-mobile.png'), fullPage: true })
    console.log('✓ 02-home-mobile')

    await desk.close()
    await mobile.close()
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(e)
  process.exitCode = 2
})
