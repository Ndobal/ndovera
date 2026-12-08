// The school canteen and store (roadmap module 20).
//
// Products with a price; stock comes in batches (supplier, unit cost, expiry date) and leaves by
// sale, earliest expiry first, or by write-off. A sale is recorded at the counter with the
// server's prices: cash, transfer, card (POS), a child's allowance or their wallet (wallet.ts). An allowance is a weekly
// spending limit a parent sets: purchases on it are owed to the school by the parent and are
// settled by payments the school records. It is not a wallet; nothing is held or withdrawn.
// Reports (the day, profit and loss, expiring and low stock) are sums of the recorded rows.

/** The tuck shop manager and the chef (role 'cafeteria') run the canteen; the Owner and HoS can too. */
export const CANTEEN_MANAGERS = ['owner', 'hos', 'tuckshopmanager', 'cafeteria']
export const PAYMENT_METHODS = ['cash', 'transfer', 'pos', 'allowance', 'wallet'] as const
const MAX_LINES = 12
const LIST_LIMIT = 200

export class CanteenError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const now = () => new Date().toISOString()
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const text = (value: unknown, limit = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const dayOf = (value: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '')
/** The school's local date (Lagos, UTC+1). */
export const lagosDay = (at = new Date()) => new Date(at.getTime() + 3600_000).toISOString().slice(0, 10)
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
/** Monday of the week the day falls in. */
export function weekStart(day: string) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  return addDays(day, -((weekday + 6) % 7))
}
/** Naira as typed ("1,500.50") → kobo; null when it is not a sensible amount. */
export function koboOf(value: unknown) {
  const number = Number(String(value ?? '').replace(/[₦,\s]/g, ''))
  if (String(value ?? '').trim() === '' || !Number.isFinite(number) || number < 0 || number > 100_000_000) return null
  return Math.round(number * 100)
}
const wholeOf = (value: unknown, max = 100000) => {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 && number <= max ? number : null
}

const ready = new WeakSet<object>()
export async function ensureCanteenTables(db: D1Database) {
  if (ready.has(db as object)) return
  for (const statement of [
    `CREATE TABLE IF NOT EXISTS canteen_products (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, category TEXT, price_kobo INTEGER NOT NULL, cost_kobo INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0, reorder_level INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_canteen_products_tenant ON canteen_products(tenant_id, active, name)`,
    `CREATE TABLE IF NOT EXISTS canteen_batches (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, product_id TEXT NOT NULL, quantity INTEGER NOT NULL, remaining INTEGER NOT NULL, unit_cost_kobo INTEGER NOT NULL,
      supplier TEXT, expires_on TEXT, received_on TEXT NOT NULL, received_by TEXT, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_canteen_batches_product ON canteen_batches(product_id, remaining, expires_on)`,
    `CREATE INDEX IF NOT EXISTS idx_canteen_batches_expiry ON canteen_batches(tenant_id, expires_on, remaining)`,
    `CREATE INDEX IF NOT EXISTS idx_canteen_batches_received ON canteen_batches(tenant_id, received_on)`,
    `CREATE TABLE IF NOT EXISTS canteen_sales (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, sold_on TEXT NOT NULL, sold_at TEXT NOT NULL, buyer_id TEXT NOT NULL DEFAULT '', buyer_name TEXT, buyer_role TEXT,
      method TEXT NOT NULL, total_kobo INTEGER NOT NULL, cost_kobo INTEGER NOT NULL, lines TEXT NOT NULL, sold_by TEXT, voided INTEGER NOT NULL DEFAULT 0, void_reason TEXT)`,
    `CREATE INDEX IF NOT EXISTS idx_canteen_sales_day ON canteen_sales(tenant_id, sold_on)`,
    `CREATE INDEX IF NOT EXISTS idx_canteen_sales_buyer ON canteen_sales(tenant_id, buyer_id, sold_on)`,
    `CREATE TABLE IF NOT EXISTS canteen_writeoffs (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, product_id TEXT NOT NULL, product_name TEXT, batch_id TEXT, quantity INTEGER NOT NULL, cost_kobo INTEGER NOT NULL,
      reason TEXT, written_on TEXT NOT NULL, written_by TEXT, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_canteen_writeoffs_day ON canteen_writeoffs(tenant_id, written_on)`,
    `CREATE TABLE IF NOT EXISTS canteen_allowances (
      tenant_id TEXT NOT NULL, student_id TEXT NOT NULL, weekly_limit_kobo INTEGER NOT NULL, set_by_id TEXT, set_by_name TEXT, updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, student_id))`,
    `CREATE TABLE IF NOT EXISTS canteen_settlements (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, student_id TEXT NOT NULL, amount_kobo INTEGER NOT NULL, method TEXT, reference TEXT, paid_on TEXT NOT NULL,
      recorded_by TEXT, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_canteen_settlements_student ON canteen_settlements(tenant_id, student_id, paid_on)`,
  ]) await db.prepare(statement).run()
  ready.add(db as object)
}

export type Product = { id: string, name: string, category: string, priceKobo: number, costKobo: number, stock: number, reorderLevel: number, active: boolean }
const mapProduct = (row: Record<string, any>): Product => ({
  id: String(row.id), name: String(row.name || ''), category: String(row.category || ''), priceKobo: Number(row.price_kobo || 0), costKobo: Number(row.cost_kobo || 0),
  stock: Number(row.stock || 0), reorderLevel: Number(row.reorder_level || 0), active: Boolean(Number(row.active ?? 1)),
})
type Line = { productId: string, name: string, qty: number, priceKobo: number, costKobo: number, takes: Array<{ batchId: string, qty: number }> }
export type Sale = { id: string, soldOn: string, soldAt: string, buyerId: string, buyerName: string, buyerRole: string, method: string, totalKobo: number, costKobo: number, lines: Line[], soldBy: string, voided: boolean, voidReason: string }
const mapSale = (row: Record<string, any>): Sale => {
  let lines: Line[] = []
  try { lines = JSON.parse(String(row.lines || '[]')) } catch { lines = [] }
  return {
    id: String(row.id), soldOn: String(row.sold_on), soldAt: String(row.sold_at), buyerId: String(row.buyer_id || ''), buyerName: String(row.buyer_name || ''), buyerRole: String(row.buyer_role || ''),
    method: String(row.method), totalKobo: Number(row.total_kobo || 0), costKobo: Number(row.cost_kobo || 0), lines, soldBy: String(row.sold_by || ''), voided: Boolean(Number(row.voided || 0)), voidReason: String(row.void_reason || ''),
  }
}

// ─── Products and stock ───────────────────────────────────────────────────────

export async function listProducts(db: D1Database, tenantId: string, options: { includeInactive?: boolean } = {}) {
  await ensureCanteenTables(db)
  const rows = await db.prepare(`SELECT * FROM canteen_products WHERE tenant_id = ? ${options.includeInactive ? '' : 'AND active = 1'} ORDER BY name COLLATE NOCASE LIMIT ?`).bind(tenantId, LIST_LIMIT).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapProduct)
}

async function productOf(db: D1Database, tenantId: string, productId: string) {
  const row = await db.prepare(`SELECT * FROM canteen_products WHERE id = ? AND tenant_id = ?`).bind(productId, tenantId).first() as Record<string, any> | null
  return row ? mapProduct(row) : null
}

/** Add or change a product (name, category, price, reorder level, on sale or not). Stock moves only by batches, sales and write-offs. */
export async function saveProduct(db: D1Database, tenantId: string, input: Record<string, any>) {
  await ensureCanteenTables(db)
  const name = text(input.name, 80)
  if (!name) throw new CanteenError('Enter the product name.')
  const price = koboOf(input.price)
  if (price === null || price === 0) throw new CanteenError('Enter the selling price in naira.')
  const reorder = input.reorderLevel === undefined || input.reorderLevel === '' ? 0 : Math.floor(Number(input.reorderLevel))
  if (!Number.isFinite(reorder) || reorder < 0 || reorder > 100000) throw new CanteenError('The reorder level is a number of items.')
  const stamp = now()
  if (input.id) {
    const current = await productOf(db, tenantId, String(input.id))
    if (!current) throw new CanteenError('Product not found.', 404)
    await db.prepare(`UPDATE canteen_products SET name = ?, category = ?, price_kobo = ?, reorder_level = ?, active = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`)
      .bind(name, text(input.category, 40), price, reorder, input.active === false ? 0 : 1, stamp, current.id, tenantId).run()
    return productOf(db, tenantId, current.id)
  }
  const count = await db.prepare(`SELECT COUNT(*) AS n FROM canteen_products WHERE tenant_id = ?`).bind(tenantId).first() as Record<string, any> | null
  if (Number(count?.n || 0) >= LIST_LIMIT) throw new CanteenError(`A canteen keeps at most ${LIST_LIMIT} products. Take old ones off sale and change them instead.`, 409)
  const id = newId('cpr')
  await db.prepare(`INSERT INTO canteen_products (id, tenant_id, name, category, price_kobo, cost_kobo, stock, reorder_level, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?, 1, ?, ?)`)
    .bind(id, tenantId, name, text(input.category, 40), price, reorder, stamp, stamp).run()
  return productOf(db, tenantId, id)
}

/** Stock in: a batch from a supplier at a unit cost, with its expiry date. */
export async function receiveStock(db: D1Database, tenantId: string, input: Record<string, any>, by: string, at = new Date()) {
  await ensureCanteenTables(db)
  const product = await productOf(db, tenantId, String(input.productId || ''))
  if (!product) throw new CanteenError('Product not found.', 404)
  const qty = wholeOf(input.quantity)
  if (!qty) throw new CanteenError('Enter how many came in (a whole number).')
  const unitCost = koboOf(input.unitCost)
  if (unitCost === null) throw new CanteenError('Enter what each one cost the school, in naira.')
  const expiresOn = dayOf(input.expiresOn)
  const receivedOn = dayOf(input.receivedOn) || lagosDay(at)
  if (expiresOn && expiresOn < receivedOn) throw new CanteenError('That expiry date has already passed.')
  const id = newId('cbt')
  await db.batch([
    db.prepare(`INSERT INTO canteen_batches (id, tenant_id, product_id, quantity, remaining, unit_cost_kobo, supplier, expires_on, received_on, received_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, tenantId, product.id, qty, qty, unitCost, text(input.supplier, 80), expiresOn || null, receivedOn, text(by, 120), now()),
    db.prepare(`UPDATE canteen_products SET stock = stock + ?, cost_kobo = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(qty, unitCost, now(), product.id, tenantId),
  ])
  return { batchId: id, product: await productOf(db, tenantId, product.id) }
}

/** Take quantity out of a product's batches, earliest expiry first (no-expiry batches last). */
async function takeFromBatches(db: D1Database, productId: string, qty: number) {
  const batches = ((await db.prepare(`SELECT id, remaining, unit_cost_kobo FROM canteen_batches WHERE product_id = ? AND remaining > 0 ORDER BY CASE WHEN expires_on IS NULL THEN 1 ELSE 0 END, expires_on, received_on LIMIT 20`)
    .bind(productId).all()).results || []) as Record<string, any>[]
  const takes: Array<{ batchId: string, qty: number, unitCost: number }> = []
  let left = qty
  for (const batch of batches) {
    if (left <= 0) break
    const take = Math.min(left, Number(batch.remaining || 0))
    takes.push({ batchId: String(batch.id), qty: take, unitCost: Number(batch.unit_cost_kobo || 0) })
    left -= take
  }
  return { takes, untracked: left }
}

/** Write off stock (expired, damaged, missing): from a batch, or from the product's oldest stock. */
export async function writeOff(db: D1Database, tenantId: string, input: Record<string, any>, by: string, at = new Date()) {
  await ensureCanteenTables(db)
  const product = await productOf(db, tenantId, String(input.productId || ''))
  if (!product) throw new CanteenError('Product not found.', 404)
  const reason = text(input.reason, 120)
  if (!reason) throw new CanteenError('Say why (expired, damaged, missing…).')
  let qty = wholeOf(input.quantity)
  let takes: Array<{ batchId: string, qty: number, unitCost: number }> = []
  if (input.batchId) {
    const batch = await db.prepare(`SELECT * FROM canteen_batches WHERE id = ? AND product_id = ? AND tenant_id = ?`).bind(String(input.batchId), product.id, tenantId).first() as Record<string, any> | null
    if (!batch) throw new CanteenError('Batch not found.', 404)
    qty = qty || Number(batch.remaining || 0)
    if (!qty || qty > Number(batch.remaining || 0)) throw new CanteenError(`That batch has ${batch.remaining} left.`)
    takes = [{ batchId: String(batch.id), qty, unitCost: Number(batch.unit_cost_kobo || 0) }]
  } else {
    if (!qty) throw new CanteenError('Enter how many (a whole number).')
    takes = (await takeFromBatches(db, product.id, qty)).takes
  }
  if (!qty || qty > product.stock) throw new CanteenError(`Only ${product.stock} in stock.`, 409)
  const cost = takes.reduce((sum, take) => sum + take.qty * take.unitCost, 0) + (qty - takes.reduce((sum, take) => sum + take.qty, 0)) * product.costKobo
  const stamp = now()
  const moved = await db.prepare(`UPDATE canteen_products SET stock = stock - ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND stock >= ?`).bind(qty, stamp, product.id, tenantId, qty).run()
  if (!Number(moved?.meta?.changes || 0)) throw new CanteenError('The stock changed. Try again.', 409)
  await db.batch([
    ...takes.map(take => db.prepare(`UPDATE canteen_batches SET remaining = remaining - ? WHERE id = ? AND remaining >= ?`).bind(take.qty, take.batchId, take.qty)),
    db.prepare(`INSERT INTO canteen_writeoffs (id, tenant_id, product_id, product_name, batch_id, quantity, cost_kobo, reason, written_on, written_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(newId('cwo'), tenantId, product.id, product.name, takes.length === 1 ? takes[0].batchId : null, qty, cost, reason, lagosDay(at), text(by, 120), stamp),
  ])
  return { written: qty, costKobo: cost }
}

/** Batches with stock left that expire within `days` (or already have). */
export async function expiringStock(db: D1Database, tenantId: string, days = 14, at = new Date()) {
  await ensureCanteenTables(db)
  const rows = await db.prepare(`SELECT b.*, p.name AS product_name FROM canteen_batches b JOIN canteen_products p ON p.id = b.product_id
    WHERE b.tenant_id = ? AND b.expires_on IS NOT NULL AND b.expires_on <= ? AND b.remaining > 0 ORDER BY b.expires_on LIMIT 100`).bind(tenantId, addDays(lagosDay(at), days)).all()
  const today = lagosDay(at)
  return ((rows.results || []) as Record<string, any>[]).map(row => ({
    batchId: String(row.id), productId: String(row.product_id), productName: String(row.product_name || ''), remaining: Number(row.remaining || 0), expiresOn: String(row.expires_on),
    expired: String(row.expires_on) < today, supplier: String(row.supplier || ''), unitCostKobo: Number(row.unit_cost_kobo || 0),
  }))
}

/** Recent deliveries (stock in), newest first. */
export async function listBatches(db: D1Database, tenantId: string, at = new Date()) {
  await ensureCanteenTables(db)
  const rows = await db.prepare(`SELECT b.*, p.name AS product_name FROM canteen_batches b JOIN canteen_products p ON p.id = b.product_id WHERE b.tenant_id = ? AND b.received_on >= ? ORDER BY b.received_on DESC LIMIT 100`)
    .bind(tenantId, addDays(lagosDay(at), -90)).all()
  return ((rows.results || []) as Record<string, any>[]).map(row => ({
    batchId: String(row.id), productName: String(row.product_name || ''), quantity: Number(row.quantity || 0), remaining: Number(row.remaining || 0), unitCostKobo: Number(row.unit_cost_kobo || 0),
    supplier: String(row.supplier || ''), expiresOn: String(row.expires_on || ''), receivedOn: String(row.received_on), receivedBy: String(row.received_by || ''),
  }))
}

// ─── Allowances (a parent's weekly limit) ─────────────────────────────────────

export async function getAllowance(db: D1Database, tenantId: string, studentId: string, at = new Date()) {
  await ensureCanteenTables(db)
  const from = weekStart(lagosDay(at))
  const [row, week, owed, paid] = await Promise.all([
    db.prepare(`SELECT * FROM canteen_allowances WHERE tenant_id = ? AND student_id = ?`).bind(tenantId, studentId).first() as Promise<Record<string, any> | null>,
    db.prepare(`SELECT COALESCE(SUM(total_kobo), 0) AS n FROM canteen_sales WHERE tenant_id = ? AND buyer_id = ? AND sold_on >= ? AND method = 'allowance' AND voided = 0`).bind(tenantId, studentId, from).first() as Promise<Record<string, any> | null>,
    db.prepare(`SELECT COALESCE(SUM(total_kobo), 0) AS n FROM canteen_sales WHERE tenant_id = ? AND buyer_id = ? AND method = 'allowance' AND voided = 0`).bind(tenantId, studentId).first() as Promise<Record<string, any> | null>,
    db.prepare(`SELECT COALESCE(SUM(amount_kobo), 0) AS n FROM canteen_settlements WHERE tenant_id = ? AND student_id = ?`).bind(tenantId, studentId).first() as Promise<Record<string, any> | null>,
  ])
  const limit = Number(row?.weekly_limit_kobo || 0)
  const spentThisWeek = Number(week?.n || 0)
  return {
    studentId, weeklyLimitKobo: limit, spentThisWeekKobo: spentThisWeek, leftThisWeekKobo: Math.max(0, limit - spentThisWeek), weekFrom: from,
    owedKobo: Number(owed?.n || 0) - Number(paid?.n || 0), setBy: String(row?.set_by_name || ''),
  }
}

/** A parent sets (or stops, with 0) a child's weekly canteen limit. */
export async function setAllowance(db: D1Database, tenantId: string, studentId: string, limit: unknown, parent: { id: string, name: string }) {
  await ensureCanteenTables(db)
  const kobo = koboOf(limit)
  if (kobo === null || kobo > 10_000_000) throw new CanteenError('Enter a weekly amount from ₦0 to ₦100,000.')
  await db.prepare(`INSERT INTO canteen_allowances (tenant_id, student_id, weekly_limit_kobo, set_by_id, set_by_name, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id, student_id) DO UPDATE SET weekly_limit_kobo = excluded.weekly_limit_kobo, set_by_id = excluded.set_by_id, set_by_name = excluded.set_by_name, updated_at = excluded.updated_at`)
    .bind(tenantId, studentId, kobo, parent.id, text(parent.name, 120), now()).run()
  return getAllowance(db, tenantId, studentId)
}

/** The school records what a parent paid towards their child's allowance purchases. */
export async function recordSettlement(db: D1Database, tenantId: string, studentId: string, input: Record<string, any>, by: string, at = new Date()) {
  await ensureCanteenTables(db)
  const amount = koboOf(input.amount)
  if (!amount) throw new CanteenError('Enter the amount paid in naira.')
  await db.prepare(`INSERT INTO canteen_settlements (id, tenant_id, student_id, amount_kobo, method, reference, paid_on, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(newId('cst'), tenantId, studentId, amount, text(input.method, 30) || 'cash', text(input.reference, 80), dayOf(input.paidOn) || lagosDay(at), text(by, 120), now()).run()
  return getAllowance(db, tenantId, studentId, at)
}

/** Students on allowance: limit and what each owes (the school's list to collect). */
export async function allowanceAccounts(db: D1Database, tenantId: string) {
  await ensureCanteenTables(db)
  const rows = ((await db.prepare(`SELECT student_id, weekly_limit_kobo FROM canteen_allowances WHERE tenant_id = ? LIMIT 500`).bind(tenantId).all()).results || []) as Record<string, any>[]
  const ids = JSON.stringify(rows.map(row => String(row.student_id)))
  const [owed, paid] = await Promise.all([
    db.prepare(`SELECT buyer_id, SUM(total_kobo) AS n FROM canteen_sales WHERE tenant_id = ? AND method = 'allowance' AND voided = 0 AND buyer_id IN (SELECT value FROM json_each(?)) GROUP BY buyer_id`).bind(tenantId, ids).all(),
    db.prepare(`SELECT student_id, SUM(amount_kobo) AS n FROM canteen_settlements WHERE tenant_id = ? AND student_id IN (SELECT value FROM json_each(?)) GROUP BY student_id`).bind(tenantId, ids).all(),
  ])
  const owedBy = new Map(((owed.results || []) as Record<string, any>[]).map(row => [String(row.buyer_id), Number(row.n || 0)]))
  const paidBy = new Map(((paid.results || []) as Record<string, any>[]).map(row => [String(row.student_id), Number(row.n || 0)]))
  return rows.map(row => ({ studentId: String(row.student_id), weeklyLimitKobo: Number(row.weekly_limit_kobo || 0), owedKobo: (owedBy.get(String(row.student_id)) || 0) - (paidBy.get(String(row.student_id)) || 0) }))
}

// ─── Sales ────────────────────────────────────────────────────────────────────

/**
 * Record a sale at the server's prices. `buyer` is a student or member of staff (optional for
 * cash, transfer and POS; required for an allowance, which must be a student with room this week).
 */
export async function recordSale(db: D1Database, tenantId: string, input: {
  lines: Array<{ productId: string, qty: unknown }>, method: string, buyer?: { id: string, name: string, role: string } | null,
  /** For 'wallet': take the total from the child's wallet (wallet.ts); returns the wallet entry. */
  charge?: (totalKobo: number, saleId: string) => Promise<string>, refund?: (entryId: string) => Promise<unknown>,
}, by: string, at = new Date()) {
  await ensureCanteenTables(db)
  const method = (PAYMENT_METHODS as readonly string[]).includes(input.method) ? input.method : ''
  if (!method) throw new CanteenError('Choose how it was paid.')
  const wanted = new Map<string, number>()
  for (const line of (input.lines || []).slice(0, MAX_LINES)) {
    const qty = wholeOf(line.qty, 500)
    if (!qty) throw new CanteenError('Each line needs a quantity (a whole number).')
    wanted.set(String(line.productId), (wanted.get(String(line.productId)) || 0) + qty)
  }
  if (!wanted.size) throw new CanteenError('Add something to sell.')
  const products = ((await db.prepare(`SELECT * FROM canteen_products WHERE tenant_id = ? AND id IN (SELECT value FROM json_each(?))`).bind(tenantId, JSON.stringify([...wanted.keys()])).all()).results || []) as Record<string, any>[]
  const byId = new Map(products.map(row => [String(row.id), mapProduct(row)]))
  for (const [productId, qty] of wanted) {
    const product = byId.get(productId)
    if (!product || !product.active) throw new CanteenError('A product in the sale is not on sale.', 404)
    if (product.stock < qty) throw new CanteenError(`Only ${product.stock} ${product.name} left.`, 409)
  }
  const total = [...wanted].reduce((sum, [productId, qty]) => sum + byId.get(productId)!.priceKobo * qty, 0)
  if (method === 'allowance') {
    if (!input.buyer || input.buyer.role !== 'student') throw new CanteenError('Allowance purchases are for a student. Choose the student.')
    const allowance = await getAllowance(db, tenantId, input.buyer.id, at)
    if (!allowance.weeklyLimitKobo) throw new CanteenError(`${input.buyer.name} has no canteen allowance. Their parent sets one.`, 409)
    if (total > allowance.leftThisWeekKobo) throw new CanteenError(`${input.buyer.name} has ₦${(allowance.leftThisWeekKobo / 100).toLocaleString('en-NG')} left this week.`, 409)
  }
  const id = newId('csl')
  let walletEntry = ''
  if (method === 'wallet') {
    if (!input.buyer || input.buyer.role !== 'student') throw new CanteenError('Wallet purchases are for a student. Choose the student.')
    if (!input.charge) throw new CanteenError('Wallets are not available at this school.', 409)
    walletEntry = await input.charge(total, id)
  }
  // Take the stock (atomically per product), then the batches, earliest expiry first.
  const stamp = now()
  const lines: Line[] = []
  const taken: Array<[string, number]> = []
  for (const [productId, qty] of wanted) {
    const product = byId.get(productId)!
    // eslint-disable-next-line no-await-in-loop
    const moved = await db.prepare(`UPDATE canteen_products SET stock = stock - ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND stock >= ?`).bind(qty, stamp, productId, tenantId, qty).run()
    if (!Number(moved?.meta?.changes || 0)) {
      // Put back what this sale already took, then stop.
      for (const [doneId, doneQty] of taken) {
        // eslint-disable-next-line no-await-in-loop
        await db.prepare(`UPDATE canteen_products SET stock = stock + ? WHERE id = ?`).bind(doneQty, doneId).run()
      }
      if (walletEntry) await input.refund?.(walletEntry)
      throw new CanteenError(`${product.name} has just run out. Check the stock and try again.`, 409)
    }
    taken.push([productId, qty])
    // eslint-disable-next-line no-await-in-loop
    const { takes, untracked } = await takeFromBatches(db, productId, qty)
    const cost = takes.reduce((sum, take) => sum + take.qty * take.unitCost, 0) + untracked * product.costKobo
    lines.push({ productId, name: product.name, qty, priceKobo: product.priceKobo, costKobo: cost, takes: takes.map(take => ({ batchId: take.batchId, qty: take.qty })) })
  }
  const batchUpdates = lines.flatMap(line => line.takes.map(take => db.prepare(`UPDATE canteen_batches SET remaining = remaining - ? WHERE id = ? AND remaining >= ?`).bind(take.qty, take.batchId, take.qty)))
  await db.batch([
    ...batchUpdates,
    db.prepare(`INSERT INTO canteen_sales (id, tenant_id, sold_on, sold_at, buyer_id, buyer_name, buyer_role, method, total_kobo, cost_kobo, lines, sold_by, voided) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`)
      .bind(id, tenantId, lagosDay(at), stamp, input.buyer?.id || '', text(input.buyer?.name, 120), text(input.buyer?.role, 30), method, total, lines.reduce((sum, line) => sum + line.costKobo, 0), JSON.stringify(lines), text(by, 120)),
  ])
  return mapSale((await db.prepare(`SELECT * FROM canteen_sales WHERE id = ?`).bind(id).first()) as Record<string, any>)
}

/** Undo a sale made today (a mistake at the counter): stock goes back to the batches it came from. */
export async function voidSale(db: D1Database, tenantId: string, saleId: string, reason: unknown, at = new Date()) {
  await ensureCanteenTables(db)
  const row = await db.prepare(`SELECT * FROM canteen_sales WHERE id = ? AND tenant_id = ?`).bind(saleId, tenantId).first() as Record<string, any> | null
  if (!row) throw new CanteenError('Sale not found.', 404)
  const sale = mapSale(row)
  if (sale.voided) throw new CanteenError('Already undone.', 409)
  if (sale.soldOn !== lagosDay(at)) throw new CanteenError('Only today\'s sales can be undone.', 409)
  const why = text(reason, 200)
  if (!why) throw new CanteenError('Say why the sale is undone.')
  const marked = await db.prepare(`UPDATE canteen_sales SET voided = 1, void_reason = ? WHERE id = ? AND voided = 0`).bind(why, saleId).run()
  if (!Number(marked?.meta?.changes || 0)) throw new CanteenError('Already undone.', 409)
  await db.batch([
    ...sale.lines.map(line => db.prepare(`UPDATE canteen_products SET stock = stock + ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(line.qty, now(), line.productId, tenantId)),
    ...sale.lines.flatMap(line => line.takes.map(take => db.prepare(`UPDATE canteen_batches SET remaining = remaining + ? WHERE id = ?`).bind(take.qty, take.batchId))),
  ])
  return { ...sale, voided: true, voidReason: why }
}

export async function listSales(db: D1Database, tenantId: string, filter: { day?: string, buyerIds?: string[], from?: string, limit?: number }) {
  await ensureCanteenTables(db)
  const limit = Math.min(Math.max(1, Number(filter.limit) || LIST_LIMIT), 500)
  if (filter.buyerIds?.length) {
    const sales: Sale[] = []
    for (const buyerId of filter.buyerIds.slice(0, 10)) {
      // eslint-disable-next-line no-await-in-loop
      const rows = await db.prepare(`SELECT * FROM canteen_sales WHERE tenant_id = ? AND buyer_id = ? AND sold_on >= ? ORDER BY sold_on DESC, sold_at DESC LIMIT ?`).bind(tenantId, buyerId, filter.from || '0000-01-01', limit).all()
      sales.push(...((rows.results || []) as Record<string, any>[]).map(mapSale))
    }
    return sales.sort((a, b) => b.soldAt.localeCompare(a.soldAt)).slice(0, limit)
  }
  const rows = await db.prepare(`SELECT * FROM canteen_sales WHERE tenant_id = ? AND sold_on = ? ORDER BY sold_at DESC LIMIT ?`).bind(tenantId, filter.day || lagosDay(), limit).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapSale)
}

/** The figures for a period: takings by method, cost of goods, gross profit, write-offs, best sellers. */
export async function canteenReport(db: D1Database, tenantId: string, from: string, to: string) {
  await ensureCanteenTables(db)
  const start = dayOf(from) || lagosDay()
  const end = dayOf(to) || start
  if (end < start) throw new CanteenError('The end date is before the start.')
  if (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`) > 366 * 86400000) throw new CanteenError('Choose a period of a year or less.')
  const [sales, writeoffs, stockIn] = await Promise.all([
    db.prepare(`SELECT method, total_kobo, cost_kobo, lines FROM canteen_sales WHERE tenant_id = ? AND sold_on BETWEEN ? AND ? AND voided = 0 LIMIT 20000`).bind(tenantId, start, end).all(),
    db.prepare(`SELECT COALESCE(SUM(cost_kobo), 0) AS cost, COUNT(*) AS n FROM canteen_writeoffs WHERE tenant_id = ? AND written_on BETWEEN ? AND ?`).bind(tenantId, start, end).first() as Promise<Record<string, any> | null>,
    db.prepare(`SELECT COALESCE(SUM(quantity * unit_cost_kobo), 0) AS cost FROM canteen_batches WHERE tenant_id = ? AND received_on BETWEEN ? AND ?`).bind(tenantId, start, end).first() as Promise<Record<string, any> | null>,
  ])
  const rows = (sales.results || []) as Record<string, any>[]
  const byMethod: Record<string, number> = { cash: 0, transfer: 0, pos: 0, allowance: 0 }
  const items = new Map<string, { name: string, qty: number, salesKobo: number }>()
  let revenue = 0
  let cost = 0
  for (const row of rows) {
    revenue += Number(row.total_kobo || 0)
    cost += Number(row.cost_kobo || 0)
    byMethod[String(row.method)] = (byMethod[String(row.method)] || 0) + Number(row.total_kobo || 0)
    let lines: Line[] = []
    try { lines = JSON.parse(String(row.lines || '[]')) } catch { lines = [] }
    for (const line of lines) {
      const entry = items.get(line.productId) || { name: line.name, qty: 0, salesKobo: 0 }
      entry.qty += line.qty
      entry.salesKobo += line.qty * line.priceKobo
      items.set(line.productId, entry)
    }
  }
  const writtenOff = Number(writeoffs?.cost || 0)
  return {
    from: start, to: end, sales: rows.length, revenueKobo: revenue, byMethod, costOfGoodsKobo: cost, grossProfitKobo: revenue - cost,
    writtenOffKobo: writtenOff, writeOffs: Number(writeoffs?.n || 0), profitKobo: revenue - cost - writtenOff, stockBoughtKobo: Number(stockIn?.cost || 0),
    bestSellers: [...items.values()].sort((a, b) => b.qty - a.qty).slice(0, 10),
  }
}

export const METHOD_LABELS: Record<string, string> = { cash: 'Cash', transfer: 'Transfer', pos: 'Card (POS)', allowance: 'Allowance', wallet: 'Wallet' }
