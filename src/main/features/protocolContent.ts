/**
 * 自定义协议内容（Electron 22 旧 API 版 —— Win7 分支）
 * 【API】protocol.registerSchemesAsPrivileged / protocol.interceptBufferProtocol
 * 【复制】1. 复制本文件到新工程 src/main/features/protocolContent.ts
 *         2. 在 index.ts 的【app ready 之前】调用 registerProtocolSchemes()
 *         3. 在 index.ts 的 whenReady 内调用 registerProtocolContent()
 *         4. 渲染进程可直接 fetch('elec-fs://demo/hello.txt') 读取
 * 【说明】与 docs/16 的"深链接"是两回事：
 *         - 深链接（setAsDefaultProtocolClient）：系统里点击链接唤起应用
 *         - 本模块：应用内部拦截 URL 并返回自定义内容
 *         典型用途：虚拟文件系统、离线资源包、流式数据接口。
 *         注意：registerSchemesAsPrivileged 必须在 app ready 前调用，
 *         且 CSP 需要放行 connect-src（见 index.html）。
 * 【Win7 分支说明】主分支用 protocol.handle（Electron 25+，支持 Response 对象、
 *         自定义响应头与 404 状态码）；本分支（Electron 22）只能用
 *         interceptBufferProtocol，旧 API 回调仅支持 { data, mimeType }：
 *         - 无法设置响应头 → 跨源 fetch（如 dev 的 http://localhost:5173 →
 *           elec-fs://）会被 CORS 拦截，报 "Failed to fetch"
 *         - 无法返回 404 状态码 → 不存在的路径也返回 200 + 说明文本
 *         - 同源加载（iframe/img/loadURL 直连协议）不受影响
 *         详见 WIN7.md。
 */

import { protocol } from 'electron'

/** 自定义协议名 */
const SCHEME = 'elec-fs'

/**
 * ① 声明协议特权（必须在 app ready 之前调用）：
 * standard + secure → 按 https 语义解析 URL（host/pathname 可用）
 * supportFetchAPI → 渲染进程可用 fetch() 请求该协议
 * corsEnabled → 允许跨源 fetch（但旧 API 加不了 ACAO 头，见文件头说明）
 */
export function registerProtocolSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
    }
  ])
}

/** 虚拟文件内容（教学演示）。键名只放 pathname：standard 协议下
 *  elec-fs://demo/hello.txt 的 host=demo、pathname=/hello.txt，二者分离 */
const virtualFiles: Record<string, { type: string; body: string }> = {
  '/hello.txt': {
    type: 'text/plain; charset=utf-8',
    body: '这是来自主进程协议拦截器的虚拟文件内容！\n应用内部拦截 elec-fs:// 协议并返回自定义数据。'
  },
  '/version.json': {
    type: 'application/json',
    body: JSON.stringify({ app: 'Electron 教学项目', version: '1.0.0', protocol: SCHEME }, null, 2)
  }
}

/**
 * ② 注册协议处理器（app ready 之后调用）：
 * Electron 22：interceptBufferProtocol —— 每个请求回调 { data, mimeType }
 */
export function registerProtocolContent(): void {
  protocol.interceptBufferProtocol(SCHEME, (request, callback) => {
    const url = new URL(request.url)
    const file = virtualFiles[url.pathname]
    if (!file) {
      // 旧 API 无法返回 404 状态码 → 200 + 说明文本（主分支 protocol.handle 返回真 404）
      callback({
        data: Buffer.from('404 Not Found（Electron 22 旧协议 API 无法返回 404 状态码）', 'utf-8'),
        mimeType: 'text/plain; charset=utf-8'
      })
      return
    }
    callback({ data: Buffer.from(file.body, 'utf-8'), mimeType: file.type })
  })
}
