/**
 * README 截图捕获：加载生产构建（out/），启动信号源后逐页导航并保存 PNG。
 * 产物写入 docs/assets/readme/。
 *
 * 运行（需先 npm run build）：
 *   npx electron scripts/capture-readme.cjs
 * 若在设置了 ELECTRON_RUN_AS_NODE 的环境中运行，请先清除该变量，
 * 否则 Electron 会以纯 Node 模式启动（require('electron') 不再是 API）。
 */
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

// 启动真实应用（注册全部特性 + 创建主窗口/闪屏）
require(path.resolve(__dirname, '../out/main/index.js'))

// 统一设备像素比，保证截图尺寸一致（1280x800 逻辑像素）
app.commandLine.appendSwitch('force-device-scale-factor', '1')

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'docs', 'assets', 'readme')
fs.mkdirSync(outDir, { recursive: true })

const js = (win, code) => win.webContents.executeJavaScript(code, true)

async function waitHeader(win, title, timeout = 6000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const h = await js(win, 'document.querySelector(".header > .n-text")?.textContent || ""')
    if (String(h).trim() === title) return true
    await wait(100)
  }
  return false
}

// [hash 路由, 页头标题, 输出文件名, 导航后额外等待 ms, 是否需要先启动源]
// 注：信号分析图表页（频谱/星座图等）需先在工作台启动源且分析消费者就绪才会出数据，
// 轻量捕获下图表易为空，故 README 仅取首页 + 信号源工作台（含实时 IQ 预览）两图。
const targets = [
  ['/', '项目导览', 'home', 1200, false],
  ['/source', '信号源工作台', 'source-workbench', 2600, true]
]

async function capture(win, route, title, file, extraWait, needSource) {
  await js(win, `location.hash = ${JSON.stringify('#' + route)}`)
  const ok = await waitHeader(win, title)
  if (!ok) console.warn(`[capture] header timeout: ${route} (${title})`)
  if (needSource) {
    // 启动本地信号源（SourceEngine → source:frame），分析页据此订阅渲染
    try {
      const r = await js(win, 'window.api.source.start().then((x) => JSON.stringify(x))')
      console.log(`[capture] source.start -> ${r}`)
    } catch (e) {
      console.warn(`[capture] source.start failed: ${e}`)
    }
  }
  await wait(extraWait)
  const img = await win.webContents.capturePage()
  const p = path.join(outDir, file + '.png')
  fs.writeFileSync(p, img.toPNG())
  const size = img.getSize()
  console.log(`[capture] ${route} -> docs/assets/readme/${file}.png (${size.width}x${size.height})`)
}

app.whenReady().then(async () => {
  try {
    await wait(2600) // 等闪屏关闭、主窗口 ready-to-show
    const wins = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())
    const win =
      wins.find((w) => (w.webContents.getURL() || '').includes('renderer/index.html')) || wins[0]
    if (!win) throw new Error('main window not found')

    for (const [route, title, file, extra, needSource] of targets) {
      await capture(win, route, title, file, extra, needSource)
    }

    console.log('[capture] DONE')
    app.exit(0)
  } catch (e) {
    console.error('[capture] FAIL', e && e.stack ? e.stack : String(e))
    app.exit(1)
  }
})
