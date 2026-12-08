// Family prompts: a parent with a placeholder address gives their own email; a parent (or the
// student) gives a missing date of birth, which never overwrites one the school recorded.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'family-test-secret'
const PEOPLE = {
  parent: ['p-1', 'parent_abc@ndovera.local', 'parent', 'school-a', 'Mrs Obi', {}],
  other: ['p-2', 'dad@a.test', 'parent', 'school-a', 'Mr Ade', {}],
  ada: ['s-ada', 'ada@a.test', 'student', 'school-a', 'Ada Obi', {}],
  bola: ['s-bola', 'bola@a.test', 'student', 'school-a', 'Bola Ade', { dateOfBirth: '2014-03-02' }],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?family=${Math.random()}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'p-1', 's-ada', 'school-a', 'x'), ('l2', 'p-2', 's-bola', 'school-a', 'x');`)
  for (const [id, email, role, tenant, name, extra] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active', ...extra })).run()
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const call = async (person, method, path, body) => {
    const [id, , role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call }
}
const settingsOf = (db, key) => JSON.parse(db.db.prepare('SELECT payload FROM settings WHERE studentId = ?').get(key)?.payload || 'null')

test('a missing date of birth is asked for, saved once, never overwritten', async () => {
  const { db, call } = await setup()
  const records = (await call('parent', 'GET', '/api/results/records')).body
  assert.deepEqual(records.students.map(s => [s.name, s.needsBirthday]), [['Ada Obi', true]])
  assert.equal((await call('other', 'GET', '/api/results/records')).body.students[0].needsBirthday, false, 'Bola has one')

  assert.equal((await call('other', 'POST', '/api/results/birthday', { studentId: 's-ada', dateOfBirth: '2015-01-01' })).status, 403, 'not their child')
  assert.equal((await call('parent', 'POST', '/api/results/birthday', { studentId: 's-ada', dateOfBirth: '2999-01-01' })).status, 400)
  assert.equal((await call('parent', 'POST', '/api/results/birthday', { studentId: 's-ada', dateOfBirth: '2015-06-09' })).status, 200)
  assert.equal(settingsOf(db, 'ada@a.test').dateOfBirth, '2015-06-09')
  assert.equal((await call('parent', 'GET', '/api/results/records')).body.students[0].needsBirthday, false)

  // The student can give their own; an existing date is kept.
  const own = await call('bola', 'POST', '/api/results/birthday', { dateOfBirth: '2013-01-01' })
  assert.equal(own.body.unchanged, true)
  assert.equal(settingsOf(db, 'bola@a.test').dateOfBirth, '2014-03-02')
})

test('a parent with a placeholder address gives a real email; their children stay linked', async () => {
  const { db, call } = await setup()
  assert.equal((await call('parent', 'POST', '/api/account/email', { email: 'not-an-email' })).status, 400)
  assert.equal((await call('parent', 'POST', '/api/account/email', { email: 'DAD@a.test' })).status, 409, 'someone else’s')
  const saved = await call('parent', 'POST', '/api/account/email', { email: 'Mum@Example.com' })
  assert.equal(saved.body.email, 'mum@example.com')
  assert.equal(db.db.prepare(`SELECT email FROM users WHERE id = 'p-1'`).get().email, 'mum@example.com')
  assert.equal(settingsOf(db, 'mum@example.com').name, 'Mrs Obi')
  assert.equal(settingsOf(db, 'parent_abc@ndovera.local'), null)
  assert.deepEqual((await call('parent', 'GET', '/api/results/records')).body.students.map(s => s.name), ['Ada Obi'])
  // A real address is not changed here (the school does that).
  assert.equal((await call('parent', 'POST', '/api/account/email', { email: 'other@example.com' })).body.unchanged, true)
  assert.equal((await call('other', 'POST', '/api/account/email', { email: 'x@example.com' })).body.unchanged, true)
})
