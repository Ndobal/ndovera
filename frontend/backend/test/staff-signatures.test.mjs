// Staff signatures: each member of staff uploads their own (Owner/HoS/ICT may set one for staff),
// and results carry the class teacher's and the head's as they are at publishing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'signature-test-secret'
let generation = 0
const PEOPLE = {
  owner: ['own', 'own@a.test', 'owner', 'school-a', 'Mr Owner'],
  hos: ['hos', 'hos@a.test', 'hos', 'school-a', 'Mrs Head'],
  teacher: ['t-1', 't1@a.test', 'teacher', 'school-a', 'Mrs Patience'],
  other: ['t-2', 't2@a.test', 'teacher', 'school-a', 'Mr Other'],
  student: ['s-1', 's1@a.test', 'student', 'school-a', 'Ada'],
}
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])

async function setup() {
  const worker = (await import(`./build/worker.mjs?signatures=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT); INSERT INTO tenants VALUES ('school-a', 'A');
    INSERT INTO classes (id, tenantId, name, arm, classTeacherId) VALUES ('pn1', 'school-a', 'Pre-Nursery 1', '', 't-1');`)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active' })).run()
  }
  const store = new Map()
  const env = { APP_DB: db, JWT_SECRET: SECRET, UPLOADS: { put: async (key, value, options) => { store.set(key, { value, options }) }, get: async key => store.get(key) || null } }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const isForm = body instanceof FormData
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(isForm ? {} : { 'Content-Type': 'application/json' }) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call, store }
}
const form = (bytes, type, userId) => { const data = new FormData(); data.append('file', new Blob([bytes], { type }), 'signature'); if (userId) data.append('userId', userId); return data }

test('staff upload their own signature; the Owner, HoS or ICT may set one for a member of staff', async () => {
  const { call, store } = await setup()
  assert.equal((await call('teacher', 'POST', '/api/staff/signature', form(PNG, 'application/pdf'))).status, 400)
  assert.equal((await call('teacher', 'POST', '/api/staff/signature', form(new Uint8Array(301 * 1024), 'image/png'))).status, 400)
  const mine = await call('teacher', 'POST', '/api/staff/signature', form(PNG, 'image/png'))
  assert.equal(mine.status, 200, JSON.stringify(mine.body))
  assert.match(mine.body.url, /^\/files\/signatures\/school-a\/[0-9a-f]{32}\.png$/)
  assert.ok(store.has(mine.body.url.replace('/files/', '')))
  assert.equal((await call('teacher', 'GET', '/api/staff/signature')).body.url, mine.body.url)

  // Not another person's — unless Owner, HoS or ICT; and only for staff.
  assert.equal((await call('teacher', 'POST', '/api/staff/signature', form(PNG, 'image/png', 't-2'))).status, 403)
  assert.equal((await call('owner', 'POST', '/api/staff/signature', form(PNG, 'image/jpeg', 't-2'))).status, 200)
  assert.equal((await call('hos', 'GET', '/api/staff/signature?userId=t-2')).body.name, 'Mr Other')
  assert.equal((await call('owner', 'POST', '/api/staff/signature', form(PNG, 'image/png', 's-1'))).status, 400)
  assert.equal((await call('owner', 'DELETE', '/api/staff/signature?userId=t-2')).status, 200)
  assert.equal((await call('hos', 'GET', '/api/staff/signature?userId=t-2')).body.url, '')
})

test('results carry the class teacher\'s signature and the head\'s (HoS first, else the Owner)', async () => {
  const { db, call } = await setup()
  const { resultSignatures } = await import('./build/staffSignatures.mjs')
  await call('teacher', 'POST', '/api/staff/signature', form(PNG, 'image/png'))
  const hosSigned = await call('hos', 'POST', '/api/staff/signature', form(PNG, 'image/png'))
  const signed = await resultSignatures(db, 'school-a', 'pn1')
  assert.deepEqual([signed.classTeacher.name, signed.head.name, signed.head.title], ['Mrs Patience', 'Mrs Head', 'Head of School'])
  assert.ok(signed.classTeacher.url)
  assert.equal(signed.head.url, hosSigned.body.url)
  // No HoS: the Owner signs, as Proprietor; no image yet leaves the line for a pen.
  db.db.exec(`UPDATE users SET status = 'inactive' WHERE id = 'hos'`)
  const owner = (await resultSignatures(db, 'school-a', 'pn1')).head
  assert.deepEqual([owner.name, owner.title, owner.url], ['Mr Owner', 'Proprietor', ''])
})
