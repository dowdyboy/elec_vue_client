/**
 * 信号演示页回归 runner：清掉 ELECTRON_RUN_AS_NODE 后以 Electron 主进程启动。
 * （本机/CI 环境下该变量可能为 1，会让 require('electron') 退化成路径字符串）
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const root = fileURLToPath(new URL('..', import.meta.url))
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const result = spawnSync(
  electron,
  [
    // 无头 CI 防节流：窗口被系统判定 occluded/hidden 时 Chromium 会暂停 rAF，
    // 而图表组件完全由 rAF 驱动重绘——"画面随帧更新"断言会因此误报失败
    //（2026-12-11 CI 两次红灯的根因推断：失败耗时恰等于活体检测轮询耗尽时间）。
    // 这组开关只关遮挡检测与渲染进程后台节流，对本机桌面环境无副作用。
    '--disable-features=CalculateNativeWinOcclusion',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    'scripts/signal-demo-e2e.cjs'
  ],
  {
    cwd: root,
    stdio: 'inherit',
    env
  }
)
if (result.error) {
  console.error('[signal-demo] spawn failed:', result.error.message)
  process.exit(1)
}
process.exit(result.status ?? 1)
