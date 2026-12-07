// Redo a term's fees: when the wrong fees went out (to the whole school or some classes), each
// student's class-fee charges for the term are rebuilt from the fees as they stand now, so the
// parent's invoice shows one clean set of lines — no "Fee change for…" corrections on it.
//
// Nothing is erased. The old charges stay in the ledger, marked cancelled "Replaced when the
// fees were redone", with their adjustments; every payment made against them moves onto the
// new charges (a minus line on the old charge, a plus line on the new one, same payment), and
// each student's before and after is written to the finance audit. A redo keeps:
//   • discounts, scholarships, credits and waivers given by hand (a percentage one is worked
//     out again on the new term fee);
//   • the fee-group rate (staff child…), worked out again on the new class fee.
// It drops the corrections that only existed because of the wrong fees: "Fee change for…" and
// "Class change to…" adjustments. Charges outside the class fees (club, excursion, a lost book)
// are not touched.
//
// It runs a few students per request (the page presses on until it is done), so a large school
// never hits the free plan's 50-queries-a-request limit.

import { Actor, FinanceError, auditStatement, billKeyFor, billLinesFor, deriveObligation, mapObligation, money } from './finance'
import {
  Enrollment, TermRef, ensureFeeEngineTables, getDebtSettings, loadGroupRates, loadOptionalTakers, loadStudentAmounts, studentBilling,
} from './feeEngine'

const STEP_STUDENTS = 4
// Writes a step may make for its students (each statement counts toward the 50 a request; the
// reads around them take about 25). A student's changes are a handful of multi-row statements.
const STEP_WRITE_BUDGET = 12
// D1 takes at most 100 bound values in one statement.
const MAX_BOUND = 100

/** One INSERT per run of rows that fits D1's limit of bound values. */
function insertRows(db: D1Database, table: string, columns: string[], rows: unknown[][]) {
  const per = Math.max(1, Math.floor(MAX_BOUND / columns.length))
  const out: D1PreparedStatement[] = []
  for (let index = 0; index < rows.length; index += per) {
    const chunk = rows.slice(index, index + per)
    out.push(db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${chunk.map(() => `(${columns.map(() => '?').join(', ')})`).join(', ')}`).bind(...chunk.flat()))
  }
  return out
}
const REDUCING = new Set(['discount', 'scholarship', 'waiver', 'credit'])
// Corrections that belonged to the wrong fees, not to the student.
const DROPPED = [/^Fee change for /, /^Class change to /]
const PERCENT_NOTE = /\s*\((\d+(?:\.\d+)?)% of the ₦[\d,.]+ term fee\)$/

let _ready = false
export function resetFeeRedoCache() { _ready = false }

export async function ensureFeeRedoTables(db: D1Database) {
  if (_ready) return
  await ensureFeeEngineTables(db)
  for (const statement of [
    `CREATE TABLE IF NOT EXISTS fee_redos (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, term_id TEXT NOT NULL, class_ids TEXT NOT NULL DEFAULT '[]', reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running', students_total INTEGER NOT NULL DEFAULT 0, students_done INTEGER NOT NULL DEFAULT 0,
      created_by TEXT, created_by_name TEXT, created_at TEXT NOT NULL, finished_at TEXT)`,
    `CREATE INDEX IF NOT EXISTS idx_fee_redos_term ON fee_redos(tenant_id, term_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS fee_redo_students (redo_id TEXT NOT NULL, tenant_id TEXT NOT NULL, student_id TEXT NOT NULL, student_name TEXT, class_id TEXT, class_name TEXT,
      done INTEGER NOT NULL DEFAULT 0, old_total REAL, new_total REAL, note TEXT, done_at TEXT, PRIMARY KEY (redo_id, student_id))`,
    `CREATE INDEX IF NOT EXISTS idx_fee_redo_students_todo ON fee_redo_students(redo_id, done)`,
  ]) await db.prepare(statement).run()
  _ready = true
}

function mapRedo(row: Record<string, any>) {
  let classIds: string[] = []
  try { classIds = JSON.parse(String(row.class_ids || '[]')) || [] } catch { classIds = [] }
  return {
    id: String(row.id), termId: String(row.term_id), classIds, reason: String(row.reason || ''), status: String(row.status),
    total: Number(row.students_total || 0), done: Number(row.students_done || 0),
    createdBy: String(row.created_by_name || ''), createdAt: String(row.created_at || ''), finishedAt: row.finished_at ? String(row.finished_at) : null,
  }
}

/** The term's redos, newest first (a few: bounded). */
export async function listFeeRedos(db: D1Database, tenantId: string, termId: string) {
  await ensureFeeRedoTables(db)
  const rows = await db.prepare(`SELECT * FROM fee_redos WHERE tenant_id = ? AND term_id = ? ORDER BY created_at DESC LIMIT 10`).bind(tenantId, termId).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapRedo)
}

/**
 * Start a redo for the chosen classes (none chosen: the whole school). Only students on the
 * register who already have this term's class fees are redone; anyone else is billed the usual
 * way. A redo still running for the term is carried on instead of starting another.
 */
export async function startFeeRedo(db: D1Database, options: { tenantId: string, actor: Actor, term: TermRef, classIds: string[], reason: unknown, enrollments: Enrollment[] }) {
  await ensureFeeRedoTables(db)
  const reason = String(options.reason || '').replace(/\s+/g, ' ').trim().slice(0, 300)
  if (reason.length < 3) throw new FinanceError('Say why the fees are being redone (for example "Wrong fee sent to JSS 1").')
  const running = await db.prepare(`SELECT * FROM fee_redos WHERE tenant_id = ? AND term_id = ? AND status = 'running' ORDER BY created_at DESC LIMIT 1`).bind(options.tenantId, options.term.id).first() as Record<string, any> | null
  if (running) return { redo: mapRedo(running), resumed: true }

  const classIds = [...new Set(options.classIds.map(String).filter(Boolean))].slice(0, 200)
  const chosen = new Set(classIds)
  const billed = await db.prepare(`SELECT DISTINCT student_id FROM fee_obligations WHERE tenant_id = ? AND term_id = ? AND structure_id IS NOT NULL AND status != 'cancelled'`).bind(options.tenantId, options.term.id).all()
  const hasFees = new Set(((billed.results || []) as Record<string, any>[]).map(row => String(row.student_id)))
  const students = options.enrollments.filter(student => hasFees.has(student.studentId) && (!chosen.size || chosen.has(student.classId)))
  if (!students.length) throw new FinanceError(chosen.size ? 'Nobody in those classes has fees for this term yet. Publish the fees first.' : 'Nobody has fees for this term yet. Publish the fees first.')

  const id = `feeredo-${crypto.randomUUID()}`
  const now = new Date().toISOString()
  const statements: D1PreparedStatement[] = [
    db.prepare(`INSERT INTO fee_redos (id, tenant_id, term_id, class_ids, reason, status, students_total, students_done, created_by, created_by_name, created_at) VALUES (?, ?, ?, ?, ?, 'running', ?, 0, ?, ?, ?)`)
      .bind(id, options.tenantId, options.term.id, JSON.stringify(classIds), reason, students.length, options.actor.id || null, options.actor.name || null, now),
    auditStatement(db, options.tenantId, { actor: options.actor, action: 'fees_redo_started', sessionId: options.term.sessionId, termId: options.term.id, newValue: { redoId: id, classIds, students: students.length }, reason }),
  ]
  for (const student of students) {
    statements.push(db.prepare(`INSERT INTO fee_redo_students (redo_id, tenant_id, student_id, student_name, class_id, class_name) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(id, options.tenantId, student.studentId, student.studentName || null, student.classId || null, student.className || null))
  }
  for (let index = 0; index < statements.length; index += 90) await db.batch(statements.slice(index, index + 90))
  const row = await db.prepare(`SELECT * FROM fee_redos WHERE id = ?`).bind(id).first() as Record<string, any>
  return { redo: mapRedo(row), resumed: false }
}

/** The term's class fees, every class, in two reads (not one read per class). */
async function loadTermStructures(db: D1Database, tenantId: string, termId: string) {
  const [structures, items] = await Promise.all([
    db.prepare(`SELECT * FROM fee_structures WHERE tenant_id = ? AND term_id = ?`).bind(tenantId, termId).all(),
    db.prepare(`SELECT i.* FROM fee_structure_items i JOIN fee_structures s ON s.id = i.structure_id WHERE s.tenant_id = ? AND s.term_id = ? ORDER BY i.sort_order, i.name`).bind(tenantId, termId).all(),
  ])
  const itemsBy = new Map<string, Array<{ id: string, name: string, amount: number, required: boolean, frequency: string }>>()
  for (const item of (items.results || []) as Record<string, any>[]) {
    const list = itemsBy.get(String(item.structure_id)) || []
    list.push({ id: String(item.id), name: String(item.name), amount: money(item.amount), required: Boolean(Number(item.required)), frequency: String(item.frequency || 'term') })
    itemsBy.set(String(item.structure_id), list)
  }
  const byClass = new Map<string, { id: string, classId: string, className: string, sessionId: string, sessionName: string, termId: string, termName: string, status: string, items: Array<{ id: string, name: string, amount: number, required: boolean, frequency: string }> }>()
  for (const row of (structures.results || []) as Record<string, any>[]) {
    byClass.set(String(row.class_id), {
      id: String(row.id), classId: String(row.class_id), className: String(row.class_name || ''), sessionId: String(row.session_id), sessionName: String(row.session_name || ''),
      termId: String(row.term_id), termName: String(row.term_name || ''), status: String(row.status), items: itemsBy.get(String(row.id)) || [],
    })
  }
  return byClass
}

type NewCharge = { id: string, itemId: string | null, name: string, frequency: string, billKey: string, amount: number, adjustments: number, paid: number, waived: boolean, required: boolean }

/** Spread a reduction over the new charges, largest still owed first; a credit may go past what is owed. */
function spread(charges: NewCharge[], amount: number, kind: string) {
  const pieces: Array<{ charge: NewCharge, amount: number }> = []
  let left = money(amount)
  for (const charge of [...charges].sort((a, b) => (b.amount + b.adjustments) - (a.amount + a.adjustments))) {
    if (left <= 0) break
    const room = money(Math.max(charge.amount + charge.adjustments, 0))
    const share = money(Math.min(room, left))
    if (share <= 0) continue
    charge.adjustments = money(charge.adjustments - share)
    pieces.push({ charge, amount: share })
    left = money(left - share)
  }
  if (left > 0 && kind === 'credit' && charges.length) {
    charges[0].adjustments = money(charges[0].adjustments - left)
    pieces.push({ charge: charges[0], amount: left })
  }
  return pieces
}

/**
 * Redo the next few students of a running redo. Returns how far it has got; the page calls it
 * again until `remaining` is 0.
 */
export async function stepFeeRedo(db: D1Database, options: { tenantId: string, actor: Actor, term: TermRef, redoId: string }) {
  await ensureFeeRedoTables(db)
  const redoRow = await db.prepare(`SELECT * FROM fee_redos WHERE id = ? AND tenant_id = ? AND term_id = ?`).bind(options.redoId, options.tenantId, options.term.id).first() as Record<string, any> | null
  if (!redoRow) throw new FinanceError('That fee redo was not found.', 404)
  const redo = mapRedo(redoRow)
  if (redo.status !== 'running') return { redo, results: [], remaining: 0 }

  const todo = ((await db.prepare(`SELECT * FROM fee_redo_students WHERE redo_id = ? AND done = 0 LIMIT ?`).bind(redo.id, STEP_STUDENTS).all()).results || []) as Record<string, any>[]
  const results: Array<{ studentId: string, studentName: string, oldTotal: number, newTotal: number, note: string }> = []
  if (todo.length) {
    const ids = todo.map(row => String(row.student_id))
    const marks = ids.map(() => '?').join(',')
    const [structures, studentAmounts, takers, debt, groupRates, obligationRows, optinRows] = await Promise.all([
      loadTermStructures(db, options.tenantId, options.term.id),
      loadStudentAmounts(db, options.tenantId, options.term.id),
      loadOptionalTakers(db, options.tenantId, options.term.id),
      getDebtSettings(db, options.tenantId, options.term.id),
      loadGroupRates(db, options.tenantId, options.term),
      db.prepare(`SELECT * FROM fee_obligations WHERE tenant_id = ? AND student_id IN (${marks})`).bind(options.tenantId, ...ids).all(),
      db.prepare(`SELECT o.item_id, o.student_id FROM fee_item_optins o JOIN fee_structure_items i ON i.id = o.item_id JOIN fee_structures s ON s.id = i.structure_id
        WHERE o.tenant_id = ? AND s.term_id = ? AND o.student_id IN (${marks})`).bind(options.tenantId, options.term.id, ...ids).all(),
    ])
    const obligations = ((obligationRows.results || []) as Record<string, any>[])
    const oldIds = obligations.filter(row => String(row.term_id) === options.term.id && row.structure_id && row.status !== 'cancelled').map(row => String(row.id))
    const oldMarks = oldIds.map(() => '?').join(',')
    const [allocationRows, adjustmentRows] = oldIds.length ? await Promise.all([
      db.prepare(`SELECT obligation_id, payment_id, SUM(amount) AS amount, MIN(created_at) AS first_at FROM fee_obligation_allocations WHERE tenant_id = ? AND obligation_id IN (${oldMarks}) GROUP BY obligation_id, payment_id`).bind(options.tenantId, ...oldIds).all(),
      db.prepare(`SELECT * FROM fee_adjustments WHERE tenant_id = ? AND obligation_id IN (${oldMarks}) ORDER BY created_at`).bind(options.tenantId, ...oldIds).all(),
    ]) : [{ results: [] }, { results: [] }]
    const optedIn = new Set(((optinRows.results || []) as Record<string, any>[]).map(row => `${row.item_id}|${row.student_id}`))
    const hooks = studentBilling(studentAmounts, debt.feeMode, groupRates, takers)
    const now = new Date().toISOString()
    const cancelReason = `Replaced when the fees were redone: ${redo.reason}`.slice(0, 500)
    let written = 0

    for (const row of todo) {
      const studentId = String(row.student_id)
      const studentName = String(row.student_name || '')
      const structure = structures.get(String(row.class_id || ''))
      const mine = obligations.filter(item => String(item.student_id) === studentId)
      const old = mine.filter(item => String(item.term_id) === options.term.id && item.structure_id && item.status !== 'cancelled').map(mapObligation)
      const oldSet = new Set(old.map(item => item.id))
      const oldTotal = money(old.reduce((sum, item) => sum + item.netAmount, 0))
      const statements: D1PreparedStatement[] = []
      let note = ''

      if (!structure || structure.status === 'draft' || !structure.items.length || !old.length) {
        note = !old.length ? 'No class fees to redo' : `${String(row.class_name || 'This class')} has no published fees for ${options.term.name}: left as it was`
      } else {
        // The charges as they should have been.
        const taken = new Set(mine.filter(item => !oldSet.has(String(item.id)) && item.status !== 'cancelled').map(item => String(item.bill_key)))
        const charges: NewCharge[] = billLinesFor(structure, studentId, optedIn, hooks)
          .map(line => ({ line, billKey: billKeyFor(structure, studentId, line) }))
          // An annual or one-off item already billed in an earlier term is not billed again.
          .filter(entry => !taken.has(entry.billKey))
          .map(({ line, billKey }) => ({
            id: `feeob-${crypto.randomUUID()}`, itemId: line.id, name: line.name, frequency: line.frequency, billKey, amount: money(line.amount), adjustments: 0, paid: 0, waived: false,
            required: Boolean(structure.items.find(item => item.id === line.id)?.required),
          }))
        const termFee = money(charges.reduce((sum, charge) => sum + charge.amount, 0))
        const adjustmentsOut: Array<{ charge: NewCharge, kind: string, amount: number, reason: string, by: string | null, byName: string | null }> = []
        const kept: string[] = []
        const dropped: string[] = []
        const rate = groupRates.get(studentId)
        const oldAdjustments = ((adjustmentRows.results || []) as Record<string, any>[]).filter(adjustment => oldSet.has(String(adjustment.obligation_id)))

        // Debits first, then reductions, then the group rate; a waiver clears what is left last.
        const ordered = [...oldAdjustments].sort((a, b) => (a.kind === 'debit' ? 0 : a.kind === 'waiver' ? 2 : 1) - (b.kind === 'debit' ? 0 : b.kind === 'waiver' ? 2 : 1))
        // An adjustment spread over several old charges is one decision: carried over once.
        const seen = new Set<string>()
        const totals = new Map<string, number>()
        for (const adjustment of ordered) {
          const key = `${adjustment.kind}|${adjustment.reason}|${adjustment.authorized_by_name || ''}`
          totals.set(key, money((totals.get(key) || 0) + money(adjustment.amount)))
        }
        for (const adjustment of ordered) {
          const kind = String(adjustment.kind)
          const reason = String(adjustment.reason || '')
          const key = `${kind}|${reason}|${adjustment.authorized_by_name || ''}`
          if (seen.has(key)) continue
          seen.add(key)
          if (DROPPED.some(pattern => pattern.test(reason)) || (rate && reason.startsWith(rate.reason))) { dropped.push(`${kind} ${totals.get(key)} — ${reason}`); continue }
          if (!charges.length) { dropped.push(`${kind} ${totals.get(key)} — ${reason}`); continue }
          const by = adjustment.authorized_by ? String(adjustment.authorized_by) : null
          const byName = adjustment.authorized_by_name ? String(adjustment.authorized_by_name) : null
          if (kind === 'waiver') {
            // Applied after payments below.
            kept.push(`waiver — ${reason}`)
            adjustmentsOut.push({ charge: charges[0], kind: 'waiver', amount: -1, reason, by, byName })
            continue
          }
          let amount = totals.get(key) || 0
          let text = reason
          const percent = reason.match(PERCENT_NOTE)
          if (percent && (kind === 'discount' || kind === 'scholarship')) {
            const share = Number(percent[1])
            amount = money(termFee * share / 100)
            text = `${reason.replace(PERCENT_NOTE, '')} (${share}% of the ₦${termFee.toLocaleString('en-NG')} term fee)`.slice(0, 500)
          }
          if (!(amount > 0)) continue
          if (kind === 'debit') {
            charges[0].adjustments = money(charges[0].adjustments + amount)
            adjustmentsOut.push({ charge: charges[0], kind, amount, reason: text, by, byName })
          } else if (REDUCING.has(kind)) {
            for (const piece of spread(charges, amount, kind)) adjustmentsOut.push({ charge: piece.charge, kind, amount: piece.amount, reason: text, by, byName })
          }
          kept.push(`${kind} ${amount} — ${text}`)
        }
        // The fee-group rate, worked out again on the new class fee.
        if (rate && charges.length) {
          const own = studentAmounts.get(studentId)
          const classCharges = charges.filter(charge => charge.itemId && charge.required)
          if (classCharges.length && !(own && classCharges.some(charge => own.amounts.has(charge.name.toLowerCase())))) {
            const difference = money(classCharges.reduce((sum, charge) => sum + charge.amount, 0) - rate.amount)
            if (difference > 0) {
              for (const piece of spread(classCharges, difference, 'discount')) adjustmentsOut.push({ charge: piece.charge, kind: 'discount', amount: piece.amount, reason: rate.reason, by: options.actor.id || null, byName: options.actor.name || null })
              kept.push(`discount ${difference} — ${rate.reason}`)
            }
          }
        }

        // Payments made against the old charges move onto the new ones, oldest first.
        const payments = new Map<string, { amount: number, at: string }>()
        const moveOut: Array<{ obligationId: string, paymentId: string, amount: number }> = []
        for (const allocation of (allocationRows.results || []) as Record<string, any>[]) {
          if (!oldSet.has(String(allocation.obligation_id))) continue
          const amount = money(allocation.amount)
          if (amount === 0) continue
          moveOut.push({ obligationId: String(allocation.obligation_id), paymentId: String(allocation.payment_id), amount })
          const entry = payments.get(String(allocation.payment_id)) || { amount: 0, at: String(allocation.first_at || '') }
          entry.amount = money(entry.amount + amount)
          payments.set(String(allocation.payment_id), entry)
        }
        const allocationsIn: Array<{ charge: NewCharge, paymentId: string, amount: number }> = []
        for (const [paymentId, payment] of [...payments].sort((a, b) => a[1].at.localeCompare(b[1].at))) {
          let left = payment.amount
          for (const charge of charges) {
            if (left <= 0) break
            const owed = money(Math.max(charge.amount + charge.adjustments, 0) - charge.paid)
            const share = money(Math.min(Math.max(owed, 0), left))
            if (share <= 0) continue
            charge.paid = money(charge.paid + share)
            allocationsIn.push({ charge, paymentId, amount: share })
            left = money(left - share)
          }
          if (left > 0) {
            // Paid more than the redone fees: the rest stays on the account as credit.
            const holder = charges[charges.length - 1]
            if (holder) { holder.paid = money(holder.paid + left); allocationsIn.push({ charge: holder, paymentId, amount: left }) }
          }
        }
        // A waiver clears whatever is still owed after the payments.
        for (const waiver of adjustmentsOut.filter(entry => entry.kind === 'waiver')) {
          adjustmentsOut.splice(adjustmentsOut.indexOf(waiver), 1)
          for (const charge of charges) {
            const owed = money(Math.max(charge.amount + charge.adjustments, 0) - charge.paid)
            if (owed <= 0) continue
            charge.adjustments = money(charge.adjustments - owed)
            charge.waived = true
            adjustmentsOut.push({ charge, kind: 'waiver', amount: owed, reason: waiver.reason, by: waiver.by, byName: waiver.byName })
          }
        }

        // Old charges: kept, marked replaced, their payments moved off (a minus line each).
        const oldList = old.map(charge => charge.id)
        for (let index = 0; index < oldList.length; index += 90) {
          const part = oldList.slice(index, index + 90)
          statements.push(db.prepare(`UPDATE fee_obligations SET status = 'cancelled', balance = 0, amount_paid = 0, cancelled_at = ?, cancel_reason = ?, bill_key = bill_key || ?, updated_at = ?
            WHERE tenant_id = ? AND status != 'cancelled' AND id IN (${part.map(() => '?').join(',')})`).bind(now, cancelReason, `|redo:${redo.id}`, now, options.tenantId, ...part))
        }
        // New charges, clean.
        statements.push(...insertRows(db, 'fee_obligations', ['id', 'tenant_id', 'student_id', 'student_name', 'class_id', 'class_name', 'session_id', 'session_name', 'term_id', 'term_name',
          'structure_id', 'item_id', 'fee_item', 'frequency', 'bill_key', 'amount', 'adjustments_total', 'waived', 'net_amount', 'amount_paid', 'balance', 'status', 'created_by', 'created_at', 'updated_at'],
          charges.map(charge => {
            const derived = deriveObligation(charge.amount, charge.adjustments, charge.waived, charge.paid, false)
            return [charge.id, options.tenantId, studentId, studentName || null, structure.classId, structure.className, structure.sessionId, structure.sessionName, structure.termId, structure.termName,
              structure.id, charge.itemId, charge.name, charge.frequency, charge.billKey, charge.amount, charge.adjustments, charge.waived ? 1 : 0, derived.net, charge.paid, derived.balance, derived.status,
              options.actor.name || null, now, now]
          })))
        statements.push(...insertRows(db, 'fee_adjustments', ['id', 'tenant_id', 'obligation_id', 'student_id', 'kind', 'amount', 'reason', 'authorized_by', 'authorized_by_name', 'created_at'],
          adjustmentsOut.map(entry => [`feeadj-${crypto.randomUUID()}`, options.tenantId, entry.charge.id, studentId, entry.kind, entry.amount, entry.reason, entry.by, entry.byName, now])))
        statements.push(...insertRows(db, 'fee_obligation_allocations', ['id', 'tenant_id', 'payment_id', 'obligation_id', 'amount', 'created_at'], [
          ...moveOut.map(move => [`feeoalloc-${crypto.randomUUID()}`, options.tenantId, move.paymentId, move.obligationId, -move.amount, now]),
          ...allocationsIn.map(entry => [`feeoalloc-${crypto.randomUUID()}`, options.tenantId, entry.paymentId, entry.charge.id, entry.amount, now]),
        ]))
        const newTotal = money(charges.reduce((sum, charge) => sum + Math.max(charge.amount + charge.adjustments, 0), 0))
        statements.push(auditStatement(db, options.tenantId, {
          actor: options.actor, action: 'fees_redone', studentId, sessionId: options.term.sessionId, termId: options.term.id,
          oldValue: { charges: old.map(item => ({ id: item.id, item: item.feeItem, amount: item.amount, adjustments: item.adjustmentsTotal, net: item.netAmount, paid: item.amountPaid })), total: oldTotal },
          newValue: { redoId: redo.id, charges: charges.map(item => ({ id: item.id, item: item.name, amount: item.amount, adjustments: item.adjustments, paid: item.paid })), total: newTotal, kept, dropped, paymentsMoved: [...payments].map(([paymentId, payment]) => ({ paymentId, amount: payment.amount })) },
          reason: redo.reason,
        }))
        results.push({ studentId, studentName, oldTotal, newTotal, note })
        statements.push(db.prepare(`UPDATE fee_redo_students SET done = 1, old_total = ?, new_total = ?, note = ?, done_at = ? WHERE redo_id = ? AND student_id = ? AND done = 0`)
          .bind(oldTotal, newTotal, dropped.length ? `Dropped: ${dropped.join('; ')}`.slice(0, 1000) : null, now, redo.id, studentId))
        // Past this step's share of the request's queries: this student waits for the next step.
        if (written && written + statements.length > STEP_WRITE_BUDGET) { results.pop(); break }
        // One student is one transaction: their old and new charges change together or not at all.
        await db.batch(statements)
        written += statements.length
        continue
      }
      results.push({ studentId, studentName, oldTotal, newTotal: oldTotal, note })
      written += 1
      await db.prepare(`UPDATE fee_redo_students SET done = 1, old_total = ?, new_total = ?, note = ?, done_at = ? WHERE redo_id = ? AND student_id = ? AND done = 0`)
        .bind(oldTotal, oldTotal, note, now, redo.id, studentId).run()
    }
  }

  const left = await db.prepare(`SELECT COUNT(*) AS n FROM fee_redo_students WHERE redo_id = ? AND done = 0`).bind(redo.id).first() as Record<string, any> | null
  const remaining = Number(left?.n || 0)
  const now = new Date().toISOString()
  if (remaining === 0) {
    await db.batch([
      db.prepare(`UPDATE fee_redos SET status = 'done', students_done = students_total, finished_at = ? WHERE id = ? AND status = 'running'`).bind(now, redo.id),
      auditStatement(db, options.tenantId, { actor: options.actor, action: 'fees_redo_finished', sessionId: options.term.sessionId, termId: options.term.id, newValue: { redoId: redo.id, students: redo.total }, reason: redo.reason }),
    ])
  } else {
    await db.prepare(`UPDATE fee_redos SET students_done = students_total - ? WHERE id = ?`).bind(remaining, redo.id).run()
  }
  const after = await db.prepare(`SELECT * FROM fee_redos WHERE id = ?`).bind(redo.id).first() as Record<string, any>
  return { redo: mapRedo(after), results, remaining }
}

/** What a redo did, student by student (for the record; bounded). */
export async function feeRedoDetail(db: D1Database, tenantId: string, redoId: string) {
  await ensureFeeRedoTables(db)
  const row = await db.prepare(`SELECT * FROM fee_redos WHERE id = ? AND tenant_id = ?`).bind(redoId, tenantId).first() as Record<string, any> | null
  if (!row) throw new FinanceError('That fee redo was not found.', 404)
  const students = await db.prepare(`SELECT student_id, student_name, class_name, done, old_total, new_total, note FROM fee_redo_students WHERE redo_id = ? ORDER BY class_name, student_name LIMIT 2000`).bind(redoId).all()
  return {
    redo: mapRedo(row),
    students: ((students.results || []) as Record<string, any>[]).map(item => ({
      studentId: String(item.student_id), studentName: String(item.student_name || ''), className: String(item.class_name || ''), done: Boolean(Number(item.done)),
      oldTotal: money(item.old_total), newTotal: money(item.new_total), note: String(item.note || ''),
    })),
  }
}
