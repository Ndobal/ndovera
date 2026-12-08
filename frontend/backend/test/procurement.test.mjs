// Procurement (roadmap 17): a teacher asks for chalk and a projector; the head approves; the
// storekeeper orders from a supplier, receives in two parts (chalk raises the stock, the
// projector joins the asset register), the bursar records the invoice and pays it in parts
// (each payment is a school expense). Assets keep maintenance and disposal records.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'procurement-test-secret'
const PEOPLE = {
  owner: ['o-1', 'owner@a.test', 'owner', 'school-a', 'Mrs Owner'],
  head: ['h-1', 'head@a.test', 'hos', 'school-a', 'Dr Head'],
  store: ['k-1', 'store@a.test', 'storekeeper', 'school-a', 'Mr Store'],
  bursar: ['a-1', 'acc@a.test', 'accountant', 'school-a', 'Mr Bursar'],
  teacher: ['t-1', 'teacher@a.test', 'teacher', 'school-a', 'Mr Teacher'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  outsider: ['o-2', 'owner@b.test', 'owner', 'school-b', 'Other Owner'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?proc=${Math.random()}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active' })).run()
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call }
}

test('request → approval → purchase order → goods received in parts → invoice → payments; stock and assets update', async () => {
  const { call, db } = await setup()
  db.db.exec(`CREATE TABLE IF NOT EXISTS store_items (id TEXT PRIMARY KEY, tenant_id TEXT, name TEXT, category TEXT, quantity REAL, unit TEXT, location TEXT, reorder_level REAL, notes TEXT, created_at TEXT, updated_at TEXT);
    INSERT INTO store_items (id, tenant_id, name, quantity, unit, reorder_level) VALUES ('chalk', 'school-a', 'White chalk', 2, 'box', 5);`)
  assert.equal((await call('parent', 'GET', '/api/procurement/context')).status, 403, 'parents do not buy for the school')

  const raised = await call('teacher', 'POST', '/api/procurement/requests', { reason: 'JSS 2 lessons', department: 'Science', lines: [
    { description: 'White chalk', quantity: 10, unit: 'box', estimatedUnitCost: 500, itemId: 'chalk' },
    { description: 'Projector', quantity: 1, unit: 'unit', estimatedUnitCost: 180000, asset: true },
  ] })
  assert.equal(raised.status, 201, JSON.stringify(raised.body))
  const request = raised.body.request
  assert.match(request.ref, /^PR-[A-Z0-9]{6}$/)
  assert.equal(request.estimatedTotal, 185000)
  assert.equal((await call('teacher', 'GET', '/api/procurement/context')).body.mine.length, 1)
  assert.equal((await call('store', 'POST', `/api/procurement/requests/${request.id}/decide`, { approve: true })).status, 403, 'the storekeeper does not approve')
  assert.equal((await call('head', 'POST', `/api/procurement/requests/${request.id}/decide`, { approve: false })).status, 400, 'a rejection needs a reason')
  assert.equal((await call('store', 'POST', '/api/procurement/orders', { requestId: request.id, supplierId: 'x' })).status, 400, 'not approved yet')
  assert.equal((await call('head', 'POST', `/api/procurement/requests/${request.id}/decide`, { approve: true, note: 'Go ahead' })).body.request.status, 'approved')

  const supplier = await call('store', 'POST', '/api/procurement/suppliers', { name: 'Lagos Office Supplies', phone: '0803' })
  assert.equal(supplier.status, 200)
  assert.equal((await call('teacher', 'POST', '/api/procurement/suppliers', { name: 'X' })).status, 403)
  const ordered = await call('store', 'POST', '/api/procurement/orders', { requestId: request.id, supplierId: supplier.body.id, lines: [
    { description: 'White chalk', quantity: 10, unit: 'box', unitPrice: 450, itemId: 'chalk' },
    { description: 'Projector', quantity: 1, unit: 'unit', unitPrice: 175000, asset: true },
  ] })
  assert.equal(ordered.status, 201, JSON.stringify(ordered.body))
  const order = ordered.body.order
  assert.equal(order.total, 179500)
  assert.equal((await call('teacher', 'GET', `/api/procurement/requests?status=ordered`)).body.requests[0].status, 'ordered', 'the teacher sees their own request ordered')
  assert.equal((await call('teacher', 'GET', '/api/procurement/orders')).status, 403)
  assert.equal((await call('outsider', 'GET', `/api/procurement/orders/${order.id}`)).status, 404)

  // Six boxes first, then the rest and the projector.
  assert.equal((await call('store', 'POST', `/api/procurement/orders/${order.id}/receive`, { lines: [{ index: 0, quantity: 11 }] })).status, 400, 'more than ordered')
  const part = await call('store', 'POST', `/api/procurement/orders/${order.id}/receive`, { lines: [{ index: 0, quantity: 6 }] })
  assert.equal(part.body.order.status, 'partly_received')
  assert.equal(db.db.prepare(`SELECT quantity FROM store_items WHERE id = 'chalk'`).get().quantity, 8)
  const rest = await call('store', 'POST', `/api/procurement/orders/${order.id}/receive`, { lines: [{ index: 0, quantity: 4 }, { index: 1, quantity: 1 }], location: 'ICT room' })
  assert.equal(rest.body.order.status, 'received')
  assert.equal(rest.body.order.receipts.length, 2)
  assert.equal(db.db.prepare(`SELECT quantity, unit_cost FROM store_items WHERE id = 'chalk'`).get().quantity, 12)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM store_movements WHERE item_id = 'chalk' AND type = 'in'`).get().n, 2)
  const assets = (await call('head', 'GET', '/api/procurement/assets')).body.assets
  assert.deepEqual(assets.map(a => [a.name, a.cost, a.location]), [['Projector', 175000, 'ICT room']])
  assert.match(assets[0].assetNo, /^AST-/)

  // Invoice, then two payments; each is an expense; no overpaying.
  assert.equal((await call('bursar', 'POST', `/api/procurement/orders/${order.id}/payments`, { amount: 1000 })).status, 400, 'invoice first')
  await call('bursar', 'POST', `/api/procurement/orders/${order.id}/invoice`, { invoiceNo: 'INV-77', amount: 179500, date: '2026-12-08' })
  assert.equal((await call('bursar', 'POST', `/api/procurement/orders/${order.id}/payments`, { amount: 100000, method: 'transfer' })).body.order.paymentStatus, 'part_paid')
  assert.equal((await call('bursar', 'POST', `/api/procurement/orders/${order.id}/payments`, { amount: 90000 })).status, 400, 'more than is owed')
  const paid = (await call('bursar', 'POST', `/api/procurement/orders/${order.id}/payments`, { amount: 79500 })).body.order
  assert.equal(paid.paymentStatus, 'paid')
  assert.equal(paid.balance, 0)
  assert.equal(db.db.prepare(`SELECT SUM(amount) AS s FROM expenditures WHERE tenant_id = 'school-a' AND category = 'Purchases'`).get().s, 179500)

  const summary = (await call('head', 'GET', '/api/procurement/context')).body.summary
  assert.equal(summary.stockValue, 12 * 450)
  assert.equal(summary.assets, 1)
  assert.equal(summary.assetValue, 175000)
})

test('assets: register by hand, move and maintain (history kept), dispose with a reason; low stock is listed', async () => {
  const { call, db } = await setup()
  const made = (await call('store', 'POST', '/api/procurement/assets', { name: 'Staff room table', category: 'Furniture', cost: 45000, location: 'Staff room' })).body.asset
  const moved = (await call('store', 'POST', '/api/procurement/assets', { id: made.id, name: 'Staff room table', category: 'Furniture', cost: 45000, location: 'Library', assignedTo: 'Mrs Librarian', condition: 'fair' })).body.asset
  assert.match(moved.events[0].note, /Moved to Library; Now with Mrs Librarian; Condition: fair/)
  assert.equal((await call('store', 'POST', `/api/procurement/assets/${made.id}/maintenance`, { note: 'Leg repaired', cost: 3000 })).body.asset.events.length, 2)
  assert.equal((await call('store', 'POST', `/api/procurement/assets/${made.id}/dispose`, { note: 'Broken beyond repair' })).status, 403)
  assert.equal((await call('owner', 'POST', `/api/procurement/assets/${made.id}/dispose`, { note: 'Broken beyond repair' })).body.asset.status, 'disposed')
  assert.equal((await call('owner', 'GET', '/api/procurement/assets')).body.assets.length, 0)
  assert.equal((await call('owner', 'GET', '/api/procurement/assets?status=disposed')).body.assets.length, 1)

  db.db.exec(`INSERT INTO store_items (id, tenant_id, name, quantity, unit, reorder_level) VALUES ('paper', 'school-a', 'A4 paper', 1, 'ream', 3)`)
  assert.deepEqual((await call('head', 'GET', '/api/procurement/context')).body.summary.lowStock.map(i => i.name), ['A4 paper'])

  // A direct order (no request) is for the Owner or Head of School only; cancelling puts the request back.
  const supplier = (await call('owner', 'POST', '/api/procurement/suppliers', { name: 'Paper Co' })).body.id
  assert.equal((await call('store', 'POST', '/api/procurement/orders', { supplierId: supplier, lines: [{ description: 'A4 paper', quantity: 5, unitPrice: 4000, itemId: 'paper' }] })).status, 400)
  const direct = await call('head', 'POST', '/api/procurement/orders', { supplierId: supplier, lines: [{ description: 'A4 paper', quantity: 5, unitPrice: 4000, itemId: 'paper' }] })
  assert.equal(direct.status, 201, 'the head may order directly')
  assert.equal((await call('store', 'POST', `/api/procurement/orders/${direct.body.order.id}/cancel`)).status, 403)
  assert.equal((await call('head', 'POST', `/api/procurement/orders/${direct.body.order.id}/cancel`)).body.order.status, 'cancelled')
})
