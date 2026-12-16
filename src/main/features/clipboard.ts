/**
 * 【特性】剪贴板（clipboard）
 * 【API】clipboard / ClipboardItem
 * 【复制】1. 复制本文件到新工程 src/main/features/clipboard.ts
 *         2. 在 index.ts 中调用 registerClipboard()
 *         3. 渲染进程调用 window.api.clipboard.*
 * 【说明】Electron 的 clipboard 在渲染进程也可直接用 navigator.clipboard，
 *         但通过 IPC 封装可以获得：读写 HTML 富文本、图片、额外格式，
 *         并统一权限管理（见 security.ts 的权限策略）。
 * 【Electron 45 注意】clipboard 已改为 Web 标准异步 API：readText/writeText 返回
 *         Promise，HTML/图片经 ClipboardItem + MIME 类型读写（旧的 readHTML/
 *         writeHTML/readImage/writeImage 已移除）。本文件的 IPC handler 相应改为
 *         async，但对外通道名与返回值约定保持不变，渲染进程无需改动。
 */

import { clipboard, ipcMain, ClipboardItem } from 'electron'

export function registerClipboard(): void {
  // ── 纯文本 ──
  ipcMain.handle('clipboard:readText', () => clipboard.readText())
  ipcMain.handle('clipboard:writeText', async (_e, text: string) => {
    await clipboard.writeText(text ?? '')
    return true
  })

  // ── HTML 富文本（复制到 Word/WPS 等可保留格式）──
  ipcMain.handle('clipboard:readHtml', async () => {
    for (const item of await clipboard.read()) {
      if (item.types.includes('text/html')) {
        const blob = await item.getType('text/html')
        if (blob instanceof Blob) return await blob.text()
      }
    }
    return ''
  })
  ipcMain.handle('clipboard:writeHtml', async (_e, html: string) => {
    await clipboard.write([new ClipboardItem({ 'text/html': html ?? '' })])
    return true
  })

  // ── 图片（渲染进程传 dataURL，主进程转 Blob 写入）──
  ipcMain.handle('clipboard:readImage', async () => {
    for (const item of await clipboard.read()) {
      for (const type of item.types) {
        if (!type.startsWith('image/')) continue
        const blob = await item.getType(type)
        if (blob instanceof Blob) {
          const b64 = Buffer.from(await blob.arrayBuffer()).toString('base64')
          return `data:${type};base64,${b64}`
        }
      }
    }
    return ''
  })
  ipcMain.handle('clipboard:writeImage', async (_e, dataUrl: string) => {
    const [head, payload] = (dataUrl ?? '').split(',')
    const mime = head.startsWith('data:') ? head.slice(5).split(';')[0] || 'image/png' : 'image/png'
    const blob = new Blob([Buffer.from(payload ?? '', 'base64')], { type: mime })
    await clipboard.write([new ClipboardItem({ [mime]: blob })])
    return true
  })

  // ── 清空 ──
  ipcMain.handle('clipboard:clear', () => {
    clipboard.clear()
    return true
  })
}
