// ---------------------------------------------------------------------------
// 演示链路验证：从登录到跑完一轮，全程不手打任何内容
//
//   npx tsx scripts/e2e-demo.ts
//
// 这个脚本就是「演示」本身的可执行版本。它只做三件事：
//   1 点「一键演示登录」
//   2 点一个一键演示情境（开局表单填好并自动提交）
//   3 点方案一键预设（只填，然后点提交）
//
// 任何一步需要手打，就说明演示现场会卡住——那正是它要抓的回归。
// 同时校验页面上的关键内容真的出现了：三向流向、归因、下一步提示。
// ---------------------------------------------------------------------------

import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const BASE = process.env.YXL_BASE ?? 'http://localhost:3100'
const outDir = path.join(process.cwd(), 'data', 'shots', 'demo')
fs.mkdirSync(outDir, { recursive: true })

function chromiumPath(): string {
  const root = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright')
  const dir = fs.readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()[0]
  return path.join(root, dir, 'chrome-win64', 'chrome.exe')
}

async function shot(page: any, name: string) {
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: false })
  console.log(`  ✓ 截图 ${name}.png`)
}

async function run() {
  const browser = await chromium.launch({ executablePath: chromiumPath(), headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  const errors: string[] = []
  page.on('pageerror', (error: Error) => errors.push(error.message))

  try {
    // ── 1 登录：只点一个按钮 ──
    console.log('\n── 1 一键演示登录')
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
    const demoButton = page.getByRole('button', { name: '一键演示登录' })
    assert.ok(await demoButton.count(), '登录页没有「一键演示登录」按钮')
    await shot(page, '1-login')
    await Promise.all([
      page.waitForURL((url: URL) => !url.pathname.startsWith('/login'), { timeout: 20000 }),
      demoButton.click(),
    ])
    console.log(`  已进入 ${new URL(page.url()).pathname}`)

    // ── 2 开局：点一个情境，表单填好并自动提交 ──
    console.log('\n── 2 一键开局（不手打参数）')
    await page.goto(`${BASE}/experiment`, { waitUntil: 'networkidle' })
    await shot(page, '2-experiment-home')

    // 选营销方案那条线的情境：它是新做的，也是这次要证明的那条
    const startPreset = page.getByRole('button', { name: '同样的钱，先砸广告还是先铺货' })
    assert.ok(await startPreset.count(), '实验入口页没有营销方案的一键情境')
    await Promise.all([
      page.waitForURL((url: URL) => /\/experiment\/[0-9a-f-]{36}/.test(url.pathname), { timeout: 30000 }),
      startPreset.click(),
    ])
    console.log(`  已开局 ${new URL(page.url()).pathname}`)
    await page.waitForLoadState('networkidle')
    await shot(page, '3-brief')

    // ── 2.5 第一幕不接收决策：先读情境，再交接进工作台 ──
    //
    // 开局从编排里的第一个阶段开始，而不是直接跳到带人群的那一幕——
    // 教师排的顺序必须对学生生效，否则阶段编排只是装饰。
    // 所以演示链路也要先过第一幕，不能直接找渠道字段。
    console.log('\n── 2.5 读情境并进入工作台')
    const bodyBrief = await page.locator('body').innerText()
    assert.match(bodyBrief, /情境与约束/, '第一幕没有出现——阶段编排没有生效')
    const advance = page.getByRole('button', { name: /进入下一阶段|下一阶段/ })
    assert.ok(await advance.count(), '第一幕没有「进入下一阶段」按钮')
    await Promise.all([
      page.waitForLoadState('networkidle'),
      advance.first().click(),
    ])
    await page.waitForTimeout(1500)
    await shot(page, '3-workbench')

    // 方案工作台在：确认这是 campaign 那套 UI（有五个字段 + 一键预设）
    assert.ok(await page.getByText('主力渠道').count(), '工作台没有渠道字段——可能落到了定价实验的界面')
    assert.ok(await page.getByText('价值主张').count(), '工作台没有主张字段')

    // ── 3 提交一轮：点预设（填好五个字段），再点提交 ──
    console.log('\n── 3 一键填入方案并结算')
    const presetButton = page.getByRole('button', { name: '渠道优先' })
    assert.ok(await presetButton.count(), '工作台没有方案一键预设')
    await presetButton.click()
    await page.waitForTimeout(200)

    // 预设真的填进去了：渠道单选应当落在外卖上
    const deliveryChecked = await page.locator('input[name="channel"][value="delivery"]').isChecked()
    assert.ok(deliveryChecked, '一键预设没有选中「外卖/线上」渠道')
    await shot(page, '4-preset-filled')

    await Promise.all([
      page.waitForLoadState('networkidle'),
      page.getByRole('button', { name: '提交方案并结算' }).click(),
    ])
    // 结算要调模型给抽样成员发声，一轮实测远超 2.5 秒。
    // 等固定时间是在赌——赌赢了脚本绿，赌输了报一个假 bug。
    // 这里等「结果真的上屏」：三向流向出现才算这一轮结束。
    await page.getByText('买我').first().waitFor({ state: 'visible', timeout: 180_000 })
    await page.waitForTimeout(1500)
    await shot(page, '5-result')

    // ── 4 结果真的出现了：三向流向 + 归因 + 下一步提示 ──
    console.log('\n── 4 结果与归因上屏')
    const body = await page.locator('body').innerText()
    assert.match(body, /买我/, '结果里没有「买我」这一向')
    assert.match(body, /买竞品/, '结果里没有「买竞品」这一向')
    assert.match(body, /都不买/, '结果里没有「都不买」这一向')
    assert.match(body, /没买的人去了哪里/, '没有流失归因区块——这个模式的核心卖点没显示')

    // 归因必须带「下一步该动什么」，否则归因只是又一句数字
    assert.match(body, /想买也买不到|根本没听说过你|不是他们关心的/, '归因没有给出可执行的下一步')

    // 至少出现一条归因明细（原因名 + 人数）
    assert.match(body, /(渠道买不到|没认知到|价格太高|主张不对路|被竞品截流|本来就不需要)\s*\d+\s*人/, '归因没有具体的「原因 + 人数」')

    // 分群流向要真的画出来：三个阶层的名字都得在
    for (const stratum of ['价格敏感型', '品质尝鲜型', '品牌忠诚型']) {
      assert.match(body, new RegExp(stratum), `分群流向里没有「${stratum}」`)
    }

    // 提交后表单不能自己变回第一个选项。
    // React 19 提交会重置表单 DOM，受控 state 没变就不重渲染——
    // 表现是「渠道自己变回便利店」，现场会被当成 bug 讲。
    const channelAfter = await page.locator('input[name="channel"]:checked').getAttribute('value')
    assert.equal(channelAfter, 'delivery', `提交后渠道被重置成了 ${channelAfter}，说明表单 DOM 与 state 脱钩了`)

    console.log('  ✓ 三向流向、分群流向、流失归因、下一步提示均已上屏，表单状态未被重置')

    // ── 5 第二轮仍然不用手打：预设 + 提交 ──
    console.log('\n── 5 第二轮（同样零输入）')
    const secondPreset = page.getByRole('button', { name: '只加投放' })
    if (await secondPreset.count()) {
      await secondPreset.click()
      await page.waitForTimeout(200)
      await Promise.all([
        page.waitForLoadState('networkidle'),
        page.getByRole('button', { name: '提交方案并结算' }).click(),
      ])
      // 同样等轮次真的推进，而不是等固定时间
      await page.getByText(/第\s*3\s*轮/).first().waitFor({ state: 'visible', timeout: 180_000 })
      await page.waitForTimeout(1500)
      await shot(page, '6-round2')
      const body2 = await page.locator('body').innerText()
      assert.match(body2, /第\s*3\s*轮|第 3 轮/, '第二轮之后没有推进到第 3 轮')
      console.log('  ✓ 第二轮结算完成，轮次已推进')
    }

    assert.equal(errors.length, 0, `页面报错：${errors.join(' | ')}`)
    console.log('\n✓ 演示链路通过：登录 → 开局 → 结算 → 看归因，全程零手动输入')
  } finally {
    await ctx.close()
    await browser.close()
  }
}

run().catch((error) => {
  console.error('\n✗ 演示链路失败：', error)
  process.exitCode = 1
})
