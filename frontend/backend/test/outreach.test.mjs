import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'
import { contactLinks, crawlSource, ensureProspectTables, extractEmails, gatherTick, normalizeSettings, robotsAllows, sendNow, sendTick, stopProspect, unsubscribeToken, weekKey } from './build/prospects.mjs'

// School outreach: addresses gathered once a week from public school pages, never twice;
// emails on day 1, day 15, then every two months, stopping on opt-out, reply or joining.

const SCHOOL_HOME = `<html><head><title>Kings Academy | Lagos</title></head><body>
  <p>Write to info@kingsacademy.edu.ng or admissions [at] kingsacademy [dot] edu.ng</p>
  <img src="logo@2x.png"> <a href="mailto:noreply@kingsacademy.edu.ng">x</a> <a href="/contact-us">Contact us</a>
  <a href="https://facebook.com/kings">Facebook</a></body></html>`
const SCHOOL_CONTACT = `<p>Bursary: bursar@kingsacademy.edu.ng, also info@kingsacademy.edu.ng</p>`

function fakeWeb(pages) {
  const visited = []
  const fetcher = async url => {
    visited.push(String(url))
    const body = pages[String(url)]
    if (body === undefined) return new Response('not found', { status: 404 })
    return new Response(body, { status: 200, headers: { 'content-type': url.endsWith('robots.txt') ? 'text/plain' : 'text/html' } })
  }
  return { fetcher, visited }
}

test('addresses on a page: mailto, plain and "[at] [dot]"; junk and no-reply left out; contact pages followed', () => {
  assert.deepEqual(extractEmails(SCHOOL_HOME).sort(), ['admissions@kingsacademy.edu.ng', 'info@kingsacademy.edu.ng'])
  assert.deepEqual(contactLinks(SCHOOL_HOME, 'https://kingsacademy.edu.ng/'), ['https://kingsacademy.edu.ng/contact-us'])
  assert.equal(robotsAllows('User-agent: *\nDisallow: /private', '/contact'), true)
  assert.equal(robotsAllows('User-agent: *\nDisallow: /', '/contact'), false)
  assert.equal(robotsAllows('User-agent: Googlebot\nDisallow: /', '/contact'), true)
})

test('the weekly gathering stores each address once, ever, and visits each source once a week', async () => {
  const db = new D1Shim()
  await ensureProspectTables(db)
  db.db.exec(`INSERT INTO prospect_sources (id, url, country, added_at) VALUES ('s1', 'https://kingsacademy.edu.ng/', 'NG', '2026-10-01'), ('s2', 'https://blocked.example.ng/', 'GH', '2026-10-01')`)
  const { fetcher } = fakeWeb({
    'https://kingsacademy.edu.ng/robots.txt': 'User-agent: *\nDisallow: /admin',
    'https://kingsacademy.edu.ng/': SCHOOL_HOME,
    'https://kingsacademy.edu.ng/contact-us': SCHOOL_CONTACT,
    'https://blocked.example.ng/robots.txt': 'User-agent: *\nDisallow: /',
    'https://blocked.example.ng/': '<p>head@blocked.example.ng</p>',
  })
  const sunday = new Date('2026-11-01T02:00:00Z')
  const first = await gatherTick(db, fetcher, { at: sunday })
  assert.deepEqual([first.crawled, first.added], [2, 3])
  const rows = db.db.prepare(`SELECT email, country, school_name, source_url FROM prospect_schools ORDER BY email`).all()
  assert.deepEqual(rows.map(row => row.email), ['admissions@kingsacademy.edu.ng', 'bursar@kingsacademy.edu.ng', 'info@kingsacademy.edu.ng'])
  assert.equal(rows[0].school_name, 'Kings Academy')
  assert.equal(rows.find(row => row.email.startsWith('bursar')).source_url, 'https://kingsacademy.edu.ng/contact-us')
  // robots.txt said no: nothing taken, and the reason is kept on the source.
  assert.match(db.db.prepare(`SELECT last_error FROM prospect_sources WHERE id = 's2'`).get().last_error, /robots/)

  // Same week: nothing left to visit, the week is closed.
  assert.equal((await gatherTick(db, fetcher, { at: new Date('2026-11-01T02:05:00Z') })).done, true)
  // Next week: visited again, but no address is stored twice.
  const next = await gatherTick(db, fetcher, { at: new Date('2026-11-08T02:00:00Z') })
  assert.deepEqual([next.crawled, next.added], [2, 0])
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM prospect_schools`).get().n, 3)
  assert.equal(weekKey(new Date('2026-11-01T02:00:00Z')), '2026-10-26')
})

test('emails go on day 1, day 15, then every two months; never past the cap, the opt-out, or once the school joins', async () => {
  const db = new D1Shim()
  createLegacySchema(db)
  await ensureProspectTables(db)
  const at = '2026-11-02T08:00:00.000Z'
  const add = (id, email, country) => db.db.prepare(`INSERT INTO prospect_schools (id, email, domain, school_name, country, source_url, found_at, status, step, next_due_at, updated_at) VALUES (?, ?, ?, ?, ?, 'https://x', ?, 'new', 0, ?, ?)`).run(id, email, email.split('@')[1], 'Kings Academy', country, at, at, at)
  add('p1', 'info@kingsacademy.edu.ng', 'NG')
  add('p2', 'info@capeschool.co.za', 'ZA')
  add('p3', 'head@joined.edu.ng', 'NG')
  add('p4', 'info@another.edu.gh', 'GH')
  // p3's school already uses Ndovera.
  db.db.prepare(`INSERT INTO users (id, email, name, role, tenantId, status) VALUES ('o1', 'owner@joined.edu.ng', 'Owner', 'owner', 't1', 'active')`).run()
  const mail = []
  const deps = when => ({ db, send: async (to, subject, html) => { mail.push({ to, subject, html }); return true }, secret: 's3cret', baseUrl: 'https://ndovera.com', at: new Date(when) })
  let settings = normalizeSettings({ sending: true, dailyCap: 1 })
  assert.deepEqual(settings.noAutoSend, ['ZA'])

  // Sending switched off: nothing goes.
  assert.equal((await sendTick(deps(at), normalizeSettings({ sending: false }))).sent, 0)
  // Cap of 1 a day.
  assert.equal((await sendTick(deps(at), settings)).sent, 1)
  assert.equal((await sendTick(deps('2026-11-02T08:30:00Z'), settings)).reason, 'daily cap reached')
  settings = normalizeSettings({ sending: true, dailyCap: 50 })
  await sendTick(deps('2026-11-02T09:00:00Z'), settings)
  const statuses = Object.fromEntries(db.db.prepare(`SELECT id, status, step FROM prospect_schools`).all().map(row => [row.id, `${row.status}/${row.step}`]))
  assert.deepEqual(statuses, { p1: 'active/1', p2: 'new/0', p3: 'converted/0', p4: 'active/1' })
  assert.ok(!mail.some(item => item.to.endsWith('.co.za')), 'South Africa is not emailed automatically')
  const first = mail.find(item => item.to === 'info@kingsacademy.edu.ng')
  assert.match(first.subject, /Kings Academy/)
  const token = await unsubscribeToken('s3cret', 'info@kingsacademy.edu.ng')
  assert.ok(first.html.includes(`unsubscribe?e=info%40kingsacademy.edu.ng&amp;t=${token}`))

  // Day 15: the second email; then nothing until two months later.
  mail.length = 0
  await sendTick(deps('2026-11-10T08:00:00Z'), settings)
  assert.equal(mail.length, 0)
  await sendTick(deps('2026-11-16T09:30:00Z'), settings)
  assert.deepEqual(mail.map(item => item.to).sort(), ['info@another.edu.gh', 'info@kingsacademy.edu.ng'])
  mail.length = 0
  await sendTick(deps('2026-12-20T08:00:00Z'), settings)
  assert.equal(mail.length, 0)
  await sendTick(deps('2027-01-16T08:00:00Z'), settings)
  assert.equal(mail.length, 2)

  // Opted out: never again, even if the address is found again.
  await stopProspect(db, 'info@kingsacademy.edu.ng', 'opted_out', 'unsubscribe link')
  mail.length = 0
  await sendTick(deps('2027-04-20T08:00:00Z'), settings)
  assert.deepEqual(mail.map(item => item.to), ['info@another.edu.gh'])
  await crawlSource(db, async url => new Response(url.endsWith('robots.txt') ? '' : '<p>info@kingsacademy.edu.ng</p>', { headers: { 'content-type': 'text/html' } }), { id: 'sx', url: 'https://kingsacademy.edu.ng/', country: 'NG' })
  assert.equal(db.db.prepare(`SELECT status FROM prospect_schools WHERE email = 'info@kingsacademy.edu.ng'`).get().status, 'opted_out')
})

test('Ami can send immediately to all due schools, up to 100 and within daily/country limits', async () => {
  const db = new D1Shim()
  createLegacySchema(db)
  await ensureProspectTables(db)
  const at = new Date('2026-11-02T08:00:00.000Z')
  for (let index = 0; index < 101; index += 1) {
    const email = `contact${index}@manualschool.ng`
    await db.prepare(`INSERT INTO prospect_schools (id, email, domain, school_name, country, source_url, found_at, status, step, next_due_at, updated_at) VALUES (?, ?, ?, ?, 'NG', 'manual', ?, 'new', 0, ?, ?)`)
      .bind(`p${index}`, email, 'manualschool.ng', 'Manual School', at.toISOString(), at.toISOString(), at.toISOString()).run()
  }
  const recipients = []
  const result = await sendNow({ db, send: async to => { recipients.push(to); return true }, secret: 'test-secret', baseUrl: 'https://ndovera.com', at }, normalizeSettings({ sending: false, dailyCap: 200, noAutoSend: ['ZA'] }))
  assert.deepEqual(result, { sent: 100, failed: 0, skipped: 0, limited: true })
  assert.equal(recipients.length, 100)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM prospect_messages WHERE result = 'sent'`).get().n, 100)
  assert.equal(db.db.prepare(`SELECT sent_count FROM prospect_message_totals WHERE id = 1`).get().sent_count, 100)
})

test('message totals backfill existing history once and track later results', async () => {
  const db = new D1Shim()
  db.db.exec(`CREATE TABLE prospect_messages (id TEXT PRIMARY KEY, prospect_id TEXT NOT NULL, step INTEGER NOT NULL, subject TEXT NOT NULL, sent_at TEXT NOT NULL, result TEXT NOT NULL)`)
  db.db.exec(`INSERT INTO prospect_messages VALUES ('old-sent', 'p1', 0, 'Intro', '2026-10-01', 'sent'), ('old-failed', 'p2', 0, 'Intro', '2026-10-02', 'failed')`)
  await ensureProspectTables(db)
  let totals = db.db.prepare(`SELECT sent_count, failed_count FROM prospect_message_totals WHERE id = 1`).get()
  assert.deepEqual([totals.sent_count, totals.failed_count], [1, 1])
  await ensureProspectTables(db)
  totals = db.db.prepare(`SELECT sent_count, failed_count FROM prospect_message_totals WHERE id = 1`).get()
  assert.deepEqual([totals.sent_count, totals.failed_count], [1, 1])
  await db.prepare(`INSERT INTO prospect_messages VALUES ('new-sent', 'p3', 0, 'Intro', '2026-11-01', 'sent')`).run()
  totals = db.db.prepare(`SELECT sent_count, failed_count FROM prospect_message_totals WHERE id = 1`).get()
  assert.deepEqual([totals.sent_count, totals.failed_count], [2, 1])
})

test('Ami manages outreach; the unsubscribe link works only with its own token', async () => {
  const worker = (await import('./build/worker.mjs?outreach=1')).default
  const db = new D1Shim()
  createLegacySchema(db)
  const SECRET = 'outreach-secret'
  const call = async (role, method, path, body, form, extraEnv = {}) => {
    const token = await sign({ id: role, email: `${role}@ndovera.com`, role, roles: [role], tenantId: role === 'ami' ? null : 't1', exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const headers = form ? { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0 Chrome/130' } : { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Selected-Role': role, 'User-Agent': 'Mozilla/5.0 Chrome/130' }
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) }), { APP_DB: db, JWT_SECRET: SECRET, ...extraEnv }, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, text: await response.text() }
  }
  await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind('ami', 'ami@ndovera.com', 'Ami', 'ami', null, 'active').run()
  await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind('ami@ndovera.com', JSON.stringify({ email: 'ami@ndovera.com', role: 'ami', roles: ['ami'] })).run()
  assert.equal((await call('owner', 'GET', '/api/ami/outreach')).status, 403)
  const added = await call('ami', 'POST', '/api/ami/outreach/sources', { country: 'NG', urls: 'kingsacademy.edu.ng\nhttps://greenfield.sch.ng/contact\nnot a url' })
  assert.equal(added.status, 200, added.text)
  assert.equal(JSON.parse(added.text).added, 2)
  assert.equal((await call('ami', 'POST', '/api/ami/outreach/prospects', { email: 'bad-address', country: 'NG' })).status, 400)
  assert.equal((await call('ami', 'POST', '/api/ami/outreach/prospects', { emails: Array.from({ length: 501 }, (_, index) => `contact${index}@school.ng`), country: 'NG' })).status, 413)
  const manual = await call('ami', 'POST', '/api/ami/outreach/prospects', { emails: ['hello@manualschool.ng', 'second@manualschool.ng', 'hello@manualschool.ng', 'invalid'], schoolName: 'Manual School', country: 'NG' })
  assert.equal(manual.status, 200, manual.text)
  assert.deepEqual(JSON.parse(manual.text), { success: true, added: 2, duplicates: 1, invalid: 1 })
  const overview = JSON.parse((await call('ami', 'GET', '/api/ami/outreach')).text)
  assert.deepEqual(overview.sources.map(source => source.url).sort(), ['https://greenfield.sch.ng/contact', 'https://kingsacademy.edu.ng/'])
  const manualRow = overview.prospects.find(prospect => prospect.email === 'hello@manualschool.ng')
  assert.equal(manualRow.school_name, 'Manual School')
  assert.equal(overview.settings.sending, false)
  assert.equal((await call('owner', 'DELETE', `/api/ami/outreach/prospects/${manualRow.id}`)).status, 403)
  assert.equal((await call('ami', 'DELETE', `/api/ami/outreach/prospects/${manualRow.id}`)).status, 200)
  const afterRemoval = JSON.parse((await call('ami', 'GET', '/api/ami/outreach')).text)
  assert.equal(afterRemoval.prospects.some(prospect => prospect.email === 'hello@manualschool.ng'), false)
  assert.equal(db.db.prepare(`SELECT status FROM prospect_schools WHERE email = 'hello@manualschool.ng'`).get().status, 'removed')
  const readded = await call('ami', 'POST', '/api/ami/outreach/prospects', { emails: ['hello@manualschool.ng'], country: 'NG' })
  assert.equal(readded.status, 200)
  assert.equal(JSON.parse(readded.text).duplicates, 1)
  const saved = JSON.parse((await call('ami', 'PUT', '/api/ami/outreach/settings', { sending: true, dailyCap: 900 })).text)
  assert.deepEqual([saved.settings.sending, saved.settings.dailyCap], [true, 300])
  assert.equal((await call('ami', 'POST', '/api/ami/outreach/send-now', { ids: [] })).status, 503)
  const zohoMessages = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    if (url.includes('accounts.zoho.com')) return new Response(JSON.stringify({ access_token: 'test-access-token' }), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.includes('mail.zoho.com')) { zohoMessages.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }) }
    return originalFetch(input, init)
  }
  try {
    const selected = overview.prospects.find(prospect => prospect.email === 'second@manualschool.ng')
    const sentNow = await call('ami', 'POST', '/api/ami/outreach/send-now', { ids: [selected.id] }, null, {
      ZOHO_MAIL_ACCOUNT_ID: 'account-1', ZOHO_MAIL_FROM_ADDRESS: 'hello@ndovera.com',
      ZOHO_MAIL_CLIENT_ID: 'client', ZOHO_MAIL_CLIENT_SECRET: 'secret', ZOHO_MAIL_REFRESH_TOKEN: 'refresh',
    })
    assert.equal(sentNow.status, 200, sentNow.text)
    const events = sentNow.text.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => JSON.parse(line.slice(5).trim()))
    assert.equal(events.at(-1).type, 'complete')
    assert.equal(events.at(-1).sent, 1)
    assert.equal(events.find(event => event.type === 'progress').processed, 1)
    assert.equal(zohoMessages.length, 1)
    assert.equal(zohoMessages[0].toAddress, 'second@manualschool.ng')
    const vault = JSON.parse((await call('ami', 'GET', '/api/ami/outreach/vault')).text)
    assert.equal(vault.totals.sent_count, 1)
    assert.equal(vault.messages[0].email, 'second@manualschool.ng')
  } finally { globalThis.fetch = originalFetch }

  const email = 'info@kingsacademy.edu.ng'
  const token = await unsubscribeToken(SECRET, email)
  assert.equal((await call('ami', 'GET', `/api/outreach/unsubscribe?e=${encodeURIComponent(email)}&t=bad`)).status, 400)
  const page = await call('ami', 'GET', `/api/outreach/unsubscribe?e=${encodeURIComponent(email)}&t=${token}`)
  assert.match(page.text, /Stop these emails/)
  assert.equal((await call(null, 'POST', '/api/outreach/unsubscribe', null, `e=${encodeURIComponent(email)}&t=${token}`)).status, 200)
  assert.equal(db.db.prepare(`SELECT status FROM prospect_schools WHERE email = ?`).get(email).status, 'opted_out')
})
