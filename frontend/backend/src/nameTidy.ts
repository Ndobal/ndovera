// One-off: existing students' names into title case ("ADA OBI" → "Ada Obi"), a little at a time
// in the cron's spare minute until every account has been seen, then never again. New names are
// title-cased when saved (db.ts upsertSettings and the users writes), so this only catches up.
//
// Cost: the users table is read once in total, 200 rows a run in rowid order (a primary-key range
// scan); at most 15 names changed a run (one settings read, two writes each, in one batch). The
// current copies kept in enrolments, the fees ledger and practice profiles follow (one indexed
// statement per table and school). Receipts and published results keep the name they were issued in.

import { titleCaseName } from './db'

const KEY = 'student_name_title_case'
const ROWS = 200
const MAX_CHANGES = 15
let finished = false

export async function tidyStudentNamesTick(db: D1Database) {
  if (finished) return { done: true, changed: 0 }
  await db.prepare(`CREATE TABLE IF NOT EXISTS maintenance_state (key TEXT PRIMARY KEY, cursor INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, updated_at TEXT)`).run()
  const state = await db.prepare(`SELECT cursor, done FROM maintenance_state WHERE key = ?`).bind(KEY).first() as Record<string, any> | null
  if (Number(state?.done) === 1) { finished = true; return { done: true, changed: 0 } }
  const after = Number(state?.cursor || 0)
  const rows = ((await db.prepare(`SELECT rowid AS rid, id, email, name, role, tenantId FROM users WHERE rowid > ? ORDER BY rowid LIMIT ?`).bind(after, ROWS).all()).results || []) as Record<string, any>[]

  const changes: Array<{ id: string, email: string, name: string, tenantId: string }> = []
  let cursor = after
  for (const row of rows) {
    if (String(row.role || '').trim().toLowerCase() === 'student') {
      const name = titleCaseName(row.name)
      if (name && name !== String(row.name || '')) {
        if (changes.length >= MAX_CHANGES) break
        changes.push({ id: String(row.id), email: String(row.email || ''), name, tenantId: String(row.tenantId || '') })
      }
    }
    cursor = Number(row.rid)
  }
  const done = rows.length < ROWS && cursor === Number(rows[rows.length - 1]?.rid ?? after)

  const statements: D1PreparedStatement[] = []
  if (changes.length) {
    const keys = [...new Set(changes.flatMap(change => [change.email, change.id]).filter(Boolean))]
    const settings = ((await db.prepare(`SELECT studentId, payload FROM settings WHERE studentId IN (${keys.map(() => '?').join(', ')})`).bind(...keys).all().catch(() => ({ results: [] }))).results || []) as Record<string, any>[]
    for (const change of changes) {
      statements.push(db.prepare(`UPDATE users SET name = ? WHERE id = ?`).bind(change.name, change.id))
      const row = settings.find(s => s.studentId === change.email) || settings.find(s => s.studentId === change.id)
      if (!row) continue
      try {
        const payload = JSON.parse(String(row.payload || '{}'))
        const profile = payload.profile && typeof payload.profile === 'object' ? { ...payload.profile, ...(typeof payload.profile.name === 'string' ? { name: titleCaseName(payload.profile.name) } : {}) } : payload.profile
        statements.push(db.prepare(`UPDATE settings SET payload = ? WHERE studentId = ?`).bind(JSON.stringify({ ...payload, name: change.name, ...(profile ? { profile } : {}) }), row.studentId))
      } catch { /* an unreadable settings row is left as it is */ }
    }
  }
  if (changes.length) {
    const tables = new Set((((await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('session_enrollments', 'fees_ledger', 'practice_profiles')`).all().catch(() => ({ results: [] }))).results || []) as Record<string, any>[]).map(row => String(row.name)))
    const byTenant = new Map<string, string[]>()
    for (const change of changes) byTenant.set(change.tenantId, [...(byTenant.get(change.tenantId) || []), change.id])
    for (const [tenantId, ids] of byTenant) {
      const marks = ids.map(() => '?').join(', ')
      for (const table of ['session_enrollments', 'fees_ledger']) {
        if (tables.has(table)) statements.push(db.prepare(`UPDATE ${table} SET student_name = (SELECT name FROM users WHERE users.id = ${table}.student_id) WHERE tenant_id = ? AND student_id IN (${marks})`).bind(tenantId, ...ids))
      }
      if (tables.has('practice_profiles')) statements.push(db.prepare(`UPDATE practice_profiles SET student_name = (SELECT name FROM users WHERE users.id = practice_profiles.student_id) WHERE student_id IN (${marks})`).bind(...ids))
    }
  }
  statements.push(db.prepare(`INSERT INTO maintenance_state (key, cursor, done, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET cursor = excluded.cursor, done = excluded.done, updated_at = excluded.updated_at`)
    .bind(KEY, cursor, done ? 1 : 0, new Date().toISOString()))
  await db.batch(statements)
  if (done) finished = true
  return { done, changed: changes.length }
}

/** Tests: forget the in-memory "finished". */
export function resetNameTidy() { finished = false }
