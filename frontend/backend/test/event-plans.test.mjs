// School events from planning to report: a calendar event gets a plan (category, registration,
// places), people register (parents for a child), the school adds a class, marks who came,
// records the budget and spending, shows it on the website, and reads the report.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'events-test-secret'
let generation = 0
const PEOPLE = {
  owner: ['o-1', 'owner@a.test', 'owner', 'school-a', 'Chief Owner'],
  teacher: ['t-1', 'teach@a.test', 'teacher', 'school-a', 'Mrs Teacher'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  ada: ['s-ada', 'ada@a.test', 'student', 'school-a', 'Ada Obi'],
  bola: ['s-bola', 'bola@a.test', 'student', 'school-a', 'Bola Ade'],
  chidi: ['s-chidi', 'chidi@a.test', 'student', 'school-a', 'Chidi Eze'],
  otherOwner: ['o-2', 'owner@b.test', 'owner', 'school-b', 'Other Owner'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?events=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT); INSERT INTO tenants VALUES ('school-a', 'A'), ('school-b', 'B');
    CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'p-1', 's-ada', 'school-a', 'x');
    INSERT INTO classes (id, tenantId, name) VALUES ('c1', 'school-a', 'JSS 1A'), ('c2', 'school-a', 'JSS 2A');`)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    const classId = { 's-ada': 'c1', 's-bola': 'c1', 's-chidi': 'c2' }[id] || ''
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active', ...(classId ? { classId, className: classId === 'c1' ? 'JSS 1A' : 'JSS 2A' } : {}) })).run()
  }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call }
}

const soon = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)

test('an event is planned, people register (a parent for a child), the school adds a class and marks who came', async () => {
  const { db, call } = await setup()
  const sports = (await call('owner', 'POST', '/api/school/calendar', { title: 'Inter-house sports', type: 'event', startDate: soon(10), startTime: '09:00', location: 'School field', audience: { classIds: ['c1'] } })).body.event
  const holiday = (await call('owner', 'POST', '/api/school/calendar', { title: 'Mid-term', type: 'break', startDate: soon(20) })).body.event
  assert.ok(sports?.id && holiday?.id)

  // Only events are listed (not holidays); the people running them see plans.
  const list = (await call('owner', 'GET', '/api/events')).body
  assert.equal(list.canManage, true)
  assert.deepEqual(list.events.map(event => event.title), ['Inter-house sports'])
  assert.equal(list.events[0].plan.registration, 'none')
  assert.equal((await call('otherOwner', 'GET', '/api/events')).body.events.length, 0)
  assert.equal((await call('teacher', 'GET', `/api/events/${sports.id}`)).status, 403)
  assert.equal((await call('owner', 'GET', `/api/events/${holiday.id}`)).status, 404, 'a holiday is not an event')

  // Registration closed: nobody registers yet.
  assert.equal((await call('parent', 'POST', `/api/events/${sports.id}/register`, { studentId: 's-ada' })).status, 409)
  assert.equal((await call('owner', 'PUT', `/api/events/${sports.id}/plan`, { category: 'sports', registration: 'open', capacity: 0 })).status, 400)
  const plan = (await call('owner', 'PUT', `/api/events/${sports.id}/plan`, { category: 'sports', registration: 'open', capacity: 3, closesOn: soon(8) })).body.plan
  assert.deepEqual([plan.category, plan.registration, plan.capacity], ['sports', 'open', 3])

  // A parent registers their own child (not someone else's); twice is once.
  assert.equal((await call('parent', 'POST', `/api/events/${sports.id}/register`, { studentId: 's-bola' })).status, 403)
  assert.equal((await call('parent', 'POST', `/api/events/${sports.id}/register`, { studentId: 's-ada' })).status, 201)
  assert.equal((await call('parent', 'POST', `/api/events/${sports.id}/register`, { studentId: 's-ada' })).body.already, 1)
  const parentList = (await call('parent', 'GET', '/api/events')).body
  assert.deepEqual(parentList.children.map(child => child.name), ['Ada Obi'])
  assert.deepEqual(parentList.events[0].mine.map(item => item.forStudentName), ['Ada Obi'])
  // A JSS 2 student is not in this event's audience.
  assert.equal((await call('chidi', 'GET', '/api/events')).body.events.length, 0)
  assert.equal((await call('chidi', 'POST', `/api/events/${sports.id}/register`)).status, 403)
  assert.equal((await call('bola', 'POST', `/api/events/${sports.id}/register`)).status, 201)

  // The school adds a class (JSS 2A, one student): it takes the last place.
  const added = await call('owner', 'POST', `/api/events/${sports.id}/people`, { classId: 'c2' })
  assert.equal(added.status, 200, JSON.stringify(added.body))
  assert.equal(added.body.added, 1)
  const detail = (await call('owner', 'GET', `/api/events/${sports.id}`)).body
  assert.equal(detail.people.length, 3)
  const more = await call('owner', 'POST', `/api/events/${sports.id}/people`, { personIds: ['t-1'] })
  assert.equal(more.status, 409, 'the event is full')
  assert.match(more.body.message, /full/)

  // Withdraw frees a place; the teacher can then be added.
  assert.equal((await call('bola', 'POST', `/api/events/${sports.id}/withdraw`)).status, 200)
  assert.equal((await call('owner', 'POST', `/api/events/${sports.id}/people`, { personIds: ['t-1', 's-unknown'] })).body.added, 1)

  // Who came.
  const people = (await call('owner', 'GET', `/api/events/${sports.id}`)).body.people
  await call('owner', 'POST', `/api/events/${sports.id}/attendance`, { entries: people.map((person, index) => ({ id: person.id, attended: index === 0 ? false : true })) })
  const after = (await call('owner', 'GET', `/api/events/${sports.id}`)).body
  assert.deepEqual(after.attendance, { registered: 3, came: 2, absent: 1, unmarked: 0 })

  // Registration closes on its date.
  db.db.prepare(`UPDATE school_event_plans SET closes_on = '2020-01-01'`).run()
  db.db.prepare(`UPDATE school_event_plans SET capacity = NULL`).run()
  assert.match((await call('bola', 'POST', `/api/events/${sports.id}/register`)).body.message, /closed/)
})

test('the money of an event, the website and the report', async () => {
  const { db, call } = await setup()
  const day = (await call('owner', 'POST', '/api/school/calendar', { title: 'Cultural day', type: 'event', startDate: soon(-5), description: 'Songs and dances' })).body.event
  assert.equal((await call('owner', 'POST', `/api/events/${day.id}/costs`, { kind: 'spend', label: '', amount: '100' })).status, 400)
  assert.equal((await call('owner', 'POST', `/api/events/${day.id}/costs`, { kind: 'spend', label: 'Drums', amount: 'abc' })).status, 400)
  await call('owner', 'POST', `/api/events/${day.id}/costs`, { kind: 'budget', label: 'Approved budget', amount: '150,000' })
  const drums = (await call('owner', 'POST', `/api/events/${day.id}/costs`, { kind: 'spend', label: 'Drummers', amount: '45000.50', paidOn: soon(-6) })).body.cost
  await call('owner', 'POST', `/api/events/${day.id}/costs`, { kind: 'spend', label: 'Refreshments', amount: '30000' })
  await call('owner', 'POST', `/api/events/${day.id}/costs`, { kind: 'income', label: 'Stall fees', amount: '12000' })
  let detail = (await call('owner', 'GET', `/api/events/${day.id}`)).body
  assert.deepEqual(detail.money, { budgetKobo: 15000000, spentKobo: 7500050, receivedKobo: 1200000, leftKobo: 7499950, netKobo: -6300050 })
  await call('owner', 'DELETE', `/api/events/${day.id}/costs/${drums.id}`)
  detail = (await call('owner', 'GET', `/api/events/${day.id}`)).body
  assert.equal(detail.money.spentKobo, 3000000)

  // On the website: a school_events row the website reads; off again removes it.
  await call('owner', 'PUT', `/api/events/${day.id}/plan`, { onWebsite: true, reportNotes: 'Went well.', mediaUrls: ['https://ndovera.com/files/events/a.jpg', 'javascript:alert(1)'] })
  const row = db.db.prepare(`SELECT * FROM school_events WHERE id = ?`).get(`evw_${day.id}`)
  assert.equal(row.title, 'Cultural day')
  assert.deepEqual(JSON.parse(row.media_urls), ['https://ndovera.com/files/events/a.jpg'])
  assert.deepEqual((await call('owner', 'GET', `/api/events/${day.id}`)).body.media, ['https://ndovera.com/files/events/a.jpg'])
  await call('owner', 'PUT', `/api/events/${day.id}/plan`, { onWebsite: false })
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM school_events WHERE id = ?`).get(`evw_${day.id}`).n, 0)

  const report = (await call('owner', 'GET', '/api/events-report')).body
  assert.equal(report.events.length, 1)
  assert.deepEqual([report.totals.budgetKobo, report.totals.spentKobo, report.totals.receivedKobo], [15000000, 3000000, 1200000])
  assert.equal((await call('teacher', 'GET', '/api/events-report')).status, 403)

  for (const [sql, index] of [
    [`SELECT * FROM school_event_people WHERE event_id = 'e' AND status = 'registered' AND tenant_id = 'a' ORDER BY person_name LIMIT 500`, 'idx_event_people_event'],
    [`SELECT * FROM school_event_people WHERE tenant_id = 'a' AND person_id = 'p' AND event_id IN ('e') AND status = 'registered'`, 'idx_event_people_person|sqlite_autoindex'],
    [`SELECT * FROM school_event_costs WHERE event_id = 'e' AND tenant_id = 'a' ORDER BY created_at LIMIT 200`, 'idx_event_costs_event'],
    [`SELECT * FROM school_calendar_events WHERE tenant_id = 'a' AND start_date >= 'x' AND start_date <= 'y' ORDER BY start_date DESC LIMIT 150`, 'idx_school_calendar_tenant_dates'],
  ]) {
    const plan = db.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(step => step.detail).join(' | ')
    assert.match(plan, new RegExp(index), `${sql} → ${plan}`)
  }
})
