// Paying the school online. Each school has its own Flutterwave subaccount (its bank account,
// checked by Flutterwave), so money a parent pays goes to the school, not to Ndovera. One checkout
// serves school fees, the admission fee, a top-up of a child's wallet and anything on the school's
// price list (uniform, books, an excursion…).
//
// The parent bears Flutterwave's charge: the checkout asks for the amount plus the charge, and the
// school's subaccount is given exactly the amount (transaction_charge_type 'flat_subaccount'). The
// small rest pays Flutterwave's fee out of Ndovera's main account; what is left over stays there.
//
// Cost: a checkout writes one row; settling reads one row (primary key) and writes one or two; the
// school's list reads at most 100 rows by an index; a parent's list at most 30 by an index.

export const PAY_ACCOUNT_OWNERS = ['owner']
export const PAY_VIEWERS = ['owner', 'hos', 'bursar', 'accountant', 'admin']
export const PAY_ITEM_EDITORS = ['owner', 'hos', 'bursar']
export const PURPOSES = ['fees', 'admission', 'acceptance', 'wallet', 'item'] as const
export type Purpose = typeof PURPOSES[number]
export const PURPOSE_LABELS: Record<string, string> = { fees: 'School fees', admission: 'Admission fee', acceptance: 'Acceptance fee', wallet: 'Wallet top-up', item: 'Item' }
const PAYER_DAILY_LIMIT = 30
const MIN_KOBO = 10_000 // ₦100
const MAX_KOBO = 1_000_000_000 // ₦10m

export class SchoolPayError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const nowIso = () => new Date().toISOString()
const text = (value: unknown, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const parse = <T>(value: unknown, fallback: T): T => { try { return value ? JSON.parse(String(value)) as T : fallback } catch { return fallback } }

/** Naira as typed ("1,500.50") → kobo; null when it is not a sensible amount. */
export function koboFrom(value: unknown) {
  const number = Number(String(value ?? '').replace(/[₦,\s]/g, ''))
  if (String(value ?? '').trim() === '' || !Number.isFinite(number) || number <= 0) return null
  const kobo = Math.round(number * 100)
  return kobo > MAX_KOBO ? null : kobo
}

/**
 * What the payer pays: the amount plus Flutterwave's local charge on what is paid (1.4% capped at
 * ₦2,000, plus 7.5% VAT on the fee: 1.505%, cap ₦2,150; SCHOOL_PAY_FEE_PERCENT and
 * SCHOOL_PAY_FEE_CAP_NAIRA), rounded up to the whole naira. Ndovera's processing fee (1% of the
 * amount, NDOVERA_PAY_PERCENT) comes out of the school's share: the school's subaccount gets the
 * amount less that fee, Ndovera's main account keeps the rest. The payment still counts in full
 * (fees, wallet, admission) — the school bears Ndovera's fee.
 */
export function parentCharge(amountKobo: number, env: Record<string, any> = {}) {
  const percent = Number(env.SCHOOL_PAY_FEE_PERCENT || 1.505)
  const rate = Number.isFinite(percent) && percent >= 0 && percent < 20 ? percent / 100 : 0.01505
  const capNaira = Number(env.SCHOOL_PAY_FEE_CAP_NAIRA || 2150)
  const capKobo = Number.isFinite(capNaira) && capNaira >= 0 ? Math.round(capNaira * 100) : 215_000
  const ownPercent = Number(env.NDOVERA_PAY_PERCENT ?? 1)
  const platformKobo = Math.ceil(amountKobo * (Number.isFinite(ownPercent) && ownPercent >= 0 && ownPercent < 10 ? ownPercent : 1) / 100)
  let gross = Math.ceil(amountKobo / (1 - rate))
  if (gross - amountKobo > capKobo) gross = amountKobo + capKobo
  gross = Math.ceil(gross / 100) * 100
  return { amountKobo, platformKobo, schoolGetsKobo: amountKobo - platformKobo, chargeKobo: gross - amountKobo, grossKobo: gross }
}

const ready = new WeakSet<object>()
export async function ensureSchoolPay(db: D1Database) {
  if (ready.has(db as object)) return
  for (const statement of [
    `CREATE TABLE IF NOT EXISTS school_pay_accounts (
      tenant_id TEXT PRIMARY KEY, subaccount_id TEXT NOT NULL, bank_name TEXT, account_name TEXT, last4 TEXT, source TEXT,
      set_by TEXT, set_at TEXT NOT NULL, history_json TEXT)`,
    `CREATE TABLE IF NOT EXISTS school_pay_items (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, amount_kobo INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_school_pay_items_tenant ON school_pay_items(tenant_id, active)`,
    `CREATE TABLE IF NOT EXISTS school_payments (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, purpose TEXT NOT NULL, student_id TEXT NOT NULL DEFAULT '', student_name TEXT,
      target_id TEXT, label TEXT, amount_kobo INTEGER NOT NULL, charge_kobo INTEGER NOT NULL, gross_kobo INTEGER NOT NULL,
      payer_id TEXT NOT NULL DEFAULT '', payer_name TEXT, payer_email TEXT, status TEXT NOT NULL DEFAULT 'pending', applied INTEGER NOT NULL DEFAULT 0,
      flw_id TEXT, note TEXT, created_at TEXT NOT NULL, paid_at TEXT)`,
    `CREATE INDEX IF NOT EXISTS idx_school_payments_tenant ON school_payments(tenant_id, created_at)`,
    `ALTER TABLE school_payments ADD COLUMN platform_kobo INTEGER NOT NULL DEFAULT 0`,
    `CREATE INDEX IF NOT EXISTS idx_school_payments_payer ON school_payments(payer_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS school_pay_pending (tenant_id TEXT PRIMARY KEY, bank_code TEXT NOT NULL, account_number TEXT NOT NULL, phone TEXT, error TEXT, created_at TEXT NOT NULL)`,
  ]) await db.prepare(statement).run().catch(error => { if (!statement.startsWith('ALTER')) throw error })
  ready.add(db as object)
}

// ── The school's payment account ─────────────────────────────────────────────

export type PayAccount = { ready: boolean, bankName: string, accountName: string, last4: string, source: string, setBy: string, setAt: string }

export async function payAccountRow(db: D1Database, tenantId: string) {
  await ensureSchoolPay(db)
  return await db.prepare(`SELECT * FROM school_pay_accounts WHERE tenant_id = ?`).bind(tenantId).first() as Record<string, any> | null
}

export function viewAccount(row: Record<string, any> | null): PayAccount {
  return {
    ready: Boolean(row?.subaccount_id), bankName: String(row?.bank_name || ''), accountName: String(row?.account_name || ''),
    last4: String(row?.last4 || ''), source: String(row?.source || ''), setBy: String(row?.set_by || ''), setAt: String(row?.set_at || ''),
  }
}

export async function payAccount(db: D1Database, tenantId: string) {
  const row = await payAccountRow(db, tenantId)
  return { account: viewAccount(row), subaccountId: String(row?.subaccount_id || '') }
}

/** Every school's account (for Ami): at most 500. */
export async function allPayAccounts(db: D1Database) {
  await ensureSchoolPay(db)
  const rows = ((await db.prepare(`SELECT * FROM school_pay_accounts LIMIT 500`).all()).results || []) as Record<string, any>[]
  return rows.map(row => ({ tenantId: String(row.tenant_id), account: viewAccount(row) }))
}

/** Save the school's subaccount; the one it replaces is kept in its history (last 10). */
export async function savePayAccount(db: D1Database, tenantId: string, input: { subaccountId: string, bankName?: string, accountName?: string, last4?: string, source: 'created' | 'pasted' }, by: string) {
  const subaccountId = text(input.subaccountId, 60)
  if (!/^RS_[A-Za-z0-9]{6,}$/.test(subaccountId)) throw new SchoolPayError('A Flutterwave subaccount ID starts with RS_ (for example RS_A1B2C3D4E5F6).')
  const before = await payAccountRow(db, tenantId)
  const history = parse<any[]>(before?.history_json, [])
  if (before?.subaccount_id) history.unshift({ subaccountId: before.subaccount_id, bankName: before.bank_name, last4: before.last4, setBy: before.set_by, setAt: before.set_at, replacedAt: nowIso(), replacedBy: by })
  await db.prepare(`INSERT INTO school_pay_accounts (tenant_id, subaccount_id, bank_name, account_name, last4, source, set_by, set_at, history_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id) DO UPDATE SET subaccount_id = excluded.subaccount_id, bank_name = excluded.bank_name, account_name = excluded.account_name, last4 = excluded.last4,
    source = excluded.source, set_by = excluded.set_by, set_at = excluded.set_at, history_json = excluded.history_json`)
    .bind(tenantId, subaccountId, text(input.bankName, 80) || null, text(input.accountName, 120) || null, text(input.last4, 4) || null, input.source, text(by, 120), nowIso(), JSON.stringify(history.slice(0, 10))).run()
  return { previous: before?.subaccount_id ? viewAccount(before) : null, account: viewAccount(await payAccountRow(db, tenantId)) }
}

/**
 * The bank account given when the school registered: kept until the school is active, then the
 * subaccount is made from it the first time the Owner signs in (no second form to fill).
 */
export async function savePendingAccount(db: D1Database, tenantId: string, input: Record<string, any>) {
  const bankCode = text(input.bankCode, 10)
  const accountNumber = String(input.accountNumber || '').replace(/\D/g, '')
  if (!bankCode || accountNumber.length !== 10) return false
  await ensureSchoolPay(db)
  await db.prepare(`INSERT INTO school_pay_pending (tenant_id, bank_code, account_number, phone, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id) DO UPDATE SET bank_code = excluded.bank_code, account_number = excluded.account_number, phone = excluded.phone, error = NULL`)
    .bind(tenantId, bankCode, accountNumber, text(input.phone, 20) || null, nowIso()).run()
  return true
}
export async function pendingAccount(db: D1Database, tenantId: string) {
  await ensureSchoolPay(db)
  const row = await db.prepare(`SELECT * FROM school_pay_pending WHERE tenant_id = ?`).bind(tenantId).first() as Record<string, any> | null
  return row ? { bankCode: String(row.bank_code), accountNumber: String(row.account_number), phone: String(row.phone || ''), error: String(row.error || '') } : null
}
export async function pendingFailed(db: D1Database, tenantId: string, error: string) {
  await db.prepare(`UPDATE school_pay_pending SET error = ? WHERE tenant_id = ?`).bind(text(error, 300), tenantId).run()
}
export async function clearPending(db: D1Database, tenantId: string) {
  await ensureSchoolPay(db)
  await db.prepare(`DELETE FROM school_pay_pending WHERE tenant_id = ?`).bind(tenantId).run()
}

// ── The school's price list ──────────────────────────────────────────────────

export type PayItem = { id: string, name: string, amountKobo: number, active: boolean }
const mapItem = (row: Record<string, any>): PayItem => ({ id: String(row.id), name: String(row.name), amountKobo: Number(row.amount_kobo || 0), active: Number(row.active) === 1 })

export async function listItems(db: D1Database, tenantId: string, includeInactive = false) {
  await ensureSchoolPay(db)
  const rows = ((await db.prepare(`SELECT * FROM school_pay_items WHERE tenant_id = ? ${includeInactive ? '' : 'AND active = 1'} ORDER BY name LIMIT 100`).bind(tenantId).all()).results || []) as Record<string, any>[]
  return rows.map(mapItem)
}

export async function saveItem(db: D1Database, tenantId: string, input: Record<string, any>) {
  await ensureSchoolPay(db)
  const name = text(input.name, 80)
  const amountKobo = koboFrom(input.amount)
  if (name.length < 2) throw new SchoolPayError('Name the item (for example "School uniform").')
  if (!amountKobo || amountKobo < MIN_KOBO) throw new SchoolPayError('Enter the price in naira (at least ₦100).')
  const active = input.active === false ? 0 : 1
  const at = nowIso()
  if (input.id) {
    const done = await db.prepare(`UPDATE school_pay_items SET name = ?, amount_kobo = ?, active = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(name, amountKobo, active, at, String(input.id), tenantId).run()
    if (!Number(done.meta?.changes || 0)) throw new SchoolPayError('Item not found.', 404)
    return mapItem({ id: input.id, name, amount_kobo: amountKobo, active })
  }
  const count = await db.prepare(`SELECT COUNT(*) AS n FROM school_pay_items WHERE tenant_id = ?`).bind(tenantId).first() as Record<string, any> | null
  if (Number(count?.n || 0) >= 100) throw new SchoolPayError('The price list holds 100 items. Turn off or change one you no longer sell.')
  const id = `spi_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
  await db.prepare(`INSERT INTO school_pay_items (id, tenant_id, name, amount_kobo, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, tenantId, name, amountKobo, active, at, at).run()
  return mapItem({ id, name, amount_kobo: amountKobo, active })
}

export async function itemById(db: D1Database, tenantId: string, id: string) {
  await ensureSchoolPay(db)
  const row = await db.prepare(`SELECT * FROM school_pay_items WHERE id = ? AND tenant_id = ?`).bind(text(id, 60), tenantId).first() as Record<string, any> | null
  return row ? mapItem(row) : null
}

// ── Payments ─────────────────────────────────────────────────────────────────

export type SchoolPayment = ReturnType<typeof mapPayment>
function mapPayment(row: Record<string, any>) {
  return {
    id: String(row.id), tenantId: String(row.tenant_id), purpose: String(row.purpose), purposeLabel: PURPOSE_LABELS[String(row.purpose)] || 'Payment', studentId: String(row.student_id || ''),
    studentName: String(row.student_name || ''), targetId: String(row.target_id || ''), label: String(row.label || ''),
    amountKobo: Number(row.amount_kobo || 0), chargeKobo: Number(row.charge_kobo || 0), platformKobo: Number(row.platform_kobo || 0), grossKobo: Number(row.gross_kobo || 0),
    payerId: String(row.payer_id || ''), payerName: String(row.payer_name || ''), status: String(row.status || 'pending'), applied: Number(row.applied) === 1,
    note: String(row.note || ''), createdAt: String(row.created_at), paidAt: row.paid_at ? String(row.paid_at) : null,
  }
}

export type Checkout = {
  tenantId: string, purpose: Purpose, amountKobo: number, studentId?: string, studentName?: string, targetId?: string, label: string,
  payer: { id: string, name: string, email: string },
}

/** A pending payment row; the caller sends the parent to Flutterwave with its id as tx_ref. */
export async function startPayment(db: D1Database, input: Checkout, env: Record<string, any> = {}) {
  await ensureSchoolPay(db)
  if (!PURPOSES.includes(input.purpose)) throw new SchoolPayError('Choose what the payment is for.')
  if (!Number.isInteger(input.amountKobo) || input.amountKobo < MIN_KOBO) throw new SchoolPayError('The smallest online payment is ₦100.')
  if (input.amountKobo > MAX_KOBO) throw new SchoolPayError('That amount is too large for one online payment.')
  if (input.payer.id) {
    const since = nowIso().slice(0, 10)
    const count = await db.prepare(`SELECT COUNT(*) AS n FROM school_payments WHERE payer_id = ? AND created_at >= ?`).bind(input.payer.id, since).first() as Record<string, any> | null
    if (Number(count?.n || 0) >= PAYER_DAILY_LIMIT) throw new SchoolPayError('You have started many payments today. Please try again tomorrow.', 429)
  }
  const { chargeKobo, grossKobo, platformKobo } = parentCharge(input.amountKobo, env)
  const id = `spay_${Date.now().toString(36)}_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`
  await db.prepare(`INSERT INTO school_payments (id, tenant_id, purpose, student_id, student_name, target_id, label, amount_kobo, charge_kobo, gross_kobo, platform_kobo, payer_id, payer_name, payer_email, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`)
    .bind(id, input.tenantId, input.purpose, input.studentId || '', text(input.studentName, 160) || null, text(input.targetId, 80) || null, text(input.label, 160),
      input.amountKobo, chargeKobo, grossKobo, platformKobo, input.payer.id || '', text(input.payer.name, 160) || null, text(input.payer.email, 180) || null, nowIso()).run()
  return mapPayment((await db.prepare(`SELECT * FROM school_payments WHERE id = ?`).bind(id).first()) as Record<string, any>)
}

export async function paymentById(db: D1Database, id: string) {
  await ensureSchoolPay(db)
  const row = await db.prepare(`SELECT * FROM school_payments WHERE id = ?`).bind(text(id, 80)).first() as Record<string, any> | null
  return row ? mapPayment(row) : null
}

/** The body for Flutterwave's /payments: the parent pays gross, the school's subaccount gets the amount less Ndovera's fee. */
export function flutterwaveCheckout(payment: SchoolPayment, input: { subaccountId: string, redirectUrl: string, schoolName: string, email: string, name: string, phone?: string }) {
  return {
    tx_ref: payment.id, amount: (payment.grossKobo / 100).toFixed(2), currency: 'NGN', redirect_url: input.redirectUrl,
    customer: { email: input.email || 'payments@ndovera.com', name: input.name || payment.payerName || 'Parent', ...(input.phone ? { phonenumber: input.phone } : {}) },
    customizations: { title: input.schoolName.slice(0, 60), description: `${payment.label}${payment.studentName ? ` — ${payment.studentName}` : ''}`.slice(0, 120) },
    subaccounts: [{ id: input.subaccountId, transaction_charge_type: 'flat_subaccount', transaction_charge: (payment.amountKobo - payment.platformKobo) / 100 }],
    meta: { kind: 'school_payment', purpose: payment.purpose, paymentId: payment.id },
  }
}

/**
 * Flutterwave's answer for this reference. Paid when it is successful, in naira, for at least the
 * gross amount. Returns `fresh` the first time it is marked paid.
 */
export async function markPaid(db: D1Database, payment: SchoolPayment, data: Record<string, any>) {
  const ok = String(data.status) === 'successful' && String(data.tx_ref) === payment.id && String(data.currency) === 'NGN' && Math.round(Number(data.amount) * 100) >= payment.grossKobo
  if (!ok) {
    if (['failed', 'cancelled'].includes(String(data.status))) await db.prepare(`UPDATE school_payments SET status = 'failed' WHERE id = ? AND status = 'pending'`).bind(payment.id).run()
    return { paid: false, fresh: false }
  }
  const done = await db.prepare(`UPDATE school_payments SET status = 'paid', flw_id = ?, paid_at = ? WHERE id = ? AND status != 'paid'`).bind(String(data.id || ''), nowIso(), payment.id).run()
  return { paid: true, fresh: Boolean(done.meta?.changes) }
}

/** What the payment was for has been recorded (the fee, the wallet, the admission fee). */
export async function markApplied(db: D1Database, id: string, note = '') {
  await db.prepare(`UPDATE school_payments SET applied = 1, note = ? WHERE id = ?`).bind(text(note, 300) || null, id).run()
}
export async function markNotApplied(db: D1Database, id: string, note: string) {
  await db.prepare(`UPDATE school_payments SET note = ? WHERE id = ?`).bind(text(note, 300), id).run()
}

/** The school's online payments, newest first: at most 100. */
export async function schoolPayments(db: D1Database, tenantId: string, purpose = '') {
  await ensureSchoolPay(db)
  const rows = ((await db.prepare(`SELECT * FROM school_payments INDEXED BY idx_school_payments_tenant WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100`).bind(tenantId).all()).results || []) as Record<string, any>[]
  const list = rows.map(mapPayment).filter(row => row.status !== 'pending' || Date.now() - Date.parse(row.createdAt) < 86400_000)
  return purpose ? list.filter(row => row.purpose === purpose) : list
}

/** What one parent or student has paid online: at most 30. */
export async function payerPayments(db: D1Database, payerId: string) {
  await ensureSchoolPay(db)
  const rows = ((await db.prepare(`SELECT * FROM school_payments INDEXED BY idx_school_payments_payer WHERE payer_id = ? ORDER BY created_at DESC LIMIT 30`).bind(payerId).all()).results || []) as Record<string, any>[]
  return rows.map(mapPayment).filter(row => row.status === 'paid')
}
