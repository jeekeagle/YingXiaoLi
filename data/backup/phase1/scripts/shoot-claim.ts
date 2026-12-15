import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

// 课后认领：教师把扫码进来的临时身份转正，验证实验被迁移、名册更新
const BASE = 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots', 'claim')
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

async function run() {
  const browser = await chromium.launch({ executablePath: exe, headless: true })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    const page = await ctx.newPage()
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
    await page.fill('input[name="email"]', 'teacher@ouc.edu.cn')
    await page.fill('input[name="password"]', 'Ouc@2026teacher')
    await Promise.all([
      page.waitForURL((u: URL) => !u.pathname.startsWith('/login')),
      page.click('button[type="submit"]'),
    ])

    // 从上课台点「待认领访客」进班级页的认领区块
    await page.goto(`${BASE}/class`, { waitUntil: 'networkidle' })
    const badge = page.getByRole('link', { name: /待认领访客/ }).first()
    if (!(await badge.count())) {
      console.log('!! 没有待认领访客徽标（先跑 shoot-checkin.ts 制造一个）')
      return
    }
    const badgeText = await badge.innerText()
    await badge.click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    console.log('✓ 徽标「' + badgeText.trim() + '」→', page.url())
    await shoot(page, '01-guests-section', true)

    const guestCount = await page.locator('#guests form').count()
    console.log('  认领表单数（每个访客两个）:', guestCount)

    // 第一个访客：转正
    const form = page.locator('#guests form').first()
    await form.locator('input[name="studentNo"]').fill('20260399')
    await form.locator('input[name="studentName"]').fill('王小明')
    await shoot(page, '02-before-claim', true)

    await form.getByRole('button', { name: '转正' }).click()
    await page.waitForTimeout(3000)
    const body = await page.locator('body').innerText()
    const ok = body.includes('已转正')
    console.log('✓ 转正结果:', ok ? 'ok（页面出现「已转正」）' : '未见成功提示')
    if (!ok) console.log('页面片段:', body.slice(0, 300))
    await shoot(page, '03-after-claim', true)

    const roster = body.includes('王小明')
    console.log('✓ 名册里出现「王小明」:', roster ? 'ok' : '未出现')

    // 数据页：会话数应标出待认领
    await page.goto(`${BASE}/teach/data`, { waitUntil: 'networkidle' })
    await shoot(page, '04-class-data', true)

    await ctx.close()
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(e)
  process.exitCode = 2
})
