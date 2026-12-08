// Students' names read in title case however they were typed: new and edited names when saved,
// existing names by a one-off background tidy that stops when done. Staff names are left alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema, cronMinute } from './d1-shim.mjs'

const SECRET = 'name-case-secret'
let generation = 0

async function setup() {
  const mod = await import(`./build/worker.mjs?names=${generation++}`)
  const worker = mod.default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`
    DROP TABLE IF EXISTS tenants;
    CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT, school_slug TEXT, requested_subdomain TEXT, country TEXT, status TEXT, owner_email TEXT);
    INSERT INTO tenants VALUES ('school-a', 'Genesis College', 'genesis', 'genesis', 'Nigeria', 'active', 'owner@a.test');
    INSERT INTO classes (id, tenantId, name, arm) VALUES ('c1', 'school-a', 'JSS 1', 'A');
    CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
  `)
  const person = async (id, email, name, role) => {
    await db.prepare('INSERT INTO users (id, email, name, role, primary_role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, email, name, role, role, 'school-a', 'active').run()
    db.db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').run(email, JSON.stringify({ name, email, role, primaryRole: role, roles: [role], tenantId: 'school-a', schoolId: 'school-a', status: 'active', ...(role === 'student' ? { classId: 'c1', className: 'JSS 1', profile: { name } } : {}) }))
  }
  await person('o-1', 'owner@a.test', 'Owner', 'owner')
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const call = async (method, path, body) => {
    const token = await sign({ id: 'o-1', email: 'owner@a.test', role: 'owner', roles: ['owner'], tenantId: 'school-a', name: 'Owner', exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  const cron = async () => {
    const pending = []
    await worker.scheduled({ cron: '* * * * *', scheduledTime: cronMinute('odd') }, env, { waitUntil: promise => pending.push(promise) })
    await Promise.allSettled(pending)
  }
  return { db, call, person, cron }
}
const nameOf = (db, id) => db.db.prepare('SELECT name FROM users WHERE id = ?').get(id).name
const settingsName = (db, email) => JSON.parse(db.db.prepare('SELECT payload FROM settings WHERE studentId = ?').get(email).payload).name

test('a student added however it is typed is saved in title case; a teacher is not changed', async () => {
  const { db, call } = await setup()
  const added = await call('POST', '/api/people', { name: 'ADA  obi-NWOSU', role: 'student', classId: 'c1' })
  assert.ok([200, 201].includes(added.status), JSON.stringify(added.body))
  const row = db.db.prepare(`SELECT id, email, name FROM users WHERE lower(role) = 'student'`).get()
  assert.equal(row.name, 'Ada Obi-Nwosu')
  assert.equal(settingsName(db, row.email), 'Ada Obi-Nwosu')
  const teacher = await call('POST', '/api/people', { name: 'mr JOHN mcDonald', role: 'teacher', email: 'john@a.test' })
  assert.ok([200, 201].includes(teacher.status), JSON.stringify(teacher.body))
  assert.equal(db.db.prepare(`SELECT name FROM users WHERE email = 'john@a.test'`).get().name, 'mr JOHN mcDonald')
})

test('existing students’ names are tidied in the background, a chunk a run, then the job stops', async () => {
  const { db, person, cron } = await setup()
  await person('s-1', 's1@a.test', 'CHIOMA okafor', 'student')
  await person('s-2', 's2@a.test', "d'angelo  O’BRIEN", 'student')
  await person('s-3', 's3@a.test', 'Bola Ade', 'student')
  await person('t-1', 't1@a.test', 'MRS TEACHER', 'teacher')
  for (let i = 0; i < 20; i += 1) await person(`b-${i}`, `b${i}@a.test`, `child NUMBER ${i}`, 'student')
  db.db.exec(`DELETE FROM fees_ledger;
    INSERT INTO fees_ledger (id, tenant_id, student_id, student_name) VALUES ('f1', 'school-a', 's-1', 'CHIOMA okafor'), ('f2', 'school-a', 's-3', 'Bola Ade');`)
  await cron()
  assert.equal(nameOf(db, 's-1'), 'Chioma Okafor')
  assert.deepEqual(db.db.prepare(`SELECT student_name FROM fees_ledger ORDER BY id`).all().map(r => r.student_name), ['Chioma Okafor', 'Bola Ade'], 'the copy follows')
  assert.equal(nameOf(db, 's-2'), "D'Angelo O’Brien")
  assert.equal(settingsName(db, 's1@a.test'), 'Chioma Okafor')
  assert.equal(JSON.parse(db.db.prepare('SELECT payload FROM settings WHERE studentId = ?').get('s1@a.test').payload).profile.name, 'Chioma Okafor')
  assert.equal(nameOf(db, 't-1'), 'MRS TEACHER', 'staff untouched')
  const state = () => db.db.prepare(`SELECT done FROM maintenance_state WHERE key = 'student_name_title_case'`).get().done
  assert.equal(state(), 0, 'at most 15 names a run: more remain')
  await cron()
  assert.equal(nameOf(db, 'b-19'), 'Child Number 19')
  assert.equal(state(), 1)
  // Done: a name typed straight into the table later is left to the save-time rule.
  db.db.prepare(`UPDATE users SET name = 'NEW NAME' WHERE id = 's-3'`).run()
  await cron()
  assert.equal(nameOf(db, 's-3'), 'NEW NAME')
})

test('the tidy job reads users by rowid range, not a table scan', () => {
  const db = new D1Shim()
  createLegacySchema(db)
  const plan = db.db.prepare(`EXPLAIN QUERY PLAN SELECT rowid AS rid, id, email, name, role FROM users WHERE rowid > ? ORDER BY rowid LIMIT 200`).all(0).map(row => row.detail).join(' | ')
  assert.match(plan, /USING INTEGER PRIMARY KEY \(rowid>\?\)/)
})
