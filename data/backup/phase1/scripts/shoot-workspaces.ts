import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

// 三条工作线的验收截图：每页顶栏切换器 + 侧栏只显示本线的少数几项
const BASE = 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots', 'workspaces')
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

/** 侧栏当前挂了几个菜单项，以及顶栏切换器上是哪一条线被选中 */
async function inspect(page: any, label: string) {
  const navLinks = await page.locator('aside a').allInnerTexts()
  const activeWs = await page
    .locator('nav[aria-label="工作区"], div[role="tablist"] a[aria-current="page"]')
    .allInnerTexts()
    .catch(() => [])
  console.log(`\n[${label}] ${page.url()}`)
  console.log('  侧栏项:', navLinks.map((t: string) => t.trim().replace(/\s+/g, ' ')).join(' | '))
  console.log('  选中工作区:', activeWs.join(',') || '(未识别)')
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

    // ① 配置总览
    await page.goto(`${BASE}/setup`, { waitUntil: 'networkidle' })
    await inspect(page, 'setup')
    await shoot(page, '01-setup', true)

    // ② 备课台
    await page.goto(`${BASE}/prep`, { waitUntil: 'networkidle' })
    await inspect(page, 'prep')
    await shoot(page, '02-prep', true)

    // ③ 上课台
    await page.goto(`${BASE}/class`, { waitUntil: 'networkidle' })
    await inspect(page, 'class')
    await shoot(page, '03-class', true)

    // ④ 发码上课：点第一个「发码上课」，看二维码是否出来
    const openBtn = page.getByRole('button', { name: '发码上课' }).first()
    if (await openBtn.count()) {
      await openBtn.click()
      await page.waitForTimeout(2500)
      await shoot(page, '04-class-opened', true)

      // ⑤ 投影层
      const project = page.getByRole('button', { name: '投影' }).first()
      if (await project.count()) {
        await project.click()
        await page.waitForTimeout(800)
        await shoot(page, '05-projector')
        await page.keyboard.press('Escape')
        await page.waitForTimeout(400)
        console.log('✓ Esc 退出投影:', (await page.locator('text=退出投影').count()) === 0 ? 'ok' : '仍在前台')
      }

      // ⑥ 关码，确认回到「发码上课」
      const close = page.getByRole('button', { name: '下课关码' }).first()
      if (await close.count()) {
        await close.click()
        await page.waitForTimeout(2000)
        const back = await page.getByRole('button', { name: '发码上课' }).count()
        console.log('✓ 关码后按钮回到「发码上课」:', back > 0 ? 'ok' : '未恢复')
        await shoot(page, '06-class-closed', true)
      }
    } else {
      console.log('!! 没有「发码上课」按钮：可能这个账号名下没有可扫码的课')
    }

    // ⑦ 旧地址 /teach 是否仍可用（应 302 到 /class）
    const res = await page.goto(`${BASE}/teach`, { waitUntil: 'networkidle' })
    console.log('✓ 旧地址 /teach →', page.url(), res?.status())

    // ⑧ 各旧路由进来时侧栏是否归到正确的线
    for (const [label, url] of [
      ['旧 /admin/modes 属配置', `${BASE}/admin/modes`],
      ['旧 /teach/classes 属备课', `${BASE}/teach/classes`],
      ['旧 /teach/data 属上课', `${BASE}/teach/data`],
    ] as const) {
      await page.goto(url, { waitUntil: 'networkidle' })
      await inspect(page, label)
    }

    await ctx.close()
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(e)
  process.exitCode = 2
})
