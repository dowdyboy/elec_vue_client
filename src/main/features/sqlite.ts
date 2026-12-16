/**
 * 【特性】SQLite 数据库（better-sqlite3 引擎 —— Win7 分支实现）
 * 【API】better-sqlite3（prepare/run/get/all，与主分支 node:sqlite 的 API 风格一致）
 * 【复制】1. 安装依赖：npm i better-sqlite3（原生模块须针对目标 Electron ABI 重编译：
 *            本工程 postinstall 的 electron-builder install-app-deps 已自动处理）
 *         2. 复制本文件到新工程 src/main/features/sqlite.ts
 *         3. 在 index.ts 中调用 registerSqlite()
 *         4. 渲染进程调用 window.api.db.*
 * 【Win7 分支说明】主分支用内置 node:sqlite（Node 22.13+ 自带，Electron 45 ✓）；
 *         本分支为 Electron 22（Node 16.17），没有 node:sqlite 模块，
 *         故以 better-sqlite3 9.x（V8 链接、针对 Electron 22 ABI 编译）实现。
 *         两者底层同为 SQLite，prepare/run/get/all 一一对应，
 *         教学重点（参数化查询/事务/注入对比）完全不变；
 *         仅 db:benchmark 返回的 engine 标签不同。详见 docs/25 与 WIN7.md。
 * 【教学重点】
 *         - 参数化查询（? 占位）防 SQL 注入 —— 见 db:search 的 safe/unsafe 对比
 *         - 事务（BEGIN/COMMIT/ROLLBACK）保证原子性 —— 见 db:transaction
 *         - 数据文件位于 userData/app.db（应用私有数据目录）
 */

import Database from 'better-sqlite3'
import { app, ipcMain } from 'electron'
import { join } from 'path'

/** 数据库实例（模块级单例） */
let db: Database.Database | null = null

/**
 * 启动兼容性自检：better-sqlite3 是原生模块，必须针对 Electron 22 的 ABI 重编译
 * （主分支的 node:sqlite 则相反——Node 16 根本没有该内置模块）。这里把
 * "运行期摸不着头脑的崩溃/TypeError"变成可操作的失败指引。
 */
function assertSqliteApi(): void {
  const problems: string[] = []
  if (typeof Database !== 'function') problems.push('better-sqlite3 默认导出不是构造函数')
  for (const method of ['prepare', 'exec', 'close'] as const) {
    if (typeof (Database.prototype as unknown as Record<string, unknown>)[method] !== 'function') {
      problems.push(`better-sqlite3 Database.${method} 方法不存在`)
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `better-sqlite3 API 与预期不符（${problems.join('；')}）。` +
        '原生模块可能未针对 Electron 22 ABI 编译，' +
        '请执行 npm run postinstall（electron-builder install-app-deps）或手动 npx electron-rebuild。'
    )
  }
}

export function registerSqlite(): void {
  assertSqliteApi()

  // ── 初始化：打开数据库 + WAL 模式 + 建示例表 ──
  const dbPath = join(app.getPath('userData'), 'app.db')
  db = new Database(dbPath)
  db.exec('PRAGMA journal_mode = WAL') // WAL：读写并发性能好
  db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    )
  `)
  // 性能基准专用表（独立于 notes，避免污染演示数据）
  db.exec(
    'CREATE TABLE IF NOT EXISTS bench (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, content TEXT, n INTEGER)'
  )

  // 退出时关闭数据库（will-quit 在 quitGuard 确认之后；取消退出不关库）
  app.on('will-quit', () => {
    db?.close()
    db = null
  })

  // ── ① 笔记 CRUD（全部参数化查询，防注入）──
  ipcMain.handle('db:list', () => {
    return db!.prepare('SELECT * FROM notes ORDER BY id DESC').all()
  })

  ipcMain.handle('db:add', (_e, note: { title: string; content: string }) => {
    const result = db!
      .prepare('INSERT INTO notes (title, content) VALUES (?, ?)')
      .run(note.title, note.content)
    return { id: Number(result.lastInsertRowid) }
  })

  ipcMain.handle('db:update', (_e, note: { id: number; title: string; content: string }) => {
    db!
      .prepare('UPDATE notes SET title = ?, content = ? WHERE id = ?')
      .run(note.title, note.content, note.id)
    return true
  })

  ipcMain.handle('db:delete', (_e, id: number) => {
    db!.prepare('DELETE FROM notes WHERE id = ?').run(id)
    return true
  })

  // ── ② SQL 执行器（教学实验区，拦截危险语句）──
  ipcMain.handle('db:execute', (_e, sql: string) => {
    const trimmed = sql.trim()
    if (!/^(SELECT|INSERT|UPDATE|DELETE)\b/i.test(trimmed)) {
      return { ok: false, error: '仅允许 SELECT / INSERT / UPDATE / DELETE（防止误操作）' }
    }
    try {
      const stmt = db!.prepare(trimmed)
      if (/^SELECT\b/i.test(trimmed)) {
        return { ok: true, rows: stmt.all() }
      }
      const result = stmt.run()
      return {
        ok: true,
        // dangerous: 写操作会修改数据，渲染进程需二次确认
        dangerous: true,
        changes: Number(result.changes),
        lastInsertRowid: Number(result.lastInsertRowid)
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  // ── ③ 事务演示：批量插入要么全部成功，要么全部回滚 ──
  ipcMain.handle('db:transaction', () => {
    db!.exec('BEGIN')
    try {
      const stmt = db!.prepare('INSERT INTO notes (title, content) VALUES (?, ?)')
      stmt.run('事务记录 1', '批量插入第 1 条')
      stmt.run('事务记录 2', '批量插入第 2 条')
      stmt.run('事务记录 3', '批量插入第 3 条')
      db!.exec('COMMIT')
      return { ok: true, inserted: 3 }
    } catch (error) {
      db!.exec('ROLLBACK')
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  // ── ④ 搜索（注入对比：safe 参数化 vs unsafe 字符串拼接）──
  ipcMain.handle('db:search', (_e, keyword: string, safe: boolean) => {
    if (safe) {
      // ✅ 正确：参数化查询，? 占位由 SQLite 转义
      return db!.prepare('SELECT * FROM notes WHERE title LIKE ?').all(`%${keyword}%`)
    }
    // ❌ 错误示范：字符串拼接（教学演示 SQL 注入漏洞）
    // 输入 ' OR '1'='1 即可绕过条件查询全部数据
    return db!.prepare(`SELECT * FROM notes WHERE title LIKE '%${keyword}%'`).all()
  })

  // ── ⑤ 数据库信息 ──
  ipcMain.handle('db:info', () => {
    const tables = db!.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
      name: string
    }[]
    const count = db!.prepare('SELECT COUNT(*) AS total FROM notes').get() as { total: number }
    return { dbPath, tables: tables.map((t) => t.name), total: count.total }
  })

  // ── ⑥ 性能基准（与 betterSqlite.ts 的同名基准对比，见"第三方 SQLite"页）──
  ipcMain.handle('db:benchmark', (_e, rows: number) => {
    const n = Math.min(50000, Math.max(1, Math.floor(rows) || 1000))
    db!.exec('DELETE FROM bench')
    const stmt = db!.prepare('INSERT INTO bench (title, content, n) VALUES (?, ?, ?)')
    // 单事务批量插入计时（事务是批量写入性能的关键）
    db!.exec('BEGIN')
    const t0 = process.hrtime.bigint()
    for (let i = 0; i < n; i++) stmt.run(`记录 ${i}`, `内容 ${i}`, i)
    db!.exec('COMMIT')
    const t1 = process.hrtime.bigint()
    // 全表聚合查询计时
    const result = db!.prepare('SELECT COUNT(*) AS c FROM bench').get() as { c: number }
    const t2 = process.hrtime.bigint()
    return {
      engine: 'better-sqlite3（Win7 分支：Node 16 无 node:sqlite）',
      rows: n,
      insertMs: Number(t1 - t0) / 1e6,
      queryMs: Number(t2 - t1) / 1e6,
      total: Number(result.c)
    }
  })
}
