import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const BASE = 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots')
fs.mkdirSync(outDir, { recursive: true })
const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]

async function navLabels(page: any): Promise<string[]> {
  return page.$$eval('header nav a', (els: Element[]) => els.map((e) => e.textContent?.trim() ?? ''))
}

async function run() {
  const browser = await chromium.launch({ executablePath: path.join(root, dir, 'chrome-win64', 'chrome.exe'), headless: true })
  const fail: string[] = []

  // 未登录
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    const errs: string[] = []
    page.on('response', (r: any) => { if (r.status() === 404) errs.push(r.url()) })
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
    const labels = await navLabels(page)
    console.log('未登录导航:', labels.join(' | '))
    if (labels.includes('管理端') || labels.includes('学校管理')) fail.push('未登录不该看到管理入口')
    if (labels.includes('介质工坊')) fail.push('未登录不该看到工坊')
    if (errs.length) fail.push(`未登录首页有 404: ${errs.join(', ')}`)
    await page.screenshot({ path: path.join(outDir, 'nav-guest.png') })
    await ctx.close()
  }

  // 学生
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`${BASE}/join?code=MKT2026`, { waitUntil: 'networkidle' })
    const noInput = await page.$('input[name="studentNo"]')
    if (noInput) {
      await noInput.fill('demo02')
      const n = await page.$('input[name="studentName"]')
      if (n) await n.fill('周同学')
    }
    await Promise.all([
      page.waitForURL((u: URL) => !u.pathname.startsWith('/join'), { timeout: 20000 }).catch(() => {}),
      page.click('button[type="submit"]'),
    ])
    await page.waitForLoadState('networkidle')
    const labels = await navLabels(page)
    console.log('学生导航:', labels.join(' | '))
    if (labels.some((l) => ['学校管理', '平台运营', '教学台', '介质工坊'].includes(l))) fail.push('学生不该看到教职工入口')
    if (!labels.includes('我的班级')) fail.push('学生应看到「我的班级」')
    await page.screenshot({ path: path.join(outDir, 'nav-student.png') })
    await ctx.close()
  }

  // 平台运营方
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
    await page.fill('input[name="email"]', 'admin@yingxiaoli.cn')
    await page.fill('input[name="password"]', 'Yingxiaoli@2026')
    await Promise.all([page.waitForURL((u: URL) => !u.pathname.startsWith('/login')), page.click('button[type="submit"]')])
    await page.waitForLoadState('networkidle')
    const labels = await navLabels(page)
    console.log('运营方导航:', labels.join(' | '))
    if (!labels.includes('平台运营')) fail.push('运营方应看到「平台运营」')
    if (labels.includes('我的记录') || labels.includes('定价实验')) fail.push('运营方不该看到学生入口')
    if (labels.includes('学校管理')) fail.push('运营方不该看到学校管理')
    await ctx.close()
  }

  // 学校管理员
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
    await page.fill('input[name="email"]', 'teacher@ouc.edu.cn')
    await page.fill('input[name="password"]', 'Ouc@2026teacher')
    await Promise.all([page.waitForURL((u: URL) => !u.pathname.startsWith('/login')), page.click('button[type="submit"]')])
    await page.waitForLoadState('networkidle')
    const labels = await navLabels(page)
    console.log('校管导航:', labels.join(' | '))
    if (!labels.includes('学校管理')) fail.push('校管应看到「学校管理」')
    if (!labels.includes('教学台')) fail.push('校管应看到「教学台」')
    if (!labels.includes('介质工坊')) fail.push('校管应看到「介质工坊」')
    if (labels.includes('平台运营')) fail.push('校管不该看到平台运营')
    await page.screenshot({ path: path.join(outDir, 'nav-admin.png') })
    await ctx.close()
  }

  await browser.close()
  console.log('=== 问题 ===')
  console.log(fail.length ? fail.map((f) => ' ✗ ' + f).join('\n') : ' 无')
  process.exit(fail.length ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(2) })
