// Paying the school online: the Owner sets the school's Flutterwave subaccount (with their password),
// a parent pays fees, a wallet top-up or a price-list item with Flutterwave's charge on top, the
// school's subaccount is given exactly the amount, and each payment is recorded once.
// Wallets: bank top-ups the bursar confirms, cash, counter charges within the balance and the
// daily limit, canteen sales from the wallet and refunds when a sale is undone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'school-pay-secret'
const HASH = 'hook-hash'
let generation = 0

async function setup() {
  const worker = (await import(`./build/worker.mjs?schoolpay=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  const schema = readFileSync(new URL('../d1/schema.sql', import.meta.url), 'utf8')
  db.db.exec(schema.match(/CREATE TABLE IF NOT EXISTS tenants \([\s\S]*?\);/)[0])
  const now = new Date().toISOString()
  db.db.prepare(`INSERT INTO tenants (id, school_name, school_slug, owner_name, owner_email, plan_key, requested_subdomain, website_domain, status, approval_status, payment_status, website_status, setup_fee_cents, student_fee_cents, discount_code, created_at, updated_at)
    VALUES ('school-a', 'Genesis School', 'genesis', 'Owner', 'owner@a', 'growth', 'genesis', 'genesis.ndovera.com', 'active', 'approved', 'paid', 'active', 0, 0, NULL, ?, ?)`).run(now, now)
  const people = {
    owner: ['own', 'owner@a', ['owner'], 'school-a'], hos: ['hos', 'hos@a', ['hos'], 'school-a'], bursar: ['bursar', 'bursar@a', ['accountant'], 'school-a'],
    store: ['store', 'store@a', ['tuckshopmanager'], 'school-a'], teacher: ['teach', 'teach@a', ['teacher'], 'school-a'],
    ada: ['ada', 'ada@a', ['student'], 'school-a'], bola: ['bola', 'bola@a', ['student'], 'school-a'], mum: ['mum', 'mum@a', ['parent'], 'school-a'],
    ami: ['ami', 'ami@ndovera', ['ami'], ''],
  }
  for (const [id, email, roles, tenant] of Object.values(people)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, id.toUpperCase(), roles[0], tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name: id.toUpperCase(), email, role: roles[0], roles, tenantId: tenant, status: 'active', password: 'owner-pass-1' })).run()
  }
  db.db.exec(`INSERT INTO classes (id, tenantId, name, arm) VALUES ('jss1', 'school-a', 'JSS 1', '');
    CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'mum', 'ada', 'school-a', 'x');`)

  const flw = { verify: {}, sent: [], subaccounts: [] }
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url)
    const body = init.body ? JSON.parse(init.body) : null
    const reply = data => new Response(JSON.stringify(data), { status: 200 })
    if (target.endsWith('/accounts/resolve')) return reply({ status: 'success', data: { account_name: 'GENESIS SCHOOL LTD' } })
    if (target.endsWith('/subaccounts')) { flw.subaccounts.push(body); return reply({ status: 'success', data: { subaccount_id: 'RS_GENESIS123', bank_name: 'Zenith Bank', full_name: 'GENESIS SCHOOL LTD' } }) }
    if (target.endsWith('/payments')) { flw.sent.push(body); return reply({ status: 'success', data: { link: `https://checkout.flutterwave.com/${body.tx_ref}` } }) }
    if (target.includes('/transactions/verify_by_reference')) {
      const txRef = new URL(target).searchParams.get('tx_ref')
      return reply({ status: 'success', data: { id: 99, tx_ref: txRef, currency: 'NGN', status: 'pending', ...flw.verify[txRef] } })
    }
    if (target.includes('zoho')) return reply({})
    throw new Error(`unexpected fetch ${target}`)
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET, FLUTTERWAVE_SECRET_KEY: 'flw', FLUTTERWAVE_WEBHOOK_HASH: HASH }
  const call = async (person, method, path, body) => {
    const [id, , roles, tenantId] = people[person]
    const token = await sign({ id, role: roles[0], roles, tenantId, name: id.toUpperCase(), exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Selected-Role': roles[0] }
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  const hook = async txRef => {
    const response = await worker.fetch(new Request('https://ndovera.com/api/webhooks/payments/flutterwave', { method: 'POST', headers: { 'Content-Type': 'application/json', 'verif-hash': HASH }, body: JSON.stringify({ data: { tx_ref: txRef } }) }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  // Fees: this term's fees set and locked (JSS 1 ₦150,000).
  assert.equal((await call('owner', 'GET', '/api/school/finance/context')).status, 200)
  db.db.exec(`
    INSERT INTO academic_sessions (id, tenant_id, name, start_date, end_date, status, created_at, updated_at) VALUES ('s26', 'school-a', '2026/2027', '2026-09-01', '2027-07-31', 'active', '${now}', '${now}');
    INSERT INTO academic_terms (id, tenant_id, session_id, name, sequence, start_date, end_date, status, created_at, updated_at) VALUES ('t26-1', 'school-a', 's26', 'First Term', 1, '2026-09-07', '2026-12-18', 'active', '${now}', '${now}');
    INSERT INTO session_enrollments (id, tenant_id, session_id, session_name, student_id, student_name, class_id, class_name, status, created_at, updated_at) VALUES
      ('e1', 'school-a', 's26', '2026/2027', 'ada', 'ADA', 'jss1', 'JSS 1', 'active', '${now}', '${now}'),
      ('e2', 'school-a', 's26', '2026/2027', 'bola', 'BOLA', 'jss1', 'JSS 1', 'active', '${now}', '${now}');
  `)
  assert.equal((await call('owner', 'PUT', '/api/school/finance/simple/grid', { termId: 't26-1', columns: [{ name: 'Tuition' }], rows: [{ classId: 'jss1', amounts: { Tuition: 150000 } }] })).status, 200)
  assert.equal((await call('owner', 'POST', '/api/school/finance/simple/lock', { termId: 't26-1' })).status, 200)
  return { db, call, hook, flw }
}

async function withAccount(call) {
  const saved = await call('owner', 'POST', '/api/school-pay/account', { bankCode: '057', accountNumber: '0123456789', password: 'owner-pass-1' })
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  return saved.body.account
}

test('only the Owner, with their password, sets the account the school is paid into; Ami can paste one in', async () => {
  const { call, flw, db } = await setup()
  assert.equal((await call('hos', 'POST', '/api/school-pay/account', { bankCode: '057', accountNumber: '0123456789', password: 'owner-pass-1' })).status, 403)
  assert.equal((await call('owner', 'POST', '/api/school-pay/account', { bankCode: '057', accountNumber: '0123456789', password: 'wrong' })).status, 403)
  assert.equal((await call('owner', 'POST', '/api/school-pay/account', { bankCode: '057', accountNumber: '123', password: 'owner-pass-1' })).status, 400)
  assert.equal((await call('owner', 'POST', '/api/school-pay/resolve', { bankCode: '057', accountNumber: '0123456789' })).body.accountName, 'GENESIS SCHOOL LTD')
  const account = await withAccount(call)
  assert.deepEqual([account.ready, account.bankName, account.last4, account.source], [true, 'Zenith Bank', '6789', 'created'])
  assert.equal(flw.subaccounts[0].split_value, 0, 'Ndovera takes nothing from the school')
  // The subaccount ID itself never reaches the browser.
  const admin = (await call('bursar', 'GET', '/api/school-pay/admin')).body
  assert.equal(JSON.stringify(admin).includes('RS_GENESIS123'), false)
  assert.deepEqual([admin.canChangeAccount, admin.canEditItems], [false, true])

  assert.equal((await call('owner', 'PUT', '/api/ami/school-pay/school-a', { subaccountId: 'RS_PASTED999' })).status, 403)
  assert.equal((await call('ami', 'PUT', '/api/ami/school-pay/school-a', { subaccountId: 'nonsense' })).status, 400)
  const pasted = await call('ami', 'PUT', '/api/ami/school-pay/school-a', { subaccountId: 'RS_PASTED999', bankName: 'GTBank', last4: '4321' })
  assert.equal(pasted.status, 200, JSON.stringify(pasted.body))
  const row = db.db.prepare(`SELECT subaccount_id, history_json FROM school_pay_accounts WHERE tenant_id = 'school-a'`).get()
  assert.equal(row.subaccount_id, 'RS_PASTED999')
  assert.equal(JSON.parse(row.history_json)[0].subaccountId, 'RS_GENESIS123', 'the account it replaced is kept')
})

test('a parent pays fees online: they bear the charge, the school gets the amount, it is recorded once on the fees', async () => {
  const { call, hook, flw, db } = await setup()
  // No account yet: nothing to pay online.
  assert.equal((await call('mum', 'POST', '/api/school-pay/checkout', { purpose: 'fees', studentId: 'ada', amount: 50000 })).status, 409)
  await withAccount(call)
  const options = (await call('mum', 'GET', '/api/school-pay/options')).body
  assert.equal(options.online, true)
  assert.deepEqual(options.students.map(s => [s.id, s.feesOwedKobo]), [['ada', 15_000_000]])
  // Not her child.
  assert.equal((await call('mum', 'POST', '/api/school-pay/checkout', { purpose: 'fees', studentId: 'bola', amount: 50000 })).status, 400)
  assert.equal((await call('teacher', 'GET', '/api/school-pay/options')).status, 403)

  const started = await call('mum', 'POST', '/api/school-pay/checkout', { purpose: 'fees', studentId: 'ada', amount: '50,000' })
  assert.equal(started.status, 200, JSON.stringify(started.body))
  const { payment } = started.body
  // Ndovera's 0.5% is ₦250; (₦50,000 + ₦250) / (1 − 1.505%) = ₦51,017.8 → ₦51,018: charges ₦1,018 (Flutterwave ₦768, Ndovera ₦250).
  assert.deepEqual([payment.amountKobo, payment.chargeKobo, payment.grossKobo, payment.platformKobo], [5_000_000, 101_800, 5_101_800, 25_000])
  const sent = flw.sent[0]
  assert.equal(sent.amount, '51018.00')
  assert.equal(sent.subaccounts[0].transaction_charge, 50000, 'the school still gets the full amount')
  assert.deepEqual(sent.subaccounts, [{ id: 'RS_GENESIS123', transaction_charge_type: 'flat_subaccount', transaction_charge: 50000 }])

  // Short or unfinished: not paid.
  flw.verify[payment.id] = { status: 'successful', amount: 50000 }
  assert.equal((await call('mum', 'POST', '/api/school-pay/confirm', { txRef: payment.id })).body.paid, false)
  flw.verify[payment.id] = { status: 'successful', amount: 51018 }
  assert.equal((await hook(payment.id)).body.paid, true)
  assert.equal((await call('mum', 'POST', '/api/school-pay/confirm', { txRef: payment.id })).body.paid, true)
  assert.equal((await hook(payment.id)).body.paid, true)
  const recorded = db.db.prepare(`SELECT COUNT(*) AS n, SUM(amount) AS total, MAX(payment_type) AS method FROM fee_payments WHERE student_id = 'ada'`).get()
  assert.deepEqual([recorded.n, recorded.total, recorded.method], [1, 50000, 'online'])
  const after = (await call('mum', 'GET', '/api/school-pay/options')).body
  assert.equal(after.students[0].feesOwedKobo, 10_000_000)
  assert.equal(after.payments[0].applied, true)
  const listed = (await call('bursar', 'GET', '/api/school-pay/admin')).body.payments
  assert.deepEqual(listed.map(p => [p.purpose, p.status, p.amountKobo]), [['fees', 'paid', 5_000_000]])
})

test('price-list items and wallet top-ups go through the same checkout', async () => {
  const { call, hook, flw, db } = await setup()
  await withAccount(call)
  assert.equal((await call('teacher', 'POST', '/api/school-pay/items', { name: 'Uniform', amount: 12000 })).status, 403)
  const uniform = (await call('bursar', 'POST', '/api/school-pay/items', { name: 'Uniform', amount: 12000 })).body.item
  const started = await call('mum', 'POST', '/api/school-pay/checkout', { purpose: 'item', studentId: 'ada', itemId: uniform.id, quantity: 2, amount: 1 })
  assert.equal(started.body.payment.amountKobo, 2_400_000, 'the price list sets the amount, not the parent')
  assert.equal(started.body.payment.label, 'Uniform × 2')

  // A student tops up their own wallet; the charge cap holds for a large amount.
  const top = await call('ada', 'POST', '/api/school-pay/checkout', { purpose: 'wallet', studentId: 'ada', amount: 500000 })
  assert.equal(top.status, 200, JSON.stringify(top.body))
  assert.equal(top.body.payment.chargeKobo, 465_000, '₦2,150 Flutterwave cap plus Ndovera’s 0.5% (₦2,500)')
  flw.verify[top.body.payment.id] = { status: 'successful', amount: 504650 }
  await hook(top.body.payment.id)
  await hook(top.body.payment.id)
  const wallet = (await call('ada', 'GET', '/api/wallet/mine')).body.children[0]
  assert.equal(wallet.wallet.balanceKobo, 50_000_000)
  assert.equal(wallet.history.length, 1)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM wallet_entries`).get().n, 1)
})

test('wallets: bank top-ups the bursar confirms, cash, charges within balance and daily limit, canteen sales and refunds', async () => {
  const { call } = await setup()
  // A parent says they paid by transfer; the bursar confirms once.
  const claim = await call('mum', 'POST', '/api/wallet/ada/claim', { amount: 3000, payerName: 'Mrs Obi', reference: 'TRF1' })
  assert.equal(claim.status, 200, JSON.stringify(claim.body))
  assert.equal((await call('mum', 'POST', '/api/wallet/bola/claim', { amount: 3000, payerName: 'Mrs Obi' })).status, 403)
  assert.equal((await call('store', 'POST', `/api/wallet/claims/${claim.body.claim.id}`, { confirm: true })).status, 403)
  const school = (await call('bursar', 'GET', '/api/wallet/school')).body
  assert.equal(school.claims.length, 1)
  assert.equal((await call('bursar', 'POST', `/api/wallet/claims/${claim.body.claim.id}`, { confirm: true })).body.wallet.balanceKobo, 300_000)
  assert.equal((await call('bursar', 'POST', `/api/wallet/claims/${claim.body.claim.id}`, { confirm: true })).status, 409)

  // Cash at the bursary; the parent sets a ₦1,000 daily limit.
  assert.equal((await call('bursar', 'POST', '/api/wallet/ada/topup', { amount: 2000, method: 'cash' })).body.wallet.balanceKobo, 500_000)
  assert.equal((await call('mum', 'POST', '/api/wallet/ada/controls', { dailyLimit: 1000 })).body.wallet.dailyLimitKobo, 100_000)

  // The counter charges: within the limit, not past it.
  assert.equal((await call('teacher', 'POST', '/api/wallet/ada/charge', { amount: 100, note: 'Pen' })).status, 403)
  assert.equal((await call('store', 'POST', '/api/wallet/ada/charge', { amount: 600, note: 'Lunch' })).status, 200)
  assert.equal((await call('store', 'POST', '/api/wallet/ada/charge', { amount: 600, note: 'Lunch again' })).status, 409)

  // A canteen sale from the wallet: taken from the balance; undoing it gives the money back.
  const pie = (await call('store', 'POST', '/api/canteen/products', { name: 'Meat pie', price: '400' })).body.product
  await call('store', 'POST', '/api/canteen/stock', { productId: pie.id, quantity: 5, unitCost: '200' })
  const sale = await call('store', 'POST', '/api/canteen/sales', { method: 'wallet', buyerId: 'ada', lines: [{ productId: pie.id, qty: 1 }] })
  assert.equal(sale.status, 201, JSON.stringify(sale.body))
  let mine = (await call('mum', 'GET', '/api/wallet/mine')).body.children[0].wallet
  assert.deepEqual([mine.balanceKobo, mine.leftTodayKobo], [500_000 - 60_000 - 40_000, 0])
  // Over the limit: the sale is refused and no stock leaves.
  assert.equal((await call('store', 'POST', '/api/canteen/sales', { method: 'wallet', buyerId: 'ada', lines: [{ productId: pie.id, qty: 1 }] })).status, 409)
  assert.equal((await call('store', 'POST', `/api/canteen/sales/${sale.body.sale.id}/void`, { reason: 'Wrong child' })).status, 200)
  mine = (await call('mum', 'GET', '/api/wallet/mine')).body.children[0]
  assert.equal(mine.wallet.balanceKobo, 500_000 - 60_000)
  assert.ok(mine.history.some(entry => entry.kind === 'refund'))

  // Frozen by the parent: nothing can be spent.
  await call('mum', 'POST', '/api/wallet/ada/controls', { frozen: true, dailyLimit: 0 })
  assert.equal((await call('store', 'POST', '/api/wallet/ada/charge', { amount: 100, note: 'Pen' })).status, 409)

  // The bursar refunds a charge once.
  const spendId = mine.history.find(entry => entry.kind === 'spend' && entry.status === 'done').id
  assert.equal((await call('bursar', 'POST', `/api/wallet/entries/${spendId}/refund`, { reason: 'Charged by mistake' })).body.wallet.balanceKobo, 500_000)
  assert.equal((await call('bursar', 'POST', `/api/wallet/entries/${spendId}/refund`, { reason: 'Again' })).status, 409)
})

test('wallets stop when the school turns them off', async () => {
  const { call } = await setup()
  assert.equal((await call('owner', 'PUT', '/api/school/modules', { choices: { wallet: false } })).status, 200)
  assert.equal((await call('bursar', 'GET', '/api/wallet/school')).status, 403)
  assert.equal((await call('mum', 'POST', '/api/school-pay/checkout', { purpose: 'wallet', studentId: 'ada', amount: 1000 })).status, 409)
})

test('the bank account given at registration becomes the school\'s account the first time the Owner signs in after activation', async () => {
  const { call, db, flw } = await setup()
  await call('owner', 'GET', '/api/school-pay/admin') // creates the tables
  db.db.prepare(`INSERT INTO school_pay_pending (tenant_id, bank_code, account_number, phone, created_at) VALUES ('school-a', '057', '0123456789', '0803', 'x')`).run()
  // Not active yet: kept, not created.
  db.db.prepare(`UPDATE tenants SET status = 'pending' WHERE id = 'school-a'`).run()
  let light = (await call('owner', 'GET', '/api/school-pay/admin?light=1')).body
  assert.deepEqual([light.account.ready, light.pending.last4], [false, '6789'])
  assert.equal(flw.subaccounts.length, 0)
  db.db.prepare(`UPDATE tenants SET status = 'active' WHERE id = 'school-a'`).run()
  // The HoS's visit does not make it; the Owner's does, once.
  assert.equal((await call('hos', 'GET', '/api/school-pay/admin?light=1')).body.account.ready, false)
  light = (await call('owner', 'GET', '/api/school-pay/admin?light=1')).body
  assert.deepEqual([light.account.ready, light.account.last4, light.pending], [true, '6789', null])
  await call('owner', 'GET', '/api/school-pay/admin?light=1')
  assert.equal(flw.subaccounts.length, 1)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM school_pay_pending`).get().n, 0, 'the account number is not kept after')
})
