import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

// Ami plans from real numbers: each school's current students, past students, teachers, staff and
// parents, counted per school from a kept summary — not the number typed at sign-up.

const SECRET = 'people-counts-secret'
let generation = 0

async function setup() {
  const worker = (await import(`./build/worker.mjs?people-counts=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  for (const statement of readFileSync(new URL('../d1/schema.sql', import.meta.url), 'utf8').split(';')) {
    if (/CREATE TABLE IF NOT EXISTS/i.test(statement)) { try { db.db.exec(statement) } catch {} }
  }
  const now = new Date().toISOString()
  for (const [id, name, registered] of [['school-a', 'Cotter Test Academy', 0], ['school-b', 'Mighty Test School', 120]]) {
    db.db.prepare(`INSERT INTO tenants (id, school_name, school_slug, owner_name, owner_email, owner_phone, plan_key, requested_subdomain, website_domain, status, approval_status, payment_status, website_status, setup_fee_cents, student_fee_cents, student_count, created_at, updated_at, activated_at)
      VALUES (?, ?, ?, 'Owner', ?, '', 'growth', ?, ?, 'active', 'approved', 'paid', 'active', 0, 50000, ?, ?, ?, ?)`).run(id, name, id, `owner@${id}.test`, id, `${id}.ndovera.com`, registered, now, now, now)
  }
  const add = (id, role, tenant, status = 'active') => db.db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').run(id, `${id}@x.test`, id, role, tenant, status)
  for (let i = 0; i < 7; i += 1) add(`a-s${i}`, 'student', 'school-a')
  add('a-s-null', 'student', 'school-a', null)
  add('a-gone', 'student', 'school-a', 'inactive')
  add('a-grad', 'student', 'school-a', 'graduated')
  add('a-t1', 'teacher', 'school-a'); add('a-t2', 'Teacher', 'school-a')
  add('a-acc', 'accountant', 'school-a'); add('a-own', 'owner', 'school-a'); add('a-left', 'teacher', 'school-a', 'inactive')
  add('a-p1', 'parent', 'school-a'); add('a-p2', 'parent', 'school-a')
  for (let i = 0; i < 3; i += 1) add(`b-s${i}`, 'student', 'school-b')
  add('ami-1', 'ami', null)
  await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind('ami-1@x.test', JSON.stringify({ name: 'Ami', email: 'ami-1@x.test', role: 'ami', roles: ['ami'], status: 'active' })).run()
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const call = async (method, path) => {
    const headers = { Authorization: `Bearer ${await sign({ id: 'ami-1', email: 'ami-1@x.test', role: 'ami', roles: ['ami'], name: 'Ami', exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)}` }
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call, add }
}

test('the schools list shows each school’s real current students, and totals for planning', async () => {
  const { db, call, add } = await setup()
  let prepared = 0
  const prepare = db.prepare.bind(db)
  db.prepare = sql => { prepared += 1; return prepare(sql) }
  const result = await call('GET', '/api/ami/tenants')
  assert.equal(result.status, 200)
  assert.ok(prepared < 50, `the schools list stays inside 50 queries (used ${prepared})`)
  const a = result.body.tenants.find(t => t.id === 'school-a')
  const b = result.body.tenants.find(t => t.id === 'school-b')
  assert.equal(a.studentCount, 8, 'active and status-less students count; turned-off and graduated do not')
  assert.equal(a.registeredStudentCount, 0)
  assert.deepEqual({ ...a.people, updatedAt: undefined, tenantId: undefined }, { students: 8, pastStudents: 2, teachers: 2, staff: 4, pastStaff: 1, parents: 2, updatedAt: undefined, tenantId: undefined })
  assert.equal(b.studentCount, 3, 'the number typed at sign-up (120) is not shown as students')
  assert.deepEqual(result.body.summary.people, { students: 11, pastStudents: 2, teachers: 2, staff: 4, pastStaff: 1, parents: 2 })

  // A new student shows after a refresh (or within half an hour without one).
  add('a-new', 'student', 'school-a')
  assert.equal((await call('GET', '/api/ami/tenants')).body.tenants.find(t => t.id === 'school-a').studentCount, 8, 'kept for half an hour')
  assert.equal((await call('GET', '/api/ami/tenants?refresh=1')).body.tenants.find(t => t.id === 'school-a').studentCount, 9)

  const analytics = await call('GET', '/api/ami/platform-analytics')
  assert.equal(analytics.body.totals.studentsActive, 12)
  assert.equal(analytics.body.totals.staffActive, 4)
  assert.equal(analytics.body.totals.parents, 2)
})

test('counting a school uses the users index for that school only', async () => {
  const { db } = await setup()
  // The index production has (created by ensureUsersTable in index.ts).
  db.db.exec(`CREATE INDEX IF NOT EXISTS idx_users_tenant_role_status_name ON users(tenantId, role, status, name)`)
  const plan = db.db.prepare(`EXPLAIN QUERY PLAN SELECT lower(trim(coalesce(role, ''))) AS role, lower(trim(coalesce(status, ''))) AS status, COUNT(*) AS n FROM users WHERE tenantId = ? GROUP BY 1, 2`).all('school-a')
  const detail = plan.map(row => row.detail).join(' | ')
  assert.match(detail, /USING (COVERING )?INDEX/i, detail)
  assert.doesNotMatch(detail, /SCAN users(?! USING)/i, detail)
})
