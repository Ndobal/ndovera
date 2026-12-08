// The admission office: the school's shareable form link, the admission fee paid into the school's
// bank (the parent says "I have paid", the Owner or HoS confirm) or online to the school's own
// Flutterwave account, and enrolment of the child into a class with the parent's account.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'admission-desk-secret'
const HASH = 'hook-hash'
let generation = 0

async function setup() {
  const worker = (await import(`./build/worker.mjs?admission=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  const schema = readFileSync(new URL('../d1/schema.sql', import.meta.url), 'utf8')
  db.db.exec(schema.match(/CREATE TABLE IF NOT EXISTS tenants \([\s\S]*?\);/)[0])
  const now = new Date().toISOString()
  db.db.prepare(`INSERT INTO tenants (id, school_name, school_slug, owner_name, owner_email, plan_key, requested_subdomain, website_domain, status, approval_status, payment_status, website_status, setup_fee_cents, student_fee_cents, discount_code, created_at, updated_at)
    VALUES ('school-a', 'Genesis School', 'genesis', 'Owner', 'owner@a', 'growth', 'genesis', 'genesis.ndovera.com', 'active', 'approved', 'paid', 'active', 0, 0, NULL, ?, ?)`).run(now, now)
  const people = { owner: ['own', 'owner@a', 'owner'], hos: ['hos', 'hos@a', 'hos'], teacher: ['teach', 'teach@a', 'teacher'] }
  for (const [id, email, role] of Object.values(people)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, id.toUpperCase(), role, 'school-a', 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name: id.toUpperCase(), email, role, roles: [role], tenantId: 'school-a', status: 'active', password: 'owner-pass-1' })).run()
  }
  db.db.exec(`INSERT INTO classes (id, tenantId, name, arm) VALUES ('jss1', 'school-a', 'JSS 1', 'A')`)
  const flw = { verify: {}, sent: [] }
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url)
    const body = init.body ? JSON.parse(init.body) : null
    const reply = data => new Response(JSON.stringify(data), { status: 200 })
    if (target.endsWith('/subaccounts')) return reply({ status: 'success', data: { subaccount_id: 'RS_GENESIS123', bank_name: 'Zenith Bank' } })
    if (target.endsWith('/payments')) { flw.sent.push(body); return reply({ status: 'success', data: { link: `https://checkout.flutterwave.com/${body.tx_ref}` } }) }
    if (target.includes('/transactions/verify_by_reference')) {
      const txRef = new URL(target).searchParams.get('tx_ref')
      return reply({ status: 'success', data: { id: 5, tx_ref: txRef, currency: 'NGN', status: 'pending', ...flw.verify[txRef] } })
    }
    return reply({})
  }
  const files = new Map()
  const UPLOADS = {
    async put(key, value, options) { files.set(key, { bytes: new Uint8Array(await new Response(value).arrayBuffer()), type: options?.httpMetadata?.contentType }) },
    async get(key) { const file = files.get(key); return file ? { body: file.bytes, httpMetadata: { contentType: file.type } } : null },
    async delete(key) { files.delete(key) },
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET, FLUTTERWAVE_SECRET_KEY: 'flw', FLUTTERWAVE_WEBHOOK_HASH: HASH, UPLOADS }
  const send = async (path, method, body, headers = {}) => {
    const isForm = body instanceof FormData
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: isForm ? headers : { 'Content-Type': 'application/json', ...headers }, body: isForm ? body : body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    const raw = await response.text()
    let parsed = {}
    try { parsed = JSON.parse(raw) } catch { parsed = { raw } }
    return { status: response.status, body: parsed, type: response.headers.get('Content-Type') }
  }
  const call = async (person, method, path, body) => {
    const [id, email, role] = people[person]
    const token = await sign({ id, email, role, roles: [role], tenantId: 'school-a', name: id.toUpperCase(), exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    return send(path, method, body, { Authorization: `Bearer ${token}`, 'X-Selected-Role': role })
  }
  const pub = (method, path, body) => send(path, method, body)
  return { db, call, pub, send, flw, files }
}

const FORM = { studentName: 'chika  obi', parentName: 'Mrs Obi', parentEmail: 'mum@obi.test', parentPhone: '08031234567', desiredClass: 'JSS 1 A', dateOfBirth: '2014-05-02', gender: 'Female' }

test('a parent applies through the link and pays into the school\'s bank; the HoS confirms and enrols the child', async () => {
  const { call, pub, db, send } = await setup()
  assert.equal((await call('teacher', 'GET', '/api/admissions-crm/context')).status, 403)
  const context = (await call('owner', 'GET', '/api/admissions-crm/context')).body
  const code = context.settings.formCode
  assert.match(context.link, new RegExp(`/apply/${code}$`))

  // Closed: the form says so and refuses applications.
  assert.equal((await pub('GET', `/api/public/admission-form/${code}`)).body.open, false)
  assert.equal((await pub('POST', `/api/public/admission-form/${code}`, FORM)).status, 403)
  // Opening with a fee by bank needs the bank details.
  assert.equal((await call('hos', 'PUT', '/api/admissions-crm/settings', { open: true, feeNaira: 5000, payBank: true })).status, 400)
  assert.equal((await call('hos', 'PUT', '/api/admissions-crm/settings', { open: true, feeNaira: 5000, payBank: true, payOnline: true, bank: { bankName: 'Zenith', accountName: 'Genesis School', accountNumber: '0123456789' } })).status, 400, 'no online account yet')
  assert.equal((await call('hos', 'PUT', '/api/admissions-crm/settings', { open: true, feeNaira: 5000, payBank: true, bank: { bankName: 'Zenith', accountName: 'Genesis School', accountNumber: '0123456789' } })).status, 200)

  const form = (await pub('GET', `/api/public/admission-form/${code}`)).body
  assert.deepEqual([form.school.name, form.open, form.feeNaira, form.payOnline, form.classes], ['Genesis School', true, 5000, false, ['JSS 1 A']])
  assert.equal((await pub('GET', '/api/public/admission-form/wrongcode')).status, 404)
  assert.equal((await pub('POST', `/api/public/admission-form/${code}`, { ...FORM, website: 'spam' })).body.token, '', 'the hidden field catches robots')
  assert.equal((await pub('POST', `/api/public/admission-form/${code}`, { ...FORM, studentName: '' })).status, 400)
  const sent = await pub('POST', `/api/public/admission-form/${code}`, FORM)
  assert.equal(sent.status, 201, JSON.stringify(sent.body))
  const token = sent.body.token

  const tracked = (await pub('GET', `/api/public/admission/${token}`)).body.application
  // With a fee the form waits for it: not sent yet, no exam code.
  assert.deepEqual([tracked.status, tracked.paymentStatus, tracked.feeNaira, tracked.bank.accountNumber, tracked.submitted], ['awaiting_payment', 'unpaid', 5000, '0123456789', false])
  assert.equal('reviewNotes' in tracked, false, 'staff notes never reach the parent')
  assert.equal('examCode' in tracked, false, 'the exam code is given at the school')
  // Documents can come later and never hold the form back.
  const doc = new FormData()
  doc.append('label', 'Birth certificate')
  doc.append('file', new Blob([new Uint8Array([37, 80, 68, 70])], { type: 'application/pdf' }), 'birth.pdf')
  const uploaded = await send(`/api/public/admission/${token}/documents`, 'POST', doc)
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body))
  assert.deepEqual(uploaded.body.application.documents.map(d => d.label), ['Birth certificate'])
  const badDoc = new FormData()
  badDoc.append('file', new Blob(['x'], { type: 'text/html' }), 'x.html')
  assert.equal((await send(`/api/public/admission/${token}/documents`, 'POST', badDoc)).status, 400)
  assert.equal((await pub('POST', `/api/public/admission/${token}/paid`, { payerName: 'Ngozi Obi', reference: 'TRF-1' })).body.application.paymentStatus, 'claimed')
  assert.equal((await pub('POST', `/api/public/admission/${token}/paid`, { payerName: 'Ngozi Obi' })).status, 400, 'already waiting')

  const listed = (await call('hos', 'GET', '/api/admissions-crm/context?status=payment')).body.applications
  assert.equal(listed.length, 1)
  const id = listed[0].id
  // Enrolling before the fee is confirmed needs a deliberate "without the fee".
  assert.equal((await call('hos', 'POST', `/api/admissions-crm/applications/${id}/enrol`, { classId: 'jss1' })).status, 409)
  assert.equal((await call('teacher', 'POST', `/api/admissions-crm/applications/${id}/payment`, { confirm: true })).status, 403)
  assert.equal(listed[0].examCode, '', 'no exam code until the fee is paid')
  assert.equal((await call('hos', 'POST', `/api/admissions-crm/applications/${id}/status`, { status: 'approved' })).status, 400, 'not sent until paid')
  const confirmed = (await call('hos', 'POST', `/api/admissions-crm/applications/${id}/payment`, { confirm: true })).body.application
  assert.deepEqual([confirmed.paymentStatus, confirmed.status], ['paid', 'pending'])
  assert.match(confirmed.examCode, /^[A-Z0-9]{8}$/, 'the form is sent and gets its exam code')
  const opened = await call('hos', 'GET', `/api/admissions-crm/applications/${id}/documents/${confirmed.documents[0].id}`)
  assert.equal(opened.status, 200)
  assert.equal(opened.type, 'application/pdf')
  assert.equal((await call('teacher', 'GET', `/api/admissions-crm/applications/${id}/documents/${confirmed.documents[0].id}`)).status, 403)
  assert.equal((await pub('GET', `/api/public/admission/${token}`)).body.application.payment.payerName, 'Ngozi Obi', 'the receipt names the payer')
  // The school types the entrance exam score (manual exam).
  assert.equal((await call('teacher', 'POST', `/api/admissions-crm/applications/${id}/exam-score`, { score: 70, max: 100 })).status, 403)
  const scored = await call('hos', 'POST', `/api/admissions-crm/applications/${id}/exam-score`, { score: 72, max: 100 })
  assert.deepEqual([scored.body.application.exam.score, scored.body.application.exam.max], [72, 100])
  assert.equal((await call('hos', 'POST', `/api/admissions-crm/applications/${id}/exam-score`, { score: 120, max: 100 })).status, 400)
  assert.equal((await call('hos', 'POST', `/api/admissions-crm/applications/${id}/status`, { status: 'approved', note: 'Passed the interview' })).body.application.status, 'approved')

  const enrolled = await call('hos', 'POST', `/api/admissions-crm/applications/${id}/enrol`, { classId: 'jss1' })
  assert.equal(enrolled.status, 200, JSON.stringify(enrolled.body))
  assert.equal(enrolled.body.application.status, 'enrolled')
  const student = db.db.prepare(`SELECT id, name, email FROM users WHERE id = ?`).get(enrolled.body.application.studentId)
  assert.equal(student.name, 'Chika Obi')
  assert.equal(student.email, 'chika.obi@genesis.ndovera.com', 'the school’s student email format')
  assert.equal(enrolled.body.studentEmail, 'chika.obi@genesis.ndovera.com')
  assert.ok(db.db.prepare(`SELECT 1 FROM users WHERE lower(email) = 'mum@obi.test' AND role = 'parent'`).get(), 'the parent account uses the form’s email')
  assert.ok(db.db.prepare(`SELECT 1 FROM parent_student_links WHERE student_id = ?`).get(student.id), 'the parent is linked')
  assert.equal((await call('hos', 'POST', `/api/admissions-crm/applications/${id}/enrol`, { classId: 'jss1' })).status, 400)
})

test('the admission fee paid online goes to the school\'s own account and is confirmed by Flutterwave', async () => {
  const { call, pub, send, flw } = await setup()
  assert.equal((await call('owner', 'POST', '/api/school-pay/account', { bankCode: '057', accountNumber: '0123456789', password: 'owner-pass-1' })).status, 200)
  const code = (await call('owner', 'PUT', '/api/admissions-crm/settings', { open: true, feeNaira: 10000, payBank: false, payOnline: true })).body.settings.formCode
  const token = (await pub('POST', `/api/public/admission-form/${code}`, FORM)).body.token
  assert.equal((await pub('POST', `/api/public/admission/${token}/paid`, { payerName: 'Ngozi Obi' })).status, 400, 'the school takes this fee online only')
  const checkout = await pub('POST', `/api/public/admission/${token}/checkout`)
  assert.equal(checkout.status, 200, JSON.stringify(checkout.body))
  assert.deepEqual(flw.sent[0].subaccounts, [{ id: 'RS_GENESIS123', transaction_charge_type: 'flat_subaccount', transaction_charge: 10000 }])
  const txRef = checkout.body.txRef
  assert.equal(flw.sent[0].amount, (checkout.body.payment.grossKobo / 100).toFixed(2))
  flw.verify[txRef] = { status: 'successful', amount: checkout.body.payment.grossKobo / 100 }
  assert.equal((await send('/api/webhooks/payments/flutterwave', 'POST', { data: { tx_ref: txRef } }, { 'verif-hash': HASH })).body.paid, true)
  const confirmed = await pub('POST', `/api/public/admission/${token}/confirm`, { txRef })
  assert.deepEqual([confirmed.body.paid, confirmed.body.application.paymentStatus], [true, 'paid'])
  // Another application's payment cannot be used for this one.
  const other = (await pub('POST', `/api/public/admission-form/${code}`, { ...FORM, studentName: 'Emeka Obi' })).body.token
  assert.equal((await pub('POST', `/api/public/admission/${other}/confirm`, { txRef })).status, 400)
})

test('the entrance exam is written on Ndovera with the code, marked at once, once only', async () => {
  const { call, pub } = await setup()
  const questions = [
    { text: '2 + 2 = ?', options: ['3', '4', '5'], answer: 1 },
    { text: 'Capital of Nigeria?', options: ['Lagos', 'Abuja'], answer: 1 },
  ]
  assert.equal((await call('hos', 'PUT', '/api/admissions-crm/settings', { open: true, examMode: 'online', examOpen: true })).status, 400, 'questions first')
  assert.equal((await call('hos', 'PUT', '/api/admissions-crm/settings', { examMode: 'online', exam: { questions: [{ text: 'x', options: ['a'], answer: 0 }] } })).status, 400)
  const saved = await call('hos', 'PUT', '/api/admissions-crm/settings', { open: true, examMode: 'online', exam: { questions, durationMinutes: 30, maxScore: 50, passMark: 25 } })
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  const code = saved.body.settings.formCode
  const sent = (await pub('POST', `/api/public/admission-form/${code}`, FORM)).body
  assert.equal(sent.submitted, true, 'no fee: sent at once')
  const list = (await call('hos', 'GET', '/api/admissions-crm/context')).body.applications
  const examCode = list[0].examCode
  assert.match(examCode, /^[A-Z0-9]{8}$/)
  assert.equal((await pub('POST', '/api/public/entrance-exam/open', { code: examCode })).status, 403, 'closed until the school opens it')
  assert.equal((await call('hos', 'PUT', '/api/admissions-crm/settings', { examOpen: true })).status, 200)
  assert.equal((await pub('POST', '/api/public/entrance-exam/open', { code: 'WRONG123' })).status, 404)
  const opened = await pub('POST', '/api/public/entrance-exam/open', { code: examCode.toLowerCase() })
  assert.equal(opened.status, 200, JSON.stringify(opened.body))
  assert.equal(opened.body.questions.length, 2)
  assert.equal('answer' in opened.body.questions[0], false, 'answers never reach the child')
  const ids = opened.body.questions.map(q => q.id)
  assert.equal((await pub('POST', '/api/public/entrance-exam/hand-in', { code: examCode, answers: { [ids[0]]: 1, [ids[1]]: 0 } })).status, 200)
  assert.equal((await pub('POST', '/api/public/entrance-exam/hand-in', { code: examCode, answers: { [ids[0]]: 1, [ids[1]]: 1 } })).status, 409, 'once only')
  assert.equal((await pub('POST', '/api/public/entrance-exam/open', { code: examCode })).status, 409)
  const marked = (await call('hos', 'GET', '/api/admissions-crm/context')).body.applications[0].exam
  assert.deepEqual([marked.right, marked.questionCount, marked.score, marked.max], [1, 2, 25, 50])
})

test('the school offers a place with an acceptance fee; paying it confirms enrolment and opens the accounts', async () => {
  const { call, pub, send, db, flw } = await setup()
  const code = (await call('hos', 'PUT', '/api/admissions-crm/settings', { open: true, acceptancePercent: 40 })).body.settings.formCode
  const token = (await pub('POST', `/api/public/admission-form/${code}`, FORM)).body.token
  const id = (await call('hos', 'GET', '/api/admissions-crm/context')).body.applications[0].id
  assert.deepEqual((await call('hos', 'GET', '/api/admissions-crm/offer-quote?classId=jss1')).body.percent, 40)

  assert.equal((await call('teacher', 'POST', `/api/admissions-crm/applications/${id}/offer`, { classId: 'jss1', amountNaira: 20000 })).status, 403)
  assert.equal((await call('hos', 'POST', `/api/admissions-crm/applications/${id}/offer`, { classId: 'nope', amountNaira: 20000 })).status, 400)
  const offered = await call('hos', 'POST', `/api/admissions-crm/applications/${id}/offer`, { classId: 'jss1', amountNaira: 20000, message: 'Welcome!' })
  assert.equal(offered.status, 200, JSON.stringify(offered.body))
  assert.equal(offered.body.application.status, 'offered')
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM users WHERE name = 'Chika Obi'`).get().n, 0, 'no account until enrolment is confirmed')

  // The parent sees the offer on their page and pays by transfer; the school confirms.
  const seen = (await pub('GET', `/api/public/admission/${token}`)).body.application
  assert.deepEqual([seen.status, seen.offer.className, seen.offer.amountNaira, seen.acceptance.status], ['offered', 'JSS 1 A', 20000, 'unpaid'])
  assert.equal((await pub('POST', `/api/public/admission/${token}/acceptance/accept`)).status, 400, 'a fee is due: accepting needs the payment')
  assert.equal((await pub('POST', `/api/public/admission/${token}/acceptance/paid`, { payerName: 'Ngozi Obi', reference: 'TRF-9' })).status, 400, 'no bank details set: transfers are off')
  await call('hos', 'PUT', '/api/admissions-crm/settings', { payBank: true, bank: { bankName: 'Zenith', accountName: 'Genesis School', accountNumber: '0123456789' } })
  assert.equal((await pub('POST', `/api/public/admission/${token}/acceptance/paid`, { payerName: 'Ngozi Obi', reference: 'TRF-9' })).body.application.acceptance.status, 'claimed')
  assert.equal((await call('teacher', 'POST', `/api/admissions-crm/applications/${id}/acceptance`, { confirm: true })).status, 403)
  const confirmed = await call('hos', 'POST', `/api/admissions-crm/applications/${id}/acceptance`, { confirm: true })
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body))
  assert.equal(confirmed.body.application.status, 'enrolled')
  assert.equal(confirmed.body.studentEmail, 'chika.obi@genesis.ndovera.com')
  const student = db.db.prepare(`SELECT id FROM users WHERE email = 'chika.obi@genesis.ndovera.com'`).get()
  assert.ok(student, 'the student account is open')
  assert.ok(db.db.prepare(`SELECT 1 FROM parent_student_links WHERE student_id = ?`).get(student.id), 'linked to the parent')
  // No term fees are set in this school yet: the office is told and can record it later.
  assert.equal(confirmed.body.fees.recorded, false)
  assert.ok(confirmed.body.application.acceptance.feeNote)
  assert.equal((await call('hos', 'POST', `/api/admissions-crm/applications/${id}/record-fees`)).status, 409)
  const after = (await pub('GET', `/api/public/admission/${token}`)).body.application
  assert.deepEqual([after.status, after.acceptance.status, after.acceptance.payerName], ['enrolled', 'paid', 'Ngozi Obi'])

  // Paying online: Flutterwave's confirmation enrols at once.
  assert.equal((await call('owner', 'POST', '/api/school-pay/account', { bankCode: '057', accountNumber: '0123456789', password: 'owner-pass-1' })).status, 200)
  await call('hos', 'PUT', '/api/admissions-crm/settings', { payOnline: true })
  const token2 = (await pub('POST', `/api/public/admission-form/${code}`, { ...FORM, studentName: 'Emeka Obi' })).body.token
  const id2 = (await call('hos', 'GET', '/api/admissions-crm/context')).body.applications.find(app => app.studentName === 'Emeka Obi').id
  await call('hos', 'POST', `/api/admissions-crm/applications/${id2}/offer`, { classId: 'jss1', amountNaira: 15000 })
  const checkout = await pub('POST', `/api/public/admission/${token2}/acceptance/checkout`)
  assert.equal(checkout.status, 200, JSON.stringify(checkout.body))
  assert.equal(checkout.body.payment.purpose, 'acceptance')
  flw.verify[checkout.body.txRef] = { status: 'successful', amount: checkout.body.payment.grossKobo / 100 }
  assert.equal((await send('/api/webhooks/payments/flutterwave', 'POST', { data: { tx_ref: checkout.body.txRef } }, { 'verif-hash': HASH })).body.paid, true)
  const online = (await pub('POST', `/api/public/admission/${token2}/confirm`, { txRef: checkout.body.txRef })).body.application
  assert.deepEqual([online.status, online.acceptance.status, online.acceptance.method], ['enrolled', 'paid', 'online'])
  assert.ok(db.db.prepare(`SELECT 1 FROM users WHERE email = 'emeka.obi@genesis.ndovera.com'`).get())

  // No acceptance fee: the parent accepts and the accounts open.
  const token3 = (await pub('POST', `/api/public/admission-form/${code}`, { ...FORM, studentName: 'Ada Obi' })).body.token
  const id3 = (await call('hos', 'GET', '/api/admissions-crm/context')).body.applications.find(app => app.studentName === 'Ada Obi').id
  await call('hos', 'POST', `/api/admissions-crm/applications/${id3}/offer`, { classId: 'jss1', amountNaira: 0 })
  assert.equal((await pub('POST', `/api/public/admission/${token3}/acceptance/accept`)).body.application.status, 'enrolled')

  // A lost link is sent by email, never shown.
  const find = await pub('POST', `/api/public/admission-form/${code}/find`, { email: 'mum@obi.test' })
  assert.equal(find.status, 200)
  assert.equal(JSON.stringify(find.body).includes(token), false)
})

test('with the term\'s fees set, the acceptance fee is a share of the class\'s fees and goes on the new student\'s account', async () => {
  const { call, pub, db } = await setup()
  assert.equal((await call('owner', 'GET', '/api/school/finance/context')).status, 200) // creates the tables
  const now = new Date().toISOString()
  db.db.exec(`
    INSERT INTO academic_sessions (id, tenant_id, name, start_date, end_date, status, created_at, updated_at) VALUES ('s26', 'school-a', '2026/2027', '2026-09-01', '2027-07-31', 'active', '${now}', '${now}');
    INSERT INTO academic_terms (id, tenant_id, session_id, name, sequence, start_date, end_date, status, created_at, updated_at) VALUES ('t26-1', 'school-a', 's26', 'First Term', 1, '2026-09-07', '2026-12-18', 'active', '${now}', '${now}');
  `)
  const grid = await call('owner', 'PUT', '/api/school/finance/simple/grid', { termId: 't26-1', columns: [{ name: 'Tuition' }, { name: 'Books' }], rows: [{ classId: 'jss1', amounts: { Tuition: 100000, Books: 20000 } }] })
  assert.equal(grid.status, 200, JSON.stringify(grid.body))
  const code = (await call('hos', 'PUT', '/api/admissions-crm/settings', { open: true, acceptancePercent: 50, payBank: true, bank: { bankName: 'Zenith', accountName: 'Genesis School', accountNumber: '0123456789' } })).body.settings.formCode
  const token = (await pub('POST', `/api/public/admission-form/${code}`, FORM)).body.token
  const id = (await call('hos', 'GET', '/api/admissions-crm/context')).body.applications[0].id
  const quote = (await call('hos', 'GET', '/api/admissions-crm/offer-quote?classId=jss1')).body
  assert.deepEqual([quote.termFeeNaira, quote.percent, quote.amountNaira, quote.termId], [120000, 50, 60000, 't26-1'])
  assert.deepEqual(quote.items.map(item => [item.name, item.amount]), [['Tuition', 100000], ['Books', 20000]])
  // The school offers this child different fees: a lower tuition and a uniform. These are the child's fees.
  const feeLines = [{ name: 'Tuition', amount: 90000 }, { name: 'Books', amount: 20000 }, { name: 'Uniform', amount: 15000 }]
  assert.equal((await call('hos', 'POST', `/api/admissions-crm/applications/${id}/offer`, { classId: 'jss1', amountNaira: 200000, termId: quote.termId, feeLines })).status, 400, 'acceptance above the fees')
  const offered = await call('hos', 'POST', `/api/admissions-crm/applications/${id}/offer`, { classId: 'jss1', amountNaira: 60000, termId: quote.termId, termName: quote.termName, percent: 50, feeLines })
  assert.equal(offered.body.application.offer.termFeeNaira, 125000)
  assert.deepEqual((await pub('GET', `/api/public/admission/${token}`)).body.application.offer.feeLines, feeLines, 'the parent sees the fees offered')
  // The class's fees change after the offer: the child is still billed what was offered.
  await call('owner', 'PUT', '/api/school/finance/simple/grid', { termId: 't26-1', columns: [{ name: 'Tuition' }, { name: 'Books' }], rows: [{ classId: 'jss1', amounts: { Tuition: 110000, Books: 25000 } }] })
  await pub('POST', `/api/public/admission/${token}/acceptance/paid`, { payerName: 'Ngozi Obi' })
  const confirmed = await call('hos', 'POST', `/api/admissions-crm/applications/${id}/acceptance`, { confirm: true })
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body))
  assert.equal(confirmed.body.fees.recorded, true, confirmed.body.fees.note)
  const studentId = confirmed.body.application.studentId
  const paid = db.db.prepare(`SELECT amount FROM fee_payments WHERE tenant_id = 'school-a' AND student_id = ? AND idempotency_key = ?`).get(studentId, `acceptance:${id}`)
  assert.equal(paid.amount, 60000)
  const bill = db.db.prepare(`SELECT fee_item, amount FROM fee_obligations WHERE tenant_id = 'school-a' AND student_id = ? AND status != 'cancelled' ORDER BY fee_item`).all(studentId).map(row => [row.fee_item, row.amount])
  assert.deepEqual(bill, [['Books', 20000], ['Tuition', 90000], ['Uniform', 15000]], 'billed exactly as offered')
  assert.equal(confirmed.body.application.acceptance.billed, true)
})
