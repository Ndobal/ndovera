// Payments against Ndovera's invoices to schools, in parts if need be.
//
//   Ami records a payment (bank transfer, cash, POS, cheque…)   → confirmed at once
//   The school tells us it paid (on the invoice link)           → waits for Ami to confirm
//   Flutterwave online payment (verified with Flutterwave)      → confirmed at once
//
// Only confirmed payments count. The bill keeps a running total (paid_cents) and becomes
// 'paid' when that reaches its amount. The finance report counts each confirmed payment on its
// own date, so part payments show in revenue as they come in.

export const PAYMENT_METHODS = ['bank_transfer', 'cash', 'pos', 'cheque', 'flutterwave', 'other'] as const
export type PaymentMethod = typeof PAYMENT_METHODS[number]
export const METHOD_LABELS: Record<string, string> = { bank_transfer: 'Bank transfer', cash: 'Cash', pos: 'POS', cheque: 'Cheque', flutterwave: 'Flutterwave (online)', other: 'Other' }
/** Claims a school may have waiting at once on one invoice (the link is public). */
export const MAX_PENDING_CLAIMS = 5

export type InvoicePayment = {
  id: string, billId: string, tenantId: string, amountCents: number, method: string, reference: string, paidOn: string, note: string,
  status: 'confirmed' | 'claimed' | 'rejected', source: 'ami' | 'school' | 'online', payerName: string, recordedBy: string,
  decidedBy: string, decidedAt: string | null, rejectReason: string, createdAt: string,
  receiptNo?: string, receiptSentAt?: string | null,
}

export class InvoicePaymentError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const now = () => new Date().toISOString()
const newId = () => `ipay_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const ready = new WeakSet<object>()

export async function ensureInvoicePaymentTables(db: D1Database) {
  if (ready.has(db as object)) return
  await db.prepare(`CREATE TABLE IF NOT EXISTS platform_invoice_payments (
    id TEXT PRIMARY KEY, bill_id TEXT NOT NULL, tenant_id TEXT NOT NULL, amount_cents INTEGER NOT NULL, method TEXT NOT NULL,
    reference TEXT, paid_on TEXT NOT NULL, note TEXT, status TEXT NOT NULL, source TEXT NOT NULL, payer_name TEXT,
    recorded_by TEXT, decided_by TEXT, decided_at TEXT, reject_reason TEXT, created_at TEXT NOT NULL)`).run()
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_invoice_payments_bill ON platform_invoice_payments(bill_id, status)`).run()
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_invoice_payments_status ON platform_invoice_payments(status, created_at)`).run()
  // One record per online payment, however often it is confirmed.
  await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_invoice_payments_reference ON platform_invoice_payments(bill_id, reference) WHERE source = 'online'`).run()
  await db.prepare(`ALTER TABLE tenant_term_bills ADD COLUMN paid_cents INTEGER`).run().catch(() => null)
  // Every confirmed payment has its own receipt, emailed once.
  for (const column of ['receipt_no TEXT', 'receipt_sent_at TEXT']) await db.prepare(`ALTER TABLE platform_invoice_payments ADD COLUMN ${column}`).run().catch(() => null)
  ready.add(db as object)
}

export function mapPayment(row: Record<string, any>): InvoicePayment {
  return {
    id: String(row.id), billId: String(row.bill_id), tenantId: String(row.tenant_id), amountCents: Number(row.amount_cents || 0),
    method: String(row.method || 'other'), reference: String(row.reference || ''), paidOn: String(row.paid_on || ''), note: String(row.note || ''),
    status: row.status, source: row.source, payerName: String(row.payer_name || ''), recordedBy: String(row.recorded_by || ''),
    decidedBy: String(row.decided_by || ''), decidedAt: row.decided_at || null, rejectReason: String(row.reject_reason || ''), createdAt: String(row.created_at || ''),
    receiptNo: String(row.receipt_no || ''), receiptSentAt: row.receipt_sent_at || null,
  }
}

/** A confirmed payment's receipt number, given once (kept if it already has one). */
export async function assignPaymentReceipt(db: D1Database, paymentId: string, receiptNo: () => string) {
  await db.prepare(`UPDATE platform_invoice_payments SET receipt_no = ? WHERE id = ? AND status = 'confirmed' AND receipt_no IS NULL`).bind(receiptNo(), paymentId).run()
  const row = await db.prepare(`SELECT * FROM platform_invoice_payments WHERE id = ?`).bind(paymentId).first() as Record<string, any> | null
  return row ? mapPayment(row) : null
}

/** Naira typed as "150,000" or "150000.50" → kobo; refuses nothing, negatives and absurd sums. */
export function koboOf(value: unknown) {
  const naira = Number(String(value ?? '').replace(/[₦,\s]/g, ''))
  if (!Number.isFinite(naira) || naira <= 0 || naira > 1_000_000_000) throw new InvoicePaymentError('Enter the amount paid, in naira.')
  return Math.round(naira * 100)
}

const dayOf = (value: unknown) => {
  const text = String(value || '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && Date.parse(text) <= Date.now() + 86400000 ? text : now().slice(0, 10)
}

export async function listBillPayments(db: D1Database, billId: string) {
  await ensureInvoicePaymentTables(db)
  const rows = await db.prepare(`SELECT * FROM platform_invoice_payments WHERE bill_id = ? ORDER BY created_at LIMIT 200`).bind(billId).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapPayment)
}

/** Every confirmed payment (for the finance report) and the claims waiting for Ami. */
export async function listInvoicePayments(db: D1Database, status: 'confirmed' | 'claimed', limit = 2000) {
  await ensureInvoicePaymentTables(db)
  const rows = await db.prepare(`SELECT * FROM platform_invoice_payments WHERE status = ? ORDER BY created_at DESC LIMIT ?`).bind(status, limit).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapPayment)
}

/**
 * Recount a bill from its confirmed payments: paid_cents, and 'paid' (with its date, receipt
 * number and reference) once the total is reached. Returns whether this call made it paid.
 */
export async function refreshBillPaid(db: D1Database, bill: { id: string, amountCents: number, status: string, receiptNo?: string | null }, receiptNo: () => string) {
  const totals = await db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS paid, COUNT(*) AS n, MAX(paid_on) AS last FROM platform_invoice_payments WHERE bill_id = ? AND status = 'confirmed'`).bind(bill.id).first() as Record<string, any>
  const paidCents = Number(totals?.paid || 0)
  const fullyPaid = paidCents >= bill.amountCents && bill.amountCents > 0
  const stamp = now()
  if (fullyPaid && bill.status !== 'paid') {
    const result = await db.prepare(`UPDATE tenant_term_bills SET paid_cents = ?, status = 'paid', paid_at = ?, paid_reference = ?, receipt_no = COALESCE(receipt_no, ?), updated_at = ? WHERE id = ? AND status != 'paid'`)
      .bind(paidCents, `${String(totals.last || stamp.slice(0, 10))}T12:00:00.000Z`, Number(totals.n) > 1 ? `${totals.n} payments` : 'Payment recorded', bill.receiptNo || receiptNo(), stamp, bill.id).run()
    return { paidCents, fullyPaid, becamePaid: Number(result?.meta?.changes || 0) > 0 }
  }
  // A payment withdrawn after the bill was paid in full opens it again. A bill marked paid
  // before payments were recorded one by one has none, and stays paid.
  if (!fullyPaid && bill.status === 'paid' && Number(totals?.n || 0) > 0) {
    await db.prepare(`UPDATE tenant_term_bills SET paid_cents = ?, status = 'unpaid', paid_at = NULL, updated_at = ? WHERE id = ?`).bind(paidCents, stamp, bill.id).run()
    return { paidCents, fullyPaid, becamePaid: false }
  }
  await db.prepare(`UPDATE tenant_term_bills SET paid_cents = ?, updated_at = ? WHERE id = ?`).bind(paidCents, stamp, bill.id).run()
  return { paidCents, fullyPaid, becamePaid: false }
}

type BillRef = { id: string, tenantId: string, amountCents: number, status: string, receiptNo?: string | null }

/** A part payment moves the date the school is locked: a month after it is paid, unless Ami decides. */
export const PART_PAYMENT_EXTENSION_DAYS = 30

/**
 * After a part payment: the lock date (grace_until) moves to a month after the payment, never
 * earlier than it already is. Ami may instead keep the date ('none') or set one herself (a date).
 * A bill paid in full has nothing to lock. Returns the new date, or null when it did not change.
 */
export async function extendLockAfterPayment(db: D1Database, billId: string, options: { extend?: unknown, paidOn?: string, fullyPaid: boolean }) {
  if (options.fullyPaid) return null
  const choice = String(options.extend ?? 'month').trim()
  if (choice === 'none') return null
  const row = await db.prepare(`SELECT grace_until, due_at, status FROM tenant_term_bills WHERE id = ?`).bind(billId).first() as Record<string, any> | null
  if (!row || row.status === 'paid' || row.status === 'draft') return null
  let until: string
  if (/^\d{4}-\d{2}-\d{2}/.test(choice)) {
    until = `${choice.slice(0, 10)}T23:59:59.000Z`
    if (until <= now()) throw new InvoicePaymentError('Choose a lock date after today.', 400)
  } else {
    const from = Math.max(Date.now(), Date.parse(`${dayOf(options.paidOn)}T12:00:00.000Z`) || 0)
    const monthLater = new Date(from + PART_PAYMENT_EXTENSION_DAYS * 86400000).toISOString()
    const current = String(row.grace_until || row.due_at || '')
    if (current && current >= monthLater) return null
    until = monthLater
  }
  await db.prepare(`UPDATE tenant_term_bills SET grace_until = ?, updated_at = ? WHERE id = ?`).bind(until, now(), billId).run()
  return until
}

/**
 * A payment that counts at once: Ami recording one, or an online payment Flutterwave verified.
 * An amount above the balance is refused for Ami (a mistake) but kept for an online payment.
 */
export async function recordInvoicePayment(db: D1Database, bill: BillRef, input: { amountCents: number, method: string, reference?: string, paidOn?: string, note?: string, payerName?: string, recordedBy: string, source: 'ami' | 'online', extend?: unknown }, receiptNo: () => string) {
  await ensureInvoicePaymentTables(db)
  if (bill.status === 'draft') throw new InvoicePaymentError('Send the invoice before recording payments against it.', 409)
  const method = (PAYMENT_METHODS as readonly string[]).includes(input.method) ? input.method : 'other'
  if (input.source === 'ami') {
    if (bill.status === 'paid') throw new InvoicePaymentError('This invoice is already paid in full.', 409)
    const paid = await db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS paid FROM platform_invoice_payments WHERE bill_id = ? AND status = 'confirmed'`).bind(bill.id).first() as Record<string, any>
    const balance = bill.amountCents - Number(paid?.paid || 0)
    if (balance <= 0) throw new InvoicePaymentError('This invoice is already paid in full.', 409)
    if (input.amountCents > balance) throw new InvoicePaymentError(`That is more than the balance of ₦${(balance / 100).toLocaleString('en-NG')}.`, 400)
  }
  const id = newId()
  const stamp = now()
  const inserted = await db.prepare(`INSERT OR IGNORE INTO platform_invoice_payments (id, bill_id, tenant_id, amount_cents, method, reference, paid_on, note, status, source, payer_name, recorded_by, decided_by, decided_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ?)`)
    .bind(id, bill.id, bill.tenantId, input.amountCents, method, String(input.reference || '').slice(0, 120), dayOf(input.paidOn), String(input.note || '').slice(0, 500),
      input.source, String(input.payerName || '').slice(0, 120), input.recordedBy, input.recordedBy, stamp, stamp).run()
  const recorded = Number(inserted?.meta?.changes || 0) > 0
  const totals = await refreshBillPaid(db, bill, receiptNo)
  const lockUntil = recorded ? await extendLockAfterPayment(db, bill.id, { extend: input.extend, paidOn: input.paidOn, fullyPaid: totals.fullyPaid }) : null
  return { id: recorded ? id : null, duplicate: !recorded, ...totals, lockUntil }
}

/**
 * A bill marked paid before payments were recorded one by one has no payment rows. Before it is
 * changed (reopened for new students), its earlier payment is written as one, on its own date,
 * so the balance and the accounts keep it.
 */
export async function keepLegacyPayment(db: D1Database, bill: { id: string, tenantId: string, amountCents: number, status: string, paidAt?: string | null, paidReference?: string | null, paidBy?: string | null }) {
  await ensureInvoicePaymentTables(db)
  if (bill.status !== 'paid') return false
  const rows = await db.prepare(`SELECT COUNT(*) AS n FROM platform_invoice_payments WHERE bill_id = ?`).bind(bill.id).first() as Record<string, any>
  if (Number(rows?.n || 0) > 0) return false
  const stamp = now()
  await db.prepare(`INSERT INTO platform_invoice_payments (id, bill_id, tenant_id, amount_cents, method, reference, paid_on, note, status, source, payer_name, recorded_by, decided_by, decided_at, created_at, receipt_sent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'Paid before payments were recorded one by one', 'confirmed', 'ami', '', ?, ?, ?, ?, ?)`)
    .bind(newId(), bill.id, bill.tenantId, bill.amountCents, /flutterwave/i.test(String(bill.paidReference || '')) ? 'flutterwave' : 'other', String(bill.paidReference || '').slice(0, 120),
      String(bill.paidAt || stamp).slice(0, 10), String(bill.paidBy || 'Ndovera'), String(bill.paidBy || 'Ndovera'), stamp, stamp, stamp).run()
  await db.prepare(`UPDATE tenant_term_bills SET paid_cents = ? WHERE id = ?`).bind(bill.amountCents, bill.id).run()
  return true
}

/** The school says it paid (by transfer, usually). Nothing counts until Ami confirms it. */
export async function claimInvoicePayment(db: D1Database, bill: BillRef, input: { amount: unknown, method?: string, reference?: string, paidOn?: string, payerName?: string, note?: string }) {
  await ensureInvoicePaymentTables(db)
  if (bill.status === 'draft') throw new InvoicePaymentError('Invoice not found.', 404)
  if (bill.status === 'paid') throw new InvoicePaymentError('This invoice is already paid in full. Thank you.', 409)
  const amountCents = koboOf(input.amount)
  if (amountCents > bill.amountCents) throw new InvoicePaymentError('That is more than the invoice total.', 400)
  const payerName = String(input.payerName || '').trim().slice(0, 120)
  if (!payerName) throw new InvoicePaymentError('Enter the name the payment was made in, so we can find it.', 400)
  const pending = await db.prepare(`SELECT COUNT(*) AS n FROM platform_invoice_payments WHERE bill_id = ? AND status = 'claimed'`).bind(bill.id).first() as Record<string, any>
  if (Number(pending?.n || 0) >= MAX_PENDING_CLAIMS) throw new InvoicePaymentError('We already have several payments from you waiting to be confirmed. We will confirm them shortly.', 429)
  const method = ['bank_transfer', 'cash', 'pos', 'cheque', 'other'].includes(String(input.method)) ? String(input.method) : 'bank_transfer'
  const id = newId()
  const stamp = now()
  await db.prepare(`INSERT INTO platform_invoice_payments (id, bill_id, tenant_id, amount_cents, method, reference, paid_on, note, status, source, payer_name, recorded_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'claimed', 'school', ?, ?, ?)`)
    .bind(id, bill.id, bill.tenantId, amountCents, method, String(input.reference || '').slice(0, 120), dayOf(input.paidOn), String(input.note || '').slice(0, 500), payerName, `School (${payerName})`, stamp).run()
  return mapPayment((await db.prepare(`SELECT * FROM platform_invoice_payments WHERE id = ?`).bind(id).first()) as Record<string, any>)
}

/** Ami confirms a school's claim (optionally with the amount actually received) or rejects it with a reason. */
export async function decideInvoiceClaim(db: D1Database, paymentId: string, decision: { confirm: boolean, amount?: unknown, reason?: string, by: string, extend?: unknown }, loadBill: (billId: string) => Promise<BillRef | null>, receiptNo: () => string) {
  await ensureInvoicePaymentTables(db)
  const row = await db.prepare(`SELECT * FROM platform_invoice_payments WHERE id = ?`).bind(paymentId).first() as Record<string, any> | null
  if (!row) throw new InvoicePaymentError('Payment not found.', 404)
  if (row.status !== 'claimed') throw new InvoicePaymentError('This payment has already been decided.', 409)
  const bill = await loadBill(String(row.bill_id))
  if (!bill) throw new InvoicePaymentError('Invoice not found.', 404)
  const stamp = now()
  if (!decision.confirm) {
    const reason = String(decision.reason || '').trim().slice(0, 300)
    if (!reason) throw new InvoicePaymentError('Say why the payment is not confirmed (the school sees it).', 400)
    await db.prepare(`UPDATE platform_invoice_payments SET status = 'rejected', decided_by = ?, decided_at = ?, reject_reason = ? WHERE id = ? AND status = 'claimed'`).bind(decision.by, stamp, reason, paymentId).run()
    return { payment: mapPayment({ ...row, status: 'rejected', decided_by: decision.by, decided_at: stamp, reject_reason: reason }), ...(await refreshBillPaid(db, bill, receiptNo)) }
  }
  const amountCents = decision.amount !== undefined && decision.amount !== '' && decision.amount !== null ? koboOf(decision.amount) : Number(row.amount_cents)
  await db.prepare(`UPDATE platform_invoice_payments SET status = 'confirmed', amount_cents = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'claimed'`).bind(amountCents, decision.by, stamp, paymentId).run()
  const totals = await refreshBillPaid(db, bill, receiptNo)
  const lockUntil = await extendLockAfterPayment(db, bill.id, { extend: decision.extend, paidOn: String(row.paid_on || ''), fullyPaid: totals.fullyPaid })
  return { payment: mapPayment({ ...row, status: 'confirmed', amount_cents: amountCents, decided_by: decision.by, decided_at: stamp }), ...totals, lockUntil }
}

/** Ami withdraws a payment recorded by mistake (it stays on record, marked rejected). */
export async function withdrawInvoicePayment(db: D1Database, paymentId: string, reason: string, by: string, loadBill: (billId: string) => Promise<BillRef | null>, receiptNo: () => string) {
  await ensureInvoicePaymentTables(db)
  const row = await db.prepare(`SELECT * FROM platform_invoice_payments WHERE id = ?`).bind(paymentId).first() as Record<string, any> | null
  if (!row || row.status !== 'confirmed') throw new InvoicePaymentError('Only a confirmed payment can be withdrawn.', 409)
  if (!String(reason || '').trim()) throw new InvoicePaymentError('Say why the payment is withdrawn.', 400)
  await db.prepare(`UPDATE platform_invoice_payments SET status = 'rejected', decided_by = ?, decided_at = ?, reject_reason = ? WHERE id = ?`).bind(by, now(), String(reason).slice(0, 300), paymentId).run()
  const bill = await loadBill(String(row.bill_id))
  return bill ? refreshBillPaid(db, bill, receiptNo) : null
}

// ─── Ndovera's bank account (shown on invoices) ──────────────────────────────

export type BankAccount = { bankName: string, accountName: string, accountNumber: string, note: string }
export function normalizeBankAccount(input: Record<string, any>): BankAccount {
  const accountNumber = String(input?.accountNumber || '').replace(/\s+/g, '')
  if (accountNumber && !/^\d{6,20}$/.test(accountNumber)) throw new InvoicePaymentError('The account number should be digits only.', 400)
  return {
    bankName: String(input?.bankName || '').trim().slice(0, 80),
    accountName: String(input?.accountName || '').trim().slice(0, 120),
    accountNumber,
    note: String(input?.note || '').trim().slice(0, 300),
  }
}
