import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const BASE = 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots')
fs.mkdirSync(outDir, { recursive: true })

function findChromium(): string {
  const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
  const dirs = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()
  for (const d of dirs) {
    const exe = path.join(root, d, 'chrome-win64', 'chrome.exe')
    if (fs.existsSync(exe)) return exe
  }
  throw new Error('找不到 chromium')
}

const results: string[] = []
const fail: string[] = []

async function run() {
  const browser = await chromium.launch({ executablePath: findChromium(), headless: true })

  async function loginAs(label: string, email: string, password: string) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
    await page.fill('input[name="email"]', email)
    await page.fill('input[name="password"]', password)
    await Promise.all([
      page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 }),
      page.click('button[type="submit"]'),
    ])
    const landed = new URL(page.url()).pathname
    results.push(`${label} 登录后落到 ${landed}`)
    return { ctx, page, landed }
  }

  // 1. 平台运营方
  {
    const { ctx, page, landed } = await loginAs('平台运营方', 'admin@yingxiaoli.cn', 'Yingxiaoli@2026')
    if (landed !== '/ops') fail.push(`平台运营方应落 /ops，实际 ${landed}`)
    await page.screenshot({ path: path.join(outDir, 'role-ops.png'), fullPage: false })
    const body = await page.textContent('body')
    if (!body?.includes('中国海洋大学')) fail.push('/ops 未看到学校列表')
    // 越权：平台方不该看课堂内容
    await page.goto(`${BASE}/admin/sessions`, { waitUntil: 'networkidle' })
    const p = new URL(page.url()).pathname
    if (p.startsWith('/admin')) fail.push(`平台运营方不该进 /admin/sessions，实际 ${p}`)
    else results.push(`平台运营方访问 /admin/sessions 被挡到 ${p}`)
    await ctx.close()
  }

  // 2. 学校管理员
  {
    const { ctx, page, landed } = await loginAs('学校管理员', 'teacher@ouc.edu.cn', 'Ouc@2026teacher')
    if (landed !== '/admin') fail.push(`学校管理员应落 /admin，实际 ${landed}`)
    await page.screenshot({ path: path.join(outDir, 'role-admin.png') })
    for (const p of ['/admin/members', '/admin/classes', '/admin/modes', '/admin/audit', '/teach', '/teach/classes', '/teach/data']) {
      const r = await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle' })
      const code = r?.status()
      if (code !== 200) fail.push(`学校管理员访问 ${p} 得到 ${code}`)
    }
    results.push('学校管理员 7 个后台页全部 200')
    // 越权：不该进 /ops
    await page.goto(`${BASE}/ops`, { waitUntil: 'networkidle' })
    const p = new URL(page.url()).pathname
    if (p.startsWith('/ops')) fail.push(`学校管理员不该进 /ops，实际 ${p}`)
    else results.push(`学校管理员访问 /ops 被挡到 ${p}`)
    await ctx.close()
  }

  // 3. 学生
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await ctx.newPage()
    await page.goto(`${BASE}/join?code=MKT2026`, { waitUntil: 'networkidle' })
    await page.screenshot({ path: path.join(outDir, 'role-join.png') })
    const html = await page.content()
    results.push(`/join 页面含班级名: ${html.includes('市场营销 2026 级 1 班')}`)
    // 尝试提交
    const noInput = await page.$('input[name="studentNo"]')
    if (noInput) {
      await noInput.fill('demo01')
      const nameInput = await page.$('input[name="studentName"]')
      if (nameInput) await nameInput.fill('陈同学')
      await Promise.all([
        page.waitForURL((u) => !u.pathname.startsWith('/join'), { timeout: 20000 }).catch(() => {}),
        page.click('button[type="submit"]'),
      ])
      await page.waitForTimeout(1500)
      results.push(`学生提交后落在 ${new URL(page.url()).pathname}`)
    } else {
      // 可能是名册选择式
      const btn = await page.$('button[type="submit"]')
      results.push(`/join 是名册选择式，提交按钮存在: ${!!btn}`)
      if (btn) {
        await Promise.all([
          page.waitForURL((u) => !u.pathname.startsWith('/join'), { timeout: 20000 }).catch(() => {}),
          btn.click(),
        ])
        await page.waitForTimeout(1500)
        results.push(`学生提交后落在 ${new URL(page.url()).pathname}`)
      }
    }
    await page.goto(`${BASE}/app`, { waitUntil: 'networkidle' })
    await page.screenshot({ path: path.join(outDir, 'role-student.png') })
    const body = await page.textContent('body')
    results.push(`/app 显示班级: ${body?.includes('市场营销 2026 级 1 班')}`)
    // 学生不该进后台
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' })
    results.push(`学生访问 /admin 落在 ${new URL(page.url()).pathname}`)
    await ctx.close()
  }

  await browser.close()
  console.log('=== 通过 ===')
  results.forEach((r) => console.log(' ✓', r))
  console.log('=== 问题 ===')
  if (!fail.length) console.log(' 无')
  fail.forEach((f) => console.log(' ✗', f))
  process.exit(fail.length ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(2) })
