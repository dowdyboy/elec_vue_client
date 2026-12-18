# 更新日志 / Changelog

本文件记录本工程的显著变更。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

发布流程：修改 `package.json` 的 `version` → 在本文件补充条目 → 打 `vX.Y.Z` tag 并推送，
`.github/workflows/release.yml` 会自动在 Windows / macOS / Linux 打包并发布到 GitHub Releases
（`publish.provider: github`，应用内 electron-updater 据此检查/下载/安装更新）。

## [Unreleased]

### 新增

- **自动发布**：新增 `.github/workflows/release.yml`，打 `v*` tag 即在 Windows / macOS / Linux
  三平台打包并发布到 GitHub Releases；`electron-builder.yml` 的 `publish.provider` 由占位的
  generic(example.com) 改为 `github`，打包后的应用可用 electron-updater 走通
  检查/下载/安装全链路（自动更新教学闭环，见 docs/15）。
- **依赖安全门禁**：CI 新增 `npm audit --omit=dev --audit-level=high`，只审计随应用分发的
  生产依赖，high 及以上即失败。
- **渲染进程沙箱**：主窗口默认 `sandbox: true`（本工程 preload 仅用 contextBridge /
  ipcRenderer / webUtils 等沙箱兼容能力，已实测）。

### 修复

- 依赖安全：`npm audit fix` 修复 1 个 critical（cross-spawn Windows 命令注入）及多个
  high（ws / engine.io 等 DoS）。剩余 devDependencies 构建链漏洞（brace-expansion / tar，
  经 eslint / electron-builder 引入）不随应用分发、修复需破坏性降级，暂不纳入硬门禁。

### 变更

- `electron-builder.yml` Linux 目标移除 `snap`（GitHub Actions 上需 snapcraft/额外配置、
  易失败），保留 AppImage + deb。
