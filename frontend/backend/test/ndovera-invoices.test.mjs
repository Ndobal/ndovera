import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

// Ndovera's invoices to schools: prepared as drafts by Ami, sent only when Ami presses Send
// to the school's communication email, paid by link through Flutterwave, receipt emailed.

const SECRET = 'invoice-test-secret'
let generation = 0
const PEOPLE = {
  owner: ['own', 'wrong@signup.test', ['owner'], 'school-a'],
  hos: ['hos', 'hos@a.test', ['hos'], 'school-a'],
  ict: ['ict', 'ict@a.test', ['ict'], 'school-a'],
  teacher: ['tee', 'tee@a.test', ['teacher'], 'school-a'],
  ami: ['ami-1', 'ami@ndovera.test', ['ami'], ''],
}

async function setup({ paidAmount = null } = {}) {
  const worker = (await import(`./build/worker.mjs?invoices=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  const schema = readFileSync(new URL('../d1/schema.sql', import.meta.url), 'utf8')
  db.db.exec(schema.match(/CREATE TABLE IF NOT EXISTS tenants \([\s\S]*?\);/)[0])
  const now = new Date().toISOString()
  db.db.prepare(`INSERT INTO tenants (id, school_name, school_slug, owner_name, owner_email, plan_key, requested_subdomain, website_domain, status, approval_status, payment_status, website_status, setup_fee_cents, student_fee_cents, created_at, updated_at, activated_at)
    VALUES ('school-a', 'Genesis International School', 'genesis', 'Owner', 'wrong@signup.test', 'growth', 'genesis', 'genesis.ndovera.com', 'active', 'approved', 'paid', 'active', 5000000, 50000, ?, ?, ?)`).run(now, now, now)
  for (const [id, email, roles, tenant] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, id.toUpperCase(), roles[0], tenant || null, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name: id.toUpperCase(), email, role: roles[0], roles, tenantId: tenant, schoolId: tenant, status: 'active' })).run()
  }
  for (let i = 0; i < 3; i += 1) await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(`stu${i}`, `stu${i}@a.test`, `S${i}`, 'student', 'school-a', 'active').run()
  await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind('gone', 'gone@a.test', 'Gone', 'student', 'school-a', 'inactive').run()

  const env = { APP_DB: db, JWT_SECRET: SECRET, ZOHO_MAIL_ACCOUNT_ID: '123', ZOHO_MAIL_FROM_ADDRESS: 'no-reply@ndovera.com', ZOHO_MAIL_CLIENT_ID: 'id', ZOHO_MAIL_CLIENT_SECRET: 'secret', ZOHO_MAIL_REFRESH_TOKEN: 'refresh', FLUTTERWAVE_SECRET_KEY: 'flw', FLUTTERWAVE_WEBHOOK_HASH: 'hook' }
  const emails = []
  const checkouts = []
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url)
    if (target.startsWith('https://accounts.zoho.com/')) return new Response(JSON.stringify({ access_token: 'token' }), { status: 200 })
    if (target.startsWith('https://mail.zoho.com/')) { emails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }) }
    if (target === 'https://api.flutterwave.com/v3/payments') { const body = JSON.parse(init.body); checkouts.push(body); return new Response(JSON.stringify({ status: 'success', data: { link: 'https://checkout.flutterwave.test/pay' } }), { status: 200 }) }
    if (target.startsWith('https://api.flutterwave.com/v3/transactions/verify_by_reference')) {
      const txRef = new URL(target).searchParams.get('tx_ref')
      const amount = paidAmount ?? Number(checkouts.at(-1)?.amount || 0)
      return new Response(JSON.stringify({ status: 'success', data: { id: 777, status: 'successful', currency: 'NGN', amount, tx_ref: txRef } }), { status: 200 })
    }
    throw new Error(`unexpected fetch ${target}`)
  }
  const call = async (person, method, path, body, headers = {}) => {
    const auth = person ? { Authorization: `Bearer ${await (async () => { const [, id, roles, tenantId] = PEOPLE[person]; return sign({ id, role: roles[0], roles, tenantId, name: id.toUpperCase(), exp: Math.floor(Date.now() / 1000) + 600 }, SECRET) })()}` } : {}
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { 'Content-Type': 'application/json', ...auth, ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call, emails, checkouts }
}

test('the communication email: Ami or the Owner/HoS set it, teachers cannot, and Ndovera writes there', async () => {
  const { call } = await setup()
  assert.equal((await call('teacher', 'PUT', '/api/tenants/contact-email', { contactEmail: 'x@y.test' })).status, 403)
  assert.equal((await call('owner', 'PUT', '/api/tenants/contact-email', { contactEmail: 'not-an-email' })).status, 400)
  const saved = await call('ami', 'PUT', '/api/ami/tenants/school-a/contact-email', { contactEmail: 'Genesisintersch2013@mail.com' })
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  assert.equal(saved.body.sendsTo, 'genesisintersch2013@mail.com')
  const mine = await call('owner', 'GET', '/api/tenants/contact-email')
  assert.deepEqual([mine.body.contactEmail, mine.body.signUpEmail], ['genesisintersch2013@mail.com', 'wrong@signup.test'])
})

test('a bill waits as a draft until Ami sends it, then has 30 days; paying by Flutterwave emails the receipt', async () => {
  const { call, db, emails, checkouts } = await setup()
  await call('ami', 'PUT', '/api/ami/tenants/school-a/contact-email', { contactEmail: 'genesisintersch2013@mail.com' })

  const prepared = await call('ami', 'POST', '/api/ami/tenants/school-a/invoices', { onboardingFee: 50000, session: '2026/2027', term: 'First Term' })
  assert.equal(prepared.status, 200, JSON.stringify(prepared.body))
  // ₦50,000 onboarding + 3 active students × ₦500.
  assert.equal(prepared.body.bill.amountCents, 5000000 + 3 * 50000)
  assert.equal(prepared.body.bill.status, 'draft')
  assert.equal(emails.length, 0, 'nothing is sent while it is a draft')
  assert.equal((await call('owner', 'GET', '/api/tenants/term-bills')).body.bills.length, 0, 'the school does not see a draft')
  assert.equal((await call(null, 'GET', `/api/public/invoices/${prepared.body.bill.payToken}`)).status, 404)
  assert.equal((await call('owner', 'POST', `/api/ami/tenants/term-bills/${prepared.body.bill.id}/send`)).status, 403)

  const preview = await call('ami', 'GET', `/api/ami/tenants/term-bills/${prepared.body.bill.id}/invoice`)
  assert.match(preview.body.html, /NDOVERA/)
  assert.match(preview.body.html, /support@ndovera\.com/)
  assert.match(preview.body.html, /\+234 812 888 2800/)

  const sent = await call('ami', 'POST', `/api/ami/tenants/term-bills/${prepared.body.bill.id}/send`)
  assert.equal(sent.status, 200, JSON.stringify(sent.body))
  assert.equal(emails.length, 1)
  assert.equal(emails[0].toAddress, 'genesisintersch2013@mail.com')
  assert.match(emails[0].content, /Pay ₦51,500\.00 now/)
  const days = (new Date(sent.body.dueAt) - Date.now()) / 86400000
  assert.ok(days > 29.9 && days <= 30, `due in 30 days, got ${days}`)

  // Not overdue yet: nobody is blocked.
  const ownerBills = await call('owner', 'GET', '/api/tenants/term-bills')
  assert.equal(ownerBills.body.overdue, null)
  assert.equal(ownerBills.body.bills.length, 1)
  assert.ok(ownerBills.body.bills[0].payUrl.endsWith(`/invoice/${prepared.body.bill.payToken}`))

  // The school pays from the link.
  const token = prepared.body.bill.payToken
  const pub = await call(null, 'GET', `/api/public/invoices/${token}`)
  assert.equal(pub.body.invoice.schoolName, 'Genesis International School')
  const checkout = await call(null, 'POST', `/api/public/invoices/${token}/checkout`)
  assert.equal(checkout.body.link, 'https://checkout.flutterwave.test/pay')
  assert.equal(checkouts[0].amount, '51500.00')
  const confirmed = await call(null, 'POST', `/api/public/invoices/${token}/confirm`, { txRef: checkout.body.txRef })
  assert.equal(confirmed.body.paid, true, JSON.stringify(confirmed.body))
  assert.equal(confirmed.body.invoice.status, 'paid')
  assert.match(confirmed.body.invoice.receiptNo, /^NDV-RCT-/)
  assert.equal(emails.length, 2, 'the receipt is emailed')
  assert.match(emails[1].subject, /receipt/i)
  assert.match(emails[1].content, /OFFICIAL PAYMENT RECEIPT/)

  // The webhook arriving later does not pay or email twice.
  const hook = await call(null, 'POST', '/api/webhooks/payments/flutterwave', { data: { tx_ref: checkout.body.txRef } }, { 'verif-hash': 'hook' })
  assert.equal(hook.status, 200)
  assert.equal(emails.length, 2)
  const row = await db.prepare('SELECT status, receipt_sent_at FROM tenant_term_bills').first()
  assert.equal(row.status, 'paid')
  assert.ok(row.receipt_sent_at)
})

test('an underpayment does not settle the bill, and an unpaid bill past 30 days locks only Owner, HoS and ICT', async () => {
  const { call, db, emails } = await setup({ paidAmount: 100 })
  const prepared = await call('ami', 'POST', '/api/ami/tenants/school-a/invoices', { onboardingFee: 50000, session: '2026/2027', term: 'First Term' })
  await call('ami', 'POST', `/api/ami/tenants/term-bills/${prepared.body.bill.id}/send`)
  assert.equal(emails[0].toAddress, 'wrong@signup.test', 'with no communication email it goes to the sign-up email')
  const token = prepared.body.bill.payToken
  const checkout = await call(null, 'POST', `/api/public/invoices/${token}/checkout`)
  const confirmed = await call(null, 'POST', `/api/public/invoices/${token}/confirm`, { txRef: checkout.body.txRef })
  assert.equal(confirmed.body.paid, false)

  await db.prepare('UPDATE tenant_term_bills SET grace_until = ?').bind(new Date(Date.now() - 1000).toISOString()).run()
  const bills = await call('owner', 'GET', '/api/tenants/term-bills')
  assert.ok(bills.body.overdue)
  assert.deepEqual(bills.body.blockedRoles.sort(), ['hos', 'ict', 'ict_manager', 'owner'])
})

test('a new term reads as not paid until its own bill is paid: onboarding never counts; Ami can mark the term paid', async () => {
  const { call, db } = await setup()
  // The Ami school list reads payments, discount codes and awards too: load the full schema.
  for (const statement of readFileSync(new URL('../d1/schema.sql', import.meta.url), 'utf8').split(';')) {
    if (/CREATE TABLE IF NOT EXISTS/i.test(statement)) { try { db.db.exec(statement) } catch {} }
  }
  db.db.exec(`CREATE TABLE IF NOT EXISTS school_sessions (id TEXT PRIMARY KEY, tenantId TEXT, session TEXT, term TEXT, startDate TEXT, endDate TEXT, createdAt TEXT)`)
  // Started today: a fixed date passes its two months' grace and the bill reads overdue.
  db.db.exec(`INSERT INTO school_sessions (id, tenantId, session, term, createdAt) VALUES ('ss1', 'school-a', '2026/2027', 'First Term', '${new Date().toISOString()}')`)
  // Only the one-time onboarding fee was paid (and an earlier term).
  await call('ami', 'PUT', '/api/ami/tenants/school-a/contact-email', { contactEmail: 'genesisintersch2013@mail.com' })
  const onboarding = await call('ami', 'POST', '/api/ami/tenants/school-a/invoices', { onboardingFee: 50000, includeTermCharge: false, session: 'Onboarding', term: '2026-08-01' })
  await call('ami', 'POST', `/api/ami/tenants/term-bills/${onboarding.body.bill.id}/send`)
  await call('ami', 'POST', `/api/ami/tenants/term-bills/${onboarding.body.bill.id}/mark-paid`)

  const mine = (await call('owner', 'GET', '/api/tenants/term-bills')).body
  assert.equal(mine.outstanding.length, 0)
  assert.deepEqual([mine.currentTerm.term, mine.currentTerm.session, mine.currentTerm.status], ['First Term', '2026/2027', 'not_invoiced'])
  assert.equal(mine.currentTerm.estimate.amount, 3 * 500) // 3 active students × ₦500
  const school = (await call('ami', 'GET', '/api/ami/tenants')).body
  assert.equal(school.tenants.find(item => item.id === 'school-a').currentTermFee.status, 'not_invoiced')
  assert.equal(school.summary.termFeesUnpaid, 1)

  // A generated term bill can be paid online, and is unpaid until then.
  const generated = (await call('ami', 'POST', '/api/ami/tenants/term-bills/generate', {})).body
  assert.equal(generated.created.length, 1)
  const after = (await call('owner', 'GET', '/api/tenants/term-bills')).body
  assert.equal(after.currentTerm.status, 'unpaid')
  assert.ok(after.currentTerm.payUrl, 'the school can pay this term online')

  // Only Ami can record the payment; then the term reads paid everywhere.
  assert.equal((await call('owner', 'POST', '/api/ami/tenants/school-a/current-term/mark-paid', {})).status, 403)
  const marked = await call('ami', 'POST', '/api/ami/tenants/school-a/current-term/mark-paid', { reference: 'Transfer 123' })
  assert.equal(marked.body.currentTermFee.status, 'paid')
  assert.equal((await call('owner', 'GET', '/api/tenants/term-bills')).body.currentTerm.status, 'paid')
})

test('a school on a free (₦0) rate is never unpaid: no invoice, no estimate at the plan price', async () => {
  const { call, db } = await setup()
  for (const statement of readFileSync(new URL('../d1/schema.sql', import.meta.url), 'utf8').split(';')) {
    if (/CREATE TABLE IF NOT EXISTS/i.test(statement)) { try { db.db.exec(statement) } catch {} }
  }
  db.db.exec(`CREATE TABLE IF NOT EXISTS school_sessions (id TEXT PRIMARY KEY, tenantId TEXT, session TEXT, term TEXT, startDate TEXT, endDate TEXT, createdAt TEXT)`)
  db.db.exec(`INSERT INTO school_sessions (id, tenantId, session, term, createdAt) VALUES ('ss1', 'school-a', '2026/2027', 'First Term', '${new Date().toISOString()}')`)
  db.db.exec(`UPDATE tenants SET student_fee_cents = 0 WHERE id = 'school-a'`)

  const mine = (await call('owner', 'GET', '/api/tenants/term-bills')).body
  assert.equal(mine.currentTerm.status, 'free')
  const list = (await call('ami', 'GET', '/api/ami/tenants')).body
  assert.equal(list.tenants.find(item => item.id === 'school-a').currentTermFee.status, 'free')
  assert.equal(list.summary.termFeesUnpaid, 0)
  // Generating this term's bills charges a free school nothing (not the ₦500 plan price).
  const generated = (await call('ami', 'POST', '/api/ami/tenants/term-bills/generate', {})).body
  const bill = db.db.prepare(`SELECT amount_cents FROM tenant_term_bills WHERE tenant_id = 'school-a' AND term = 'First Term'`).get()
  assert.ok(!bill || bill.amount_cents === 0, JSON.stringify(generated))
  assert.equal((await call('ami', 'GET', '/api/ami/tenants')).body.summary.termFeesUnpaid, 0)
})

test('part payments: Ami records one, the school reports a transfer, Ami confirms it, the bill is paid and the accounts show each payment', async () => {
  const { call, db, emails } = await setup()
  // Ndovera's bank account is shown on the invoice so the school can pay by transfer.
  assert.equal((await call('ami', 'PUT', '/api/ami/platform-bank-account', { bankName: 'Zenith Bank', accountName: 'Ndovera Ltd', accountNumber: '12AB' })).status, 400)
  assert.equal((await call('owner', 'PUT', '/api/ami/platform-bank-account', { bankName: 'Zenith Bank', accountName: 'Ndovera Ltd', accountNumber: '1234567890' })).status, 403)
  assert.equal((await call('ami', 'PUT', '/api/ami/platform-bank-account', { bankName: 'Zenith Bank', accountName: 'Ndovera Ltd', accountNumber: '1234567890' })).status, 200)

  const prepared = await call('ami', 'POST', '/api/ami/tenants/school-a/invoices', { onboardingFee: 50000, session: '2026/2027', term: 'First Term' })
  const bill = prepared.body.bill
  assert.equal((await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/payments`, { amount: 1000, method: 'cash' })).status, 409, 'not before it is sent')
  await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/send`)
  assert.match(emails.at(-1).content, /Zenith Bank/)
  assert.match(emails.at(-1).content, /1234567890/)

  // Ami records ₦20,000 by bank transfer: it counts at once.
  assert.equal((await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/payments`, { amount: '2,000,000', method: 'bank_transfer' })).status, 400, 'not more than the balance')
  const first = await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/payments`, { amount: '20,000', method: 'bank_transfer', reference: 'TRF-1', paidOn: '2026-11-20' })
  assert.equal(first.status, 200, JSON.stringify(first.body))
  assert.deepEqual([first.body.paidCents, first.body.fullyPaid], [2000000, false])
  // Its own receipt goes to the school by email at once: amount received and the balance.
  await new Promise(resolve => setTimeout(resolve, 300))
  const partReceipt = emails.find(email => /received from/.test(email.subject))
  assert.ok(partReceipt, JSON.stringify(emails.map(email => email.subject)))
  assert.match(partReceipt.subject, /₦20,000(\.00)? received .*balance ₦31,500/)
  assert.match(partReceipt.content, /Amount received/)

  // The school sees the balance and the bank account, and reports a transfer.
  const page = await call(null, 'GET', `/api/public/invoices/${bill.payToken}`)
  assert.equal(page.body.invoice.paidCents, 2000000)
  assert.equal(page.body.invoice.bank.accountNumber, '1234567890')
  assert.equal(page.body.invoice.payments[0].status, 'confirmed')
  assert.equal((await call(null, 'POST', `/api/public/invoices/${bill.payToken}/payments`, { amount: 31500 })).status, 400, 'the payer name is needed')
  const claim = await call(null, 'POST', `/api/public/invoices/${bill.payToken}/payments`, { amount: '31,500', payerName: 'Genesis Int. School', reference: 'TRF-2', paidOn: '2026-12-02' })
  assert.equal(claim.status, 201, JSON.stringify(claim.body))
  assert.equal(db.db.prepare(`SELECT status FROM tenant_term_bills WHERE id = ?`).get(bill.id).status, 'unpaid', 'a claim alone does not count')

  // Ami sees it waiting, confirms the ₦31,500 actually received: the bill is paid, the receipt goes out.
  const claims = await call('ami', 'GET', '/api/ami/invoice-payments/claims')
  assert.equal(claims.body.claims.length, 1)
  assert.equal((await call('owner', 'POST', `/api/ami/invoice-payments/${claim.body.payment.id}/confirm`, {})).status, 403)
  assert.equal((await call('ami', 'POST', `/api/ami/invoice-payments/${claim.body.payment.id}/reject`, {})).status, 400, 'a rejection needs a reason')
  const confirmed = await call('ami', 'POST', `/api/ami/invoice-payments/${claim.body.payment.id}/confirm`, {})
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body))
  assert.equal(confirmed.body.fullyPaid, true)
  const row = db.db.prepare(`SELECT status, paid_cents, receipt_no, paid_at FROM tenant_term_bills WHERE id = ?`).get(bill.id)
  assert.deepEqual([row.status, row.paid_cents], ['paid', 5150000])
  assert.ok(row.receipt_no)
  assert.equal(row.paid_at.slice(0, 10), '2026-12-02')
  await new Promise(resolve => setTimeout(resolve, 30))
  const receipts = emails.filter(email => /received from/.test(email.subject))
  assert.equal(receipts.length, 2, 'one receipt per confirmed payment')
  assert.match(receipts[1].subject, /paid in full/)

  // Ami sends the same receipt by WhatsApp or SMS by hand: each payment carries its message.
  const listed = await call('ami', 'GET', `/api/ami/tenants/term-bills/${bill.id}/payments`)
  const texts = listed.body.payments.filter(payment => payment.status === 'confirmed').map(payment => payment.receiptText)
  assert.match(texts[0], /balance ₦31,500/)
  assert.match(texts[1], /paid in full/)
  assert.ok(listed.body.payments.every(payment => payment.status !== 'confirmed' || payment.receiptNo))

  // The accounts: two payments, each on its own date; the onboarding fee counted from the first money in.
  const finance = await call('ami', 'GET', '/api/platform/finance')
  assert.equal(finance.status, 200, JSON.stringify(finance.body))
  const mine = finance.body.payments.filter(payment => payment.tenantId === 'school-a')
  assert.deepEqual(mine.map(payment => [payment.at.slice(0, 10), payment.amount, payment.onboarding, payment.method]).sort(), [['2026-11-20', 20000, 20000, 'Bank transfer'], ['2026-12-02', 31500, 30000, 'Bank transfer']])
  const school = finance.body.schools.find(entry => entry.tenantId === 'school-a')
  assert.deepEqual([school.paid, school.outstanding], [51500, 0])

  // A payment recorded by mistake is withdrawn: the bill opens again with its balance.
  const firstId = (await call('ami', 'GET', `/api/ami/tenants/term-bills/${bill.id}/payments`)).body.payments.find(payment => payment.reference === 'TRF-1').id
  assert.equal((await call('ami', 'POST', `/api/ami/invoice-payments/${firstId}/withdraw`, { reason: 'Recorded twice' })).status, 200)
  assert.deepEqual(Object.values(db.db.prepare(`SELECT status, paid_cents FROM tenant_term_bills WHERE id = ?`).get(bill.id)), ['unpaid', 3150000])
})

test('Ami resets a shareholder password: a new temporary one, changed on first sign-in', async () => {
  const { call, db } = await setup()
  const added = await call('ami', 'POST', '/api/ami/shareholders', { name: 'Ada Share', email: 'ada@share.test' })
  assert.equal(added.status, 200, JSON.stringify(added.body))
  assert.equal((await call('owner', 'POST', '/api/ami/shareholders/ada%40share.test/reset-password')).status, 403)
  assert.equal((await call('ami', 'POST', '/api/ami/shareholders/nobody%40share.test/reset-password')).status, 404)
  const reset = await call('ami', 'POST', '/api/ami/shareholders/ada%40share.test/reset-password')
  assert.equal(reset.status, 200, JSON.stringify(reset.body))
  assert.ok(reset.body.temporaryPassword && reset.body.temporaryPassword !== added.body.temporaryPassword)
  const settings = JSON.parse(db.db.prepare(`SELECT payload FROM settings WHERE studentId = 'ada@share.test'`).get().payload)
  assert.equal(settings.mustChangePassword, true)
  const login = await call(null, 'POST', '/api/auth/login', { email: 'ada@share.test', password: reset.body.temporaryPassword })
  assert.equal(login.status, 200, JSON.stringify(login.body))
})

test('invoices prepare and send themselves; new students raise them until paid; more than 10 new students after payment reopen them', async () => {
  const { call, db, emails } = await setup()
  db.db.exec(`CREATE TABLE IF NOT EXISTS school_sessions (id TEXT PRIMARY KEY, tenantId TEXT, session TEXT, term TEXT, startDate TEXT, endDate TEXT, createdAt TEXT)`)
  const addStudents = (from, count) => { for (let i = from; i < from + count; i += 1) db.db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').run(`new${i}`, `new${i}@a.test`, `New ${i}`, 'student', 'school-a', 'active') }
  const auto = async () => (await call('ami', 'POST', '/api/ami/tenants/school-a/auto-invoice')).body.result
  const bill = () => db.db.prepare(`SELECT * FROM tenant_term_bills WHERE tenant_id = 'school-a' AND term = 'First Term'`).get()

  // Not ready: no current term yet.
  assert.equal((await auto()).reason, 'no current session and term')
  db.db.exec(`INSERT INTO school_sessions (id, tenantId, session, term, createdAt) VALUES ('ss1', 'school-a', '2026/2027', 'First Term', '${new Date().toISOString()}')`)

  // Ready: prepared and sent without Ami — 3 students × ₦500, 30 days to pay.
  const first = await auto()
  assert.equal(first.action, 'sent', JSON.stringify(first))
  assert.deepEqual([bill().status, bill().billable_users, bill().amount_cents], ['unpaid', 3, 150000])
  assert.ok(bill().grace_until)
  assert.match(emails.at(-1).subject, /Ndovera invoice/)
  const dueAt = bill().due_at

  // Before payment: new students raise the invoice, the school gets the update, the date stays.
  addStudents(0, 2)
  const raised = await auto()
  assert.deepEqual([raised.action, raised.added], ['raised', 2])
  assert.deepEqual([bill().billable_users, bill().amount_cents, bill().due_at], [5, 250000, dueAt])
  assert.match(emails.at(-1).subject, /^Updated: .*new students added/)
  assert.equal((await auto()).action, 'unchanged', 'no new students, nothing sent')

  // Paid in full. Ten more students: nothing yet. One more (11 in all): reopened for the balance.
  await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill().id}/mark-paid`)
  assert.equal(bill().status, 'paid')
  addStudents(2, 10)
  assert.deepEqual(await auto(), { action: 'unchanged', waiting: 10 })
  addStudents(12, 1)
  const reopened = await auto()
  assert.deepEqual([reopened.action, reopened.added], ['reopened', 11])
  assert.deepEqual([bill().status, bill().billable_users, bill().amount_cents, bill().paid_cents], ['unpaid', 16, 800000, 250000])
  assert.match(emails.at(-1).subject, /^Updated: /)
  const page = await call(null, 'GET', `/api/public/invoices/${bill().pay_token}`)
  assert.equal(page.body.invoice.amountCents - page.body.invoice.paidCents, 550000, 'the balance is the 11 new students')

  // Ami can switch it off; the morning run then does nothing.
  assert.equal((await call('ami', 'PUT', '/api/ami/auto-invoices', { enabled: false })).body.settings.enabled, false)
  assert.equal((await call('ami', 'GET', '/api/ami/auto-invoices')).body.settings.enabled, false)
})

test('a part payment moves the lock date a month on (or as Ami decides), and the school sees what is still owed', async () => {
  const { call, db } = await setup()
  const prepared = await call('ami', 'POST', '/api/ami/tenants/school-a/invoices', { session: '2026/2027', term: 'Second Term' })
  const bill = prepared.body.bill
  await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/send`)
  // Overdue: the lock date has passed, so the Owner is locked out.
  db.db.prepare(`UPDATE tenant_term_bills SET grace_until = ? WHERE id = ?`).run(new Date(Date.now() - 86400000).toISOString(), bill.id)
  const lockOf = () => db.db.prepare(`SELECT grace_until FROM tenant_term_bills WHERE id = ?`).get(bill.id).grace_until
  const days = iso => Math.round((Date.parse(iso) - Date.now()) / 86400000)

  // A part payment: unlocked for a month from today.
  const part = await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/payments`, { amount: 500, method: 'bank_transfer' })
  assert.equal(part.status, 200, JSON.stringify(part.body))
  assert.equal(days(part.body.lockUntil), 30)
  assert.equal(days(lockOf()), 30)
  const mine = (await call('owner', 'GET', '/api/tenants/term-bills')).body
  assert.equal(mine.overdue, null)
  assert.equal(mine.bills[0].paidCents, 50000)

  // Ami keeps the date for the next part payment, then sets one herself.
  const kept = await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/payments`, { amount: 100, method: 'cash', extend: 'none' })
  assert.equal(kept.body.lockUntil, null)
  assert.equal(days(lockOf()), 30)
  const in10 = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10)
  assert.equal((await call('owner', 'POST', `/api/ami/tenants/term-bills/${bill.id}/lock-date`, { until: in10 })).status, 403)
  assert.equal((await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/lock-date`, { until: '2020-01-01' })).status, 400)
  assert.equal((await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/lock-date`, { until: in10 })).status, 200)
  assert.equal(lockOf().slice(0, 10), in10)
  // A later payment never brings the date nearer than a month from that payment.
  const again = await call('ami', 'POST', `/api/ami/tenants/term-bills/${bill.id}/payments`, { amount: 100, method: 'cash' })
  assert.equal(days(again.body.lockUntil), 30)
})
