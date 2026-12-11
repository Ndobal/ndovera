import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema, cronMinute } from './d1-shim.mjs'
import * as academic from './build/academicSessions.mjs'

// Score sheets: subject teachers submit each subject to the class teacher, who can
// correct it and hands the whole class in once — now or at a scheduled time — and
// only when every student has every score. Late students can still be scored.
// Combined subjects put one subject's students from several classes on one sheet.

const SECRET = 'class-handin-test-secret'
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
  worker = (await import(`./build/worker.mjs?handin=${generation++}`)).default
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

// A row typed into (entered) has no empty parts, as the score sheet sends it; `blank` lists parts left empty.
const scores = (subjectId, rows, extra = {}) => ({ classId: 'jss1', rows: rows.map(([studentId, ca1, ca2 = 0, exam = 0, entered, blank]) => ({ studentId, subjectId, caComponents: { ca1, ca2 }, examScore: exam, entered, ...(blank ? { blankParts: blank } : entered ? { blankParts: [] } : {}) })), ...extra })

test('subjects go to the class teacher; the class is handed in once, complete; late students can still be scored', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)

  // The subject teacher cannot submit with a student missing; an absent student is recorded as typed zeros.
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50]]))
  const early = await call(db, 'maths', 'POST', '/api/results/ca-submissions', { classId: 'jss1', subjectId: 'm1' })
  assert.equal(early.status, 400)
  assert.match(early.body.error, /Bola/)
  const absent = await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 0, 0, 0, true]]))
  assert.equal(absent.body.savedRows, 1)
  const submitted = await call(db, 'maths', 'POST', '/api/results/ca-submissions', { classId: 'jss1', subjectId: 'm1' })
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body))
  assert.equal(submitted.body.submission.componentKey, 'all')

  // Submitted: the subject teacher is locked out; the class teacher sees and overwrites it.
  const blocked = await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 16, 10, 50]]))
  assert.deepEqual(blocked.body.locked.map(row => row.reason), ['submitted'])
  const ctSheet = await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')
  assert.equal(ctSheet.body.permissions.canHandIn, true)
  assert.equal(ctSheet.body.permissions.canSubmitSubjects, false)
  assert.equal(ctSheet.body.entries.length, 2)
  const corrected = await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 18, 10, 50], ['s-2', 0, 0, 0]]))
  assert.deepEqual([corrected.body.savedRows, corrected.body.overrides], [1, 1])
  const mathsSheet = await call(db, 'maths', 'GET', '/api/results/sheet?classId=jss1')
  assert.deepEqual([mathsSheet.body.permissions.canHandIn, mathsSheet.body.permissions.canSubmitSubjects], [false, true])

  // Only the class teacher hands in, and not while English is missing.
  assert.equal((await call(db, 'maths', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 403)
  const incomplete = await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })
  assert.equal(incomplete.status, 400)
  assert.match(incomplete.body.error, /English/)
  assert.equal(incomplete.body.missing.length, 2)

  // The assistant class teacher has the class teacher's rights: enters English for the class.
  const asstSheet = await call(db, 'assistant', 'GET', '/api/results/sheet?classId=jss1')
  assert.equal(asstSheet.status, 200, JSON.stringify(asstSheet.body))
  assert.equal(asstSheet.body.permissions.canHandIn, true)
  assert.equal((await call(db, 'assistant', 'POST', '/api/results/entries', scores('e1', [['s-1', 12, 12, 40], ['s-2', 11, 9, 35]]))).body.savedRows, 2)
  const handedIn = await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })
  assert.equal(handedIn.status, 200, JSON.stringify(handedIn.body))
  assert.equal(handedIn.body.batch.status, 'submitted')

  // ICT can see and help with the class sheet too.
  const ictSheet = await call(db, 'ict', 'GET', '/api/results/sheet?classId=jss1')
  assert.deepEqual([ictSheet.status, ictSheet.body.permissions.canManageEntries, ictSheet.body.permissions.canHandIn], [200, true, false])

  // A student joins after the hand-in: only they can be scored, and the class stays handed in.
  await new Promise(resolve => setTimeout(resolve, 5))
  await addPerson(db, ['s-3', 'chidi@a.test', 'student', 'school-a', 'Chidi', { classId: 'jss1' }])
  const late = await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 20, 10, 50], ['s-3', 14, 14, 44]]))
  assert.equal(late.status, 200, JSON.stringify(late.body))
  assert.deepEqual([late.body.savedRows, late.body.locked.map(row => [row.studentId, row.reason])], [1, [['s-1', 'handed_in']]])
  assert.equal(late.body.batch.status, 'submitted')
  const stillMissing = await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })
  assert.match(stillMissing.body.error, /Chidi \(English\)/)
  await call(db, 'english', 'POST', '/api/results/entries', scores('e1', [['s-3', 10, 10, 30]]))
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)
})

test('a C.A. or exam left empty blocks Submit; a typed 0 does not', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  // Bola's exam box was left empty.
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50, true], ['s-2', 12, 8, 0, true, ['exam']]]))
  const sheet = await call(db, 'maths', 'GET', '/api/results/sheet?classId=jss1')
  assert.deepEqual(sheet.body.entries.find(entry => entry.studentId === 's-2').blankParts, ['exam'])
  const blocked = await call(db, 'maths', 'POST', '/api/results/ca-submissions', { classId: 'jss1', subjectId: 'm1' })
  assert.equal(blocked.status, 400)
  assert.match(blocked.body.error, /Bola \(exam\)/)
  // A score saved before empty parts were kept, with exam 0, also counts as not entered.
  await db.prepare("UPDATE result_ca_entries SET blank_parts = NULL WHERE student_id = 's-2'").run()
  assert.equal((await call(db, 'maths', 'POST', '/api/results/ca-submissions', { classId: 'jss1', subjectId: 'm1' })).status, 400)
  // Typing 0 (the student truly scored 0) clears it, even though the score itself does not change.
  const typedZero = await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-2', 12, 8, 0, true]]))
  assert.equal(typedZero.body.savedRows, 1)
  assert.equal((await call(db, 'maths', 'POST', '/api/results/ca-submissions', { classId: 'jss1', subjectId: 'm1' })).status, 201)
  // The class Submit names the subject and the part missing.
  await call(db, 'english', 'POST', '/api/results/entries', scores('e1', [['s-1', 10, 10, 40, true], ['s-2', 0, 0, 30, true, ['ca1', 'ca2']]]))
  const classSubmit = await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })
  assert.equal(classSubmit.status, 400)
  assert.match(classSubmit.body.error, /Bola \(English C\.A\.\)/)
})

test('the class teacher returns a subject, and a scheduled hand-in goes through when it falls due', async () => {
  const db = await setup()
  await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 12, 10, 40]]))
  await call(db, 'maths', 'POST', '/api/results/ca-submissions', { classId: 'jss1', subjectId: 'm1' })
  const id = (await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')).body.caSubmissions[0].id
  assert.equal((await call(db, 'english', 'POST', `/api/results/ca-submissions/${id}/review`, { action: 'return', note: 'x' })).status, 403)
  assert.equal((await call(db, 'classTeacher', 'POST', `/api/results/ca-submissions/${id}/review`, { action: 'return', note: 'Check Bola' })).status, 200)
  assert.equal((await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 14, 10, 40]]))).body.savedRows, 1)

  // Scheduled while English is missing: the cron clears it and says why.
  const soon = new Date(Date.now() + 5 * 60_000).toISOString()
  assert.equal((await call(db, 'maths', 'POST', '/api/results/handin-schedule', { classId: 'jss1', at: soon })).status, 403)
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/handin-schedule', { classId: 'jss1', at: new Date(Date.now() - 1000).toISOString() })).status, 400)
  const scheduled = await call(db, 'classTeacher', 'POST', '/api/results/handin-schedule', { classId: 'jss1', at: soon })
  assert.equal(scheduled.status, 200, JSON.stringify(scheduled.body))
  assert.equal(scheduled.body.batch.scheduledHandInAt, soon)
  const runCron = async () => {
    db.db.exec(`UPDATE result_batches SET scheduled_handin_at = '2000-01-01T00:00:00.000Z' WHERE scheduled_handin_at IS NOT NULL`)
    const pending = []
    await worker.scheduled({ cron: '* * * * *', scheduledTime: cronMinute('odd') }, { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil: promise => pending.push(promise) })
    await Promise.allSettled(pending)
  }
  await runCron()
  let batch = (await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')).body.batch
  assert.deepEqual([batch.status, batch.scheduledHandInAt], ['draft', null])
  assert.match(batch.handInNote, /did not go through.*English/)

  await call(db, 'english', 'POST', '/api/results/entries', scores('e1', [['s-1', 12, 12, 40], ['s-2', 11, 9, 35]]))
  await call(db, 'classTeacher', 'POST', '/api/results/handin-schedule', { classId: 'jss1', at: soon })
  await runCron()
  batch = (await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')).body.batch
  assert.deepEqual([batch.status, batch.scheduledHandInAt, batch.handInNote], ['submitted', null, ''])
})

test('a special subject taught across classes is combined on one sheet, unless the school switches it off', async () => {
  const db = await setup()
  await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)
  const all = await call(db, 'hos', 'GET', '/api/results/subject-groups')
  assert.equal(all.body.canManage, true)
  const group = all.body.groups.find(item => item.subjectKey === 'fashion and design')
  assert.ok(group, JSON.stringify(all.body))
  assert.deepEqual([group.enabled, group.automatic, group.section, group.classIds.sort()], [true, true, 'senior', ['ss1a', 'ss1b']])
  assert.equal(group.label, 'SS 1–3')
  assert.equal(group.settingsSection, 'secondary')

  const mine = await call(db, 'fashion', 'GET', '/api/results/subject-groups')
  assert.deepEqual(mine.body.groups.map(item => item.id), [group.id])
  assert.equal((await call(db, 'english', 'GET', `/api/results/group-sheet?groupId=${group.id}`)).status, 403)
  const sheet = await call(db, 'fashion', 'GET', `/api/results/group-sheet?groupId=${group.id}`)
  assert.equal(sheet.status, 200, JSON.stringify(sheet.body))
  assert.deepEqual(sheet.body.students.map(student => [student.name, student.classId]), [['Tolu', 'ss1a'], ['Uche', 'ss1b']])

  assert.equal((await call(db, 'fashion', 'POST', '/api/results/group-submit', { groupId: group.id })).status, 400)
  const saved = await call(db, 'fashion', 'POST', '/api/results/group-entries', { groupId: group.id, rows: [
    { classId: 'ss1a', studentId: 's-4', caComponents: { ca1: 15, ca2: 12 }, examScore: 50 },
    { classId: 'ss1b', studentId: 's-5', caComponents: { ca1: 11, ca2: 10 }, examScore: 41 },
    { classId: 'ss1b', studentId: 's-4', caComponents: { ca1: 20, ca2: 20 }, examScore: 60 },
  ] })
  assert.deepEqual([saved.status, saved.body.savedRows], [200, 2])
  // Each score lands in the student's own class.
  const classA = await call(db, 'english', 'GET', '/api/results/sheet?classId=ss1a')
  assert.deepEqual(classA.body.entries.map(entry => [entry.studentId, entry.subjectId, entry.caScore]), [['s-4', 'f1', 27]])
  const submit = await call(db, 'fashion', 'POST', '/api/results/group-submit', { groupId: group.id })
  assert.deepEqual(submit.body.report.map(item => item.status), ['submitted', 'submitted'])

  assert.equal((await call(db, 'fashion', 'POST', '/api/results/subject-groups', { section: 'senior', subjectKey: 'fashion and design', enabled: false })).status, 403)
  const off = await call(db, 'ict', 'POST', '/api/results/subject-groups', { section: 'senior', subjectKey: 'fashion and design', enabled: false }); assert.equal(off.status, 200, JSON.stringify(off.body))
  assert.equal((await call(db, 'fashion', 'GET', `/api/results/group-sheet?groupId=${group.id}`)).status, 404)
  assert.deepEqual((await call(db, 'fashion', 'GET', '/api/results/subject-groups')).body.groups, [])
})

test('each section has its own score settings; a section not yet set says it is using the school-wide ones', async () => {
  const db = await setup()
  await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)
  const before = await call(db, 'owner', 'GET', '/api/results/settings?section=secondary')
  assert.equal(before.body.inherited, true)
  const secondary = { ...RESULT_SETTINGS, section: 'secondary', metadata: { ...RESULT_SETTINGS.metadata, caMaxScore: 30, examMaxScore: 70, caComponents: [{ key: 'ca1', label: 'Test', maxScore: 30 }] } }
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', secondary)).status, 200)
  const after = await call(db, 'owner', 'GET', '/api/results/settings?section=secondary')
  assert.deepEqual([after.body.inherited, after.body.settings.metadata.examMaxScore], [false, 70])
  const sheet = await call(db, 'english', 'GET', '/api/results/sheet?classId=ss1a')
  assert.equal(sheet.body.settings.metadata.examMaxScore, 70)
  assert.equal((await call(db, 'owner', 'GET', '/api/results/settings?section=primary')).body.inherited, true)
})

test('a student who leaves is taken off the score sheet (scores kept), so the class can still be handed in', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50]]))
  const before = (await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')).body.students.map(student => student.id)
  assert.ok(before.includes('s-2'))
  // Bola leaves the school (status written as the school typed it).
  db.db.prepare(`UPDATE users SET status = 'Transferred' WHERE id = 's-2'`).run()
  const after = (await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')).body.students.map(student => student.id)
  assert.ok(!after.includes('s-2'), JSON.stringify(after))
  const submitted = await call(db, 'maths', 'POST', '/api/results/ca-submissions', { classId: 'jss1', subjectId: 'm1' })
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body))
})

test('combined subjects: JSS and SS are separate groups, a choice saved as "secondary" still applies, and a school can make its own group', async () => {
  const db = await setup()
  db.db.exec(`INSERT INTO classes (id, tenantId, name, arm, classTeacherId) VALUES ('jss1x', 'school-a', 'JSS 1', 'X', ''), ('jss2x', 'school-a', 'JSS 2', 'X', ''), ('ss2a', 'school-a', 'SS 2', 'A', '')`)
  db.db.exec(`INSERT INTO subjects (id, tenantId, name, classId, teacherId) VALUES ('g1', 'school-a', 'GSM Repairs', 'jss1x', 't-gsm'), ('g2', 'school-a', 'GSM Repairs', 'jss2x', 't-gsm'), ('g3', 'school-a', 'GSM Repairs', 'ss1a', 't-gsm2'), ('g4', 'school-a', 'GSM Repairs', 'ss1b', 't-gsm2'), ('g5', 'school-a', 'GSM Repairs', 'ss2a', 't-gsm2')`)
  const groups = (await call(db, 'ict', 'GET', '/api/results/subject-groups')).body.groups.filter(group => group.subjectKey === 'gsm repairs')
  assert.deepEqual(groups.map(group => [group.label, group.classIds.sort()]), [['JSS 1–3', ['jss1x', 'jss2x']], ['SS 1–3', ['ss1a', 'ss1b', 'ss2a']]])
  // An old school-wide "secondary" choice keeps applying to both bands.
  db.db.exec(`INSERT INTO subject_groups (id, tenant_id, section, subject_key, name, class_ids_json, enabled, updated_by, updated_at) VALUES ('old', 'school-a', 'secondary', 'gsm repairs', 'GSM Repairs', '[]', 0, 'x', 'x')`)
  assert.ok((await call(db, 'ict', 'GET', '/api/results/subject-groups')).body.groups.filter(group => group.subjectKey === 'gsm repairs').every(group => !group.enabled))
  // The school's own group: SS 1 A and B only; SS 2 A leaves the automatic SS group.
  const made = await call(db, 'ict', 'POST', '/api/results/subject-groups', { custom: true, subjectKey: 'gsm repairs', name: 'GSM Repairs (SS 1)', classIds: ['ss1a', 'ss1b'] })
  assert.equal(made.status, 200, JSON.stringify(made.body))
  const after = (await call(db, 'ict', 'GET', '/api/results/subject-groups')).body
  const custom = after.groups.find(group => group.id === made.body.id)
  assert.deepEqual([custom.custom, custom.enabled, custom.classIds.sort(), custom.settingsSection], [true, true, ['ss1a', 'ss1b'], 'secondary'])
  assert.ok(!after.groups.some(group => !group.custom && group.subjectKey === 'gsm repairs' && group.classIds.includes('ss1a')))
  assert.ok(after.subjects.some(subject => subject.subjectKey === 'gsm repairs'))
  assert.equal((await call(db, 'ict', 'POST', '/api/results/subject-groups', { delete: true, id: made.body.id })).body.success, true)
})

test('rankings from the score sheet: subjects for their teachers, class positions for the class teacher; top three badged; positions can stay off the result', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 20, 20, 55]]))
  await call(db, 'english', 'POST', '/api/results/entries', scores('e1', [['s-1', 20, 20, 50], ['s-2', 10, 10, 30]]))

  const mine = await call(db, 'maths', 'GET', '/api/results/rankings?classId=jss1')
  assert.equal(mine.status, 200, JSON.stringify(mine.body))
  assert.deepEqual(mine.body.subjects.map(subject => subject.subjectName), ['Mathematics'])
  assert.deepEqual(mine.body.subjects[0].rows.map(row => [row.name, row.score, row.position, row.badge]), [['Bola', 95, 1, 'gold'], ['Ada', 75, 2, 'silver']])
  assert.equal(mine.body.overall, null, 'class positions are for the class teacher and leaders')

  const all = await call(db, 'classTeacher', 'GET', '/api/results/rankings?classId=jss1')
  assert.deepEqual(all.body.subjects.map(subject => subject.subjectName), ['English', 'Mathematics'])
  assert.deepEqual(all.body.overall.map(row => [row.name, row.position]), [['Ada', 1], ['Bola', 2]])

  // The default report card for a secondary class is the Secondary Academic Report; badges ride on the result.
  const preview = await call(db, 'hos', 'GET', '/api/results/preview?classId=jss1&studentId=s-2')
  const payload = preview.body.publications[0].payload
  assert.deepEqual([payload.templateKey, payload.templateLayout.level, payload.summary.position], ['secondary-report-term', 'secondary', 2])
  assert.deepEqual(payload.summary.subjectBadges, [{ subjectName: 'Mathematics', place: 1 }, { subjectName: 'English', place: 2 }])
  // First term: no promotion on the result (only the last term of the session promotes).
  assert.equal(payload.summary.promotionStatus, '')

  // Positions for analysis only: off the result, still in the rankings.
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', { ...RESULT_SETTINGS, metadata: { ...RESULT_SETTINGS.metadata, positionsOnResult: false } })).status, 200)
  const quiet = (await call(db, 'hos', 'GET', '/api/results/preview?classId=jss1&studentId=s-2')).body.publications[0].payload
  assert.equal(quiet.summary.position, undefined)
  assert.ok(quiet.subjects.every(row => row.position === undefined))
  assert.equal((await call(db, 'classTeacher', 'GET', '/api/results/rankings?classId=jss1')).body.overall[0].position, 1)
})

test('report-card details fill themselves from the class register, the date of birth and Sessions & Terms; a typed value wins', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 20, 20, 55]]))
  db.db.exec(`UPDATE settings SET payload = json_set(payload, '$.dateOfBirth', '2014-01-15') WHERE studentId = 'ada@a.test'`)
  const term = db.db.prepare(`SELECT start_date, resumption_date FROM academic_terms WHERE name = 'First Term'`).get()
  const day = n => new Date(Date.parse(`${term.start_date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
  db.db.exec(`CREATE TABLE IF NOT EXISTS student_attendance_school (id TEXT PRIMARY KEY, tenant_id TEXT, student_id TEXT, class_id TEXT, date TEXT, status TEXT, notes TEXT, recorded_by TEXT, created_at TEXT, updated_at TEXT)`)
  db.db.exec(`INSERT INTO student_attendance_school (id, tenant_id, student_id, class_id, date, status) VALUES
    ('a1', 'school-a', 's-1', 'jss1', '${day(0)}', 'present'), ('a2', 'school-a', 's-1', 'jss1', '${day(1)}', 'absent'), ('a3', 'school-a', 's-1', 'jss1', '${day(2)}', 'late'), ('a7', 'school-a', 's-1', 'jss1', '${day(3)}', 'Morning only'),
    ('a4', 'school-a', 's-2', 'jss1', '${day(0)}', 'present'), ('a5', 'school-a', 's-2', 'jss1', '${day(1)}', 'present'), ('a6', 'school-a', 's-2', 'jss1', '${day(2)}', 'present')`)

  const sheet = (await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')).body
  // Counted in half-days: 4 days opened = 8; present, absent and late are 2 each, morning only 1 present + 1 absent.
  assert.deepEqual([sheet.reportDetails['s-1'].timesOpened, sheet.reportDetails['s-1'].daysPresent, sheet.reportDetails['s-1'].daysAbsent], ['8', '5', '3'])
  assert.ok(Number(sheet.reportDetails['s-1'].age) >= 12)
  assert.match(sheet.reportDetails['s-1'].resumptionDate, /, \d+(st|nd|rd|th) \w+, \d{4}$/)
  assert.equal(sheet.reportDetails['s-2'].age, undefined, 'no date of birth, no age')

  // A value typed on the sheet replaces the worked-out one; the rest stay automatic.
  await call(db, 'classTeacher', 'POST', '/api/results/profiles', { classId: 'jss1', rows: [{ studentId: 's-1', extra: { daysAbsent: '0' } }] })
  const extra = (await call(db, 'hos', 'GET', '/api/results/preview?classId=jss1&studentId=s-1')).body.publications[0].payload.extra
  assert.deepEqual([extra.timesOpened, extra.daysPresent, extra.daysAbsent], ['8', '5', '0'])
})

test('the HoS or Owner approves a handed-in class, and "publish all approved" sends only approved classes', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  const approve = (person, classId, approveIt = true) => call(db, person, 'POST', '/api/results/approve', { classId, approve: approveIt })

  // Nothing handed in yet: nothing to approve, and nothing to publish.
  assert.equal((await approve('hos', 'jss1')).status, 409)
  const nothing = await call(db, 'hos', 'POST', '/api/results/bulk-publish', {})
  assert.equal(nothing.status, 400)
  assert.match(nothing.body.error, /No class has approved results/)

  // JSS 1 is handed in, complete.
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 12, 10, 40]]))
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('e1', [['s-1', 12, 12, 40], ['s-2', 11, 9, 35]]))
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)

  // Only the HoS or Owner approves.
  assert.equal((await approve('classTeacher', 'jss1')).status, 403)
  assert.equal((await approve('ict', 'jss1')).status, 403)
  const approved = await approve('hos', 'jss1')
  assert.equal(approved.status, 200, JSON.stringify(approved.body))
  assert.ok(approved.body.batch.approvedAt)
  assert.equal(approved.body.batch.approvedBy, 'Head of School')
  const approvedAt = () => db.db.prepare(`SELECT approved_at FROM result_batches WHERE class_id = 'jss1'`).get().approved_at
  assert.ok(approvedAt())

  // Withdrawn, then approved by the Owner; reopening the batch clears the approval.
  assert.equal((await approve('owner', 'jss1', false)).body.batch.approvedAt, null)
  assert.ok((await approve('owner', 'jss1')).body.batch.approvedAt)
  assert.equal((await call(db, 'hos', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'draft' })).status, 200)
  assert.equal(approvedAt(), null)
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)
  await approve('hos', 'jss1')

  // One click publishes the approved class only (SS 1 A was never handed in).
  const published = await call(db, 'hos', 'POST', '/api/results/bulk-publish', {})
  assert.equal(published.status, 201, JSON.stringify(published.body))
  assert.equal(published.body.total, 1)
  const job = db.db.prepare(`SELECT class_ids_json FROM bulk_results_jobs WHERE id = ?`).get(published.body.jobId)
  assert.deepEqual(JSON.parse(job.class_ids_json), ['jss1'])

  // Once published, the HoS can fetch the class's results for the ZIP download (15 a request).
  const pending = []
  await worker.scheduled({ cron: '* * * * *', scheduledTime: cronMinute('odd') }, { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil: promise => pending.push(promise) })
  await Promise.allSettled(pending)
  assert.equal((await call(db, 'classTeacher', 'GET', '/api/results/class-records?classId=jss1')).status, 403)
  const records = await call(db, 'hos', 'GET', '/api/results/class-records?classId=jss1')
  assert.equal(records.status, 200, JSON.stringify(records.body))
  assert.equal(records.body.className, 'JSS 1')
  assert.equal(records.body.records.length, 2)
  assert.equal(records.body.nextOffset, null)
  assert.equal(typeof records.body.records[0].payload, 'object')
  assert.ok(records.body.records[0].payload.subjects.length >= 2)
  assert.match(records.body.records[0].verificationUrl, /result-verification/)
})

test('nursery and primary: the class teacher teaches every subject without a teacher of its own; secondary is left alone', async () => {
  const db = await setup()
  try { db.db.exec(`ALTER TABLE classes ADD COLUMN standard_level TEXT`) } catch {}
  // A school's own name ("Grade 2") is read through its standard level (Primary 3).
  db.db.exec(`INSERT INTO classes (id, tenantId, name, arm, classTeacherId) VALUES ('pry3', 'school-a', 'Grade 2', '', NULL);
    UPDATE classes SET standard_level = 'Primary 3' WHERE id = 'pry3';
    INSERT INTO subjects VALUES ('p-maths', 'school-a', 'Mathematics', 'pry3', NULL, 'x'), ('p-eng', 'school-a', 'English', 'pry3', NULL, 'x'), ('p-french', 'school-a', 'French', 'pry3', 't-fash', 'x');`)
  const teacherOf = id => db.db.prepare('SELECT teacherId FROM subjects WHERE id = ?').get(id).teacherId
  const setClassTeacher = (classId, teacherId) => call(db, 'owner', 'PUT', `/api/school/classes/${classId}`, { classTeacherId: teacherId })

  // The class teacher takes the subjects with no teacher; French keeps its own.
  assert.equal((await setClassTeacher('pry3', 't-james')).status, 200)
  assert.deepEqual([teacherOf('p-maths'), teacherOf('p-eng'), teacherOf('p-french')], ['t-james', 't-james', 't-fash'])
  // A new class teacher takes them over; French is still its own.
  await setClassTeacher('pry3', 't-eng')
  assert.deepEqual([teacherOf('p-maths'), teacherOf('p-eng'), teacherOf('p-french')], ['t-eng', 't-eng', 't-fash'])

  // English is given its own teacher: it stays with them when the class teacher changes.
  assert.equal((await call(db, 'owner', 'PUT', '/api/school/subjects/p-eng', { teacherId: 't-math' })).status, 200)
  await setClassTeacher('pry3', 't-james')
  assert.deepEqual([teacherOf('p-maths'), teacherOf('p-eng')], ['t-james', 't-math'])
  // Its own teacher cleared: back to the class teacher.
  await call(db, 'owner', 'PUT', '/api/school/subjects/p-eng', { teacherId: '' })
  assert.equal(teacherOf('p-eng'), 't-james')

  // A subject added to the class starts with the class teacher.
  const added = await call(db, 'owner', 'POST', '/api/school/subjects', { name: 'Basic Science', classId: 'pry3' })
  assert.equal(added.status, 201, JSON.stringify(added.body))
  assert.equal(teacherOf(added.body.id), 't-james')

  // No class teacher: the subjects that followed the class teacher are cleared; French keeps its own.
  await setClassTeacher('pry3', '')
  assert.deepEqual([teacherOf('p-maths'), teacherOf('p-eng'), teacherOf('p-french')], [null, null, 't-fash'])

  // JSS 1 is secondary: its class teacher does not take its subjects.
  db.db.exec(`INSERT INTO subjects (id, tenantId, name, classId, teacherId, createdAt) VALUES ('j-agric', 'school-a', 'Agricultural Science', 'jss1', NULL, 'x')`)
  await setClassTeacher('jss1', 't-asst')
  assert.equal(teacherOf('j-agric'), null)
})

test('from the term after 2026/2027 First Term, results wait for an unpaid Ndovera invoice; the school is sent to pay it', async () => {
  const db = await setup()
  // This term (2026/2027 First Term) is exempt: an unpaid invoice does not hold results yet.
  await call(db, 'hos', 'GET', '/api/tenants/term-bills')
  const now = new Date().toISOString()
  const bill = (id, session, term, status) => db.db.prepare(`INSERT INTO tenant_term_bills (id, tenant_id, session, term, billable_users, rate_cents, amount_cents, status, created_at, updated_at, pay_token)
    VALUES (?, 'school-a', ?, ?, 10, 50000, 500000, ?, ?, ?, ?)`).run(id, session, term, status, now, now, `tok-${id}`)
  bill('b1', '2026/2027', 'First Term', 'unpaid')
  const exempt = await call(db, 'hos', 'POST', '/api/results/bulk-publish', { classIds: ['jss1'], session: '2026/2027', term: 'First Term' })
  assert.equal(exempt.status, 201, JSON.stringify(exempt.body))

  bill('b2', '2026/2027', 'Second Term', 'unpaid')
  const held = await call(db, 'owner', 'POST', '/api/results/bulk-publish', { classIds: ['jss1'], session: '2026/2027', term: 'Second Term' })
  assert.equal(held.status, 402)
  assert.equal(held.body.code, 'TERM_FEE_UNPAID')
  assert.match(held.body.error, /cannot be published until this term's Ndovera subscription \(₦5,000\) is paid/)
  assert.match(held.body.payUrl, /tok-b2/)
  const single = await call(db, 'owner', 'POST', '/api/results/publish', { classId: 'jss1', session: '2026/2027', term: 'Second Term' })
  assert.equal(single.status, 402)

  // Paid: results go out.
  db.db.prepare(`UPDATE tenant_term_bills SET status = 'paid', paid_at = ? WHERE id = 'b2'`).run(now)
  assert.equal((await call(db, 'owner', 'POST', '/api/results/bulk-publish', { classIds: ['jss1'], session: '2026/2027', term: 'Second Term' })).status, 201)
})

test("a student who does not take a subject is taken off it by its teacher, the class teacher, ICT, HoS or Owner — and it leaves their result", async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  const remove = (who, subjectId, studentId) => call(db, who, 'POST', `/api/classrooms/jss1/subjects/${subjectId}/remove-student`, { studentId })
  const restore = (who, subjectId, studentId) => call(db, who, 'DELETE', `/api/classrooms/jss1/subjects/${subjectId}/remove-student/${studentId}`)

  // Bola had a Maths score typed before anyone noticed he does not take it.
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 0, 0, 0, true]]))
  assert.equal((await remove('english', 'm1', 's-2')).status, 403, 'another subject teacher cannot')
  assert.equal((await remove('maths', 'x9', 's-2')).status, 404)
  assert.equal((await remove('maths', 'm1', 's-2')).status, 200, 'the Maths teacher can')
  assert.equal((await remove('classTeacher', 'm1', 's-2')).status, 200, 'twice is fine')
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM subject_exclusions`).get().n, 1, 'recorded once')
  for (const who of ['ict', 'hos', 'owner']) {
    assert.equal((await restore(who, 'e1', 's-2')).status, 200)
  }
  const sheet = (await call(db, 'maths', 'GET', '/api/results/sheet?classId=jss1')).body
  assert.deepEqual(sheet.exclusions, { m1: ['s-2'] })

  // The class hands in without Bola's Maths, and his result leaves Maths off (the score is kept).
  await call(db, 'english', 'POST', '/api/results/entries', scores('e1', [['s-1', 12, 12, 40], ['s-2', 11, 9, 35]]))
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)
  const preview = (await call(db, 'hos', 'GET', '/api/results/preview?classId=jss1&studentId=s-2')).body
  assert.deepEqual(preview.publications[0].payload.subjects.map(row => row.subjectName), ['English'])
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM result_ca_entries WHERE student_id = 's-2' AND subject_id = 'm1'`).get().n, 1)

  // Put back: Maths is on his sheet again.
  assert.equal((await restore('maths', 'm1', 's-2')).status, 200)
  assert.deepEqual((await call(db, 'maths', 'GET', '/api/results/sheet?classId=jss1')).body.exclusions, {})
})

test('between terms (the term closed by date, the next not begun) the score sheet stays on the term that ended, scores and all', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 20, 20, 55]]))
  // An old pre-calendar session record, as Genesis has: it must not take over.
  db.db.exec(`CREATE TABLE IF NOT EXISTS school_sessions (id TEXT PRIMARY KEY, tenantId TEXT, session TEXT, term TEXT, startDate TEXT, endDate TEXT, createdAt TEXT);
    INSERT INTO school_sessions VALUES ('old', 'school-a', '2025/2026', 'Term 3', '', '', '2025-01-01')`)
  // The nightly job closes First Term when its end date passes; Second Term starts later.
  db.db.exec(`UPDATE academic_terms SET status = 'completed', completed_at = '2026-12-04T23:00:19.831Z' WHERE name = 'First Term'`)
  const sheet = (await call(db, 'maths', 'GET', '/api/results/sheet?classId=jss1')).body
  assert.deepEqual([sheet.period?.sessionName, sheet.period?.termName], ['2026/2027', 'First Term'])
  assert.equal(sheet.entries.filter(entry => entry.subjectId === 'm1').length, 2, 'the scores typed in First Term are there')
  // Saving in the break goes to First Term too.
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 16, 10, 50]]))
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM result_ca_entries WHERE term_name != 'First Term'`).get().n, 0)
  // Once Second Term opens, the sheet moves on.
  db.db.exec(`UPDATE academic_terms SET status = 'active' WHERE name = 'Second Term'`)
  assert.equal((await call(db, 'maths', 'GET', '/api/results/sheet?classId=jss1')).body.period?.termName, 'Second Term')
})

test("scores typed between terms (saved to the old period) move back into the term on the next sheet load; last year's results stay", async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  db.db.exec(`CREATE TABLE IF NOT EXISTS school_sessions (id TEXT PRIMARY KEY, tenantId TEXT, session TEXT, term TEXT, startDate TEXT, endDate TEXT, createdAt TEXT);
    INSERT INTO school_sessions VALUES ('old', 'school-a', '2025/2026', 'Term 3', '', '', '2025-01-01')`)
  // First Term: Maths typed in term.
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 20, 20, 55]]))
  // The break: scores typed then went to 2025/2026 Term 3 — English for both, and a newer Maths for Bola.
  const old = { sessionName: '2025/2026', termName: 'Term 3' }
  assert.equal((await call(db, 'english', 'POST', '/api/results/entries', { ...scores('e1', [['s-1', 12, 12, 40], ['s-2', 11, 9, 35]]), ...old })).status, 200)
  await new Promise(resolve => setTimeout(resolve, 5))
  await call(db, 'maths', 'POST', '/api/results/entries', { ...scores('m1', [['s-2', 18, 18, 60]]), ...old })
  // Last year's real Term 3 result for a student who has moved up: saved before First Term began.
  db.db.exec(`INSERT INTO result_ca_entries (id, batch_id, tenant_id, class_id, session_name, term_name, student_id, subject_id, subject_name, ca_score, exam_score, updated_at)
    SELECT 'lastyear', batch_id, tenant_id, class_id, session_name, term_name, 'old-student', 'm1', 'Mathematics', 30, 60, '2025-07-01T00:00:00.000Z' FROM result_ca_entries WHERE term_name = 'Term 3' LIMIT 1`)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM result_ca_entries WHERE term_name = 'Term 3'`).get().n, 4)

  const sheet = (await call(db, 'english', 'GET', '/api/results/sheet?classId=jss1')).body
  const first = db.db.prepare(`SELECT student_id, subject_id, ca_score, exam_score FROM result_ca_entries WHERE term_name = 'First Term' ORDER BY subject_id, student_id`).all()
  assert.deepEqual(first.map(row => [row.student_id, row.subject_id, row.exam_score]), [['s-1', 'e1', 40], ['s-2', 'e1', 35], ['s-1', 'm1', 50], ['s-2', 'm1', 60]], 'moved, and the newer Maths wins')
  assert.deepEqual(db.db.prepare(`SELECT id FROM result_ca_entries WHERE term_name = 'Term 3'`).all().map(row => row.id), ['lastyear'])
  assert.equal(sheet.entries.length, 4, 'the sheet shows them at once')
  // Teachers can keep saving them (the moved scores have the ids the app uses).
  assert.equal((await call(db, 'english', 'POST', '/api/results/entries', scores('e1', [['s-1', 13, 12, 40]]))).status, 200)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM result_ca_entries WHERE term_name = 'First Term' AND subject_id = 'e1'`).get().n, 2)
})

test('a subject switched off "Print on results" stays on the score sheet, is not demanded at hand-in, and leaves every result', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  assert.equal((await call(db, 'maths', 'PUT', '/api/school/subjects/e1', { onResult: false })).status, 403, 'a teacher cannot')
  assert.equal((await call(db, 'ict', 'PUT', '/api/school/subjects/e1', { onResult: false })).status, 200)
  const listed = (await call(db, 'hos', 'GET', '/api/school/subjects')).body.subjects
  assert.equal(listed.find(row => row.id === 'e1').on_result, 0)
  assert.equal(listed.find(row => row.id === 'm1').on_result, 1)

  // English has no scores, yet the class hands in.
  await call(db, 'maths', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 12, 10, 40]]))
  const sheet = (await call(db, 'classTeacher', 'GET', '/api/results/sheet?classId=jss1')).body
  assert.deepEqual(sheet.subjects.map(row => [row.id, row.onResult]), [['e1', false], ['m1', true]])
  assert.equal(sheet.missingCount ?? sheet.missingScores.length, 0)
  // A score typed for English anyway is kept but not printed.
  await call(db, 'english', 'POST', '/api/results/entries', scores('e1', [['s-1', 20, 20, 60]]))
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)
  const preview = (await call(db, 'hos', 'GET', '/api/results/preview?classId=jss1&studentId=s-1')).body
  assert.deepEqual(preview.publications[0].payload.subjects.map(row => row.subjectName), ['Mathematics'])

  // Switched back on, it is printed (and demanded) again.
  assert.equal((await call(db, 'owner', 'PUT', '/api/school/subjects/e1', { onResult: true })).status, 200)
  assert.equal((await call(db, 'hos', 'GET', '/api/school/subjects')).body.subjects.find(row => row.id === 'e1').on_result, 1)
})

test('the head who approves is the head on the result (name, title and signature), beside the class teacher', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 12, 10, 40]]))
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('e1', [['s-1', 12, 12, 40], ['s-2', 11, 9, 35]]))
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)
  const signatures = async () => (await call(db, 'hos', 'GET', '/api/results/preview?classId=jss1&studentId=s-1')).body.publications[0].payload.signatures

  // Not approved yet: the Head of School, as before.
  assert.equal((await signatures()).head.name, 'Head of School')
  // The Owner approves: the Owner signs, as Proprietor; the class teacher is unchanged.
  assert.equal((await call(db, 'owner', 'POST', '/api/results/approve', { classId: 'jss1' })).status, 200)
  const byOwner = await signatures()
  assert.deepEqual([byOwner.head.name, byOwner.head.title, byOwner.classTeacher.name], ['The Owner', 'Proprietor', 'Sarah James'])
  // Withdrawn and approved by the HoS: the HoS signs.
  await call(db, 'owner', 'POST', '/api/results/approve', { classId: 'jss1', approve: false })
  await call(db, 'hos', 'POST', '/api/results/approve', { classId: 'jss1' })
  const byHos = await signatures()
  assert.deepEqual([byHos.head.name, byHos.head.title], ['Head of School', 'Head of School'])
})

test('approved results can be scheduled: they wait, publish when due, skip a class whose approval was withdrawn, and can be cancelled', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 12, 10, 40]]))
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('e1', [['s-1', 12, 12, 40], ['s-2', 11, 9, 35]]))
  await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })
  await call(db, 'hos', 'POST', '/api/results/approve', { classId: 'jss1' })
  const runCron = async () => {
    const pending = []
    await worker.scheduled({ cron: '* * * * *', scheduledTime: cronMinute('odd') }, { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil: promise => pending.push(promise) })
    await Promise.allSettled(pending)
  }
  const status = () => db.db.prepare(`SELECT status FROM result_batches WHERE class_id = 'jss1'`).get().status

  assert.equal((await call(db, 'hos', 'POST', '/api/results/bulk-publish', { publishAt: new Date(Date.now() + 200 * 86400_000).toISOString() })).status, 400, 'too far ahead')
  const later = await call(db, 'hos', 'POST', '/api/results/bulk-publish', { publishAt: new Date(Date.now() + 3600_000).toISOString() })
  assert.equal(later.status, 201, JSON.stringify(later.body))
  assert.ok(later.body.publishAt)
  await runCron()
  assert.equal(status(), 'submitted', 'not yet due')
  const jobs = (await call(db, 'hos', 'GET', '/api/results/bulk-jobs')).body.jobs
  assert.deepEqual([jobs[0].status, jobs[0].classIds], ['scheduled', ['jss1']])

  // Cancelled: nothing goes out even when it falls due.
  assert.equal((await call(db, 'hos', 'POST', `/api/results/bulk-jobs/${later.body.jobId}/cancel`)).status, 200)
  assert.equal((await call(db, 'hos', 'POST', `/api/results/bulk-jobs/${later.body.jobId}/cancel`)).status, 400)
  db.db.prepare(`UPDATE bulk_results_jobs SET publish_at = ? WHERE id = ?`).run(new Date(Date.now() - 1000).toISOString(), later.body.jobId)
  await runCron()
  assert.equal(status(), 'submitted')

  // Scheduled, approval withdrawn before the time: skipped.
  const second = await call(db, 'hos', 'POST', '/api/results/bulk-publish', { classIds: ['jss1'], publishAt: new Date(Date.now() + 3600_000).toISOString() })
  await call(db, 'hos', 'POST', '/api/results/approve', { classId: 'jss1', approve: false })
  db.db.prepare(`UPDATE bulk_results_jobs SET publish_at = ? WHERE id = ?`).run(new Date(Date.now() - 1000).toISOString(), second.body.jobId)
  await runCron()
  assert.equal(status(), 'submitted')
  assert.match(db.db.prepare(`SELECT errors_json FROM bulk_results_jobs WHERE id = ?`).get(second.body.jobId).errors_json, /Not approved/)

  // Approved again and scheduled: it publishes when due.
  await call(db, 'hos', 'POST', '/api/results/approve', { classId: 'jss1' })
  const third = await call(db, 'owner', 'POST', '/api/results/bulk-publish', { publishAt: new Date(Date.now() + 3600_000).toISOString() })
  db.db.prepare(`UPDATE bulk_results_jobs SET publish_at = ? WHERE id = ?`).run(new Date(Date.now() - 1000).toISOString(), third.body.jobId)
  await runCron()
  assert.equal(status(), 'published')
})

test('a score kept for a subject removed from the class shows on neither the sheet nor the result', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50], ['s-2', 12, 10, 40]]))
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('e1', [['s-1', 2, 0, 0]]))
  // English is taken off JSS 1 after a score was typed (the score row stays saved).
  db.db.prepare(`DELETE FROM subjects WHERE id = 'e1'`).run()
  const sheet = (await call(db, 'hos', 'GET', '/api/results/sheet?classId=jss1')).body
  assert.deepEqual([...new Set(sheet.entries.map(entry => entry.subjectId))], ['m1'])
  assert.ok(db.db.prepare(`SELECT COUNT(*) AS n FROM result_ca_entries WHERE subject_id = 'e1'`).get().n >= 1, 'kept, not deleted')
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)
  const preview = (await call(db, 'hos', 'GET', '/api/results/preview?classId=jss1&studentId=s-1')).body
  assert.deepEqual(preview.publications[0].payload.subjects.map(row => row.subjectName), ['Mathematics'])
})

test('published results: unpublish a class, chosen students or the whole school; a republish replaces them silently, on the record', async () => {
  const db = await setup()
  assert.equal((await call(db, 'owner', 'POST', '/api/results/settings', RESULT_SETTINGS)).status, 200)
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 50, true], ['s-2', 12, 10, 40, true]]))
  await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('e1', [['s-1', 12, 12, 40, true], ['s-2', 11, 9, 35, true]]))
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/batch-status', { classId: 'jss1', status: 'submitted' })).status, 200)
  const first = await call(db, 'hos', 'POST', '/api/results/publish', { classId: 'jss1' })
  assert.equal(first.status, 200, JSON.stringify(first.body))
  assert.equal(first.body.republished, false)
  const pubs = () => db.db.prepare(`SELECT student_id, payload_json FROM result_publications ORDER BY student_id`).all()
  const batch = () => db.db.prepare(`SELECT status, first_published_at, publication_count, unpublished_by FROM result_batches WHERE class_id = 'jss1'`).get()
  const maths = studentId => JSON.parse(pubs().find(row => row.student_id === studentId).payload_json).subjects.find(subject => /math/i.test(subject.name || subject.subjectName || '')) 
  assert.equal(pubs().length, 2)
  assert.ok(batch().first_published_at)

  // Only the HoS or Owner unpublishes.
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/unpublish', { scope: 'class', classId: 'jss1' })).status, 403)

  // Chosen students come down; the sheet reopens for corrections; the others stay up.
  const one = await call(db, 'hos', 'POST', '/api/results/unpublish', { scope: 'students', classId: 'jss1', studentIds: ['s-1'], reason: 'Wrong maths exam' })
  assert.equal(one.status, 200, JSON.stringify(one.body))
  assert.equal(one.body.removed, 1)
  assert.deepEqual(pubs().map(row => row.student_id), ['s-2'])
  assert.equal(batch().status, 'draft')
  assert.equal(batch().unpublished_by, 'Head of School')

  // The score is corrected and only that student is republished, replacing the old result, with no message to parents.
  assert.equal((await call(db, 'classTeacher', 'POST', '/api/results/entries', scores('m1', [['s-1', 15, 10, 58, true]]))).status, 200)
  const again = await call(db, 'owner', 'POST', '/api/results/publish', { classId: 'jss1', studentIds: ['s-1'] })
  assert.equal(again.status, 200, JSON.stringify(again.body))
  assert.equal(again.body.republished, true)
  assert.equal(again.body.publishedCount, 1)
  assert.equal(pubs().length, 2)
  assert.equal(batch().status, 'published')
  assert.equal(batch().publication_count, 2)
  if (maths('s-1')) assert.match(JSON.stringify(maths('s-1')), /58/)

  // The whole class, then nothing left to take down.
  assert.equal((await call(db, 'hos', 'POST', '/api/results/unpublish', { scope: 'class', classId: 'jss1' })).body.removed, 2)
  assert.equal(pubs().length, 0)
  assert.equal((await call(db, 'hos', 'POST', '/api/results/unpublish', { scope: 'class', classId: 'jss1' })).status, 409)

  // Republish the whole school in the background: every class published before goes out again, silently.
  const school = await call(db, 'hos', 'POST', '/api/results/bulk-publish', { republish: true })
  assert.equal(school.status, 201, JSON.stringify(school.body))
  assert.equal(school.body.total, 1)
  const pending = []
  await worker.scheduled({ cron: '* * * * *', scheduledTime: cronMinute('odd') }, { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil: promise => pending.push(promise) })
  await Promise.allSettled(pending)
  assert.equal(pubs().length, 2)
  const messages = db.db.prepare(`SELECT name FROM sqlite_master WHERE name = 'comm_events'`).get()
    ? db.db.prepare(`SELECT COUNT(*) AS n FROM comm_events WHERE type = 'results'`).get().n : 0
  assert.equal(messages, 0, 'a republish messages nobody')

  // Whole school down.
  const all = await call(db, 'owner', 'POST', '/api/results/unpublish', { scope: 'school', reason: 'Recheck' })
  assert.equal(all.status, 200, JSON.stringify(all.body))
  assert.equal(all.body.removed, 2)
  assert.equal(pubs().length, 0)

  // Every step is on the record.
  const log = await call(db, 'hos', 'GET', '/api/results/publish-log?classId=jss1')
  assert.equal(log.status, 200)
  assert.deepEqual(log.body.log.map(entry => `${entry.action}:${entry.scope}`).reverse(),
    ['published:class', 'unpublished:students', 'republished:students', 'unpublished:class', 'republished:class', 'unpublished:school'])
  assert.equal(log.body.log.find(entry => entry.scope === 'students' && entry.action === 'unpublished').reason, 'Wrong maths exam')
})
