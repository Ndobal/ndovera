// Parent–teacher meetings: teachers offer times, parents book their children's teachers, the
// teacher accepts, moves or declines, the meeting is recorded (private notes stay with staff),
// follow-ups are ticked, today's meetings are reminded, and every list reads by index.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'meetings-test-secret'
let generation = 0
const PEOPLE = {
  classTeacher: ['t-1', 'ct@a.test', 'teacher', 'school-a', 'Mrs Class'],
  maths: ['t-2', 'maths@a.test', 'teacher', 'school-a', 'Mr Maths'],
  stranger: ['t-3', 'other@a.test', 'teacher', 'school-a', 'Mr Elsewhere'],
  head: ['h-1', 'head@a.test', 'hos', 'school-a', 'Dr Head'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  otherParent: ['p-2', 'dad@a.test', 'parent', 'school-a', 'Mr Ade'],
  ada: ['s-ada', 'ada@a.test', 'student', 'school-a', 'Ada Obi'],
  bola: ['s-bola', 'bola@a.test', 'student', 'school-a', 'Bola Ade'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?meetings=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT); INSERT INTO tenants VALUES ('school-a', 'A');
    CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'p-1', 's-ada', 'school-a', 'x'), ('l2', 'p-2', 's-bola', 'school-a', 'x');
    INSERT INTO classes (id, tenantId, name, classTeacherId) VALUES ('c1', 'school-a', 'JSS 1A', 't-1'), ('c2', 'school-a', 'JSS 2A', 't-3');
    CREATE TABLE IF NOT EXISTS subjects (id TEXT PRIMARY KEY, tenantId TEXT, classId TEXT, name TEXT, teacherId TEXT);
    INSERT INTO subjects VALUES ('m1', 'school-a', 'c1', 'Mathematics', 'maths@a.test'), ('m2', 'school-a', 'c2', 'English', 't-3');`)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    const classId = id === 's-ada' ? 'c1' : id === 's-bola' ? 'c2' : ''
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active', ...(classId ? { classId, className: classId === 'c1' ? 'JSS 1A' : 'JSS 2A' } : {}) })).run()
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  const inbox = userId => db.db.prepare(`SELECT title, body, link FROM comm_inbox WHERE user_id = ? ORDER BY created_at`).all(userId)
  return { db, worker, env, call, inbox }
}

test('a parent books a child\'s teacher in an offered time, or asks for a time the teacher moves; strangers cannot', async () => {
  const { db, call, inbox } = await setup()
  // Offered times: 09:00–10:00 in 20-minute meetings.
  assert.equal((await call('parent', 'POST', '/api/meetings/slots', { date: '2030-01-10', from: '09:00', to: '10:00', minutes: 20 })).status, 403)
  assert.equal((await call('maths', 'POST', '/api/meetings/slots', { date: '2020-01-10', times: ['09:00'] })).status, 400, 'past times')
  const added = await call('maths', 'POST', '/api/meetings/slots', { date: '2030-01-10', from: '09:00', to: '10:00', minutes: 20, place: 'Staff room' })
  assert.equal(added.status, 201, JSON.stringify(added.body))
  assert.equal(added.body.added, 3)
  assert.equal((await call('maths', 'POST', '/api/meetings/slots', { date: '2030-01-10', times: ['09:00', '10:30'], minutes: 20 })).body.added, 1, 'a time already offered is not offered twice')

  // The parent sees their child's teachers (class, subject, head) and their offered times only.
  const context = (await call('parent', 'GET', '/api/meetings/context')).body
  assert.equal(context.side, 'parent')
  assert.deepEqual(context.children.map(child => child.name), ['Ada Obi'])
  const teachers = context.children[0].teachers
  assert.deepEqual(teachers.map(teacher => teacher.id).sort(), ['h-1', 't-1', 't-2'])
  assert.deepEqual(teachers.find(teacher => teacher.id === 't-2').roles, ['Mathematics'])
  assert.equal(context.slots.length, 4)

  // Only their own child, and only that child's teachers.
  assert.equal((await call('parent', 'POST', '/api/meetings', { studentId: 's-bola', teacherId: 't-3', startsAt: '2030-01-11T10:00', topic: 'Hi' })).status, 403)
  assert.equal((await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-3', startsAt: '2030-01-11T10:00', topic: 'Hi' })).status, 403)
  assert.equal((await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-2', slotId: context.slots[0].id, topic: '' })).status, 400, 'a topic is needed')

  // An offered time confirms at once, and nobody else can take it.
  const booked = await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-2', slotId: context.slots[0].id, topic: 'Fractions homework' })
  assert.equal(booked.status, 201, JSON.stringify(booked.body))
  assert.deepEqual([booked.body.meeting.status, booked.body.meeting.startsAt, booked.body.meeting.place], ['confirmed', '2030-01-10T09:00', 'Staff room'])
  assert.equal((await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-2', slotId: context.slots[0].id, topic: 'Again' })).status, 409)
  assert.match(inbox('t-2')[0].title, /Meeting booked: Ada Obi's parent/)
  assert.equal(inbox('t-2')[0].link, '/roles/teacher/meetings')

  // A time the parent proposes waits for the teacher, who suggests another; the parent accepts.
  const asked = (await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-1', startsAt: '2030-01-11T14:00', topic: 'Behaviour in class', mode: 'phone' })).body.meeting
  assert.deepEqual([asked.status, asked.waitingFor, asked.mode], ['requested', 'teacher', 'phone'])
  assert.equal((await call('parent', 'POST', `/api/meetings/${asked.id}/respond`, { action: 'accept' })).status, 409, 'the teacher answers first')
  assert.equal((await call('stranger', 'POST', `/api/meetings/${asked.id}/respond`, { action: 'accept' })).status, 403)
  const moved = (await call('classTeacher', 'POST', `/api/meetings/${asked.id}/respond`, { action: 'propose', startsAt: '2030-01-12T10:00', reason: 'I teach at 14:00' })).body.meeting
  assert.deepEqual([moved.status, moved.waitingFor, moved.startsAt], ['proposed', 'parent', '2030-01-12T10:00'])
  assert.match(inbox('p-1').at(-1).body, /suggested another time/)
  assert.equal((await call('parent', 'POST', `/api/meetings/${asked.id}/respond`, { action: 'accept' })).body.meeting.status, 'confirmed')
  assert.equal((await call('parent', 'POST', `/api/meetings/${asked.id}/respond`, { action: 'cancel' })).status, 400, 'a confirmed meeting needs a reason to cancel')

  // At most three requests waiting for one teacher.
  for (const day of ['13', '14', '15']) assert.equal((await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-1', startsAt: `2030-01-${day}T10:00`, topic: 'More' })).status, 201)
  assert.equal((await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-1', startsAt: '2030-01-16T10:00', topic: 'More' })).status, 429)

  // Cancelling a booked time frees it for another parent.
  const cancelled = await call('parent', 'POST', `/api/meetings/${booked.body.meeting.id}/respond`, { action: 'cancel', reason: 'Travelling' })
  assert.equal(cancelled.body.meeting.status, 'cancelled')
  assert.equal(db.db.prepare(`SELECT status FROM ptm_slots WHERE id = ?`).get(context.slots[0].id).status, 'open')
  assert.equal((await call('classTeacher', 'POST', '/api/meetings/x/respond', { action: 'accept' })).status, 404)
})

test('after the meeting the teacher records it; private notes stay with the teacher and the head; follow-ups are ticked', async () => {
  const { db, call, inbox } = await setup()
  const meeting = (await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-1', startsAt: '2030-02-01T10:00', topic: 'Reading' })).body.meeting
  await call('classTeacher', 'POST', `/api/meetings/${meeting.id}/respond`, { action: 'accept', place: 'Class JSS 1A' })
  assert.equal((await call('classTeacher', 'POST', `/api/meetings/${meeting.id}/record`, { attendance: 'held' })).status, 409, 'not before it starts')
  db.db.prepare(`UPDATE ptm_meetings SET starts_at = '2024-02-01T10:00' WHERE id = ?`).run(meeting.id)
  assert.equal((await call('maths', 'POST', `/api/meetings/${meeting.id}/record`, { attendance: 'held' })).status, 403)
  const recorded = await call('classTeacher', 'POST', `/api/meetings/${meeting.id}/record`, {
    attendance: 'held', outcome: 'Ada will read 20 minutes a night.', privateNotes: 'Mum mentioned a family move.',
    followUps: [{ text: 'Send the reading list', owner: 'school', dueOn: '2024-02-05' }, { text: 'Sign the reading log weekly', owner: 'parent' }],
  })
  assert.equal(recorded.status, 200, JSON.stringify(recorded.body))
  assert.equal(recorded.body.meeting.status, 'held')
  assert.match(inbox('p-1').at(-1).body, /20 minutes a night/)

  const parentView = (await call('parent', 'GET', '/api/meetings/context')).body.meetings.find(item => item.id === meeting.id)
  assert.equal(parentView.outcome, 'Ada will read 20 minutes a night.')
  assert.equal('privateNotes' in parentView, false, 'parents never get the private notes')
  const headView = (await call('head', 'GET', '/api/meetings/context')).body
  assert.equal(headView.side, 'leader')
  assert.equal(headView.school.find(item => item.id === meeting.id).privateNotes, 'Mum mentioned a family move.')
  assert.equal((await call('maths', 'GET', '/api/meetings/context')).body.meetings.length, 0, 'other teachers do not see it')

  // The parent ticks their own action, not the school's.
  assert.equal((await call('parent', 'POST', `/api/meetings/${meeting.id}/follow-ups/0`, { done: true })).status, 403)
  const ticked = await call('parent', 'POST', `/api/meetings/${meeting.id}/follow-ups/1`, { done: true })
  assert.deepEqual(ticked.body.meeting.followUps.map(item => item.done), [false, true])
  assert.equal((await call('classTeacher', 'POST', `/api/meetings/${meeting.id}/follow-ups/0`, { done: true })).body.meeting.followUps[0].doneBy, 'Mrs Class')

  const report = (await call('head', 'GET', '/api/meetings/report?from=2024-01-01T00:00')).body.report
  assert.deepEqual([report.total, report.byStatus.held, report.openActions, report.teachers[0].teacherName], [1, 1, 0, 'Mrs Class'])
  assert.equal((await call('classTeacher', 'GET', '/api/meetings/report')).status, 403)
  assert.equal((await call('ada', 'GET', '/api/meetings/context')).status, 403, 'students do not book meetings')
})

test('today\'s confirmed meetings are reminded once, to both sides, at 07:15 Lagos', async () => {
  const { db, worker, env, call, inbox } = await setup()
  const meeting = (await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-1', startsAt: '2030-03-04T15:00', topic: 'Exams' })).body.meeting
  await call('classTeacher', 'POST', `/api/meetings/${meeting.id}/respond`, { action: 'accept' })
  await call('parent', 'POST', '/api/meetings', { studentId: 's-ada', teacherId: 't-2', startsAt: '2030-03-04T16:00', topic: 'Not answered' })
  const before = [inbox('p-1').length, inbox('t-1').length]
  const run = async () => {
    const pending = []
    await worker.scheduled({ cron: '* * * * *', scheduledTime: Date.parse('2030-03-04T06:15:00Z') }, env, { waitUntil(promise) { pending.push(promise) }, passThroughOnException() {} })
    await Promise.allSettled(pending)
  }
  await run()
  assert.equal(inbox('p-1').length, before[0] + 1)
  assert.equal(inbox('t-1').length, before[1] + 1)
  assert.match(inbox('p-1').at(-1).title, /Today: meeting with Mrs Class about Ada Obi/)
  await run()
  assert.equal(inbox('p-1').length, before[0] + 1, 'reminded once')
  assert.equal(inbox('t-2').filter(item => /Today/.test(item.title)).length, 0, 'unanswered requests are not reminded')

  // Every everyday read uses an index.
  for (const [sql, index] of [
    [`SELECT * FROM ptm_meetings WHERE tenant_id = 'a' AND teacher_id = 'b' AND starts_at BETWEEN 'x' AND 'y' ORDER BY starts_at DESC LIMIT 5`, 'idx_ptm_meetings_teacher'],
    [`SELECT * FROM ptm_meetings WHERE tenant_id = 'a' AND parent_id = 'b' AND starts_at BETWEEN 'x' AND 'y' ORDER BY starts_at DESC LIMIT 5`, 'idx_ptm_meetings_parent'],
    [`SELECT * FROM ptm_meetings WHERE tenant_id = 'a' AND starts_at BETWEEN 'x' AND 'y' ORDER BY starts_at DESC LIMIT 5`, 'idx_ptm_meetings_tenant_time'],
    [`SELECT * FROM ptm_meetings WHERE status = 'confirmed' AND reminded = 0 AND starts_at BETWEEN 'x' AND 'y' ORDER BY starts_at LIMIT 100`, 'idx_ptm_meetings_reminders'],
    [`SELECT * FROM ptm_slots WHERE tenant_id = 'a' AND teacher_id = 'b' AND starts_at > 'x' AND status = 'open' ORDER BY starts_at LIMIT 12`, 'idx_ptm_slots_teacher'],
  ]) {
    const plan = db.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(row => row.detail).join(' | ')
    assert.match(plan, new RegExp(index), `${sql} → ${plan}`)
  }
})
