// ---------------------------------------------------------------------------
// 部署启动：npm run start:deploy
//
// ── 为什么不用一行 shell ──
//
// 原来写的是：
//   export YXL_DATA_DIR=/tmp/yxl-pgdata && npm run build && npm run db:push && npm run db:seed && next start -p $PORT
//
// 它有两处只有在 Linux 沙箱里才成立：本机 Windows 跑不了（'export' 不是内部或外部命令），
// 于是这条命令**从来没有在本机验证过**——线上启动失败时没人知道是哪一步。
// 而 deploy 恰恰是最不该跑一条没验证过的命令的地方。
//
// 所以改成 Node 脚本：跨平台、每一步的失败都能定位。
//
// ── 为什么线上要重建库 ──
//
// PGlite 的数据目录绑定机器状态，跨机器复制会出现 WAL 与控制文件对不上
// （本机 data/pgdata 已经这样损坏过一次）。所以数据库目录不上传，
// 线上每次启动都在沙箱的临时目录里重新建表 + 灌种子。
//
// 种子会灌入 src/content/generated/builtin-preps.json 里已备好的 24 份材料，
// 所以线上不需要重新调用模型备课（那要一小时出头）。
//
// ── 失败必须立刻退出 ──
//
// 任何一步失败都非零退出，不往下走：带着半成品库启动，
// 页面会打开、但课程是空的——比直接启动失败更难查。
// ---------------------------------------------------------------------------

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

/** 线上库放在系统临时目录：沙箱每次启动都是新机器，固定路径也不会与本机冲突 */
const DATA_DIR = process.env.YXL_DATA_DIR || path.join(os.tmpdir(), 'yxl-pgdata')
const PORT = process.env.PORT || '3000'

const steps: { label: string; args: string[] }[] = [
  { label: '构建', args: ['run', 'build'] },
  { label: '建表', args: ['run', 'db:push'] },
  { label: '灌种子（含已备材料）', args: ['run', 'db:seed'] },
  { label: '启动服务', args: ['run', 'start', '--', '-p', PORT] },
]

for (const step of steps) {
  console.log(`\n── ${step.label} ──`)
  const result = spawnSync('npm', step.args, {
    stdio: 'inherit',
    // Windows 上 npm 是 npm.cmd，不是可执行文件；POSIX 上直接就是 npm。
    // 不设 shell 的话，Node 在 Windows 上会 ENOENT。
    shell: process.platform === 'win32',
    env: { ...process.env, YXL_DATA_DIR: DATA_DIR, PORT },
  })

  if (result.error) {
    console.error(`✗ ${step.label} 启动失败：${result.error.message}`)
    process.exit(1)
  }
  // 启动服务那一步正常结束也意味着进程被外部关掉了（正常停止），不算失败
  if (result.status !== 0 && step.label !== '启动服务') {
    console.error(`✗ ${step.label} 失败（退出码 ${result.status}）`)
    process.exit(result.status ?? 1)
  }
  if (step.label === '启动服务' && result.status !== 0 && result.status !== null) {
    console.error(`✗ 服务异常退出（退出码 ${result.status}）`)
    process.exit(result.status)
  }
}
