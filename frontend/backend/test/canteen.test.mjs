// The canteen: products and stock batches (earliest expiry sold first), sales at the server's
// prices, a parent's weekly allowance, undoing a sale, write-offs, the report and accounts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'canteen-test-secret'
let generation = 0
const PEOPLE = {
  store: ['k-1', 'store@a.test', 'tuckshopmanager', 'school-a', 'Mr Store'],
  teacher: ['t-1', 'teach@a.test', 'teacher', 'school-a', 'Mrs Teacher'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  ada: ['s-ada', 'ada@a.test', 'student', 'school-a', 'Ada Obi'],
  bola: ['s-bola', 'bola@a.test', 'student', 'school-a', 'Bola Ade'],
  otherStore: ['k-2', 'store@b.test', 'cafeteria', 'school-b', 'Other Store'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?canteen=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT); INSERT INTO tenants VALUES ('school-a', 'A'), ('school-b', 'B');
    CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'p-1', 's-ada', 'school-a', 'x');`)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active', ...(role === 'student' ? { classId: 'c1', className: 'JSS 1A' } : {}) })).run()
  }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call }
}

const day = offset => new Date(Date.now() + 3600_000 + offset * 86400000).toISOString().slice(0, 10)

test('stock comes in batches, sales use the server\'s prices and sell the earliest expiry first, a sale can be undone today', async () => {
  const { db, call } = await setup()
  assert.equal((await call('teacher', 'POST', '/api/canteen/products', { name: 'Meat pie', price: '500' })).status, 403)
  assert.equal((await call('store', 'POST', '/api/canteen/products', { name: 'Meat pie', price: '' })).status, 400)
  const pie = (await call('store', 'POST', '/api/canteen/products', { name: 'Meat pie', category: 'Snacks', price: '500', reorderLevel: 5 })).body.product
  const juice = (await call('store', 'POST', '/api/canteen/products', { name: 'Juice', price: '300' })).body.product
  assert.deepEqual([pie.priceKobo, pie.stock], [50000, 0])

  // Two batches of pies: the one expiring sooner is sold first, at its own cost.
  assert.equal((await call('store', 'POST', '/api/canteen/stock', { productId: pie.id, quantity: 10, unitCost: '300', expiresOn: day(-1) })).status, 400, 'already expired')
  await call('store', 'POST', '/api/canteen/stock', { productId: pie.id, quantity: 10, unitCost: '320', expiresOn: day(20), supplier: 'Bakery B' })
  const early = (await call('store', 'POST', '/api/canteen/stock', { productId: pie.id, quantity: 4, unitCost: '300', expiresOn: day(3), supplier: 'Bakery A' })).body
  await call('store', 'POST', '/api/canteen/stock', { productId: juice.id, quantity: 20, unitCost: '150' })
  assert.equal(early.product.stock, 14)

  // Not enough stock; another school's product; the server's price, not the client's.
  assert.equal((await call('store', 'POST', '/api/canteen/sales', { method: 'cash', lines: [{ productId: pie.id, qty: 15 }] })).status, 409)
  assert.equal((await call('otherStore', 'POST', '/api/canteen/sales', { method: 'cash', lines: [{ productId: pie.id, qty: 1 }] })).status, 404)
  const sale = await call('store', 'POST', '/api/canteen/sales', { method: 'cash', buyerId: 's-bola', lines: [{ productId: pie.id, qty: 6, price: 1 }, { productId: juice.id, qty: 2 }] })
  assert.equal(sale.status, 201, JSON.stringify(sale.body))
  assert.equal(sale.body.sale.totalKobo, 6 * 50000 + 2 * 30000)
  // 4 pies from the early batch at ₦300, 2 from the later at ₦320; juice at ₦150.
  assert.equal(sale.body.sale.costKobo, 4 * 30000 + 2 * 32000 + 2 * 15000)
  assert.equal(db.db.prepare(`SELECT remaining FROM canteen_batches WHERE id = ?`).get(early.batchId).remaining, 0)

  // Undo: a reason is needed; stock goes back to the batches.
  assert.equal((await call('store', 'POST', `/api/canteen/sales/${sale.body.sale.id}/void`, {})).status, 400)
  assert.equal((await call('store', 'POST', `/api/canteen/sales/${sale.body.sale.id}/void`, { reason: 'Wrong items' })).body.sale.voided, true)
  assert.equal((await call('store', 'POST', `/api/canteen/sales/${sale.body.sale.id}/void`, { reason: 'Again' })).status, 409)
  assert.equal(db.db.prepare(`SELECT remaining FROM canteen_batches WHERE id = ?`).get(early.batchId).remaining, 4)
  const home = (await call('store', 'GET', '/api/canteen')).body
  assert.equal(home.products.find(product => product.id === pie.id).stock, 14)
  assert.deepEqual(home.expiring.map(batch => [batch.productName, batch.remaining]), [['Meat pie', 4]])

  // Write off the early batch; then sell and read the report.
  assert.equal((await call('store', 'POST', '/api/canteen/write-off', { productId: pie.id, batchId: early.batchId })).status, 400, 'a reason is needed')
  assert.deepEqual((await call('store', 'POST', '/api/canteen/write-off', { productId: pie.id, batchId: early.batchId, reason: 'Expired' })).body, { success: true, written: 4, costKobo: 120000 })
  await call('store', 'POST', '/api/canteen/sales', { method: 'transfer', lines: [{ productId: pie.id, qty: 5 }] })
  const report = (await call('store', 'GET', `/api/canteen/report?from=${day(0)}&to=${day(0)}`)).body.report
  assert.deepEqual([report.sales, report.revenueKobo, report.byMethod.transfer, report.costOfGoodsKobo, report.writtenOffKobo], [1, 250000, 250000, 160000, 120000])
  assert.equal(report.profitKobo, 250000 - 160000 - 120000)
  assert.equal(report.bestSellers[0].name, 'Meat pie')
  const low = (await call('store', 'GET', '/api/canteen')).body.lowStock.map(product => product.name)
  assert.deepEqual(low, ['Meat pie'], '5 pies left = the reorder level')
})

test('a parent\'s weekly allowance limits allowance purchases; what is owed is settled by recorded payments', async () => {
  const { call } = await setup()
  const pie = (await call('store', 'POST', '/api/canteen/products', { name: 'Meat pie', price: '500' })).body.product
  await call('store', 'POST', '/api/canteen/stock', { productId: pie.id, quantity: 20, unitCost: '300' })
  assert.equal((await call('store', 'POST', '/api/canteen/sales', { method: 'allowance', buyerId: 's-ada', lines: [{ productId: pie.id, qty: 1 }] })).status, 409, 'no allowance yet')
  assert.equal((await call('store', 'POST', '/api/canteen/sales', { method: 'allowance', lines: [{ productId: pie.id, qty: 1 }] })).status, 400, 'a student is needed')

  assert.equal((await call('parent', 'PUT', '/api/canteen/allowance/s-bola', { weeklyLimit: '2000' })).status, 403, 'not their child')
  assert.equal((await call('parent', 'PUT', '/api/canteen/allowance/s-ada', { weeklyLimit: '2000' })).body.allowance.weeklyLimitKobo, 200000)
  assert.equal((await call('store', 'POST', '/api/canteen/sales', { method: 'allowance', buyerId: 's-ada', lines: [{ productId: pie.id, qty: 3 }] })).status, 201)
  const over = await call('store', 'POST', '/api/canteen/sales', { method: 'allowance', buyerId: 's-ada', lines: [{ productId: pie.id, qty: 2 }] })
  assert.equal(over.status, 409)
  assert.match(over.body.message, /₦500 left this week/)
  assert.equal((await call('store', 'POST', '/api/canteen/sales', { method: 'allowance', buyerId: 't-1', lines: [{ productId: pie.id, qty: 1 }] })).status, 400, 'staff do not buy on allowance')

  // The parent sees the child's purchases and what is owed; the student sees the menu and their own.
  const parentView = (await call('parent', 'GET', '/api/canteen')).body
  assert.equal(parentView.side, 'parent')
  assert.deepEqual([parentView.children[0].allowance.spentThisWeekKobo, parentView.children[0].allowance.owedKobo, parentView.children[0].purchases.length], [150000, 150000, 1])
  const studentView = (await call('ada', 'GET', '/api/canteen')).body
  assert.deepEqual([studentView.side, studentView.menu[0].name, studentView.purchases.length, studentView.allowance.leftThisWeekKobo], ['buyer', 'Meat pie', 1, 50000])
  assert.equal('costKobo' in studentView.menu[0], false, 'the school\'s costs are not shown to buyers')
  assert.equal((await call('bola', 'GET', '/api/canteen')).body.purchases.length, 0)

  // The school records the parent's payment.
  assert.equal((await call('teacher', 'GET', '/api/canteen/accounts')).status, 403)
  assert.deepEqual((await call('store', 'GET', '/api/canteen/accounts')).body.accounts.map(account => [account.name, account.owedKobo]), [['Ada Obi', 150000]])
  assert.equal((await call('store', 'POST', '/api/canteen/accounts/s-ada/payments', { amount: '1000', method: 'transfer' })).body.allowance.owedKobo, 50000)
})

test('every canteen read uses an index', async () => {
  const { db, call } = await setup()
  await call('store', 'GET', '/api/canteen')
  for (const [sql, index] of [
    [`SELECT * FROM canteen_products WHERE tenant_id = 'a' AND active = 1 ORDER BY name LIMIT 200`, 'idx_canteen_products_tenant'],
    [`SELECT * FROM canteen_sales WHERE tenant_id = 'a' AND sold_on = 'd' ORDER BY sold_at DESC LIMIT 200`, 'idx_canteen_sales_day'],
    [`SELECT * FROM canteen_sales WHERE tenant_id = 'a' AND buyer_id = 'b' AND sold_on >= 'd' ORDER BY sold_on DESC LIMIT 100`, 'idx_canteen_sales_buyer'],
    [`SELECT id FROM canteen_batches WHERE product_id = 'p' AND remaining > 0 ORDER BY expires_on LIMIT 20`, 'idx_canteen_batches_product'],
    [`SELECT * FROM canteen_batches b WHERE b.tenant_id = 'a' AND b.expires_on IS NOT NULL AND b.expires_on <= 'd' AND b.remaining > 0 ORDER BY b.expires_on LIMIT 100`, 'idx_canteen_batches_expiry'],
    [`SELECT COALESCE(SUM(amount_kobo), 0) FROM canteen_settlements WHERE tenant_id = 'a' AND student_id = 's'`, 'idx_canteen_settlements_student'],
  ]) {
    const plan = db.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(step => step.detail).join(' | ')
    assert.match(plan, new RegExp(index), `${sql} → ${plan}`)
  }
})
