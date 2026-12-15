import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const BASE = process.env.YXL_SHOOT_BASE || 'http://localhost:3200'
const outDir = path.join(process.cwd(), 'data', 'shots', 'prep')
fs.mkdirSync(outDir, { recursive: true })
const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]
const exe = path.join(root, dir, 'chrome-win64', 'chrome.exe')

async function main() {
  const browser = await chromium.launch({ executablePath: exe, headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.on('pageerror', (e: any) => console.log('  [pageerror]', String(e).slice(0, 200)))
  page.on('console', (m: any) => { if (m.type() === 'error') console.log('  [console]', m.text().slice(0, 200)) })

  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.fill('input[name="email"]', 'demo@ouc.edu.cn')
  await page.fill('input[name="password"]', 'Ouc@2026demo')
  await Promise.all([
    page.waitForURL((u: URL) => !u.pathname.startsWith('/login')),
    page.click('button[type="submit"]'),
  ])

  const shot = async (url: string, name: string) => {
    await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    const title = await page.locator('h1').first().innerText().catch(() => '(no h1)')
    await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: true })
    console.log(`✓ ${name.padEnd(16)} ${url}  h1=${title.replace(/\s+/g, ' ').slice(0, 40)}`)
  }

  await shot('/prep', 'prep-default')
  await page.goto(`${BASE}/prep`, { waitUntil: 'networkidle' })
  const tabs = page.locator('nav[aria-label="选择要备课的课程"] a')
  console.log('课程卡片数', await tabs.count())
  const labels = await tabs.allInnerTexts()
  console.log('卡片文案', labels.map((t) => t.replace(/\s+/g, ' ').slice(0, 60)))
  if (await tabs.count() > 1) {
    await tabs.nth(1).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    console.log('切换后 URL', page.url())
    await page.screenshot({ path: path.join(outDir, 'prep-course2.png'), fullPage: true })
  }
  await shot('/prep/44444444-4444-4444-8444-444444444401', 'prep-lesson1')
  await shot('/prep/44444444-4444-4444-8444-444444444413', 'prep-lesson13')
  await browser.close()
}
main().catch((e) => { console.error(e); process.exit(1) })
