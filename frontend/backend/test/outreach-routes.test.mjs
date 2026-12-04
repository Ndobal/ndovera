import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

// Outreach through the real routes with a pretend Zoho: rounds, the test email, and a mailbox
// failure that stops sending without marking any school as failing.

const SECRET = 'outreach-routes-secret'
let generation = 0

async function setup(zoho) {
  const worker = (await import(`./build/worker.mjs?outreach-routes=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, owner_email TEXT)`)
  await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind('ami-1', 'ami@ndovera.test', 'Ami', 'ami', null, 'active').run()
  await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind('ami@ndovera.test', JSON.stringify({ name: 'Ami', email: 'ami@ndovera.test', role: 'ami', roles: ['ami'], status: 'active' })).run()
  const env = { APP_DB: db, JWT_SECRET: SECRET, ZOHO_MAIL_ACCOUNT_ID: '123', ZOHO_MAIL_FROM_ADDRESS: 'hello@ndovera.com', ZOHO_MAIL_CLIENT_ID: 'id', ZOHO_MAIL_CLIENT_SECRET: 'secret', ZOHO_MAIL_REFRESH_TOKEN: 'refresh' }
  const sent = []
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url)
    if (target.startsWith('https://accounts.zoho.com/')) return zoho.token()
    if (target.startsWith('https://mail.zoho.com/')) { const body = JSON.parse(init.body); const response = zoho.send(body.toAddress); if (response.ok) sent.push(body); return response }
    throw new Error(`unexpected fetch ${target}`)
  }
  const call = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${await sign({ id: 'ami-1', email: 'ami@ndovera.test', role: 'ami', roles: ['ami'], name: 'Ami', exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)}` }
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call, sent }
}

const goodZoho = { token: () => new Response(JSON.stringify({ access_token: 't' }), { status: 200 }), send: () => new Response('{}', { status: 200 }) }

test('added addresses are all emailed, a few per request, until none are left', async () => {
  const { call, sent } = await setup(goodZoho)
  const emails = Array.from({ length: 19 }, (_, i) => `office${i}@school${i}.ng`)
  assert.equal((await call('POST', '/api/ami/outreach/prospects', { emails, country: 'NG' })).body.added, 19)
  let remaining = 1
  let rounds = 0
  let total = 0
  while (remaining > 0 && rounds < 10) {
    const result = await call('POST', '/api/ami/outreach/send-now', { ids: [] })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    total += result.body.sent
    remaining = result.body.remaining
    rounds += 1
  }
  assert.equal(total, 19)
  assert.equal(sent.length, 19)
  assert.equal(rounds, 3)
  assert.match(sent[0].content, /Stop these emails/)
  const vault = await call('GET', '/api/ami/outreach/vault')
  assert.equal(vault.body.totals.sent_count, 19)
})

test('when Zoho sign-in fails, sending stops with Zoho’s reason and no school is marked failing', async () => {
  const { call, db } = await setup({ token: () => new Response(JSON.stringify({ error: 'invalid_code' }), { status: 200 }), send: () => new Response('{}', { status: 200 }) })
  await call('POST', '/api/ami/outreach/prospects', { emails: ['a@one.ng', 'b@two.ng'], country: 'NG' })
  const result = await call('POST', '/api/ami/outreach/send-now', { ids: [] })
  assert.equal(result.body.stopped, true)
  assert.match(result.body.reason, /Zoho sign-in failed/)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM prospect_messages`).get().n, 0)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM prospect_schools WHERE status = 'new'`).get().n, 2)
  const testMail = await call('POST', '/api/ami/outreach/test', { to: 'me@ndovera.test' })
  assert.equal(testMail.status, 502)
  assert.match(testMail.body.error, /Zoho sign-in failed/)
})

test('the test email reaches the given address, and a refused address is recorded with Zoho’s words', async () => {
  const { call, sent, db } = await setup({ ...goodZoho, send: to => (to === 'bad@nowhere.ng' ? new Response(JSON.stringify({ data: { moreInfo: 'Invalid recipient address' } }), { status: 400 }) : new Response('{}', { status: 200 })) })
  const testMail = await call('POST', '/api/ami/outreach/test', { to: 'me@ndovera.test' })
  assert.equal(testMail.status, 200, JSON.stringify(testMail.body))
  assert.equal(sent[0].toAddress, 'me@ndovera.test')
  assert.match(sent[0].subject, /^\[Test\]/)
  await call('POST', '/api/ami/outreach/prospects', { emails: ['bad@nowhere.ng', 'good@somewhere.ng'], country: 'NG' })
  const result = await call('POST', '/api/ami/outreach/send-now', { ids: [] })
  assert.equal(result.body.sent, 1)
  assert.equal(result.body.failed, 1)
  assert.match(result.body.errors[0].error, /Invalid recipient address/)
  assert.match(db.db.prepare(`SELECT error FROM prospect_messages WHERE result = 'failed'`).get().error, /Invalid recipient/)
})
