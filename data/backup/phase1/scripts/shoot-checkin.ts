import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

// 扫码入场端到端：教师发码 → 学生（全新浏览器，无任何 cookie）扫码 → 直接进课堂
const BASE = 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots', 'checkin')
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
    // ── 教师：发码 ──
    const teacherCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const teacher = await teacherCtx.newPage()
    await teacher.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
    await teacher.fill('input[name="email"]', 'teacher@ouc.edu.cn')
    await teacher.fill('input[name="password"]', 'Ouc@2026teacher')
    await Promise.all([
      teacher.waitForURL((u: URL) => !u.pathname.startsWith('/login')),
      teacher.click('button[type="submit"]'),
    ])
    await teacher.goto(`${BASE}/class`, { waitUntil: 'networkidle' })

    // 若上次留下的码还活着，先关掉，保证这次拿到新码
    const closeBtn = teacher.getByRole('button', { name: '下课关码' }).first()
    if (await closeBtn.count()) {
      await closeBtn.click()
      await teacher.waitForTimeout(1500)
    }

    await teacher.getByRole('button', { name: '发码上课' }).first().click()
    await teacher.waitForTimeout(2500)

    const urlText = await teacher.locator('text=/\\/checkin\\/[A-Z0-9]+/').first().innerText()
    const match = /\/checkin\/([A-Z0-9]+)/.exec(urlText)
    if (!match) throw new Error('页面上没找到签到链接：' + urlText)
    const code = match[1]
    console.log('教师发码成功，签到码 =', code)
    await shoot(teacher, '01-teacher-issued', true)

    // ── 学生：全新上下文，等于一台没来过的手机 ──
    const studentCtx = await browser.newContext({ viewport: { width: 420, height: 900 } })
    const student = await studentCtx.newPage()
    await student.goto(`${BASE}/checkin/${code}`, { waitUntil: 'networkidle' })
    await shoot(student, '02-student-landing')

    const heading = await student.locator('h1').first().innerText()
    console.log('学生落地页标题:', heading)

    await student.getByRole('button', { name: '进入课堂' }).click()
    await student.waitForURL((u: URL) => u.pathname.startsWith('/experiment/'), { timeout: 60000 })
    console.log('✓ 进入实验:', student.url())
    await student.waitForTimeout(2500)
    await shoot(student, '03-student-experiment')

    // 重扫一次：不应多出一个访客
    await student.goto(`${BASE}/checkin/${code}`, { waitUntil: 'networkidle' })
    const again = await student.locator('h1').first().innerText()
    const body = await student.locator('body').innerText()
    const resuming = body.includes('重扫不会重复占位')
    console.log('✓ 重扫后页面:', again, '| 识别为已有身份:', resuming ? 'ok' : '未识别')
    await shoot(student, '04-student-rescan')

    await student.getByRole('button', { name: '继续上课' }).click()
    await student.waitForURL((u: URL) => u.pathname.startsWith('/experiment/'), { timeout: 60000 })
    console.log('✓ 重扫后再次进入:', student.url())

    // 失效的码
    const bad = await studentCtx.newPage()
    await bad.goto(`${BASE}/checkin/ZZZZZZ`, { waitUntil: 'networkidle' })
    console.log('✓ 不存在的码:', await bad.locator('h1').first().innerText())
    await shoot(bad, '05-bad-code')

    await teacherCtx.close()
    await studentCtx.close()
  } finally {
    await browser.close()
  }
}

run().catch((e) => {
  console.error(e)
  process.exitCode = 2
})
