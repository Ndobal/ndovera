import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { D1Shim } from './d1-shim.mjs'
import { newQuestionsReport } from './build/requestedExams.mjs'
import { ensureProspectTables } from './build/prospects.mjs'

// The Workers Free plan stops all database queries at 5M rows read a day. These are the heaviest
// everyday reads found on production (Nov 2026): each must use its index, not walk a table.

const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
const indexed = name => {
  const found = new RegExp('`(CREATE INDEX IF NOT EXISTS ' + name + ' [^`]+)`').exec(source)
  assert.ok(found, `${name} is in READ_INDEXES`)
  return found[1]
}

function database() {
  const db = new D1Shim()
  db.db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT, role TEXT, tenantId TEXT, status TEXT, createdAt TEXT);
    CREATE TABLE settings (studentId TEXT PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE subjects (id TEXT PRIMARY KEY, tenantId TEXT, name TEXT, classId TEXT, teacherId TEXT);
    CREATE INDEX idx_subjects_tenant_class_name ON subjects(tenantId, classId, name);
    CREATE INDEX idx_subjects_tenant_teacher_class ON subjects(tenantId, teacherId, classId);
    CREATE TABLE student_attendance_school (id TEXT PRIMARY KEY, tenant_id TEXT, student_id TEXT, class_id TEXT, date TEXT, status TEXT);
    CREATE TABLE curriculum_topics (id TEXT PRIMARY KEY, curriculum_id TEXT, topic TEXT, subject TEXT, subject_key TEXT, class_label TEXT, updated_at TEXT);
    CREATE TABLE curricula (id TEXT PRIMARY KEY, name TEXT, status TEXT);
  `)
  for (const name of ['idx_subjects_tenant_class_teacher', 'idx_attendance_school_class_date', 'idx_settings_class', 'idx_curriculum_topics_stamp']) db.db.exec(indexed(name))
  return db
}

const plan = (db, sql) => db.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(row => row.detail).join('\n')

test('a class\'s students start from that class, not from every student in the school', () => {
  const db = database()
  const at = source.indexOf('async function listStudentsForClass')
  assert.match(source.slice(at, at + 500), /FROM settings s\s+CROSS JOIN users u ON \(u\.email = s\.studentId OR u\.id = s\.studentId\)/)
  const steps = plan(db, `SELECT u.id FROM settings s CROSS JOIN users u ON (u.email = s.studentId OR u.id = s.studentId) WHERE u.tenantId = 'a' AND lower(u.role) = 'student' AND json_extract(s.payload, '$.classId') = 'c'`)
  assert.match(steps, /SEARCH s USING INDEX idx_settings_class/)
  assert.match(steps, /MULTI-INDEX OR/)
  assert.doesNotMatch(steps, /SCAN/)
})

test('the same students are found whichever key their settings use, and other classes and schools are left out', () => {
  const db = database()
  db.db.exec(`
    INSERT INTO users (id, email, name, role, tenantId, status) VALUES
      ('u1', 'one@a.test', 'One', 'student', 'a', 'active'), ('u2', 'two@a.test', 'Two', 'Student', 'a', 'active'),
      ('u3', 'three@a.test', 'Other class', 'student', 'a', 'active'), ('u4', 'four@b.test', 'Other school', 'student', 'b', 'active'), ('u5', 'five@a.test', 'A teacher', 'teacher', 'a', 'active');
    INSERT INTO settings (studentId, payload) VALUES
      ('one@a.test', '{"classId":"c"}'), ('u2', '{"classId":"c"}'), ('three@a.test', '{"classId":"d"}'), ('four@b.test', '{"classId":"c"}'), ('five@a.test', '{"classId":"c"}');
  `)
  const rows = db.db.prepare(`SELECT u.id FROM settings s CROSS JOIN users u ON (u.email = s.studentId OR u.id = s.studentId) WHERE u.tenantId = 'a' AND lower(u.role) = 'student' AND json_extract(s.payload, '$.classId') = 'c' ORDER BY u.id`).all()
  assert.deepEqual(rows.map(row => row.id), ['u1', 'u2'])
})

test('a class\'s subject teachers are read from that class alone', () => {
  const steps = plan(database(), `SELECT teacherId FROM subjects WHERE tenantId = 'a' AND classId = 'c'`)
  assert.match(steps, /idx_subjects_tenant_class_teacher \(tenantId=\? AND classId=\?\)/)
})

test('a score sheet reads only its class\'s students, from the class index, never the whole school', () => {
  const db = database()
  const at = source.indexOf('async function listResultStudentsByClass')
  const body = source.slice(at, at + 1800)
  assert.match(body, /FROM settings s\s+CROSS JOIN users u/)
  assert.doesNotMatch(body, /hydrateUserRecords/)
  const steps = plan(db, `SELECT u.id FROM settings s CROSS JOIN users u ON (u.email = s.studentId OR u.id = s.studentId) WHERE json_extract(s.payload, '$.classId') IN ('c1', 'c2') AND u.tenantId = 'a' AND u.role = 'student'`)
  assert.match(steps, /SEARCH s USING INDEX idx_settings_class/)
  assert.doesNotMatch(steps, /SCAN u\b/)
})

test('a class\'s attendance comes from an index, already in date order', () => {
  const steps = plan(database(), `SELECT * FROM student_attendance_school WHERE tenant_id = 'a' AND class_id = 'c' ORDER BY date DESC`)
  assert.match(steps, /idx_attendance_school_class_date \(tenant_id=\? AND class_id=\?\)/)
  assert.doesNotMatch(steps, /TEMP B-TREE/)
})

test('the outreach vault reads totals by primary key and recent messages from the sent-time index', async () => {
  const db = new D1Shim()
  await ensureProspectTables(db)
  const totalsPlan = plan(db, `SELECT sent_count, failed_count FROM prospect_message_totals WHERE id = 1`)
  assert.match(totalsPlan, /SEARCH prospect_message_totals USING INTEGER PRIMARY KEY/)
  const historyPlan = plan(db, `SELECT m.id, m.subject, m.sent_at, m.result, p.email, p.school_name FROM prospect_messages m LEFT JOIN prospect_schools p ON p.id = m.prospect_id ORDER BY m.sent_at DESC LIMIT 100`)
  assert.match(historyPlan, /SCAN m USING INDEX idx_prospect_messages_day/)
  assert.doesNotMatch(historyPlan, /TEMP B-TREE/)
})

test('the night builder pages through curriculum topics without sorting them all', () => {
  const steps = plan(database(), `SELECT ct.id FROM curriculum_topics ct JOIN curricula c ON c.id = ct.curriculum_id WHERE c.status = 'published' AND (ct.updated_at > '' OR (ct.updated_at = '' AND ct.id > '')) ORDER BY ct.updated_at, ct.id LIMIT 100`)
  assert.doesNotMatch(steps, /TEMP B-TREE/)
})

test('new questions by subject reads only the new rows, with no index or summary to keep', async () => {
  const db = new D1Shim()
  const at = new Date('2026-11-04T12:00:00Z')
  await newQuestionsReport(db, 7, at)
  const add = (id, subject, createdAt, quality, exam) => db.db.prepare(`INSERT INTO question_bank (id, tenant_id, subject, subject_key, type, prompt, normalized_prompt, question_hash, quality, playable, exam, created_at, updated_at) VALUES (?, 't', ?, ?, 'mcq', 'p', 'p', ?, ?, 1, ?, ?, ?)`).run(id, subject, subject.toLowerCase(), id, quality, exam, createdAt, createdAt)
  for (let index = 0; index < 500; index += 1) add(`old${index}`, 'Physics', '2026-01-01T00:00:00.000Z', 'ok', null)
  add('n1', 'English', '2026-11-01T00:00:00.000Z', 'ok', 'waec')
  add('n2', 'English', '2026-11-02T00:00:00.000Z', null, null)
  add('n3', 'Biology', '2026-11-03T00:00:00.000Z', 'upgraded', null)

  const seen = []
  const prepare = db.prepare.bind(db)
  db.prepare = sql => { seen.push(sql); return prepare(sql) }
  const report = await newQuestionsReport(db, 7, at)
  assert.equal(report.total, 3)
  assert.deepEqual(report.subjects[0], { key: 'english', name: 'English', total: 2, checked: 1, waiting: 1, forExams: 1 })
  assert.equal(report.subjects[1].name, 'Biology')
  assert.ok(!report.subjects.some(item => item.name === 'Physics'), 'old questions are not counted')
  assert.ok(seen.filter(sql => /WHERE rowid >= \? ORDER BY rowid LIMIT 1/.test(sql)).length <= 12, 'the search takes a few one-row reads')

  const plan = db.db.prepare(`EXPLAIN QUERY PLAN SELECT subject_key FROM question_bank WHERE rowid >= 1 AND created_at >= 'x' ORDER BY rowid LIMIT 50000`).all().map(row => row.detail).join(' ')
  assert.match(plan, /SEARCH question_bank USING INTEGER PRIMARY KEY \(rowid>\?\)/, plan)
  assert.equal((await newQuestionsReport(db, 1, at)).total, 0)
})

test('a question that lost its numbers is never served; a complete one is', async () => {
  const { questionIsIncomplete, toPlayable } = await import('./build/requestedExams.mjs')
  for (const prompt of ['Find the missing number.', 'Find the missing number.\n\n****', 'Study the table below and answer.', 'What is shown in the diagram?', 'Complete the pattern shown below.']) assert.equal(questionIsIncomplete(prompt), true, prompt)
  for (const prompt of ['Find the missing number.\n\n**5 + **?** = 9**', 'Complete the number pattern.\n\n| 3 | **?** | 7 |\n| --- | --- | --- |', 'Which of the following is a noun?', 'Find the missing numerator. $$\\frac{a}{b}$$', 'The mean of five values is 8. Find the missing value.']) assert.equal(questionIsIncomplete(prompt), false, prompt)
  assert.equal(questionIsIncomplete('Study the diagram below.', { imageUrl: 'https://x/y.png' }), false)
  assert.equal(questionIsIncomplete('Study the table below.', { passage: 'A table' }), false)
  const row = { id: 'q', type: 'mcq', options_json: '["1","2"]', answer_json: '"1"', tenant_id: 't' }
  assert.equal(toPlayable({ ...row, prompt: 'Find the missing number.' }), null)
  assert.ok(toPlayable({ ...row, prompt: 'Find the missing number: 1 + ? = 2' }))
})

test('parent links are found by index, by parent or by school and child', () => {
  const db = new D1Shim()
  db.db.exec(`CREATE TABLE parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT)`)
  db.db.exec(indexed('idx_parent_links_parent'))
  db.db.exec(indexed('idx_parent_links_tenant_student'))
  assert.match(plan(db, `SELECT 1 FROM parent_student_links WHERE parent_id = 'p' AND student_id = 's'`), /idx_parent_links_parent/)
  assert.match(plan(db, `SELECT DISTINCT parent_id FROM parent_student_links WHERE tenant_id = 't' AND student_id = 's'`), /idx_parent_links_tenant_student/)
  assert.match(plan(db, `SELECT DISTINCT student_id FROM parent_student_links WHERE tenant_id = 't' AND parent_id = 'p'`), /idx_parent_links_parent/)
  const users = new D1Shim()
  users.db.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, name TEXT, role TEXT, tenantId TEXT)`)
  users.db.exec(indexed('idx_users_tenant_name_key'))
  assert.match(plan(users, `SELECT id FROM users WHERE tenantId = 't' AND lower(replace(replace(replace(replace(name, ' ', ''), '.', ''), '-', ''), '''', '')) = 'eneojosamuel' AND lower(coalesce(email, '')) <> 'x' LIMIT 1`), /SEARCH users USING INDEX idx_users_tenant_name_key/)
})

test('a class\'s published results and the term\'s approved classes are read by index', () => {
  const db = new D1Shim()
  db.db.exec(`CREATE TABLE result_publications (id TEXT PRIMARY KEY, batch_id TEXT, tenant_id TEXT, student_id TEXT, session_name TEXT, term_name TEXT, payload_json TEXT, published_at TEXT);
    CREATE TABLE result_batches (id TEXT PRIMARY KEY, tenant_id TEXT, class_id TEXT, session_name TEXT, term_name TEXT, status TEXT, approved_at TEXT)`)
  db.db.exec(indexed('idx_result_publications_batch'))
  db.db.exec(indexed('idx_result_batches_tenant_term'))
  assert.match(plan(db, `SELECT id FROM result_publications WHERE batch_id = 'b' AND tenant_id = 't' ORDER BY student_id LIMIT 16 OFFSET 0`), /SEARCH result_publications USING INDEX idx_result_publications_batch \(batch_id=\?\)/)
  assert.doesNotMatch(plan(db, `SELECT id FROM result_publications WHERE batch_id = 'b' AND tenant_id = 't' ORDER BY student_id LIMIT 16`), /TEMP B-TREE/)
  assert.match(plan(db, `SELECT class_id FROM result_batches WHERE tenant_id = 't' AND session_name = 's' AND term_name = 'x' AND status = 'submitted' AND approved_at IS NOT NULL`), /idx_result_batches_tenant_term/)
})

test('unpublishing and the publish history are read and written by index, whatever the scope', () => {
  const db = new D1Shim()
  db.db.exec(`CREATE TABLE result_publications (id TEXT PRIMARY KEY, batch_id TEXT, tenant_id TEXT, student_id TEXT, session_name TEXT, term_name TEXT, payload_json TEXT, published_at TEXT);
    CREATE TABLE result_batches (id TEXT PRIMARY KEY, tenant_id TEXT, class_id TEXT, session_name TEXT, term_name TEXT, status TEXT, approved_at TEXT, publication_count INTEGER, first_published_at TEXT);
    CREATE TABLE result_publish_log (id TEXT PRIMARY KEY, tenant_id TEXT, class_id TEXT, session_name TEXT, term_name TEXT, action TEXT, scope TEXT, student_count INTEGER, student_ids_json TEXT, reason TEXT, actor_name TEXT, created_at TEXT)`)
  db.db.exec(indexed('idx_result_publications_batch'))
  db.db.exec(indexed('idx_result_batches_tenant_term'))
  const results = readFileSync(new URL('../src/results.ts', import.meta.url), 'utf8')
  db.db.exec(/'(CREATE INDEX IF NOT EXISTS idx_result_publish_log_class [^']+)'/.exec(results)[1])
  const school = plan(db, `DELETE FROM result_publications WHERE batch_id IN (SELECT id FROM result_batches WHERE tenant_id = 't' AND session_name = 's' AND term_name = 'x')`)
  assert.match(school, /SEARCH result_publications USING (COVERING )?INDEX idx_result_publications_batch/)
  assert.match(school, /SEARCH result_batches USING (COVERING )?INDEX idx_result_batches_tenant_term/)
  assert.match(plan(db, `DELETE FROM result_publications WHERE batch_id = 'b' AND student_id IN ('a', 'b')`), /SEARCH result_publications USING (COVERING )?INDEX idx_result_publications_batch/)
  const history = plan(db, `SELECT action FROM result_publish_log WHERE tenant_id = 't' AND class_id = 'c' AND session_name = 's' AND term_name = 'x' ORDER BY created_at DESC LIMIT 30`)
  assert.match(history, /idx_result_publish_log_class/)
  assert.doesNotMatch(history, /TEMP B-TREE|SCAN/)
})

test('a school’s events (its website, its events list) are read by the school, not by walking every school’s events', () => {
  const db = new D1Shim()
  db.db.exec(`CREATE TABLE school_events (id TEXT PRIMARY KEY, tenant_id TEXT, title TEXT, description TEXT, event_date TEXT, media_urls TEXT, created_at TEXT, updated_at TEXT)`)
  db.db.exec(indexed('idx_school_events_tenant_date'))
  const steps = plan(db, `SELECT * FROM school_events WHERE tenant_id = 'a' ORDER BY event_date DESC LIMIT 10`)
  assert.match(steps, /SEARCH school_events USING INDEX idx_school_events_tenant_date/)
  assert.doesNotMatch(steps, /TEMP B-TREE/)
  assert.match(source, /SELECT \* FROM school_events WHERE tenant_id = \? ORDER BY event_date DESC LIMIT 200/)
})

test('online payments to schools, wallets and admissions are read by index, a bounded number of rows', async () => {
  const { ensureSchoolPay } = await import('./build/schoolPay.mjs')
  const { ensureWallets } = await import('./build/wallet.mjs')
  const { ensureAdmissionDesk } = await import('./build/admissionsDesk.mjs')
  const db = new D1Shim()
  await ensureSchoolPay(db)
  await ensureWallets(db)
  await ensureAdmissionDesk(db)
  const uses = (sql, index) => {
    const steps = plan(db, sql)
    assert.match(steps, new RegExp(`USING (COVERING )?INDEX ${index}`), `${sql}\n${steps}`)
    assert.doesNotMatch(steps, /SCAN /, `${sql}\n${steps}`)
    return steps
  }
  assert.doesNotMatch(uses(`SELECT * FROM school_payments INDEXED BY idx_school_payments_tenant WHERE tenant_id = 't' ORDER BY created_at DESC LIMIT 100`, 'idx_school_payments_tenant'), /TEMP B-TREE/)
  assert.doesNotMatch(uses(`SELECT * FROM school_payments INDEXED BY idx_school_payments_payer WHERE payer_id = 'p' ORDER BY created_at DESC LIMIT 30`, 'idx_school_payments_payer'), /TEMP B-TREE/)
  uses(`SELECT COUNT(*) AS n FROM school_payments WHERE payer_id = 'p' AND created_at >= '2026-12-08'`, 'idx_school_payments_payer')
  uses(`SELECT * FROM school_pay_items WHERE tenant_id = 't' AND active = 1 ORDER BY name LIMIT 100`, 'idx_school_pay_items_tenant')
  uses(`SELECT COALESCE(SUM(-amount_kobo), 0) AS spent FROM wallet_entries INDEXED BY idx_wallet_entries_student WHERE tenant_id = 't' AND student_id = 's' AND created_at >= 'x' AND kind = 'spend' AND status = 'done'`, 'idx_wallet_entries_student')
  assert.doesNotMatch(uses(`SELECT * FROM wallet_entries INDEXED BY idx_wallet_entries_student WHERE tenant_id = 't' AND student_id = 's' ORDER BY created_at DESC LIMIT 50`, 'idx_wallet_entries_student'), /TEMP B-TREE/)
  assert.doesNotMatch(uses(`SELECT * FROM wallet_entries INDEXED BY idx_wallet_entries_status WHERE tenant_id = 't' AND status = 'pending' ORDER BY created_at LIMIT 100`, 'idx_wallet_entries_status'), /TEMP B-TREE/)
  uses(`SELECT id FROM wallet_entries WHERE ref_id = 'r' AND tenant_id = 't' AND kind = 'spend' AND status = 'done'`, 'idx_wallet_entries_ref')
  assert.doesNotMatch(uses(`SELECT * FROM wallet_accounts INDEXED BY idx_wallet_accounts_balance WHERE tenant_id = 't' ORDER BY balance_kobo DESC LIMIT 300`, 'idx_wallet_accounts_balance'), /TEMP B-TREE/)
  uses(`SELECT COUNT(*) AS n FROM admission_applications WHERE tenant_id = 't' AND created_at >= '2026-12-08'`, 'idx_admission_applications_tenant_created')
  assert.doesNotMatch(uses(`SELECT * FROM admission_applications INDEXED BY idx_admission_applications_tenant_created WHERE tenant_id = 't' ORDER BY created_at DESC LIMIT 100`, 'idx_admission_applications_tenant_created'), /TEMP B-TREE/)
  uses(`SELECT * FROM admission_applications WHERE exam_code = 'ABCD2345'`, 'idx_admission_applications_exam_code')
  uses(`SELECT id FROM admission_applications WHERE exam_code = 'ABCD2345'`, 'idx_admission_applications_exam_code')
  assert.doesNotMatch(uses(`SELECT id, applicant_name, access_token, status FROM admission_applications INDEXED BY idx_admission_applications_email WHERE tenant_id = 't' AND applicant_email = 'a@b.c' ORDER BY created_at DESC LIMIT 5`, 'idx_admission_applications_email'), /TEMP B-TREE/)
})

test('a family\'s fee receipts and adjustments are read by student, at most 200 each', () => {
  const finance = readFileSync(new URL('../src/finance.ts', import.meta.url), 'utf8')
  const db = new D1Shim()
  for (const table of ['finance_receipts', 'fee_adjustments']) db.db.exec(new RegExp('`(CREATE TABLE IF NOT EXISTS ' + table + ' [(][^`]+)`').exec(finance)[1])
  for (const index of ['idx_finance_receipts_student', 'idx_fee_adjustments_student']) db.db.exec(new RegExp('`(CREATE INDEX IF NOT EXISTS ' + index + ' [^`]+)`').exec(finance)[1])
  db.db.exec(`CREATE INDEX idx_finance_receipts_time ON finance_receipts(tenant_id, created_at)`)
  const receipts = plan(db, `SELECT id, receipt_no, payment_id, status, created_at, snapshot_json FROM finance_receipts WHERE tenant_id = 't' AND student_id = 's' ORDER BY created_at DESC LIMIT 200`)
  assert.match(receipts, /USING INDEX idx_finance_receipts_student/)
  assert.doesNotMatch(receipts, /TEMP B-TREE/)
  const adjustments = plan(db, `SELECT * FROM fee_adjustments WHERE tenant_id = 't' AND student_id = 's' ORDER BY created_at DESC LIMIT 200`)
  assert.match(adjustments, /USING INDEX idx_fee_adjustments_student/)
  assert.match(finance, /FROM finance_receipts WHERE tenant_id = \? AND student_id = \? ORDER BY created_at DESC LIMIT 200/)
})
