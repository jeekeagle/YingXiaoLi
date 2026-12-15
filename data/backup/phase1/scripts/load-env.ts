// ---------------------------------------------------------------------------
// 脚本侧环境变量加载
//
// Next.js 会自动读 .env.local，但 tsx 不会。不统一加载的话，
// 「页面上能跑、脚本里说没配模型」这种分裂会反复出现。
// ---------------------------------------------------------------------------

import fs from 'node:fs'
import path from 'node:path'

const file = path.join(process.cwd(), '.env.local')

if (fs.existsSync(file)) {
  // Node 22+ 内置；旧版本退回手写解析，行为一致（只认 KEY=VALUE，不做变量展开）
  const loader = (process as unknown as { loadEnvFile?: (p: string) => void }).loadEnvFile
  if (typeof loader === 'function') {
    loader(file)
  } else {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line)
      if (!match || line.trimStart().startsWith('#')) continue
      const value = match[2].replace(/^["'](.*)["']$/, '$1')
      if (process.env[match[1]] === undefined) process.env[match[1]] = value
    }
  }
}
