# Win7 分支说明（win7）

本分支是主分支（master）的 **Win7 兼容维护线**：面向 Windows 7 / Windows 10 部署场景，功能与主分支保持一致。

## 为什么单独分支

Electron 自 23 起结束对 Windows 7/8/8.1 的支持（Chromium 弃用政策），能跑在 Win7 上的最后一个大版本是
**Electron 22**（22.3.27，Chromium 108 + Node 16.17.1；官方支持已于 2023 年结束）。
主分支跟随最新 Electron（当前 45），本分支固定在 22.3.27。

## 版本固定

| 依赖                                             | 本分支                                          | 主分支       |
| ------------------------------------------------ | ----------------------------------------------- | ------------ |
| electron                                         | **22.3.27**（精确固定）                         | 45.x         |
| better-sqlite3                                   | **9.6.0**（V8 链接，针对 Electron 22 ABI 编译） | 13.x（NAPI） |
| 其余（vite / electron-vite / vitest / eslint …） | 与主分支相同                                    | —            |

- better-sqlite3 13.x 要求 NAPI 10，Electron 22（Node 16.17）不支持——加载即硬崩溃（实测）。
  本分支降级 9.6.0 并针对 Electron 22 ABI 源码编译：
  `npx electron-rebuild --version 22.3.27 --only better-sqlite3 --build-from-source`
  （electron-builder 的 postinstall `install-app-deps` 亦会处理）。
- Electron 二进制的 postinstall 可能被 npm ≥ 11.21 的脚本审批机制拦截：
  `npm install-scripts approve electron` 后重跑；若 install.js 因 extract-zip 与 Node 26
  的兼容问题解压不完整，可手动把缓存 zip 解压进 `node_modules/electron/dist`
  并写入 `path.txt`（内容 `electron.exe`）。

## 与主分支的代码差异（均为"era 适配的干净实现"，无双路径兼容代码）

| 文件                                       | 主分支（Electron 45）                   | 本分支（Electron 22）                                                      | 原因                                                 |
| ------------------------------------------ | --------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------- |
| `src/main/features/clipboard.ts`           | 异步 API（ClipboardItem + MIME）        | 同步 API（readHTML/writeHTML/readImage/writeImage）                        | Electron 45 起 clipboard 改为 Web 标准异步           |
| `src/main/features/safeStorage.ts`         | encryptStringAsync / decryptStringAsync | 同步 encryptString / decryptString；getSelectedStorageBackend（27+）加守卫 | 异步版与 backend API 均为新引入                      |
| `src/main/features/protocol.ts`            | WebContentsView（30+）                  | BrowserView                                                                | WebContentsView 30+ 才有；22 上 BrowserView 尚未废弃 |
| `src/main/features/protocolContent.ts`     | protocol.handle（25+）                  | interceptBufferProtocol                                                    | 旧 API 无法设置响应头 / 404 状态码                   |
| `src/main/features/sqlite.ts`              | node:sqlite（Node 22.13+ 内置）         | better-sqlite3 9.x                                                         | Node 16 无 node:sqlite                               |
| `src/main/features/network.ts`             | net.resolveHost（30+）                  | dns.lookup                                                                 | resolveHost 30+ 才有                                 |
| `src/main/features/glassEffect.ts`         | setBackgroundMaterial（26+，Win11）     | 直接返回"不支持"                                                           | 22 无此 API                                          |
| `src/preload/index.ts`                     | webUtils.getPathForFile（32+）          | File.path                                                                  | webUtils 32+ 才有；File.path 32+ 被移除              |
| `electron.vite.config.ts`                  | Vite 默认 target                        | `build.target = 'chrome108'`                                               | Chromium 108                                         |
| DatabasePage / BetterSqlitePage / HomePage | node:sqlite 文案                        | better-sqlite3 文案 +【Win7 分支】说明                                     | 与实际引擎一致                                       |

**IPC 通道与返回值契约与主分支完全一致**，渲染进程页面对两分支的主进程实现均兼容。

## 已知差异与限制

1. **自定义协议内容页（SessionPage ③）**：interceptBufferProtocol 加不了 CORS 响应头，
   跨源 fetch（如 dev 的 `http://localhost:5173` → `elec-fs://`）会被拦截；同源加载不受影响。
   且无法返回 404 状态码（返回 200 + 说明文本）。
2. **毛玻璃效果**：setBackgroundMaterial 需 Electron 26+ 与 Win11；本分支直接返回不支持提示。
3. **串口页**：Electron 22 的类型定义与运行时均含 setDevicePermissionHandler / select-serial-port，
   页面可用；但真实硬件收发需在 Win7 实机验证（CI 不覆盖）。
4. **视觉回归（test:visual）不在本分支运行**：基线图由主分支 Chromium 156 生成，
   本分支 Chromium 108 渲染引擎不同。UI 正确性以 smoke 截图 + section-sweep 验证；
   实测 10 个组件在 Chromium 108 下渲染正确（含 color-mix 样式，见 smoke.png）。
5. **安全**：Electron 22 / Chromium 108 已无官方安全补丁（2023 年 EOL），Win7 本身亦 EOL——
   本分支仅建议用于**内网 / 隔离环境**部署。

## 构建与验证（2026-12-16 实测：Node 26.15.0 + Electron 22.3.27）

```powershell
npm install                 # Electron postinstall 被拦截时：npm install-scripts approve electron 后重跑
npm run typecheck           # tsc + vue-tsc（Electron 22 类型定义）
npm run lint && npm run format:check
npm test                    # 420/420
npm run build               # vite 8（chrome108）+ electron-vite 6
node scripts/run-section-sweep.mjs   # 43 页 0 控制台错误
node scripts/run-source-ipc-e2e.mjs  # 源/分析 IPC 链路
node scripts/run-signal-pages-e2e.mjs && node scripts/run-signal-demo-e2e.mjs
npm run test:smoke          # 10 组件 PNG 导出 + 截图（playground/dist/smoke.png）
npm run build:win           # NSIS 安装包（NSIS 安装器本身兼容 Win7）
```

## 维护策略

- **功能冻结**：新功能只进主分支；本分支只同步 bug 修复与安全补丁。
- **同步方式**：`git checkout win7 && git merge master`（或 cherry-pick）；
  冲突集中在上表"代码差异"文件，解决时保留本分支的 Electron 22 实现。
- 同步后重跑"构建与验证"清单；发 Win7 安装包前在真实 Win7 机器做一轮实机回归（重点：串口页、安装/卸载）。
