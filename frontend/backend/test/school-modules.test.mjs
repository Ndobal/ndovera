// The features a school uses: everything on except Hostel; the Owner or Head of School turn
// features off (a fees-only school) and on again; a feature that is off leaves the sidebar and
// its routes refuse that school, but not another school.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'modules-test-secret'
const PEOPLE = {
  owner: ['o-1', 'owner@a.test', 'owner', 'school-a', 'Mrs Owner'],
  head: ['h-1', 'head@a.test', 'hos', 'school-a', 'Dr Head'],
  ict: ['i-1', 'ict@a.test', 'ict', 'school-a', 'Ms ICT'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  otherOwner: ['o-2', 'owner@b.test', 'owner', 'school-b', 'Other Owner'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?modules=${Math.random()}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active' })).run()
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call }
}

test('a fees-only school turns everything else off; those pages leave the sidebar and their routes refuse; hostel starts off', async () => {
  const { call } = await setup()
  const first = (await call('parent', 'GET', '/api/school/modules')).body
  assert.equal(first.editable, false)
  assert.equal(first.modules.find(m => m.key === 'hostel').on, false, 'hostel is off until a school has boarders')
  assert.deepEqual(first.offPaths, ['hostel'])
  assert.equal((await call('parent', 'GET', '/api/tickets/context')).status, 200)

  assert.equal((await call('ict', 'PUT', '/api/school/modules', { choices: { helpdesk: false } })).status, 403)
  assert.equal((await call('owner', 'PUT', '/api/school/modules', { choices: { nonsense: false } })).status, 400)
  const everythingButFees = Object.fromEntries(first.modules.map(m => [m.key, m.key === 'fees']))
  const saved = await call('head', 'PUT', '/api/school/modules', { choices: everythingButFees })
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  assert.deepEqual(saved.body.modules.filter(m => m.on).map(m => m.key), ['fees'])
  assert.ok(saved.body.offPaths.includes('results') && saved.body.offPaths.includes('helpdesk') && !saved.body.offPaths.includes('fees'))

  const refused = await call('parent', 'GET', '/api/tickets/context')
  assert.equal(refused.status, 403)
  assert.equal(refused.body.featureOff, 'helpdesk')
  assert.match(refused.body.error, /turned off for this school/)
  assert.equal((await call('otherOwner', 'GET', '/api/tickets/context')).status, 200, 'another school is untouched')
  assert.equal((await call('parent', 'GET', '/api/public/verify/NDV-2222-2222-22?format=json')).status, 404, 'public checks are never gated')

  // The school grows: help and complaints back on, and hostel on for its new boarders.
  const grown = (await call('owner', 'PUT', '/api/school/modules', { choices: { helpdesk: true, hostel: true } })).body
  assert.ok(grown.modules.find(m => m.key === 'hostel').on)
  assert.equal((await call('parent', 'GET', '/api/tickets/context')).status, 200)
})
