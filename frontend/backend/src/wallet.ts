// Student wallets: pocket money a child spends inside the school (the canteen, the store, anything
// the school charges at a counter). The money is the school's to hold: it lands in the school's own
// bank account (online through the school's Flutterwave subaccount, by transfer the school confirms,
// or as cash at the bursary). Ndovera keeps only the ledger. A parent sees every naira in and out,
// sets a daily spending limit and can freeze the wallet; the school refunds a spend it reverses.
//
// Cost: a balance is one row (primary key); spending writes two rows; a child's history reads at
// most 50 entries by an index; the school's list reads at most 300 wallets and 100 pending claims.

export const WALLET_MANAGERS = ['owner', 'hos', 'accountant']
export const WALLET_COUNTER = ['owner', 'hos', 'accountant', 'tuckshopmanager', 'cafeteria']
const MAX_KOBO = 50_000_000 // ₦500,000 in one entry
const MAX_BALANCE_KOBO = 100_000_000 // ₦1m held for a child

export class WalletError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const nowIso = () => new Date().toISOString()
const text = (value: unknown, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
/** The school's day (Lagos, UTC+1) starts at 23:00 UTC the evening before. */
export const lagosDayStart = (at = new Date()) => new Date(Date.parse(`${new Date(at.getTime() + 3600_000).toISOString().slice(0, 10)}T00:00:00Z`) - 3600_000).toISOString()
const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`

export function koboOf(value: unknown) {
  const number = Number(String(value ?? '').replace(/[₦,\s]/g, ''))
  if (String(value ?? '').trim() === '' || !Number.isFinite(number) || number <= 0) return null
  const kobo = Math.round(number * 100)
  return kobo > MAX_KOBO ? null : kobo
}

const ready = new WeakSet<object>()
export async function ensureWallets(db: D1Database) {
  if (ready.has(db as object)) return
  for (const statement of [
    `CREATE TABLE IF NOT EXISTS wallet_accounts (
      tenant_id TEXT NOT NULL, student_id TEXT NOT NULL, student_name TEXT, balance_kobo INTEGER NOT NULL DEFAULT 0, daily_limit_kobo INTEGER NOT NULL DEFAULT 0,
      frozen INTEGER NOT NULL DEFAULT 0, limit_by TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (tenant_id, student_id))`,
    `CREATE TABLE IF NOT EXISTS wallet_entries (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, student_id TEXT NOT NULL, kind TEXT NOT NULL, amount_kobo INTEGER NOT NULL, balance_after INTEGER,
      method TEXT, reference TEXT, payer_name TEXT, paid_on TEXT, note TEXT, status TEXT NOT NULL DEFAULT 'done', ref_id TEXT, by_name TEXT,
      decided_by TEXT, decided_at TEXT, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_wallet_accounts_balance ON wallet_accounts(tenant_id, balance_kobo)`,
    `CREATE INDEX IF NOT EXISTS idx_wallet_entries_student ON wallet_entries(tenant_id, student_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_wallet_entries_status ON wallet_entries(tenant_id, status, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_wallet_entries_ref ON wallet_entries(ref_id)`,
  ]) await db.prepare(statement).run()
  ready.add(db as object)
}

export type Wallet = { studentId: string, studentName: string, balanceKobo: number, dailyLimitKobo: number, frozen: boolean, spentTodayKobo: number, leftTodayKobo: number | null, updatedAt: string }
export type Entry = ReturnType<typeof mapEntry>

function mapEntry(row: Record<string, any>) {
  return {
    id: String(row.id), studentId: String(row.student_id), kind: String(row.kind), amountKobo: Number(row.amount_kobo || 0), balanceAfterKobo: row.balance_after == null ? null : Number(row.balance_after),
    method: String(row.method || ''), reference: String(row.reference || ''), payerName: String(row.payer_name || ''), paidOn: String(row.paid_on || ''),
    note: String(row.note || ''), status: String(row.status || 'done'), refId: String(row.ref_id || ''), by: String(row.by_name || ''),
    decidedBy: String(row.decided_by || ''), decidedAt: row.decided_at ? String(row.decided_at) : null, createdAt: String(row.created_at),
  }
}

async function spentToday(db: D1Database, tenantId: string, studentId: string, at = new Date()) {
  const row = await db.prepare(`SELECT COALESCE(SUM(-amount_kobo), 0) AS spent FROM wallet_entries INDEXED BY idx_wallet_entries_student WHERE tenant_id = ? AND student_id = ? AND created_at >= ? AND kind = 'spend' AND status = 'done'`)
    .bind(tenantId, studentId, lagosDayStart(at)).first() as Record<string, any> | null
  return Number(row?.spent || 0)
}

export async function walletOf(db: D1Database, tenantId: string, studentId: string, at = new Date()): Promise<Wallet> {
  await ensureWallets(db)
  const row = await db.prepare(`SELECT * FROM wallet_accounts WHERE tenant_id = ? AND student_id = ?`).bind(tenantId, studentId).first() as Record<string, any> | null
  const spent = row ? await spentToday(db, tenantId, studentId, at) : 0
  const limit = Number(row?.daily_limit_kobo || 0)
  return {
    studentId, studentName: String(row?.student_name || ''), balanceKobo: Number(row?.balance_kobo || 0), dailyLimitKobo: limit, frozen: Number(row?.frozen) === 1,
    spentTodayKobo: spent, leftTodayKobo: limit ? Math.max(0, limit - spent) : null, updatedAt: String(row?.updated_at || ''),
  }
}

function openAccount(db: D1Database, tenantId: string, studentId: string, studentName: string) {
  return db.prepare(`INSERT INTO wallet_accounts (tenant_id, student_id, student_name, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(tenant_id, student_id) DO UPDATE SET student_name = COALESCE(NULLIF(excluded.student_name, ''), student_name)`)
    .bind(tenantId, studentId, text(studentName, 160), nowIso())
}

/**
 * Money in. `id` makes it happen once (an online payment's reference, a confirmed claim): a second
 * call with the same id changes nothing. One transaction: the balance and the entry move together.
 */
export async function credit(db: D1Database, tenantId: string, student: { id: string, name: string }, input: { id?: string, kind?: 'topup' | 'refund' | 'adjust', amountKobo: number, method: string, reference?: string, payerName?: string, paidOn?: string, note?: string, refId?: string, by: string }) {
  await ensureWallets(db)
  if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0 || input.amountKobo > MAX_KOBO) throw new WalletError('Enter an amount up to ₦500,000.')
  const current = await walletOf(db, tenantId, student.id)
  if (current.balanceKobo + input.amountKobo > MAX_BALANCE_KOBO) throw new WalletError(`A wallet holds at most ${naira(MAX_BALANCE_KOBO)}.`)
  const id = input.id || newId('wle')
  const at = nowIso()
  await db.batch([
    openAccount(db, tenantId, student.id, student.name),
    db.prepare(`UPDATE wallet_accounts SET balance_kobo = balance_kobo + ?, updated_at = ? WHERE tenant_id = ? AND student_id = ? AND NOT EXISTS (SELECT 1 FROM wallet_entries WHERE id = ?)`)
      .bind(input.amountKobo, at, tenantId, student.id, id),
    db.prepare(`INSERT OR IGNORE INTO wallet_entries (id, tenant_id, student_id, kind, amount_kobo, balance_after, method, reference, payer_name, paid_on, note, status, ref_id, by_name, created_at)
      VALUES (?, ?, ?, ?, ?, (SELECT balance_kobo FROM wallet_accounts WHERE tenant_id = ? AND student_id = ?), ?, ?, ?, ?, ?, 'done', ?, ?, ?)`)
      .bind(id, tenantId, student.id, input.kind || 'topup', input.amountKobo, tenantId, student.id, text(input.method, 30), text(input.reference, 80) || null,
        text(input.payerName, 120) || null, text(input.paidOn, 10) || null, text(input.note, 300) || null, text(input.refId, 80) || null, text(input.by, 120), at),
  ])
  return walletOf(db, tenantId, student.id)
}

/** Money out at a counter: never below zero, never past the day's limit, never while frozen. */
export async function spend(db: D1Database, tenantId: string, student: { id: string, name: string }, input: { amountKobo: number, note: string, refId?: string, by: string }, at = new Date()) {
  await ensureWallets(db)
  if (!Number.isInteger(input.amountKobo) || input.amountKobo <= 0 || input.amountKobo > MAX_KOBO) throw new WalletError('Enter the amount to charge.')
  const wallet = await walletOf(db, tenantId, student.id, at)
  const who = student.name || wallet.studentName || 'This child'
  if (wallet.frozen) throw new WalletError(`${who}’s wallet is frozen. Their parent or the bursar can turn it back on.`, 409)
  if (wallet.balanceKobo < input.amountKobo) throw new WalletError(`${who} has ${naira(wallet.balanceKobo)} in their wallet.`, 409)
  if (wallet.leftTodayKobo !== null && wallet.leftTodayKobo < input.amountKobo) throw new WalletError(`${who} can spend ${naira(wallet.leftTodayKobo)} more today (their daily limit is ${naira(wallet.dailyLimitKobo)}).`, 409)
  const stamp = at.toISOString()
  const taken = await db.prepare(`UPDATE wallet_accounts SET balance_kobo = balance_kobo - ?, updated_at = ? WHERE tenant_id = ? AND student_id = ? AND balance_kobo >= ? AND frozen = 0`)
    .bind(input.amountKobo, stamp, tenantId, student.id, input.amountKobo).run()
  if (!Number(taken.meta?.changes || 0)) throw new WalletError(`${who}’s balance has just changed. Check it and try again.`, 409)
  const id = newId('wle')
  await db.prepare(`INSERT INTO wallet_entries (id, tenant_id, student_id, kind, amount_kobo, balance_after, method, note, status, ref_id, by_name, created_at)
    VALUES (?, ?, ?, 'spend', ?, (SELECT balance_kobo FROM wallet_accounts WHERE tenant_id = ? AND student_id = ?), 'wallet', ?, 'done', ?, ?, ?)`)
    .bind(id, tenantId, student.id, -input.amountKobo, tenantId, student.id, text(input.note, 300) || 'Purchase', text(input.refId, 80) || null, text(input.by, 120), stamp).run()
  return { entryId: id, wallet: await walletOf(db, tenantId, student.id, at) }
}

/** Give back a spend (a canteen sale undone, a charge made in error). Once only. */
export async function refundSpend(db: D1Database, tenantId: string, entryId: string, reason: unknown, by: string) {
  await ensureWallets(db)
  const row = await db.prepare(`SELECT * FROM wallet_entries WHERE id = ? AND tenant_id = ?`).bind(text(entryId, 60), tenantId).first() as Record<string, any> | null
  if (!row || row.kind !== 'spend') throw new WalletError('Charge not found.', 404)
  if (row.status === 'refunded') throw new WalletError('Already refunded.', 409)
  const marked = await db.prepare(`UPDATE wallet_entries SET status = 'refunded', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'done'`).bind(text(by, 120), nowIso(), row.id).run()
  if (!Number(marked.meta?.changes || 0)) throw new WalletError('Already refunded.', 409)
  return credit(db, tenantId, { id: String(row.student_id), name: '' }, { id: `${row.id}_r`, kind: 'refund', amountKobo: -Number(row.amount_kobo), method: 'refund', note: text(reason, 300) || 'Refund', refId: String(row.id), by })
}

/** The spend recorded for a canteen sale (to refund it when the sale is undone). */
export async function spendForRef(db: D1Database, tenantId: string, refId: string) {
  await ensureWallets(db)
  const row = await db.prepare(`SELECT id FROM wallet_entries WHERE ref_id = ? AND tenant_id = ? AND kind = 'spend' AND status = 'done'`).bind(refId, tenantId).first() as Record<string, any> | null
  return row ? String(row.id) : ''
}

/** A parent says they paid into the school's bank account: waits for the bursar. */
export async function claimTopUp(db: D1Database, tenantId: string, student: { id: string, name: string }, input: Record<string, any>, by: string) {
  await ensureWallets(db)
  const amountKobo = koboOf(input.amount)
  const payerName = text(input.payerName, 120)
  if (!amountKobo) throw new WalletError('Enter the amount you paid.')
  if (payerName.length < 3) throw new WalletError('Type the name the payment was made in.')
  const waiting = await db.prepare(`SELECT COUNT(*) AS n FROM wallet_entries WHERE tenant_id = ? AND student_id = ? AND status = 'pending'`).bind(tenantId, student.id).first() as Record<string, any> | null
  if (Number(waiting?.n || 0) >= 5) throw new WalletError('Five payments are already waiting for the school to check. Please wait for them.', 429)
  const id = newId('wlc')
  await db.batch([
    openAccount(db, tenantId, student.id, student.name),
    db.prepare(`INSERT INTO wallet_entries (id, tenant_id, student_id, kind, amount_kobo, method, reference, payer_name, paid_on, note, status, by_name, created_at) VALUES (?, ?, ?, 'topup', ?, 'bank', ?, ?, ?, ?, 'pending', ?, ?)`)
      .bind(id, tenantId, student.id, amountKobo, text(input.reference, 80) || null, payerName, /^\d{4}-\d{2}-\d{2}$/.test(String(input.paidOn || '')) ? String(input.paidOn) : nowIso().slice(0, 10), text(input.note, 300) || null, text(by, 120), nowIso()),
  ])
  return mapEntry((await db.prepare(`SELECT * FROM wallet_entries WHERE id = ?`).bind(id).first()) as Record<string, any>)
}

/** The bursar confirms a transfer (the money is in) or says it was not found. */
export async function decideClaim(db: D1Database, tenantId: string, claimId: string, confirm: boolean, note: unknown, by: string) {
  await ensureWallets(db)
  const row = await db.prepare(`SELECT * FROM wallet_entries WHERE id = ? AND tenant_id = ?`).bind(text(claimId, 60), tenantId).first() as Record<string, any> | null
  if (!row || row.kind !== 'topup') throw new WalletError('Payment not found.', 404)
  if (row.status !== 'pending') throw new WalletError('This payment has already been checked.', 409)
  if (!confirm) {
    await db.prepare(`UPDATE wallet_entries SET status = 'rejected', note = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'`).bind(text(note, 300) || 'The school could not find this payment.', text(by, 120), nowIso(), row.id).run()
    return { claim: mapEntry({ ...row, status: 'rejected' }), wallet: await walletOf(db, tenantId, String(row.student_id)) }
  }
  const at = nowIso()
  // One transaction: the balance moves only while the claim is still pending, then the claim is done.
  await db.batch([
    openAccount(db, tenantId, String(row.student_id), ''),
    db.prepare(`UPDATE wallet_accounts SET balance_kobo = balance_kobo + ?, updated_at = ? WHERE tenant_id = ? AND student_id = ? AND EXISTS (SELECT 1 FROM wallet_entries WHERE id = ? AND status = 'pending')`)
      .bind(Number(row.amount_kobo), at, tenantId, row.student_id, row.id),
    db.prepare(`UPDATE wallet_entries SET status = 'done', balance_after = (SELECT balance_kobo FROM wallet_accounts WHERE tenant_id = ? AND student_id = ?), decided_by = ?, decided_at = ?, created_at = ? WHERE id = ? AND status = 'pending'`)
      .bind(tenantId, row.student_id, text(by, 120), at, at, row.id),
  ])
  const after = await db.prepare(`SELECT decided_at FROM wallet_entries WHERE id = ?`).bind(row.id).first() as Record<string, any> | null
  if (String(after?.decided_at || '') !== at) throw new WalletError('This payment has already been checked.', 409)
  return { claim: mapEntry({ ...row, status: 'done', decided_by: by, decided_at: at }), wallet: await walletOf(db, tenantId, String(row.student_id)) }
}

/** A daily limit (0 = none) and on/off, by the parent or the school. */
export async function setControls(db: D1Database, tenantId: string, student: { id: string, name: string }, input: Record<string, any>, by: string) {
  await ensureWallets(db)
  const current = await walletOf(db, tenantId, student.id)
  let limit = current.dailyLimitKobo
  if (input.dailyLimit !== undefined) {
    if (String(input.dailyLimit).trim() === '' || Number(input.dailyLimit) === 0) limit = 0
    else {
      const kobo = koboOf(input.dailyLimit)
      if (!kobo) throw new WalletError('Enter the daily limit in naira (0 for none).')
      limit = kobo
    }
  }
  const frozen = input.frozen === undefined ? current.frozen : Boolean(input.frozen)
  await db.batch([
    openAccount(db, tenantId, student.id, student.name),
    db.prepare(`UPDATE wallet_accounts SET daily_limit_kobo = ?, frozen = ?, limit_by = ?, updated_at = ? WHERE tenant_id = ? AND student_id = ?`).bind(limit, frozen ? 1 : 0, text(by, 120), nowIso(), tenantId, student.id),
  ])
  return walletOf(db, tenantId, student.id)
}

export async function history(db: D1Database, tenantId: string, studentId: string) {
  await ensureWallets(db)
  const rows = ((await db.prepare(`SELECT * FROM wallet_entries INDEXED BY idx_wallet_entries_student WHERE tenant_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 50`).bind(tenantId, studentId).all()).results || []) as Record<string, any>[]
  return rows.map(mapEntry)
}

/** The school's wallets (at most 300, largest balance first) and what they hold together. */
export async function schoolWallets(db: D1Database, tenantId: string) {
  await ensureWallets(db)
  const rows = ((await db.prepare(`SELECT * FROM wallet_accounts INDEXED BY idx_wallet_accounts_balance WHERE tenant_id = ? ORDER BY balance_kobo DESC LIMIT 300`).bind(tenantId).all()).results || []) as Record<string, any>[]
  const wallets = rows.map(row => ({ studentId: String(row.student_id), studentName: String(row.student_name || ''), balanceKobo: Number(row.balance_kobo || 0), dailyLimitKobo: Number(row.daily_limit_kobo || 0), frozen: Number(row.frozen) === 1, updatedAt: String(row.updated_at || '') }))
  return { wallets, heldKobo: wallets.reduce((sum, wallet) => sum + wallet.balanceKobo, 0) }
}

export async function pendingClaims(db: D1Database, tenantId: string) {
  await ensureWallets(db)
  const rows = ((await db.prepare(`SELECT * FROM wallet_entries INDEXED BY idx_wallet_entries_status WHERE tenant_id = ? AND status = 'pending' ORDER BY created_at LIMIT 100`).bind(tenantId).all()).results || []) as Record<string, any>[]
  return rows.map(mapEntry)
}
