// Bulk people import: the sheet's columns reach the server, each row stays inside a Worker
// invocation's 50-query limit (Workers Free), and names that differ only in case or spacing
// are refused so a school never has two of the same person.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'people-import-secret'
let generation = 0

/** Counts every query sent, as D1 does against the per-invocation limit. */
class CountingShim extends D1Shim {
  constructor() { super(); this.queries = 0; this.inRequest = 0; this.limit = Infinity }
  spend() {
    this.queries += 1
    this.inRequest += 1
    if (this.inRequest > this.limit) throw new Error('Too many API requests by single worker invocation.')
  }
  prepare(sql) {
    const statement = super.prepare(sql)
    const count = target => {
      for (const method of ['run', 'first', 'all', 'raw']) {
        const original = target[method].bind(target)
        target[method] = (...args) => { try { this.spend() } catch (error) { return Promise.reject(error) } if (this.log) this.log.push(sql.replace(/\s+/g, ' ').slice(0, 90)); return original(...args) }
      }
      const bind = target.bind.bind(target)
      target.bind = (...params) => count(bind(...params))
      return target
    }
    return count(statement)
  }
  async batch(statements) { this.spend(); return super.batch(statements) }
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?people=${generation++}`)).default
  const db = new CountingShim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE subjects (id TEXT PRIMARY KEY, tenantId TEXT, name TEXT, classId TEXT, teacherId TEXT, createdAt TEXT);
    CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT); INSERT INTO tenants VALUES ('school-a', 'Cotter''s Academy');
    INSERT INTO classes (id, tenantId, name, arm) VALUES ('g2', 'school-a', 'Grade 2', NULL), ('g5', 'school-a', 'Grade 5', NULL), ('pn1', 'school-a', 'Pre Nursery 1', NULL), ('n2', 'school-a', 'Nursery 2', NULL);`)
  await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind('own', 'own@a.test', 'Owner', 'owner', 'school-a', 'active').run()
  await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind('own@a.test', JSON.stringify({ name: 'Owner', email: 'own@a.test', role: 'owner', roles: ['owner'], tenantId: 'school-a', schoolId: 'school-a', status: 'active' })).run()
  const store = new Map()
  const env = { APP_DB: db, JWT_SECRET: SECRET, UPLOADS: { put: async (key, value) => { store.set(key, value) }, get: async key => (store.has(key) ? { text: async () => store.get(key) } : null) } }
  const call = async (method, path, body) => {
    db.inRequest = 0
    const token = await sign({ id: 'own', role: 'owner', roles: ['owner'], tenantId: 'school-a', name: 'Owner', exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  const tick = async (cron = '* * * * *') => {
    const pending = []
    db.inRequest = 0
    const before = db.queries
    await worker.scheduled({ cron, scheduledTime: Date.now() }, env, { waitUntil: promise => pending.push(promise), passThroughOnException() {} })
    await Promise.allSettled(pending)
    return db.queries - before
  }
  return { db, call, tick }
}

const ROW = (name, email, className, parent = {}) => ({ name, email, role: 'student', password: 'abcABC@123', className, parentName: parent.name || '', parentPhone: parent.phone || '', parentEmail: parent.email || '' })

const COTTERS = [
  ROW('Gift Adeniji', 'gift.adeniji@cotters.test', 'Grade 2', { name: 'Samson Adeniji', phone: '07031118489', email: 'olayinkasam28@p.test' }),
  ROW('Joy Adeniji', 'joy.adeniji@cotters.test', 'Grade 5', { name: 'Samson Adeniji', phone: '07031118489', email: 'olayinkasam28@p.test' }),
  ROW('Arome Gabriel', 'arome.gabriel@cotters.test', 'Nursery 2', { name: 'Esther Gabriel', phone: '09136659155', email: 'Wuba bakassi' }),
  ROW('ENEOJO SAMUEL', 'eneojo.samuel@cotters.test', 'Pre Nursery 1', { name: 'Eneojo Queen', phone: '09023780633', email: 'queen@p.test' }),
  ROW('Eneojo  Samuel', 'eneojo2@cotters.test', 'Nursery 2'),
  ROW('Joseph Lucky', 'joseph.lucky@cotters.test', 'Nurse', { name: 'Danlami Joseph', phone: '07036093470', email: 'Nill' }),
]

test('a sheet goes in one person per request, inside the 50-query limit, with classes and parents', async () => {
  const { db, call, tick } = await setup()
  db.limit = 50
  const sent = await call('POST', '/api/people/bulk-upload', { rows: COTTERS })
  assert.equal(sent.status, 201, JSON.stringify(sent.body))
  let job = null
  for (let step = 0; step < 20; step += 1) {
    const stepped = await call('POST', `/api/people/bulk-jobs/${sent.body.jobId}/step`)
    assert.equal(stepped.status, 200, JSON.stringify(stepped.body))
    job = stepped.body.job
    if (job.status === 'done') break
  }
  assert.equal(job.status, 'done', JSON.stringify(job))
  assert.deepEqual([job.created, job.failed], [4, 2], JSON.stringify(job.errors))
  const settingsOf = email => JSON.parse(db.db.prepare('SELECT payload FROM settings WHERE studentId = ?').get(email).payload)
  assert.equal(settingsOf('gift.adeniji@cotters.test').className, 'Grade 2')
  assert.equal(settingsOf('joy.adeniji@cotters.test').classId, 'g5')
  // One parent for both children.
  const parent = db.db.prepare(`SELECT id FROM users WHERE email = 'olayinkasam28@p.test'`).get()
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM parent_student_links WHERE parent_id = ?').get(parent.id).n, 2)
  // "Wuba bakassi" is not an email: it is skipped, and the parent is made to sign in with the phone.
  assert.ok(settingsOf('arome.gabriel@cotters.test').classId)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM users WHERE lower(email) = 'wuba bakassi'`).get().n, 0)
  const phoneParent = db.db.prepare(`SELECT p.user_id FROM login_phones p WHERE p.phone = '2349136659155'`).get()
  assert.ok(phoneParent, 'the parent signs in with 09136659155')
  const arome = db.db.prepare(`SELECT id FROM users WHERE email = 'arome.gabriel@cotters.test'`).get()
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM parent_student_links WHERE parent_id = ? AND student_id = ?').get(phoneParent.user_id, arome.id).n, 1)
  assert.ok(job.errors.some(entry => entry.warning && /skipped — the parent signs in with/.test(entry.error)))
  // "Eneojo  Samuel" is "ENEOJO SAMUEL" with other capitals and spacing: refused.
  assert.ok(job.errors.some(entry => entry.email === 'eneojo2@cotters.test' && /already has this name/.test(entry.error)))
  // "Nurse" is not one of the school's classes: the student is not added without a class.
  assert.ok(job.errors.some(entry => entry.email === 'joseph.lucky@cotters.test' && /class/.test(entry.error)))
  // With the page closed, the import's own schedule (separate from the minute's other jobs) carries on.
  const again = await call('POST', '/api/people/bulk-upload', { rows: [ROW('Zion Uyigue', 'zion.uyigue@cotters.test', 'Nursery 2', { name: 'Osaigbovo Uyigue', phone: '0706665297', email: 'osa@p.test' })] })
  for (let minute = 0; minute < 2; minute += 1) { await tick(); await tick('*/2 * * * *') }
  const jobs = (await call('GET', '/api/people/bulk-jobs')).body.jobs
  const second = jobs.find(entry => entry.id === again.body.jobId)
  // A row caught short of queries is finished on the next run (then counted as already here).
  assert.deepEqual([second.status, second.failed], ['done', 0], JSON.stringify(second))
  assert.equal(JSON.parse(db.db.prepare(`SELECT payload FROM settings WHERE studentId = 'zion.uyigue@cotters.test'`).get().payload).classId, 'n2')
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM parent_student_links l JOIN users u ON u.id = l.parent_id WHERE u.email = 'osa@p.test'`).get().n, 1)
})

test('a parent with no email signs in by phone, and a brother or sister finds the same parent by that phone', async () => {
  const { db, call } = await setup()
  const sent = await call('POST', '/api/people/bulk-upload', { rows: [
    ROW('Leo George', 'leo.george@cotters.test', 'Grade 2', { name: 'Tari George', phone: '08077820316 / 07031134277', email: '' }),
    ROW('Mildred George', 'mildred.george@cotters.test', 'Grade 5', { name: 'Tari George', phone: '0807 782 0316', email: 'not-an-email' }),
    ROW('Sunday Jethro', 'sunday.jethro@cotters.test', 'Nursery 2', { name: 'Danlami Sunday', phone: 'none', email: 'Nill' }),
  ] })
  let job
  for (let step = 0; step < 10 && job?.status !== 'done'; step += 1) job = (await call('POST', `/api/people/bulk-jobs/${sent.body.jobId}/step`)).body.job
  assert.deepEqual([job.status, job.created, job.failed], ['done', 3, 0], JSON.stringify(job))
  const holder = db.db.prepare(`SELECT user_id FROM login_phones WHERE phone = '2348077820316'`).get()
  assert.ok(holder)
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM parent_student_links WHERE parent_id = ?').get(holder.user_id).n, 2, 'one parent for both children')
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'parent' AND name = 'Tari George'`).get().n, 1)
  // No email and no phone that works: the student is in, the parent is not, and the reason is given.
  assert.ok(job.errors.some(entry => entry.email === 'sunday.jethro@cotters.test' && /no email address or phone number that works/.test(entry.error)))
})

test('adding one person refuses a name another person in the school already has, however it is written', async () => {
  const { call } = await setup()
  const first = await call('POST', '/api/people', { name: 'Grace Sani', email: 'grace.sani@cotters.test', role: 'student', classId: 'g2' })
  assert.equal(first.status, 201, JSON.stringify(first.body))
  const same = await call('POST', '/api/people', { name: 'GRACE  sani', email: 'grace2@cotters.test', role: 'student', classId: 'g2' })
  assert.equal(same.status, 409)
  assert.match(same.body.error, /already has this name/)
  assert.equal((await call('POST', '/api/people', { name: 'Grace A. Sani', email: 'grace3@cotters.test', role: 'student', classId: 'g2' })).status, 201, 'a middle initial tells them apart')
})

test('every cron run stays inside the 50 queries Workers Free allows, even in a fresh Worker copy', async () => {
  const worker = (await import(`./build/worker.mjs?cron-budget=${generation++}`)).default
  const db = new CountingShim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT); CREATE TABLE subjects (id TEXT PRIMARY KEY, tenantId TEXT, name TEXT, classId TEXT, teacherId TEXT, createdAt TEXT)`)
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const base = Date.parse('2026-12-03T10:00:00Z')
  const run = async (cron, at) => {
    db.inRequest = 0
    const pending = []
    await worker.scheduled({ cron, scheduledTime: at }, env, { waitUntil: promise => pending.push(promise), passThroughOnException() {} })
    await Promise.allSettled(pending)
    return db.inRequest
  }
  // 10:0x UTC is 11:0x in Lagos: the pass reminders' hours, and :03 is a birthdays minute.
  const used = { queues: await run('* * * * *', base + 60_000), even: await run('* * * * *', base + 120_000), timed: await run('* * * * *', base + 180_000), imports: await run('*/2 * * * *', base + 120_000) }
  for (const [name, count] of Object.entries(used)) assert.ok(count <= 45, `${name} run used ${count} queries (fresh copy); keep a margin under 50`)
  assert.ok(await run('* * * * *', base + 300_000) <= 10, 'a settled minute is a handful of reads')
  // A morning import run that also checks a school's invoice (07:30 Lagos) stays inside the limit.
  db.db.exec(`INSERT INTO tenants (id, school_name) VALUES ('t-1', 'School One')`)
  try { db.db.exec(`ALTER TABLE tenants ADD COLUMN status TEXT`) } catch {}
  db.db.exec(`UPDATE tenants SET status = 'active'`)
  const morning = await run('*/2 * * * *', Date.parse('2026-12-04T06:30:00Z'))
  assert.ok(morning <= 45, `the morning import run used ${morning} queries`)
})
