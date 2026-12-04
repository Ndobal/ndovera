import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema, cronMinute } from './d1-shim.mjs'
import * as academic from './build/academicSessions.mjs'

// The head's comment: only the HoS, Owner and the section's Head Teacher / Principal write it
// (also after the hand-in, not after publishing); a teacher's later save keeps it; last term's
// averages come from the term before, in a few indexed queries.

const SECRET = 'head-comments-test-secret'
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
  worker = (await import(`./build/worker.mjs?headcomments=${generation++}`)).default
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


const scores = (subjectId, rows) => ({ classId: 'jss1', rows: rows.map(([studentId, ca1, ca2, exam]) => ({ studentId, subjectId, caComponents: { ca1, ca2 }, examScore: exam })) })
const profile = (studentId, teacherRemark, principalRemark) => ({ classId: 'jss1', rows: [{ studentId, teacherRemark, principalRemark, affective: {}, ratings: {} }] })

test("heads write the head's comment; teachers cannot, and their saves keep it", async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 15, 50], ['s-2', 5, 5, 20]]))
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/profiles', profile('s-1', 'Kind and helpful.', 'typed by teacher'))).status, 200)

  const teacherSheet = await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')
  assert.equal(teacherSheet.body.permissions.canWriteHeadRemark, false)
  const hosSheet = await call(db, 'hos', 'GET', '/api/results/sheet?classId=jss1')
  assert.equal(hosSheet.body.permissions.canWriteHeadRemark, true)

  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/head-remark', { classId: 'jss1', studentId: 's-1', remark: 'x' })).status, 403)
  assert.equal((await call(db, 'hos', 'POST', '/api/results/head-remark', { classId: 'jss1', studentId: 's-9', remark: 'x' })).status, 404)
  const saved = await call(db, 'hos', 'POST', '/api/results/head-remark', { classId: 'jss1', studentId: 's-1', remark: 'An outstanding result overall.' })
  assert.equal(saved.status, 200, JSON.stringify(saved.body))

  // The teacher saves again with the old text: the teacher's remark changes, the head's stays.
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/profiles', profile('s-1', 'Kind, helpful and punctual.', 'typed by teacher'))).status, 200)
  const after = (await call(db, 'hos', 'GET', '/api/results/sheet?classId=jss1')).body.profiles.find(row => row.studentId === 's-1')
  assert.deepEqual([after.teacherRemark, after.principalRemark], ['Kind, helpful and punctual.', 'An outstanding result overall.'])

  // Handed in: still the head's to write. Published: refused.
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('e1', [['s-1', 15, 15, 50], ['s-2', 5, 5, 20]]))
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)
  assert.equal((await call(db, 'owner', 'POST', '/api/results/head-remark', { classId: 'jss1', studentId: 's-2', remark: 'Needs to work harder.' })).status, 200)
  db.db.exec(`UPDATE result_batches SET status = 'published' WHERE class_id = 'jss1'`)
  assert.equal((await call(db, 'owner', 'POST', '/api/results/head-remark', { classId: 'jss1', studentId: 's-2', remark: 'Changed.' })).status, 409)
})

test("last term's averages come from the term before (1st term → last session's 3rd), in few indexed queries", async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 15, 50]]))
  // Last session's 3rd term, in last year's class: Ada averaged 60 (70 and 50); Bola has nothing.
  db.db.exec(`
    INSERT INTO result_batches (id, tenant_id, class_id, session_name, term_name, status, created_at, updated_at) VALUES ('old3', 'school-a', 'pry6', '2025/2026', 'Third Term', 'published', 'x', 'x');
    INSERT INTO result_batches (id, tenant_id, class_id, session_name, term_name, status, created_at, updated_at) VALUES ('old2', 'school-a', 'pry6', '2025/2026', 'Second Term', 'published', 'x', 'x');
    INSERT INTO result_batches (id, tenant_id, class_id, session_name, term_name, status, created_at, updated_at) VALUES ('other', 'school-b', 'pry6', '2025/2026', 'Third Term', 'published', 'x', 'x');
    INSERT INTO result_ca_entries (id, batch_id, tenant_id, class_id, session_name, term_name, student_id, subject_id, subject_name, ca_score, exam_score, updated_at) VALUES
      ('a', 'old3', 'school-a', 'pry6', '2025/2026', 'Third Term', 's-1', 'm', 'Maths', 30, 40, 'x'),
      ('b', 'old3', 'school-a', 'pry6', '2025/2026', 'Third Term', 's-1', 'e', 'English', 20, 30, 'x'),
      ('c', 'old2', 'school-a', 'pry6', '2025/2026', 'Second Term', 's-1', 'e', 'English', 40, 60, 'x'),
      ('d', 'other', 'school-b', 'pry6', '2025/2026', 'Third Term', 's-1', 'e', 'English', 0, 0, 'x');
  `)
  assert.equal((await call(db, 'classTeacher', 'GET', '/api/results/previous-averages?classId=jss1')).status, 403)
  let queries = 0
  const prepare = db.prepare.bind(db)
  db.prepare = sql => { queries += 1; return prepare(sql) }
  const result = await call(db, 'hos', 'GET', '/api/results/previous-averages?classId=jss1')
  db.prepare = prepare
  assert.equal(result.status, 200, JSON.stringify(result.body))
  assert.deepEqual(result.body.previous, { sessionName: '2025/2026', termName: 'Third Term' })
  assert.deepEqual(result.body.averages, { 's-1': { average: 60, subjects: 2 } })
  assert.ok(queries < 50, `${queries} queries`)

  const batchPlan = db.db.prepare(`EXPLAIN QUERY PLAN SELECT id, term_name FROM result_batches WHERE tenant_id = ? AND session_name = ? LIMIT 400`).all('school-a', '2025/2026').map(row => row.detail).join(' | ')
  assert.match(batchPlan, /USING (COVERING )?INDEX/i, batchPlan)
  const entryPlan = db.db.prepare(`EXPLAIN QUERY PLAN SELECT student_id, ca_score, exam_score FROM result_ca_entries WHERE batch_id IN (?, ?) AND student_id IN (?, ?)`).all('old3', 'x', 's-1', 's-2').map(row => row.detail).join(' | ')
  assert.match(entryPlan, /USING INDEX/i, entryPlan)
})
