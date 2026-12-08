// Procurement and assets (roadmap module 17; the stock list itself is store_items in index.ts).
//
// 1. Any member of staff raises a purchase request (what, how many, rough cost, why).
// 2. The Owner or Head of School approves or rejects it.
// 3. A store/finance manager (Owner, HoS, storekeeper, accountant, bursar) turns it into a purchase
//    order for a supplier at agreed prices.
// 4. Goods are received and checked against the order (in parts if need be): stock lines raise
//    the store's quantity (and its value), asset lines join the asset register.
// 5. The supplier's invoice and each payment are recorded; a payment is also a school expense.
//
// The asset register keeps each durable item's number, cost, location, holder, condition,
// maintenance history and disposal. Every list is bounded and read by index.

export const PROC_MANAGERS = ['owner', 'hos', 'storekeeper', 'accountant', 'bursar']
export const PROC_APPROVERS = ['owner', 'hos']
const LIST_LIMIT = 100
const MAX_LINES = 30
const MAX_ASSETS_PER_LINE = 20

export class ProcurementError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

export type ProcActor = { id: string, name: string, manager: boolean, approver: boolean }
export type Line = { description: string, quantity: number, unit: string, unitPrice: number, itemId: string, asset: boolean, received: number }

const nowIso = () => new Date().toISOString()
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const refFor = (prefix: string, id: string) => `${prefix}-${id.split('_')[1].slice(0, 6).toUpperCase()}`
const text = (value: unknown, limit = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const money = (value: unknown) => Math.max(0, Math.round(Number(value || 0) * 100) / 100)
const qty = (value: unknown) => Math.max(0, Math.round(Number(value || 0) * 1000) / 1000)
const parse = <T>(raw: unknown, fallback: T): T => { try { return JSON.parse(String(raw || '')) ?? fallback } catch { return fallback } }

const ready = new WeakSet<object>()
export async function ensureProcurementTables(db: D1Database) {
  if (ready.has(db as object)) return
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS proc_suppliers (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_proc_suppliers_tenant ON proc_suppliers(tenant_id, name)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS proc_requests (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, ref TEXT NOT NULL, requester_id TEXT NOT NULL, requester_name TEXT, department TEXT, reason TEXT, needed_by TEXT,
      lines_json TEXT NOT NULL, estimated_total REAL NOT NULL DEFAULT 0, status TEXT NOT NULL, decided_by TEXT, decided_at TEXT, decision_note TEXT, order_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_proc_requests_status ON proc_requests(tenant_id, status, created_at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_proc_requests_requester ON proc_requests(tenant_id, requester_id, created_at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS proc_orders (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, ref TEXT NOT NULL, request_id TEXT, supplier_id TEXT, supplier_name TEXT, lines_json TEXT NOT NULL, total REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL, note TEXT, invoice_no TEXT, invoice_amount REAL, invoice_date TEXT, paid_amount REAL NOT NULL DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_proc_orders_status ON proc_orders(tenant_id, status, created_at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS proc_receipts (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, order_id TEXT NOT NULL, lines_json TEXT NOT NULL, note TEXT, received_by TEXT, created_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_proc_receipts_order ON proc_receipts(order_id, created_at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS proc_payments (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, order_id TEXT NOT NULL, amount REAL NOT NULL, method TEXT, reference TEXT, paid_on TEXT, recorded_by TEXT, created_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_proc_payments_order ON proc_payments(order_id, created_at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS school_assets (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, asset_no TEXT NOT NULL, name TEXT NOT NULL, category TEXT, description TEXT, purchase_date TEXT, cost REAL NOT NULL DEFAULT 0,
      location TEXT, department TEXT, assigned_to TEXT, condition TEXT NOT NULL DEFAULT 'good', status TEXT NOT NULL DEFAULT 'in_use', order_id TEXT, disposal_note TEXT, disposed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_school_assets_status ON school_assets(tenant_id, status, created_at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS school_asset_events (id TEXT PRIMARY KEY, asset_id TEXT NOT NULL, tenant_id TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, cost REAL, by_name TEXT, created_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_school_asset_events_asset ON school_asset_events(asset_id, created_at)`),
    // The store's own tables (index.ts), so goods received can raise stock even before the store page was opened.
    db.prepare(`CREATE TABLE IF NOT EXISTS store_items (id TEXT PRIMARY KEY, tenant_id TEXT, name TEXT, category TEXT, quantity REAL, unit TEXT, location TEXT, reorder_level REAL, notes TEXT, created_at TEXT, updated_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS store_movements (id TEXT PRIMARY KEY, tenant_id TEXT, item_id TEXT, item_name TEXT, type TEXT, quantity REAL, user_id TEXT, user_name TEXT, note TEXT, created_by TEXT, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS expenditures (id TEXT PRIMARY KEY, tenant_id TEXT, description TEXT, category TEXT, amount REAL, date TEXT, recorded_by TEXT, created_at TEXT)`),
  ])
  // The value of stock: the last price paid per unit.
  await db.prepare(`ALTER TABLE store_items ADD COLUMN unit_cost REAL`).run().catch(() => null)
  ready.add(db as object)
}

function cleanLines(input: unknown, withPrice: boolean): Line[] {
  const list = Array.isArray(input) ? input.slice(0, MAX_LINES) : []
  const lines = list.map((raw: any) => ({
    description: text(raw?.description, 160), quantity: qty(raw?.quantity), unit: text(raw?.unit, 30),
    unitPrice: money(withPrice ? raw?.unitPrice : raw?.unitPrice ?? raw?.estimatedUnitCost), itemId: text(raw?.itemId, 80), asset: Boolean(raw?.asset), received: 0,
  })).filter(line => line.description && line.quantity > 0)
  if (!lines.length) throw new ProcurementError('Add at least one item with a quantity.')
  return lines
}
const totalOf = (lines: Line[]) => Math.round(lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) * 100) / 100

function mapRequest(row: Record<string, any>) {
  return {
    id: String(row.id), ref: String(row.ref), requesterId: String(row.requester_id), requesterName: String(row.requester_name || ''), department: String(row.department || ''),
    reason: String(row.reason || ''), neededBy: String(row.needed_by || ''), lines: parse<Line[]>(row.lines_json, []), estimatedTotal: Number(row.estimated_total || 0),
    status: String(row.status), decidedBy: String(row.decided_by || ''), decidedAt: row.decided_at || null, decisionNote: String(row.decision_note || ''), orderId: String(row.order_id || ''), createdAt: String(row.created_at),
  }
}
function mapOrder(row: Record<string, any>) {
  const invoice = row.invoice_amount == null ? null : Number(row.invoice_amount)
  const paid = Number(row.paid_amount || 0)
  return {
    id: String(row.id), ref: String(row.ref), requestId: String(row.request_id || ''), supplierId: String(row.supplier_id || ''), supplierName: String(row.supplier_name || ''),
    lines: parse<Line[]>(row.lines_json, []), total: Number(row.total || 0), status: String(row.status), note: String(row.note || ''),
    invoiceNo: String(row.invoice_no || ''), invoiceAmount: invoice, invoiceDate: String(row.invoice_date || ''), paidAmount: paid,
    paymentStatus: invoice == null ? 'not_invoiced' : paid <= 0 ? 'unpaid' : paid + 0.005 < invoice ? 'part_paid' : 'paid',
    balance: invoice == null ? null : Math.max(0, Math.round((invoice - paid) * 100) / 100), createdBy: String(row.created_by || ''), createdAt: String(row.created_at),
  }
}
function mapAsset(row: Record<string, any>) {
  return {
    id: String(row.id), assetNo: String(row.asset_no), name: String(row.name), category: String(row.category || ''), description: String(row.description || ''), purchaseDate: String(row.purchase_date || ''),
    cost: Number(row.cost || 0), location: String(row.location || ''), department: String(row.department || ''), assignedTo: String(row.assigned_to || ''), condition: String(row.condition || 'good'),
    status: String(row.status || 'in_use'), orderId: String(row.order_id || ''), disposalNote: String(row.disposal_note || ''), disposedAt: row.disposed_at || null, createdAt: String(row.created_at),
  }
}

// ── Suppliers ───────────────────────────────────────────────────────────────

export async function listSuppliers(db: D1Database, tenantId: string) {
  await ensureProcurementTables(db)
  const rows = ((await db.prepare(`SELECT * FROM proc_suppliers WHERE tenant_id = ? ORDER BY name COLLATE NOCASE LIMIT 300`).bind(tenantId).all()).results || []) as Record<string, any>[]
  return rows.map(row => ({ id: String(row.id), name: String(row.name), phone: String(row.phone || ''), email: String(row.email || ''), address: String(row.address || ''), notes: String(row.notes || '') }))
}

export async function saveSupplier(db: D1Database, tenantId: string, actor: ProcActor, input: Record<string, any>) {
  if (!actor.manager) throw new ProcurementError('Only store and finance staff manage suppliers.', 403)
  await ensureProcurementTables(db)
  const name = text(input.name, 120)
  if (name.length < 2) throw new ProcurementError('Enter the supplier’s name.')
  const at = nowIso()
  const values = [name, text(input.phone, 40), text(input.email, 120), text(input.address, 240), text(input.notes, 500)]
  if (input.id) {
    const result = await db.prepare(`UPDATE proc_suppliers SET name = ?, phone = ?, email = ?, address = ?, notes = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(...values, at, String(input.id), tenantId).run()
    if (!result.meta?.changes) throw new ProcurementError('Supplier not found.', 404)
    return String(input.id)
  }
  const id = newId('sup')
  await db.prepare(`INSERT INTO proc_suppliers (id, tenant_id, name, phone, email, address, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, tenantId, ...values, at, at).run()
  return id
}

// ── Purchase requests ───────────────────────────────────────────────────────

export async function raiseRequest(db: D1Database, tenantId: string, actor: ProcActor, input: Record<string, any>) {
  await ensureProcurementTables(db)
  const lines = cleanLines(input.lines, false)
  const reason = text(input.reason, 600)
  if (reason.length < 3) throw new ProcurementError('Say why the items are needed.')
  const id = newId('prq')
  const at = nowIso()
  const neededBy = /^\d{4}-\d{2}-\d{2}$/.test(String(input.neededBy || '')) ? String(input.neededBy) : null
  await db.prepare(`INSERT INTO proc_requests (id, tenant_id, ref, requester_id, requester_name, department, reason, needed_by, lines_json, estimated_total, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?)`)
    .bind(id, tenantId, refFor('PR', id), actor.id, actor.name, text(input.department, 80), reason, neededBy, JSON.stringify(lines), totalOf(lines), at, at).run()
  return getRequest(db, tenantId, id)
}

export async function getRequest(db: D1Database, tenantId: string, id: string) {
  await ensureProcurementTables(db)
  const row = await db.prepare(`SELECT * FROM proc_requests WHERE id = ? AND tenant_id = ?`).bind(String(id || ''), tenantId).first() as Record<string, any> | null
  if (!row) throw new ProcurementError('Purchase request not found.', 404)
  return mapRequest(row)
}

export async function listRequests(db: D1Database, tenantId: string, actor: ProcActor, filter: { status?: string, mine?: boolean } = {}) {
  await ensureProcurementTables(db)
  if (filter.mine || !(actor.manager || actor.approver)) {
    const rows = ((await db.prepare(`SELECT * FROM proc_requests WHERE tenant_id = ? AND requester_id = ? ORDER BY created_at DESC LIMIT 50`).bind(tenantId, actor.id).all()).results || []) as Record<string, any>[]
    return rows.map(mapRequest)
  }
  const status = ['submitted', 'approved', 'rejected', 'ordered', 'cancelled'].includes(String(filter.status)) ? String(filter.status) : 'submitted'
  const rows = ((await db.prepare(`SELECT * FROM proc_requests WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?`).bind(tenantId, status, LIST_LIMIT).all()).results || []) as Record<string, any>[]
  return rows.map(mapRequest)
}

export async function decideRequest(db: D1Database, tenantId: string, actor: ProcActor, id: string, approve: boolean, noteInput: unknown) {
  if (!actor.approver) throw new ProcurementError('Only the Owner or Head of School approve purchases.', 403)
  const request = await getRequest(db, tenantId, id)
  if (request.status !== 'submitted') throw new ProcurementError('This request has already been decided.')
  const note = text(noteInput, 400)
  if (!approve && note.length < 3) throw new ProcurementError('Say why it is rejected.')
  await db.prepare(`UPDATE proc_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ? AND status = 'submitted'`)
    .bind(approve ? 'approved' : 'rejected', actor.name, nowIso(), note || null, nowIso(), request.id).run()
  return getRequest(db, tenantId, request.id)
}

export async function cancelRequest(db: D1Database, tenantId: string, actor: ProcActor, id: string) {
  const request = await getRequest(db, tenantId, id)
  if (request.requesterId !== actor.id && !actor.approver) throw new ProcurementError('Only the person who raised it can withdraw it.', 403)
  if (!['submitted', 'approved'].includes(request.status)) throw new ProcurementError('Only a request not yet ordered can be withdrawn.')
  await db.prepare(`UPDATE proc_requests SET status = 'cancelled', updated_at = ? WHERE id = ?`).bind(nowIso(), request.id).run()
  return getRequest(db, tenantId, request.id)
}

// ── Purchase orders ─────────────────────────────────────────────────────────

export async function getOrder(db: D1Database, tenantId: string, id: string, withHistory = false) {
  await ensureProcurementTables(db)
  const row = await db.prepare(`SELECT * FROM proc_orders WHERE id = ? AND tenant_id = ?`).bind(String(id || ''), tenantId).first() as Record<string, any> | null
  if (!row) throw new ProcurementError('Purchase order not found.', 404)
  const order = mapOrder(row)
  if (!withHistory) return { ...order, receipts: [], payments: [] }
  const [receipts, payments] = await Promise.all([
    db.prepare(`SELECT * FROM proc_receipts WHERE order_id = ? ORDER BY created_at ASC LIMIT 50`).bind(order.id).all(),
    db.prepare(`SELECT * FROM proc_payments WHERE order_id = ? ORDER BY created_at ASC LIMIT 50`).bind(order.id).all(),
  ])
  return {
    ...order,
    receipts: ((receipts.results || []) as Record<string, any>[]).map(r => ({ id: String(r.id), lines: parse<Array<{ index: number, quantity: number }>>(r.lines_json, []), note: String(r.note || ''), receivedBy: String(r.received_by || ''), createdAt: String(r.created_at) })),
    payments: ((payments.results || []) as Record<string, any>[]).map(p => ({ id: String(p.id), amount: Number(p.amount), method: String(p.method || ''), reference: String(p.reference || ''), paidOn: String(p.paid_on || ''), recordedBy: String(p.recorded_by || ''), createdAt: String(p.created_at) })),
  }
}

export async function listOrders(db: D1Database, tenantId: string, actor: ProcActor, statusInput?: string) {
  if (!actor.manager && !actor.approver) throw new ProcurementError('Only store and finance staff see purchase orders.', 403)
  await ensureProcurementTables(db)
  const statuses = statusInput === 'done' ? ['received', 'cancelled'] : ['issued', 'partly_received']
  const rows = ((await db.prepare(`SELECT * FROM proc_orders WHERE tenant_id = ? AND status IN (?, ?) ORDER BY created_at DESC LIMIT ?`).bind(tenantId, ...statuses, LIST_LIMIT).all()).results || []) as Record<string, any>[]
  return rows.map(mapOrder)
}

/** A purchase order from an approved request (or, for the Owner / Head of School, directly). */
export async function createOrder(db: D1Database, tenantId: string, actor: ProcActor, input: Record<string, any>) {
  if (!actor.manager) throw new ProcurementError('Only store and finance staff raise purchase orders.', 403)
  await ensureProcurementTables(db)
  let request: ReturnType<typeof mapRequest> | null = null
  if (input.requestId) {
    request = await getRequest(db, tenantId, String(input.requestId))
    if (request.status !== 'approved') throw new ProcurementError('The request must be approved before it is ordered.')
  } else if (!actor.approver) {
    throw new ProcurementError('Order from an approved purchase request.')
  }
  const supplier = input.supplierId ? await db.prepare(`SELECT id, name FROM proc_suppliers WHERE id = ? AND tenant_id = ?`).bind(String(input.supplierId), tenantId).first() as Record<string, any> | null : null
  if (!supplier) throw new ProcurementError('Choose the supplier.')
  const lines = cleanLines(input.lines ?? request?.lines, true)
  const id = newId('po')
  const at = nowIso()
  const statements = [db.prepare(`INSERT INTO proc_orders (id, tenant_id, ref, request_id, supplier_id, supplier_name, lines_json, total, status, note, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?, ?)`)
    .bind(id, tenantId, refFor('PO', id), request?.id || null, String(supplier.id), String(supplier.name), JSON.stringify(lines), totalOf(lines), text(input.note, 600) || null, actor.name, at, at)]
  if (request) statements.push(db.prepare(`UPDATE proc_requests SET status = 'ordered', order_id = ?, updated_at = ? WHERE id = ? AND status = 'approved'`).bind(id, at, request.id))
  await db.batch(statements)
  return getOrder(db, tenantId, id)
}

/** Goods received against an order: stock lines raise the store, asset lines join the register. */
export async function receiveGoods(db: D1Database, tenantId: string, actor: ProcActor, id: string, input: Record<string, any>) {
  if (!actor.manager) throw new ProcurementError('Only store and finance staff receive goods.', 403)
  const order = await getOrder(db, tenantId, id)
  if (!['issued', 'partly_received'].includes(order.status)) throw new ProcurementError('This order is not waiting for goods.')
  const wanted = Array.isArray(input.lines) ? input.lines : []
  const lines = order.lines.map(line => ({ ...line }))
  const taken: Array<{ index: number, quantity: number }> = []
  for (const raw of wanted) {
    const index = Number(raw?.index)
    const quantity = qty(raw?.quantity)
    const line = lines[index]
    if (!line || quantity <= 0) continue
    const left = Math.max(0, line.quantity - line.received)
    if (quantity > left + 1e-9) throw new ProcurementError(`Only ${left} ${line.unit || ''} of “${line.description}” are still due.`.replace('  ', ' '))
    line.received = qty(line.received + quantity)
    taken.push({ index, quantity })
  }
  if (!taken.length) throw new ProcurementError('Enter the quantity received for at least one item.')
  const at = nowIso()
  const statements: D1PreparedStatement[] = []
  const today = at.slice(0, 10)
  for (const { index, quantity } of taken) {
    const line = lines[index]
    if (line.asset) {
      const count = Math.min(MAX_ASSETS_PER_LINE, Math.floor(quantity))
      for (let n = 0; n < count; n += 1) {
        const assetId = newId('ast')
        statements.push(db.prepare(`INSERT INTO school_assets (id, tenant_id, asset_no, name, category, purchase_date, cost, location, condition, status, order_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'good', 'in_use', ?, ?, ?)`)
          .bind(assetId, tenantId, refFor('AST', assetId), line.description, text(input.assetCategory, 60) || null, today, line.unitPrice, text(input.location, 120) || 'Store', order.id, at, at))
      }
      continue
    }
    let itemId = line.itemId
    if (itemId) {
      statements.push(db.prepare(`UPDATE store_items SET quantity = COALESCE(quantity, 0) + ?, unit_cost = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(quantity, line.unitPrice, at, itemId, tenantId))
    } else {
      // A new stock item: it joins the store list with what arrived.
      itemId = `sitem_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
      lines[index].itemId = itemId
      statements.push(db.prepare(`INSERT INTO store_items (id, tenant_id, name, category, quantity, unit, location, reorder_level, notes, unit_cost, created_at, updated_at) VALUES (?, ?, ?, 'Purchases', ?, ?, 'Store', 0, ?, ?, ?, ?)`)
        .bind(itemId, tenantId, line.description, quantity, line.unit || null, `From ${order.ref}`, line.unitPrice, at, at))
    }
    statements.push(db.prepare(`INSERT INTO store_movements (id, tenant_id, item_id, item_name, type, quantity, user_id, user_name, note, created_by, created_at) VALUES (?, ?, ?, ?, 'in', ?, NULL, NULL, ?, ?, ?)`)
      .bind(`smov_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, tenantId, itemId, line.description, quantity, `Received on ${order.ref} from ${order.supplierName}`, actor.name, at))
  }
  const complete = lines.every(line => line.received + 1e-9 >= line.quantity)
  statements.push(db.prepare(`INSERT INTO proc_receipts (id, tenant_id, order_id, lines_json, note, received_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(newId('grn'), tenantId, order.id, JSON.stringify(taken), text(input.note, 600) || null, actor.name, at))
  statements.push(db.prepare(`UPDATE proc_orders SET lines_json = ?, status = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify(lines), complete ? 'received' : 'partly_received', at, order.id))
  await db.batch(statements)
  return getOrder(db, tenantId, order.id, true)
}

export async function recordInvoice(db: D1Database, tenantId: string, actor: ProcActor, id: string, input: Record<string, any>) {
  if (!actor.manager) throw new ProcurementError('Only store and finance staff record invoices.', 403)
  const order = await getOrder(db, tenantId, id)
  if (order.status === 'cancelled') throw new ProcurementError('This order was cancelled.')
  const invoiceNo = text(input.invoiceNo, 60)
  const amount = money(input.amount)
  if (!invoiceNo || amount <= 0) throw new ProcurementError('Enter the invoice number and amount.')
  if (amount + 0.005 < order.paidAmount) throw new ProcurementError('The invoice cannot be less than what has been paid.')
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || '')) ? String(input.date) : nowIso().slice(0, 10)
  await db.prepare(`UPDATE proc_orders SET invoice_no = ?, invoice_amount = ?, invoice_date = ?, updated_at = ? WHERE id = ?`).bind(invoiceNo, amount, date, nowIso(), order.id).run()
  return getOrder(db, tenantId, order.id, true)
}

/** A payment to the supplier; it is also recorded as a school expense ("Purchases"). */
export async function recordPayment(db: D1Database, tenantId: string, actor: ProcActor, id: string, input: Record<string, any>) {
  if (!actor.manager) throw new ProcurementError('Only store and finance staff record payments.', 403)
  const order = await getOrder(db, tenantId, id)
  if (order.invoiceAmount == null) throw new ProcurementError('Record the supplier’s invoice first.')
  const amount = money(input.amount)
  if (amount <= 0) throw new ProcurementError('Enter the amount paid.')
  if (amount > (order.balance || 0) + 0.005) throw new ProcurementError(`Only ₦${(order.balance || 0).toLocaleString('en-NG')} is still owed on this invoice.`)
  const at = nowIso()
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input.paidOn || '')) ? String(input.paidOn) : at.slice(0, 10)
  await db.batch([
    db.prepare(`INSERT INTO proc_payments (id, tenant_id, order_id, amount, method, reference, paid_on, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(newId('ppay'), tenantId, order.id, amount, text(input.method, 30) || 'transfer', text(input.reference, 80) || null, paidOn, actor.name, at),
    db.prepare(`UPDATE proc_orders SET paid_amount = paid_amount + ?, updated_at = ? WHERE id = ?`).bind(amount, at, order.id),
    db.prepare(`INSERT INTO expenditures (id, tenant_id, description, category, amount, date, recorded_by, created_at) VALUES (?, ?, ?, 'Purchases', ?, ?, ?, ?)`)
      .bind(newId('exp'), tenantId, `${order.ref} · ${order.supplierName} · invoice ${order.invoiceNo}`, amount, paidOn, actor.name, at),
  ])
  return getOrder(db, tenantId, order.id, true)
}

export async function cancelOrder(db: D1Database, tenantId: string, actor: ProcActor, id: string) {
  if (!actor.approver) throw new ProcurementError('Only the Owner or Head of School cancel a purchase order.', 403)
  const order = await getOrder(db, tenantId, id)
  if (order.status !== 'issued') throw new ProcurementError('Goods have already arrived on this order.')
  const at = nowIso()
  const statements = [db.prepare(`UPDATE proc_orders SET status = 'cancelled', updated_at = ? WHERE id = ?`).bind(at, order.id)]
  if (order.requestId) statements.push(db.prepare(`UPDATE proc_requests SET status = 'approved', order_id = NULL, updated_at = ? WHERE id = ?`).bind(at, order.requestId))
  await db.batch(statements)
  return getOrder(db, tenantId, order.id)
}

// ── Assets ──────────────────────────────────────────────────────────────────

export async function listAssets(db: D1Database, tenantId: string, filter: { status?: string, q?: string } = {}) {
  await ensureProcurementTables(db)
  const status = filter.status === 'disposed' ? ['disposed'] : ['in_use', 'in_repair']
  const q = text(filter.q, 60)
  const rows = q
    ? ((await db.prepare(`SELECT * FROM school_assets WHERE tenant_id = ? AND status IN (?, ?) AND (name LIKE ? OR asset_no LIKE ? OR location LIKE ? OR assigned_to LIKE ?) ORDER BY created_at DESC LIMIT ?`)
      .bind(tenantId, status[0], status[1] || status[0], `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, LIST_LIMIT * 2).all()).results || []) as Record<string, any>[]
    : ((await db.prepare(`SELECT * FROM school_assets WHERE tenant_id = ? AND status IN (?, ?) ORDER BY created_at DESC LIMIT ?`).bind(tenantId, status[0], status[1] || status[0], LIST_LIMIT * 2).all()).results || []) as Record<string, any>[]
  return rows.map(mapAsset)
}

export async function getAsset(db: D1Database, tenantId: string, id: string) {
  await ensureProcurementTables(db)
  const row = await db.prepare(`SELECT * FROM school_assets WHERE id = ? AND tenant_id = ?`).bind(String(id || ''), tenantId).first() as Record<string, any> | null
  if (!row) throw new ProcurementError('Asset not found.', 404)
  const events = ((await db.prepare(`SELECT * FROM school_asset_events WHERE asset_id = ? ORDER BY created_at DESC LIMIT 100`).bind(String(row.id)).all()).results || []) as Record<string, any>[]
  return { ...mapAsset(row), events: events.map(e => ({ id: String(e.id), kind: String(e.kind), note: String(e.note || ''), cost: e.cost == null ? null : Number(e.cost), byName: String(e.by_name || ''), createdAt: String(e.created_at) })) }
}

const CONDITIONS = ['good', 'fair', 'poor', 'broken']

export async function saveAsset(db: D1Database, tenantId: string, actor: ProcActor, input: Record<string, any>) {
  if (!actor.manager) throw new ProcurementError('Only store and finance staff manage assets.', 403)
  await ensureProcurementTables(db)
  const name = text(input.name, 160)
  if (name.length < 2) throw new ProcurementError('Enter what the asset is.')
  const condition = CONDITIONS.includes(String(input.condition)) ? String(input.condition) : 'good'
  const at = nowIso()
  const fields = [name, text(input.category, 60) || null, text(input.description, 600) || null, /^\d{4}-\d{2}-\d{2}$/.test(String(input.purchaseDate || '')) ? String(input.purchaseDate) : null,
    money(input.cost), text(input.location, 120) || null, text(input.department, 80) || null, text(input.assignedTo, 120) || null, condition]
  if (input.id) {
    const before = await getAsset(db, tenantId, String(input.id))
    if (before.status === 'disposed') throw new ProcurementError('This asset was disposed of.')
    const changes = [
      before.location !== String(fields[5] || '') ? `Moved to ${fields[5] || 'no location'}` : '',
      before.assignedTo !== String(fields[7] || '') ? `Now with ${fields[7] || 'nobody'}` : '',
      before.condition !== condition ? `Condition: ${condition}` : '',
    ].filter(Boolean)
    await db.batch([
      db.prepare(`UPDATE school_assets SET name = ?, category = ?, description = ?, purchase_date = ?, cost = ?, location = ?, department = ?, assigned_to = ?, condition = ?, status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`)
        .bind(...fields, condition === 'broken' || input.inRepair ? 'in_repair' : 'in_use', at, before.id, tenantId),
      ...(changes.length ? [db.prepare(`INSERT INTO school_asset_events (id, asset_id, tenant_id, kind, note, by_name, created_at) VALUES (?, ?, ?, 'change', ?, ?, ?)`).bind(newId('aev'), before.id, tenantId, changes.join('; '), actor.name, at)] : []),
    ])
    return getAsset(db, tenantId, before.id)
  }
  const id = newId('ast')
  await db.prepare(`INSERT INTO school_assets (id, tenant_id, asset_no, name, category, description, purchase_date, cost, location, department, assigned_to, condition, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_use', ?, ?)`)
    .bind(id, tenantId, refFor('AST', id), ...fields, at, at).run()
  return getAsset(db, tenantId, id)
}

export async function addAssetEvent(db: D1Database, tenantId: string, actor: ProcActor, id: string, input: Record<string, any>) {
  if (!actor.manager) throw new ProcurementError('Only store and finance staff record maintenance.', 403)
  const asset = await getAsset(db, tenantId, id)
  const note = text(input.note, 600)
  if (note.length < 3) throw new ProcurementError('Describe the work done.')
  const at = nowIso()
  const cost = input.cost == null || input.cost === '' ? null : money(input.cost)
  await db.prepare(`INSERT INTO school_asset_events (id, asset_id, tenant_id, kind, note, cost, by_name, created_at) VALUES (?, ?, ?, 'maintenance', ?, ?, ?, ?)`).bind(newId('aev'), asset.id, tenantId, note, cost, actor.name, at).run()
  return getAsset(db, tenantId, asset.id)
}

export async function disposeAsset(db: D1Database, tenantId: string, actor: ProcActor, id: string, noteInput: unknown) {
  if (!actor.approver) throw new ProcurementError('Only the Owner or Head of School dispose of assets.', 403)
  const asset = await getAsset(db, tenantId, id)
  if (asset.status === 'disposed') throw new ProcurementError('Already disposed of.')
  const note = text(noteInput, 600)
  if (note.length < 3) throw new ProcurementError('Say how it was disposed of (sold, scrapped, donated…).')
  const at = nowIso()
  await db.batch([
    db.prepare(`UPDATE school_assets SET status = 'disposed', disposal_note = ?, disposed_at = ?, updated_at = ? WHERE id = ?`).bind(note, at, at, asset.id),
    db.prepare(`INSERT INTO school_asset_events (id, asset_id, tenant_id, kind, note, by_name, created_at) VALUES (?, ?, ?, 'disposal', ?, ?, ?)`).bind(newId('aev'), asset.id, tenantId, note, actor.name, at),
  ])
  return getAsset(db, tenantId, asset.id)
}

/** Stock value (quantity × last price paid), low-stock items and what is waiting. */
export async function procurementSummary(db: D1Database, tenantId: string) {
  await ensureProcurementTables(db)
  const [items, waiting, orders, assets] = await Promise.all([
    db.prepare(`SELECT id, name, quantity, unit, reorder_level, unit_cost FROM store_items WHERE tenant_id = ? LIMIT 1000`).bind(tenantId).all(),
    db.prepare(`SELECT COUNT(*) AS n FROM proc_requests WHERE tenant_id = ? AND status = 'submitted'`).bind(tenantId).first(),
    db.prepare(`SELECT COUNT(*) AS n FROM proc_orders WHERE tenant_id = ? AND status IN ('issued', 'partly_received')`).bind(tenantId).first(),
    db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(cost), 0) AS value FROM school_assets WHERE tenant_id = ? AND status IN ('in_use', 'in_repair')`).bind(tenantId).first(),
  ])
  const rows = (items.results || []) as Record<string, any>[]
  return {
    stockValue: Math.round(rows.reduce((sum, row) => sum + Number(row.quantity || 0) * Number(row.unit_cost || 0), 0) * 100) / 100,
    stockItems: rows.length,
    lowStock: rows.filter(row => Number(row.reorder_level || 0) > 0 && Number(row.quantity || 0) <= Number(row.reorder_level || 0))
      .slice(0, 30).map(row => ({ id: String(row.id), name: String(row.name), quantity: Number(row.quantity || 0), unit: String(row.unit || ''), reorderLevel: Number(row.reorder_level || 0) })),
    requestsWaiting: Number((waiting as any)?.n || 0), ordersOpen: Number((orders as any)?.n || 0),
    assets: Number((assets as any)?.n || 0), assetValue: Number((assets as any)?.value || 0),
  }
}
