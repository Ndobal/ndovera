// Tuck orders belong to the person who placed them: nobody lists, changes or marks paid anyone
// else's (the table has no school column, so any wider list would cross schools).
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'tuck-test-secret'

test('a tuck order is seen and changed only by the person who placed it', async () => {
  const worker = (await import('./build/worker.mjs?tuck=1')).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE tuck_orders (id TEXT PRIMARY KEY, placed_by TEXT, items TEXT, total_cents INTEGER, notes TEXT, status TEXT, placed_at TEXT, updated_at TEXT)`)
  const call = async (id, tenantId, method, path, body) => {
    const token = await sign({ id, email: `${id}@x.test`, role: 'student', roles: ['student'], tenantId, name: id, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  const placed = await call('ada', 'school-a', 'POST', '/api/tuck/orders', { placedBy: 'someone-else', items: [{ id: 'm', name: 'Meat pie', qty: 1, price: 500 }], total: 500, status: 'paid' })
  assert.equal(placed.body.order.placedBy, 'ada', 'recorded as the buyer, whatever was sent')
  assert.equal(placed.body.order.status, 'pending')
  await call('chi', 'school-b', 'POST', '/api/tuck/orders', { items: [], total: 100 })

  assert.equal((await call('ada', 'school-a', 'GET', '/api/tuck/orders')).body.orders.length, 1)
  assert.deepEqual((await call('chi', 'school-b', 'GET', '/api/tuck/orders?placedBy=ada')).body.orders.map(order => order.placedBy), ['chi'], 'placedBy cannot read someone else')
  assert.equal((await call('chi', 'school-b', 'PUT', `/api/tuck/orders/${placed.body.order.id}`, { status: 'cancelled' })).status, 404)
  assert.equal((await call('ada', 'school-a', 'PUT', `/api/tuck/orders/${placed.body.order.id}`, { status: 'paid' })).status, 400)
  assert.equal((await call('ada', 'school-a', 'PUT', `/api/tuck/orders/${placed.body.order.id}`, { status: 'cancelled' })).status, 200)
  const weekly = (await call('chi', 'school-b', 'GET', '/api/tuck/orders/weekly')).body.weeks
  assert.equal(JSON.stringify(weekly).includes('500'), false, 'the weekly summary is only their own')
})
