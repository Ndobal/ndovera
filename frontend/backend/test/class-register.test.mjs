import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema, cronMinute } from './d1-shim.mjs'
import * as academic from './build/academicSessions.mjs'

// The class register: the class teacher marks every learner Present or Absent (with a reason) and
// submits once. Anyone skipped, or absent without a reason, and nothing is saved.

const SECRET = 'class-register-test-secret'
let worker
let generation = 0

const PEOPLE = {
  maths: ['t-math', 'math@a.test', 'teacher', 'school-a', 'Mr Maths'],
  english: ['t-eng', 'eng@a.test', 'teacher', 'school-a', 'Mrs English'],
  classTeacher: ['t-james', 'james@a.test', 'teacher', 'school-a', 'Sarah James'],
  assistant: ['t-asst', 'asst@a.test', 'teacher', 'school-a', 'Assistant Teacher'],
  fashion: ['t-fash', 'fash@a.test', 'teacher', 'school-a', 'Mrs Fashion'],
  ict: ['i-1', 'ict@a.test', 'ict', 'school-a', 'ICT Officer'],
  hos: ['h-1', 'hos@a.test', 'hos', 'school-a', 'Head of School'],
  owner: ['o-1', 'owner@a.test', 'owner', 'school-a', 'The Owner'],
  ada: ['s-1', 'ada@a.test', 'student', 'school-a', 'Ada', { classId: 'jss1' }],
  bola: ['s-2', 'bola@a.test', 'student', 'school-a', 'Bola', { classId: 'jss1' }],
  tolu: ['s-4', 'tolu@a.test', 'student', 'school-a', 'Tolu', { classId: 'ss1a' }],
  uche: ['s-5', 'uche@a.test', 'student', 'school-a', 'Uche', { classId: 'ss1b' }],
}

const RESULT_SETTINGS = {
  templateKey: 'premium-ledger',
  gradingScale: [{ minScore: 70, grade: 'A', remark: 'Excellent' }, { minScore: 0, grade: 'F', remark: 'Fail' }],
  ratingScale: [{ value: 5, label: 'Excellent' }, { value: 1, label: 'Poor' }],
  affectiveScale: [{ value: 5, label: 'Excellent' }, { value: 1, label: 'Poor' }],
  affectiveDomains: [{ key: 'punctuality', label: 'Punctuality' }],
  metadata: { affectiveWriteUp: 'Rate each area from 1 to 5.', caMaxScore: 40, examMaxScore: 60, caComponents: [{ key: 'ca1', label: 'CA 1', maxScore: 20 }, { key: 'ca2', label: 'CA 2', maxScore: 20 }] },
}

const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
const mondayOf = date => { const d = new Date(`${date}T00:00:00Z`); return addDays(date, -((d.getUTCDay() + 6) % 7)) }

async function addPerson(db, [id, email, role, tenant, name, extra = {}]) {
  await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
  await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active', ...extra })).run()
}

async function setup() {
  worker = (await import(`./build/worker.mjs?register=${generation++}`)).default
  academic.resetAcademicTablesCache()
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`
    CREATE TABLE subjects (id TEXT PRIMARY KEY, tenantId TEXT, name TEXT, classId TEXT, teacherId TEXT, createdAt TEXT);
    CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT);
    INSERT INTO tenants VALUES ('school-a', 'Genesis International School');
    INSERT INTO classes (id, tenantId, name, arm, classTeacherId) VALUES ('jss1', 'school-a', 'JSS 1', '', 't-james');
    INSERT INTO classes (id, tenantId, name, arm, classTeacherId) VALUES ('ss1a', 'school-a', 'SS 1', 'A', 't-eng');
    INSERT INTO classes (id, tenantId, name, arm, classTeacherId) VALUES ('ss1b', 'school-a', 'SS 1', 'B', 't-math');
    INSERT INTO subjects VALUES ('m1', 'school-a', 'Mathematics', 'jss1', 't-math', 'x');
    INSERT INTO subjects VALUES ('e1', 'school-a', 'English', 'jss1', 't-eng', 'x');
    INSERT INTO subjects VALUES ('f1', 'school-a', 'Fashion & Design', 'ss1a', 't-fash', 'x');
    INSERT INTO subjects VALUES ('f2', 'school-a', 'Fashion and Design', 'ss1b', 't-fash', 'x');
    INSERT INTO class_memberships VALUES ('cm1', 'school-a', 'jss1', 't-asst', 'teacher', 'x', 'x');
  `)
  for (const person of Object.values(PEOPLE)) await addPerson(db, person)
  await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind('o-1', JSON.stringify({ name: 'The Owner', email: 'owner@a.test', role: 'owner', tenantId: 'school-a', schoolId: 'school-a', status: 'active' })).run()
  const today = new Date().toISOString().slice(0, 10)
  const termStart = mondayOf(addDays(today, -21))
  const calendar = await academic.createSession(db, {
    tenantId: 'school-a', name: '2026/2027', startDate: termStart, endDate: addDays(termStart, 300), resumptionDate: termStart,
    terms: [
      { sequence: 1, name: 'First Term', startDate: termStart, endDate: addDays(termStart, 90), resumptionDate: addDays(termStart, 100) },
      { sequence: 2, name: 'Second Term', startDate: addDays(termStart, 100), endDate: addDays(termStart, 190), resumptionDate: addDays(termStart, 200) },
      { sequence: 3, name: 'Third Term', startDate: addDays(termStart, 200), endDate: addDays(termStart, 290), resumptionDate: addDays(termStart, 300) },
    ],
  })
  await academic.activateSession(db, { tenantId: 'school-a', sessionId: calendar.session.id })
  return db
}

async function call(db, person, method, path, body) {
  const [id, , role, tenantId, name] = PEOPLE[person]
  const token = await sign({ id, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
  const response = await worker.fetch(new Request(`https://ndovera.com${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  }), { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil() {}, passThroughOnException() {} })
  return { status: response.status, body: await response.json().catch(() => ({})) }
}


const DAY = new Date().toISOString().slice(0, 10)
const register = marks => ({ date: DAY, marks })

test('the register is refused while anyone is skipped or absent without a reason, then saved for the whole class at once', async () => {
  const db = await setup()
  const path = '/api/classrooms/jss1/attendance/register'

  const skipped = await call(db, 'classTeacher', 'POST', path, register([{ studentId: 's-1', morning: 'present', afternoon: 'present' }]))
  assert.equal(skipped.status, 400)
  assert.match(skipped.body.message, /Nothing was saved\. Not marked: Bola/)
  assert.deepEqual(skipped.body.skipped, ['s-2'])

  const noReason = await call(db, 'classTeacher', 'POST', path, register([{ studentId: 's-1', morning: 'present', afternoon: 'present' }, { studentId: 's-2', morning: 'absent', afternoon: 'absent', reason: '  ' }]))
  assert.equal(noReason.status, 400)
  assert.match(noReason.body.message, /Give a reason for: Bola/)
  assert.equal((() => { try { return db.db.prepare(`SELECT COUNT(*) AS n FROM student_attendance_school`).get().n } catch { return 0 } })(), 0, 'nothing saved')

  // A student of another class is ignored; a subject teacher cannot mark the register.
  assert.equal((await call(db, 'maths', 'POST', path, register([{ studentId: 's-1', morning: 'present', afternoon: 'present' }, { studentId: 's-2', morning: 'present', afternoon: 'present' }]))).status, 403)
  let queries = 0
  const prepare = db.prepare.bind(db)
  db.prepare = sql => { queries += 1; return prepare(sql) }
  const saved = await call(db, 'classTeacher', 'POST', path, register([{ studentId: 's-1', morning: 'present', afternoon: 'present' }, { studentId: 's-2', morning: 'absent', afternoon: 'absent', reason: 'Sick (malaria)' }, { studentId: 's-4', morning: 'present', afternoon: 'present' }]))
  db.prepare = prepare
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  assert.deepEqual([saved.body.saved, saved.body.present, saved.body.absent], [2, 1, 1])
  assert.ok(queries < 20, `${queries} queries`)
  const rows = db.db.prepare(`SELECT student_id, status, notes FROM student_attendance_school ORDER BY student_id`).all().map(row => ({ ...row }))
  assert.deepEqual(rows, [{ student_id: 's-1', status: 'Present', notes: null }, { student_id: 's-2', status: 'Absent', notes: 'Sick (malaria)' }])

  // Hospital in the morning: absent then, present in the afternoon — needs a reason; only one half marked is skipped.
  const halfNoReason = await call(db, 'classTeacher', 'POST', path, register([{ studentId: 's-1', morning: 'absent', afternoon: 'present' }, { studentId: 's-2', morning: 'present', afternoon: 'present' }]))
  assert.equal(halfNoReason.status, 400)
  assert.match(halfNoReason.body.message, /Give a reason for: Ada/)
  const oneHalf = await call(db, 'classTeacher', 'POST', path, register([{ studentId: 's-1', morning: 'present' }, { studentId: 's-2', morning: 'present', afternoon: 'present' }]))
  assert.match(oneHalf.body.message, /Not marked: Ada/)
  const afternoonOnly = await call(db, 'classTeacher', 'POST', path, register([{ studentId: 's-1', morning: 'absent', afternoon: 'present', reason: 'Hospital' }, { studentId: 's-2', morning: 'present', afternoon: 'absent', reason: 'Left early' }]))
  assert.deepEqual([afternoonOnly.body.present, afternoonOnly.body.part, afternoonOnly.body.absent], [0, 2, 0])
  assert.deepEqual(db.db.prepare(`SELECT student_id, status FROM student_attendance_school ORDER BY student_id`).all().map(row => row.status), ['Afternoon only', 'Morning only'])

  // Marking again the same day replaces the day's marks, and the class register shows them.
  assert.equal((await call(db, 'classTeacher', 'POST', path, register([{ studentId: 's-1', morning: 'present', afternoon: 'present' }, { studentId: 's-2', morning: 'present', afternoon: 'present' }]))).status, 200)
  const day = await call(db, 'classTeacher', 'GET', `/api/classrooms/jss1/attendance?date=${DAY}`)
  assert.deepEqual(day.body.attendance.map(row => [row.studentId, row.status]).sort(), [['s-1', 'Present'], ['s-2', 'Present']])

  assert.equal((await call(db, 'classTeacher', 'POST', path, { date: '2999-01-01', marks: [] })).status, 400)
})
