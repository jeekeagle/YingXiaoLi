import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

// 课程 → 课次 → 材料册 这条新骨架的验收截图。
// 用法：先 `PORT=3100 npm run dev`，再 `npx tsx scripts/shoot-course.ts`
const BASE = process.env.YXL_SHOOT_BASE || 'http://localhost:3100'
// 种子里的固定 id（db-seed 写死，重复灌库不变）。
// 这里不查库：开发服务器开着时 PGlite 是独占的，脚本连不上——
// 验收脚本不该因为「服务在跑」就跑不了，那样它永远只在服务停下时才被用。
const COURSE_ID = '33333333-3333-4333-8333-333333333333'
const CLASS_ID = '22222222-2222-4222-8222-222222222222'
const LESSONS = [
  '44444444-4444-4444-8444-444444444401',
  '44444444-4444-4444-8444-444444444402',
  '44444444-4444-4444-8444-444444444403',
]

const outDir = path.join(process.cwd(), 'data', 'shots', 'course')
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
    console.log(`✓ ${name.padEnd(14)} ${url}  h1=${title.replace(/\s+/g, ' ').slice(0, 36)}`)
  }

  await shot('/courses', 'courses')
  await shot(`/courses/${COURSE_ID}`, 'course-detail')
  await shot('/prep', 'prep')
  await shot(`/prep/${LESSONS[0]}`, 'kit')
  await shot('/workshop', 'workshop')
  await shot('/workshop/manual', 'workshop-manual')
  await shot('/class', 'class')
  await shot('/teach/classes', 'classes')
  await shot(`/teach/classes/${CLASS_ID}`, 'class-detail')
  await shot('/setup', 'setup')
  await shot('/teach/guide', 'guide')

  await browser.close()
}
main().catch(async (e) => { console.error(e); process.exitCode = 1 })
