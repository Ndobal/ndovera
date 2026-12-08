// The admission office: a link the school shares for parents to fill the admission form, the
// admission fee (paid into the school's bank account — the parent says "I have paid" and the Owner
// or Head of School verify it — or online to the school's own Flutterwave account (schoolPay.ts),
// verified with Flutterwave), the queue of applications, the entrance exam and enrolment into a class.
//
// After the form (and exam) the school offers a place in a class with an acceptance fee — a share of
// that class's term fees. Paying it (online, or a transfer the school confirms) confirms enrolment:
// only then are the child's and parent's accounts opened, and the payment goes on the child's fees.
//
// When the school charges a fee the form waits for it: it counts as sent (and gets its entrance-exam
// code) once the fee is paid online or the school confirms the transfer. Documents can follow later.
// The entrance exam is written at the school with that code: either the school types the scores
// (manual) or the child answers multiple-choice questions on Ndovera and is marked at once (online).
//
// Cost: the form and a parent's tracking page read one settings row (primary key) and one
// application (indexed token); the exam page reads one application (indexed exam code) and the
// settings row; the office list reads at most 100 applications by an index. No AI.

import { payAccountRow } from './schoolPay'

export const ADMISSION_MANAGERS = ['owner', 'hos']
export const ADMISSION_VIEWERS = ['owner', 'hos', 'admin', 'ict', 'ict_manager']
export const APPLICATION_STATUSES = ['awaiting_payment', 'pending', 'reviewing', 'approved', 'offered', 'rejected', 'waitlisted', 'enrolled']
export const EXAM_MODES = ['off', 'manual', 'online']
export const EXAM_SCORERS = ['owner', 'hos', 'ict', 'ict_manager']
const MAX_QUESTIONS = 100
const MAX_DOCS = 10
export const PAYMENT_STATUSES = ['none', 'unpaid', 'claimed', 'paid', 'rejected']
const DAILY_LIMIT = 300

export class AdmissionError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const nowIso = () => new Date().toISOString()
const text = (value: unknown, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const randomCode = (length: number) => {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('')
}
const parse = <T>(value: unknown, fallback: T): T => { try { return value ? JSON.parse(String(value)) as T : fallback } catch { return fallback } }

const APPLICATIONS_DDL = `CREATE TABLE IF NOT EXISTS admission_applications (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, applicant_name TEXT, applicant_email TEXT, applicant_phone TEXT, desired_class TEXT,
  status TEXT NOT NULL, payload TEXT NOT NULL, service_flags TEXT NOT NULL, review_notes TEXT, reviewed_by TEXT, reviewed_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
)`

const ready = new WeakSet<object>()
export async function ensureAdmissionDesk(db: D1Database) {
  if (ready.has(db as object)) return
  await db.prepare(APPLICATIONS_DDL).run()
  await db.prepare(`CREATE TABLE IF NOT EXISTS admission_settings (
    tenant_id TEXT PRIMARY KEY, open INTEGER NOT NULL DEFAULT 0, form_code TEXT UNIQUE, fee_naira REAL NOT NULL DEFAULT 0,
    pay_bank INTEGER NOT NULL DEFAULT 1, pay_online INTEGER NOT NULL DEFAULT 0, bank_json TEXT, intro TEXT,
    subaccount_id TEXT, subaccount_label TEXT, updated_by TEXT, updated_at TEXT
  )`).run()
  for (const column of ['access_token TEXT', 'payment_status TEXT', 'payment_json TEXT', 'fee_naira REAL', 'student_id TEXT', 'enrolled_at TEXT', 'exam_code TEXT', 'exam_json TEXT', 'docs_json TEXT', 'submitted_at TEXT', 'offer_json TEXT', 'acceptance_json TEXT']) {
    await db.prepare(`ALTER TABLE admission_applications ADD COLUMN ${column}`).run().catch(() => null)
  }
  for (const column of ['exam_mode TEXT', 'exam_open INTEGER', 'exam_json TEXT', 'docs_json TEXT', 'acceptance_percent REAL']) {
    await db.prepare(`ALTER TABLE admission_settings ADD COLUMN ${column}`).run().catch(() => null)
  }
  await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_admission_applications_exam_code ON admission_applications(exam_code)`).run()
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_admission_applications_email ON admission_applications(tenant_id, applicant_email, created_at)`).run()
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_admission_applications_tenant_created ON admission_applications(tenant_id, created_at)`).run()
  await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_admission_applications_token ON admission_applications(access_token)`).run()
  ready.add(db as object)
}

export type BankDetails = { bankName: string, accountName: string, accountNumber: string, note: string }
export type ExamQuestion = { id: string, text: string, options: string[], answer: number }
export type ExamSetup = { instructions: string, durationMinutes: number, maxScore: number, passMark: number, questions: ExamQuestion[] }
export type DeskSettings = {
  open: boolean, formCode: string, feeNaira: number, payBank: boolean, payOnline: boolean, bank: BankDetails, intro: string,
  onlineReady: boolean, onlineAccount: string, updatedBy: string, updatedAt: string,
  examMode: string, examOpen: boolean, exam: ExamSetup, requiredDocs: string[], acceptancePercent: number,
}

function mapExam(value: unknown): ExamSetup {
  const raw = parse<Record<string, any>>(value, {})
  const questions = (Array.isArray(raw.questions) ? raw.questions : []).slice(0, MAX_QUESTIONS).map((q: Record<string, any>, index: number) => ({
    id: String(q?.id || `q${index + 1}`), text: String(q?.text || ''), options: (Array.isArray(q?.options) ? q.options : []).map((o: unknown) => String(o ?? '')).slice(0, 6),
    answer: Number.isInteger(Number(q?.answer)) ? Number(q.answer) : 0,
  }))
  return {
    instructions: String(raw.instructions || ''), durationMinutes: Math.min(240, Math.max(5, Number(raw.durationMinutes) || 30)),
    maxScore: Math.min(1000, Math.max(1, Number(raw.maxScore) || (questions.length || 100))), passMark: Math.max(0, Number(raw.passMark) || 0), questions,
  }
}

/** The exam the school typed, checked: each question has text, 2–6 options and a right answer among them. */
function cleanExam(input: Record<string, any>, current: ExamSetup): ExamSetup {
  const questions = Array.isArray(input.questions) ? input.questions : current.questions
  if (questions.length > MAX_QUESTIONS) throw new AdmissionError(`An exam has at most ${MAX_QUESTIONS} questions.`)
  const clean = questions.map((q: Record<string, any>, index: number) => {
    const options = (Array.isArray(q?.options) ? q.options : []).map((o: unknown) => text(o, 300)).filter(Boolean).slice(0, 6)
    const body = String(q?.text ?? '').trim().slice(0, 2000)
    if (!body) throw new AdmissionError(`Question ${index + 1} has no question.`)
    if (options.length < 2) throw new AdmissionError(`Question ${index + 1} needs at least two options.`)
    const answer = Number(q?.answer)
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) throw new AdmissionError(`Choose the right answer for question ${index + 1}.`)
    return { id: text(q?.id, 30) || `q${index + 1}_${randomCode(4)}`, text: body, options, answer }
  })
  const durationMinutes = input.durationMinutes === undefined ? current.durationMinutes : Number(input.durationMinutes)
  if (!Number.isFinite(durationMinutes) || durationMinutes < 5 || durationMinutes > 240) throw new AdmissionError('The exam lasts between 5 and 240 minutes.')
  const maxScore = input.maxScore === undefined ? current.maxScore : Number(input.maxScore)
  if (!Number.isFinite(maxScore) || maxScore < 1 || maxScore > 1000) throw new AdmissionError('The exam is marked out of 1 to 1,000.')
  const passMark = input.passMark === undefined ? current.passMark : Number(input.passMark)
  if (!Number.isFinite(passMark) || passMark < 0 || passMark > maxScore) throw new AdmissionError('The pass mark is between 0 and the full mark.')
  return { instructions: input.instructions === undefined ? current.instructions : text(input.instructions, 1000), durationMinutes: Math.round(durationMinutes), maxScore, passMark, questions: clean }
}

function mapSettings(row: Record<string, any> | null, pay: Record<string, any> | null): DeskSettings {
  const bank = parse<Partial<BankDetails>>(row?.bank_json, {})
  return {
    open: Number(row?.open) === 1, formCode: String(row?.form_code || ''), feeNaira: Number(row?.fee_naira || 0),
    payBank: row ? Number(row.pay_bank) === 1 : true, payOnline: Number(row?.pay_online) === 1,
    bank: { bankName: String(bank.bankName || ''), accountName: String(bank.accountName || ''), accountNumber: String(bank.accountNumber || ''), note: String(bank.note || '') },
    intro: String(row?.intro || ''), onlineReady: Boolean(pay?.subaccount_id), onlineAccount: pay?.subaccount_id ? `${pay.bank_name || 'Bank'} ••••${pay.last4 || ''}` : '',
    updatedBy: String(row?.updated_by || ''), updatedAt: String(row?.updated_at || ''),
    examMode: EXAM_MODES.includes(String(row?.exam_mode)) ? String(row?.exam_mode) : 'off', examOpen: Number(row?.exam_open) === 1,
    exam: mapExam(row?.exam_json), requiredDocs: parse<string[]>(row?.docs_json, []).map(String).slice(0, MAX_DOCS),
    acceptancePercent: Number(row?.acceptance_percent ?? 0) || 0,
  }
}

/** The school's admission settings; a form code is made the first time anyone looks. */
export async function deskSettings(db: D1Database, tenantId: string) {
  await ensureAdmissionDesk(db)
  let row = await db.prepare(`SELECT * FROM admission_settings WHERE tenant_id = ?`).bind(tenantId).first() as Record<string, any> | null
  if (!row?.form_code) {
    await db.prepare(`INSERT INTO admission_settings (tenant_id, form_code, updated_at) VALUES (?, ?, ?) ON CONFLICT(tenant_id) DO UPDATE SET form_code = excluded.form_code`).bind(tenantId, randomCode(10), nowIso()).run()
    row = await db.prepare(`SELECT * FROM admission_settings WHERE tenant_id = ?`).bind(tenantId).first() as Record<string, any> | null
  }
  const pay = await payAccountRow(db, tenantId)
  return { settings: mapSettings(row, pay), subaccountId: String(pay?.subaccount_id || '') }
}

export async function saveDeskSettings(db: D1Database, tenantId: string, input: Record<string, any>, by: string) {
  const { settings } = await deskSettings(db, tenantId)
  const fee = input.feeNaira === undefined ? settings.feeNaira : Number(input.feeNaira)
  if (!Number.isFinite(fee) || fee < 0 || fee > 10_000_000) throw new AdmissionError('Enter the admission fee in naira (0 for none).')
  const bankIn = input.bank && typeof input.bank === 'object' ? input.bank as Record<string, any> : null
  const bank = bankIn ? { bankName: text(bankIn.bankName, 80), accountName: text(bankIn.accountName, 120), accountNumber: text(bankIn.accountNumber, 20).replace(/[^\d]/g, ''), note: text(bankIn.note, 200) } : settings.bank
  const payBank = input.payBank === undefined ? settings.payBank : Boolean(input.payBank)
  const payOnline = input.payOnline === undefined ? settings.payOnline : Boolean(input.payOnline)
  if (fee > 0 && !payBank && !payOnline) throw new AdmissionError('Choose at least one way to pay the admission fee.')
  if (fee > 0 && payBank && !(bank.accountNumber && bank.bankName && bank.accountName)) throw new AdmissionError('Enter the bank, account name and account number parents pay into.')
  if (fee > 0 && payOnline && !settings.onlineReady) throw new AdmissionError('The Owner sets up the school’s account for online payments first (Online Payments → Payment account).')
  const examMode = input.examMode === undefined ? settings.examMode : String(input.examMode)
  if (!EXAM_MODES.includes(examMode)) throw new AdmissionError('Choose no entrance exam, scores typed by the school, or an exam written on Ndovera.')
  const exam = input.exam && typeof input.exam === 'object' ? cleanExam(input.exam as Record<string, any>, settings.exam) : settings.exam
  const examOpen = input.examOpen === undefined ? settings.examOpen : Boolean(input.examOpen)
  if (examMode === 'online' && examOpen && !exam.questions.length) throw new AdmissionError('Add the exam questions before opening the exam.')
  const acceptancePercent = input.acceptancePercent === undefined ? settings.acceptancePercent : Number(input.acceptancePercent)
  if (!Number.isFinite(acceptancePercent) || acceptancePercent < 0 || acceptancePercent > 100) throw new AdmissionError('The acceptance fee is 0 to 100% of the term’s fees.')
  const requiredDocs = Array.isArray(input.requiredDocs) ? [...new Set(input.requiredDocs.map((d: unknown) => text(d, 80)).filter(Boolean))].slice(0, MAX_DOCS) : settings.requiredDocs
  await db.prepare(`UPDATE admission_settings SET open = ?, fee_naira = ?, pay_bank = ?, pay_online = ?, bank_json = ?, intro = ?, exam_mode = ?, exam_open = ?, exam_json = ?, docs_json = ?, acceptance_percent = ?, updated_by = ?, updated_at = ? WHERE tenant_id = ?`)
    .bind(input.open === undefined ? (settings.open ? 1 : 0) : (input.open ? 1 : 0), Math.round(fee * 100) / 100, payBank ? 1 : 0, payOnline ? 1 : 0, JSON.stringify(bank), input.intro === undefined ? settings.intro : text(input.intro, 1000),
      examMode, examMode === 'online' && examOpen ? 1 : 0, JSON.stringify(exam), JSON.stringify(requiredDocs), Math.round(acceptancePercent * 100) / 100, by, nowIso(), tenantId).run()
  return (await deskSettings(db, tenantId)).settings
}

/** A new link: the old one stops working (for a link shared where it should not be). */
export async function newFormCode(db: D1Database, tenantId: string, by: string) {
  await deskSettings(db, tenantId)
  await db.prepare(`UPDATE admission_settings SET form_code = ?, updated_by = ?, updated_at = ? WHERE tenant_id = ?`).bind(randomCode(10), by, nowIso(), tenantId).run()
  return (await deskSettings(db, tenantId)).settings
}

export async function settingsByCode(db: D1Database, code: string) {
  await ensureAdmissionDesk(db)
  const clean = text(code, 40)
  if (!clean) return null
  const row = await db.prepare(`SELECT * FROM admission_settings WHERE form_code = ?`).bind(clean).first() as Record<string, any> | null
  if (!row) return null
  const pay = await payAccountRow(db, String(row.tenant_id))
  return { tenantId: String(row.tenant_id), settings: mapSettings(row, pay), subaccountId: String(pay?.subaccount_id || '') }
}

export type ApplicationView = ReturnType<typeof mapApplication>
function mapApplication(row: Record<string, any>) {
  const payload = parse<Record<string, any>>(row.payload, {})
  return {
    id: String(row.id), status: String(row.status || 'pending'), studentName: String(row.applicant_name || payload.student?.name || ''),
    desiredClass: String(row.desired_class || ''), parentName: String(payload.parent?.name || ''), parentEmail: String(row.applicant_email || ''),
    parentPhone: String(row.applicant_phone || ''), student: payload.student || {}, parent: payload.parent || {}, academic: payload.academic || {},
    medical: payload.medical || {}, transport: payload.transport || {}, hostel: payload.hostel || {}, source: String(payload.sourcePage || ''),
    feeNaira: Number(row.fee_naira || 0), paymentStatus: String(row.payment_status || 'none'), payment: parse<Record<string, any>>(row.payment_json, {}),
    reviewNotes: String(row.review_notes || ''), reviewedBy: String(row.reviewed_by || ''), studentId: String(row.student_id || ''),
    enrolledAt: row.enrolled_at || null, createdAt: String(row.created_at), submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    examCode: String(row.exam_code || ''), exam: parse<Record<string, any>>(row.exam_json, {}),
    documents: parse<Record<string, any>[]>(row.docs_json, []),
    offer: parse<Record<string, any>>(row.offer_json, {}), acceptance: parse<Record<string, any>>(row.acceptance_json, {}),
  }
}

/** A code nobody holds (8 letters/digits, no look-alikes such as 0/O or 1/l). */
async function freeExamCode(db: D1Database) {
  for (let tries = 0; tries < 5; tries += 1) {
    const code = randomCode(8).toUpperCase()
    const taken = await db.prepare(`SELECT id FROM admission_applications WHERE exam_code = ?`).bind(code).first()
    if (!taken) return code
  }
  throw new AdmissionError('Could not make an exam code. Please try again.', 503)
}

/**
 * The form counts as sent: it leaves "waiting for payment" and gets its exam code. Returns true
 * the first time (so the school is told once).
 */
export async function submitApplication(db: D1Database, applicationId: string) {
  const code = await freeExamCode(db)
  const at = nowIso()
  const result = await db.prepare(`UPDATE admission_applications SET status = CASE WHEN status = 'awaiting_payment' THEN 'pending' ELSE status END, exam_code = COALESCE(exam_code, ?), submitted_at = COALESCE(submitted_at, ?), updated_at = ? WHERE id = ? AND submitted_at IS NULL`)
    .bind(code, at, at, applicationId).run()
  return Boolean(result.meta?.changes)
}

/** A parent's application from the shared link. */
export async function createApplication(db: D1Database, tenantId: string, settings: DeskSettings, input: Record<string, any>) {
  if (!settings.open) throw new AdmissionError('The school is not taking applications online at the moment.', 403)
  const studentName = text(input.studentName, 160)
  const parentName = text(input.parentName, 160)
  const parentEmail = text(input.parentEmail, 180).toLowerCase()
  const parentPhone = text(input.parentPhone, 40)
  const desiredClass = text(input.desiredClass, 80)
  if (studentName.length < 3) throw new AdmissionError('Type the child’s full name.')
  if (parentName.length < 3) throw new AdmissionError('Type the parent’s or guardian’s name.')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(parentEmail) && parentPhone.replace(/\D/g, '').length < 10) throw new AdmissionError('Give an email address or a phone number the school can reach.')
  if (!desiredClass) throw new AdmissionError('Choose the class the child is applying for.')
  const dateOfBirth = /^\d{4}-\d{2}-\d{2}$/.test(String(input.dateOfBirth || '')) ? String(input.dateOfBirth) : ''
  const today = nowIso().slice(0, 10)
  const count = await db.prepare(`SELECT COUNT(*) AS n FROM admission_applications WHERE tenant_id = ? AND created_at >= ?`).bind(tenantId, today).first() as Record<string, any> | null
  if (Number(count?.n || 0) >= DAILY_LIMIT) throw new AdmissionError('The school has received many applications today. Please try again tomorrow.', 429)

  const payload = {
    student: { name: studentName, gender: text(input.gender, 20), dateOfBirth, desiredClass },
    academic: { previousSchool: text(input.previousSchool, 200), strengths: text(input.strengths, 500) },
    parent: { name: parentName, email: parentEmail, phone: parentPhone, relationship: text(input.relationship, 60), address: text(input.address, 300) },
    medical: { allergies: text(input.allergies, 300), conditions: text(input.conditions, 300), notes: text(input.medicalNotes, 500) },
    sen: { needs: text(input.senNeeds, 300), talents: text(input.talents, 300) },
    transport: { required: input.transportRequired === true || String(input.transportRequired).toLowerCase() === 'yes', area: text(input.transportArea, 120) },
    hostel: { required: input.hostelRequired === true || String(input.hostelRequired).toLowerCase() === 'yes', notes: text(input.hostelNotes, 300) },
    clinic: { followUpRequired: Boolean(text(input.allergies) || text(input.conditions) || text(input.medicalNotes)) },
    sourcePage: 'admission-link',
  }
  const flags = { transport: payload.transport.required, hostel: payload.hostel.required, clinic: payload.clinic.followUpRequired }
  const id = `adm_${Date.now()}_${randomCode(6)}`
  const token = randomCode(24)
  const at = nowIso()
  const free = !(settings.feeNaira > 0)
  // Without a fee the form is sent now and gets its exam code; with one it waits for the payment.
  const examCode = free ? await freeExamCode(db) : null
  await db.prepare(`INSERT INTO admission_applications (id, tenant_id, applicant_name, applicant_email, applicant_phone, desired_class, status, payload, service_flags, created_at, updated_at, access_token, payment_status, fee_naira, exam_code, submitted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, tenantId, studentName, parentEmail, parentPhone || null, desiredClass, free ? 'pending' : 'awaiting_payment', JSON.stringify(payload), JSON.stringify(flags), at, at, token, free ? 'none' : 'unpaid', settings.feeNaira, examCode, free ? at : null).run()
  return { id, token, studentName, parentName, desiredClass, submitted: free }
}

export async function applicationByToken(db: D1Database, token: string) {
  await ensureAdmissionDesk(db)
  const clean = text(token, 60)
  if (clean.length < 16) return null
  const row = await db.prepare(`SELECT * FROM admission_applications WHERE access_token = ?`).bind(clean).first() as Record<string, any> | null
  return row ? { tenantId: String(row.tenant_id), application: mapApplication(row) } : null
}

export async function applicationById(db: D1Database, tenantId: string, id: string) {
  await ensureAdmissionDesk(db)
  const row = await db.prepare(`SELECT * FROM admission_applications WHERE id = ? AND tenant_id = ?`).bind(text(id, 80), tenantId).first() as Record<string, any> | null
  if (!row) throw new AdmissionError('Application not found.', 404)
  return mapApplication(row)
}

/** The parent says they paid into the school's bank account. */
export async function claimBankPayment(db: D1Database, token: string, input: Record<string, any>) {
  const found = await applicationByToken(db, token)
  if (!found) throw new AdmissionError('Application not found.', 404)
  const { application } = found
  if (!['unpaid', 'rejected'].includes(application.paymentStatus)) throw new AdmissionError(application.paymentStatus === 'paid' ? 'This fee is already paid.' : application.paymentStatus === 'claimed' ? 'Your payment is waiting for the school to check it.' : 'There is no admission fee to pay.')
  const payerName = text(input.payerName, 120)
  const reference = text(input.reference, 80)
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input.paidOn || '')) ? String(input.paidOn) : nowIso().slice(0, 10)
  const amount = Number(input.amount || application.feeNaira)
  if (payerName.length < 3) throw new AdmissionError('Type the name the payment was made in.')
  if (!Number.isFinite(amount) || amount <= 0) throw new AdmissionError('Enter the amount paid.')
  const payment = { method: 'bank', payerName, reference, paidOn, amount, claimedAt: nowIso() }
  await db.prepare(`UPDATE admission_applications SET payment_status = 'claimed', payment_json = ?, updated_at = ? WHERE id = ? AND payment_status IN ('unpaid', 'rejected')`).bind(JSON.stringify(payment), nowIso(), application.id).run()
  return { ...application, paymentStatus: 'claimed', payment }
}

/** Flutterwave said the payment went through (the caller checked amount, currency and reference). */
export async function markPaidOnline(db: D1Database, applicationId: string, details: { txRef: string, flwId: string, amount: number, charge?: number, payerName?: string }) {
  const payment = { method: 'online', reference: details.txRef, flutterwaveId: details.flwId, amount: details.amount, chargeNaira: details.charge || 0, payerName: details.payerName || '', paidOn: nowIso().slice(0, 10), verifiedAt: nowIso(), verifiedBy: 'Flutterwave' }
  const result = await db.prepare(`UPDATE admission_applications SET payment_status = 'paid', payment_json = ?, updated_at = ? WHERE id = ? AND payment_status != 'paid'`).bind(JSON.stringify(payment), nowIso(), applicationId).run()
  const changed = Boolean(result.meta?.changes)
  if (changed) await submitApplication(db, applicationId)
  return changed
}

/** The Owner or Head of School confirm a bank payment (or say it was not received). */
export async function decidePayment(db: D1Database, tenantId: string, id: string, confirm: boolean, note: unknown, by: string) {
  const application = await applicationById(db, tenantId, id)
  if (application.paymentStatus !== 'claimed') throw new AdmissionError(application.paymentStatus === 'paid' ? 'Already confirmed.' : 'The parent has not said they paid yet.')
  const payment = { ...application.payment, ...(confirm ? { verifiedAt: nowIso(), verifiedBy: by } : { rejectedAt: nowIso(), rejectedBy: by, rejectNote: text(note, 300) || 'The school could not find this payment.' }) }
  await db.prepare(`UPDATE admission_applications SET payment_status = ?, payment_json = ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND payment_status = 'claimed'`)
    .bind(confirm ? 'paid' : 'rejected', JSON.stringify(payment), nowIso(), application.id, tenantId).run()
  if (confirm) await submitApplication(db, application.id)
  return applicationById(db, tenantId, id)
}

export async function setApplicationStatus(db: D1Database, tenantId: string, id: string, status: string, note: unknown, by: string) {
  const application = await applicationById(db, tenantId, id)
  if (!APPLICATION_STATUSES.includes(status) || ['enrolled', 'awaiting_payment'].includes(status)) throw new AdmissionError('Choose pending, reviewing, approved, waitlisted or rejected.')
  if (application.status === 'enrolled') throw new AdmissionError('This child is already enrolled.')
  if (application.status === 'offered' && application.acceptance.status === 'paid') throw new AdmissionError('The acceptance fee is paid: the child is being enrolled.')
  if (application.status === 'awaiting_payment' && status !== 'rejected') throw new AdmissionError('The admission fee is not paid yet, so the form is not sent. Confirm the payment first.')
  await db.prepare(`UPDATE admission_applications SET status = ?, review_notes = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`)
    .bind(status, text(note, 1000) || application.reviewNotes || null, by, nowIso(), nowIso(), application.id, tenantId).run()
  return applicationById(db, tenantId, id)
}

export async function markEnrolled(db: D1Database, tenantId: string, id: string, studentId: string, by: string) {
  await db.prepare(`UPDATE admission_applications SET status = 'enrolled', student_id = ?, enrolled_at = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`)
    .bind(studentId, nowIso(), by, nowIso(), nowIso(), id, tenantId).run()
  return applicationById(db, tenantId, id)
}

/** The office's list: newest first, at most 100, by status if asked. */
export async function listApplications(db: D1Database, tenantId: string, status = '') {
  await ensureAdmissionDesk(db)
  const rows = ((await db.prepare(`SELECT * FROM admission_applications INDEXED BY idx_admission_applications_tenant_created WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100`).bind(tenantId).all()).results || []) as Record<string, any>[]
  const list = rows.map(mapApplication)
  return status ? list.filter(app => app.status === status || (status === 'payment' && (app.paymentStatus === 'claimed' || app.acceptance.status === 'claimed'))) : list
}

// ── The offer and the acceptance fee ─────────────────────────────────────────

/** The school offers a place in a class; the parent pays the acceptance fee (or just accepts, if none). */
export async function makeOffer(db: D1Database, tenantId: string, id: string, input: Record<string, any>, by: string) {
  const application = await applicationById(db, tenantId, id)
  if (application.status === 'enrolled') throw new AdmissionError('This child is already enrolled.')
  if (application.status === 'awaiting_payment') throw new AdmissionError('The form is not sent yet: the admission fee is not paid.')
  if (application.acceptance.status === 'paid') throw new AdmissionError('The acceptance fee is already paid.')
  const classId = text(input.classId, 80)
  const className = text(input.className, 80)
  if (!classId) throw new AdmissionError('Choose the class you are offering.')
  const amount = Number(input.amountNaira ?? 0)
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new AdmissionError('Enter the acceptance fee in naira (0 for none).')
  const respondBy = /^\d{4}-\d{2}-\d{2}$/.test(String(input.respondBy || '')) ? String(input.respondBy) : ''
  // The fees offered are the child's fees: at enrolment they are billed exactly as set here.
  const rawLines = Array.isArray(input.feeLines) ? input.feeLines : []
  if (rawLines.length > 30) throw new AdmissionError('At most 30 fee lines.')
  const seen = new Set<string>()
  const feeLines = rawLines.map((line: Record<string, any>) => {
    const name = text(line?.name, 80)
    const value = Number(line?.amount)
    if (!name) throw new AdmissionError('Each fee line needs a name.')
    if (!Number.isFinite(value) || value < 0 || value > 100_000_000) throw new AdmissionError(`Enter the amount for ${name} in naira.`)
    if (seen.has(name.toLowerCase())) throw new AdmissionError(`${name} is listed twice.`)
    seen.add(name.toLowerCase())
    return { name, amount: Math.round(value * 100) / 100 }
  }).filter((line: { amount: number }) => line.amount > 0)
  const termFeeNaira = Math.round(feeLines.reduce((sum: number, line: { amount: number }) => sum + line.amount, 0) * 100) / 100
  if (feeLines.length && !text(input.termId, 80)) throw new AdmissionError('Choose the term these fees are for.')
  if (amount > 0 && feeLines.length && amount > termFeeNaira) throw new AdmissionError('The acceptance fee is more than the fees offered.')
  const offer = {
    classId, className, amountNaira: Math.round(amount * 100) / 100, termFeeNaira, percent: Number(input.percent) || 0,
    termId: text(input.termId, 80), termName: text(input.termName, 120), feeLines,
    message: text(input.message, 1000), respondBy, offeredBy: by, offeredAt: nowIso(),
  }
  const acceptance = { status: offer.amountNaira > 0 ? 'unpaid' : 'none' }
  await db.prepare(`UPDATE admission_applications SET status = 'offered', offer_json = ?, acceptance_json = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`)
    .bind(JSON.stringify(offer), JSON.stringify(acceptance), by, nowIso(), nowIso(), application.id, tenantId).run()
  return applicationById(db, tenantId, id)
}

function openOffer(application: ApplicationView) {
  if (application.status !== 'offered') throw new AdmissionError(application.status === 'enrolled' ? 'Your child is already enrolled.' : 'There is no offer to accept.')
  if (application.offer.respondBy && nowIso().slice(0, 10) > application.offer.respondBy) throw new AdmissionError(`The offer was open until ${application.offer.respondBy}. Please contact the school.`)
}

/** The parent says they paid the acceptance fee into the school's bank account. */
export async function claimAcceptancePaid(db: D1Database, token: string, input: Record<string, any>) {
  const found = await applicationByToken(db, token)
  if (!found) throw new AdmissionError('Application not found.', 404)
  const { application } = found
  openOffer(application)
  if (!['unpaid', 'rejected'].includes(String(application.acceptance.status))) throw new AdmissionError(application.acceptance.status === 'claimed' ? 'Your payment is waiting for the school to check it.' : application.acceptance.status === 'paid' ? 'Already paid.' : 'There is no acceptance fee to pay.')
  const payerName = text(input.payerName, 120)
  if (payerName.length < 3) throw new AdmissionError('Type the name the payment was made in.')
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input.paidOn || '')) ? String(input.paidOn) : nowIso().slice(0, 10)
  const acceptance = { status: 'claimed', method: 'bank', payerName, reference: text(input.reference, 80), paidOn, amount: application.offer.amountNaira, claimedAt: nowIso() }
  await db.prepare(`UPDATE admission_applications SET acceptance_json = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify(acceptance), nowIso(), application.id).run()
  return { tenantId: found.tenantId, application: { ...application, acceptance } }
}

/** No acceptance fee: the parent accepts the offer. */
export async function acceptFreeOffer(db: D1Database, token: string) {
  const found = await applicationByToken(db, token)
  if (!found) throw new AdmissionError('Application not found.', 404)
  openOffer(found.application)
  if (found.application.offer.amountNaira > 0) throw new AdmissionError('Pay the acceptance fee to accept the offer.')
  const acceptance = { status: 'paid', method: 'none', amount: 0, acceptedAt: nowIso() }
  const result = await db.prepare(`UPDATE admission_applications SET acceptance_json = ?, updated_at = ? WHERE id = ? AND status = 'offered'`).bind(JSON.stringify(acceptance), nowIso(), found.application.id).run()
  return { tenantId: found.tenantId, applicationId: found.application.id, fresh: Boolean(result.meta?.changes) }
}

/** Flutterwave confirmed the acceptance fee. True the first time. */
export async function markAcceptancePaidOnline(db: D1Database, applicationId: string, details: { txRef: string, amount: number, charge: number, payerName: string }) {
  const acceptance = { status: 'paid', method: 'online', reference: details.txRef, amount: details.amount, chargeNaira: details.charge, payerName: details.payerName, paidOn: nowIso().slice(0, 10), verifiedAt: nowIso(), verifiedBy: 'Flutterwave' }
  const result = await db.prepare(`UPDATE admission_applications SET acceptance_json = ?, updated_at = ? WHERE id = ? AND (acceptance_json IS NULL OR acceptance_json NOT LIKE '%"status":"paid"%')`).bind(JSON.stringify(acceptance), nowIso(), applicationId).run()
  return Boolean(result.meta?.changes)
}

/** The Owner or Head of School confirm (or reject) an acceptance fee paid by transfer. */
export async function decideAcceptance(db: D1Database, tenantId: string, id: string, confirm: boolean, note: unknown, by: string) {
  const application = await applicationById(db, tenantId, id)
  if (application.acceptance.status !== 'claimed') throw new AdmissionError(application.acceptance.status === 'paid' ? 'Already confirmed.' : 'The parent has not said they paid yet.')
  const acceptance = { ...application.acceptance, ...(confirm ? { status: 'paid', verifiedAt: nowIso(), verifiedBy: by } : { status: 'rejected', rejectedAt: nowIso(), rejectedBy: by, rejectNote: text(note, 300) || 'The school could not find this payment.' }) }
  await db.prepare(`UPDATE admission_applications SET acceptance_json = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(JSON.stringify(acceptance), nowIso(), application.id, tenantId).run()
  return applicationById(db, tenantId, id)
}

/** How far the offered fees got onto the child's account: billed, the acceptance fee recorded, or why not. */
export async function noteOfferFees(db: D1Database, tenantId: string, id: string, patch: { billed?: boolean, recordedOnFees?: boolean, feeNote?: string }) {
  const application = await applicationById(db, tenantId, id)
  const acceptance = { ...application.acceptance, ...patch, feeNote: text(patch.feeNote ?? '', 300) }
  await db.prepare(`UPDATE admission_applications SET acceptance_json = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(JSON.stringify(acceptance), nowIso(), id, tenantId).run()
}

/** A parent who lost their page's link: their applications at this school by email (at most 5). */
export async function applicationsByEmail(db: D1Database, tenantId: string, email: string) {
  await ensureAdmissionDesk(db)
  const clean = text(email, 180).toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) throw new AdmissionError('Type the email address you gave on the form.')
  const rows = ((await db.prepare(`SELECT id, applicant_name, access_token, status FROM admission_applications INDEXED BY idx_admission_applications_email WHERE tenant_id = ? AND applicant_email = ? ORDER BY created_at DESC LIMIT 5`).bind(tenantId, clean).all()).results || []) as Record<string, any>[]
  return rows.map(row => ({ id: String(row.id), studentName: String(row.applicant_name || ''), token: String(row.access_token || ''), status: String(row.status || '') }))
}

// ── The entrance exam ────────────────────────────────────────────────────────

/** The school types a child's score (any exam mode; it replaces a mark from the online exam). */
export async function setExamScore(db: D1Database, tenantId: string, id: string, input: Record<string, any>, by: string) {
  const application = await applicationById(db, tenantId, id)
  if (!application.examCode) throw new AdmissionError('This form is not sent yet (the fee is not paid), so it has no exam.')
  const { settings } = await deskSettings(db, tenantId)
  const max = Number(input.max ?? settings.exam.maxScore)
  const clear = input.score === '' || input.score === null
  const score = Number(input.score)
  if (!Number.isFinite(max) || max < 1 || max > 1000) throw new AdmissionError('The exam is marked out of 1 to 1,000.')
  if (!clear && (!Number.isFinite(score) || score < 0 || score > max)) throw new AdmissionError(`Type a score from 0 to ${max}.`)
  const exam = clear ? { ...application.exam, score: null, max, enteredBy: by, enteredAt: nowIso(), source: 'cleared' }
    : { ...application.exam, score: Math.round(score * 100) / 100, max, enteredBy: by, enteredAt: nowIso(), source: 'typed', note: text(input.note, 300) }
  await db.prepare(`UPDATE admission_applications SET exam_json = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(JSON.stringify(exam), nowIso(), application.id, tenantId).run()
  return applicationById(db, tenantId, id)
}

async function applicationByExamCode(db: D1Database, code: string) {
  await ensureAdmissionDesk(db)
  const clean = text(code, 20).toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (clean.length !== 8) throw new AdmissionError('Type the 8-character exam code.')
  const row = await db.prepare(`SELECT * FROM admission_applications WHERE exam_code = ?`).bind(clean).first() as Record<string, any> | null
  if (!row) throw new AdmissionError('That exam code was not found. Check it with the teacher.', 404)
  const { settings } = await deskSettings(db, String(row.tenant_id))
  if (settings.examMode !== 'online') throw new AdmissionError('This school’s entrance exam is not written on Ndovera.', 403)
  if (!settings.examOpen) throw new AdmissionError('The exam is not open now. The teacher opens it when the exam starts.', 403)
  return { tenantId: String(row.tenant_id), application: mapApplication(row), settings }
}

const examEndsAt = (exam: Record<string, any>, setup: ExamSetup) => Date.parse(String(exam.startedAt)) + setup.durationMinutes * 60_000

/** The child opens the exam with the code: the clock starts the first time. Answers are never sent. */
export async function openExam(db: D1Database, code: string) {
  const { tenantId, application, settings } = await applicationByExamCode(db, code)
  if (application.exam.submittedAt) throw new AdmissionError('This exam has already been handed in.', 409)
  let exam = application.exam
  if (!exam.startedAt) {
    exam = { ...exam, startedAt: nowIso(), source: 'online' }
    await db.prepare(`UPDATE admission_applications SET exam_json = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify(exam), nowIso(), application.id).run()
  }
  return {
    tenantId, studentName: application.studentName, desiredClass: application.desiredClass, instructions: settings.exam.instructions,
    durationMinutes: settings.exam.durationMinutes, endsAt: new Date(examEndsAt(exam, settings.exam)).toISOString(),
    questions: settings.exam.questions.map(q => ({ id: q.id, text: q.text, options: q.options })),
  }
}

/** Handing in: marked at once against the school's answers, scaled to the full mark. */
export async function handInExam(db: D1Database, code: string, answers: Record<string, unknown>) {
  const { tenantId, application, settings } = await applicationByExamCode(db, code)
  const exam = application.exam
  if (exam.submittedAt) throw new AdmissionError('This exam has already been handed in.', 409)
  if (!exam.startedAt) throw new AdmissionError('Open the exam first.')
  const late = Date.now() > examEndsAt(exam, settings.exam) + 2 * 60_000
  const given = answers && typeof answers === 'object' ? answers : {}
  const questions = settings.exam.questions
  const right = questions.filter(q => Number((given as Record<string, unknown>)[q.id]) === q.answer && (given as Record<string, unknown>)[q.id] !== '' && (given as Record<string, unknown>)[q.id] !== null).length
  const score = questions.length ? Math.round((right / questions.length) * settings.exam.maxScore * 100) / 100 : 0
  const saved = { ...exam, submittedAt: nowIso(), right, questionCount: questions.length, score, max: settings.exam.maxScore, late, source: 'online',
    answers: Object.fromEntries(questions.map(q => [q.id, (given as Record<string, unknown>)[q.id] ?? null])) }
  const result = await db.prepare(`UPDATE admission_applications SET exam_json = ?, updated_at = ? WHERE id = ? AND (exam_json IS NULL OR exam_json NOT LIKE '%"submittedAt"%')`).bind(JSON.stringify(saved), nowIso(), application.id).run()
  if (!result.meta?.changes) throw new AdmissionError('This exam has already been handed in.', 409)
  return { tenantId, applicationId: application.id, studentName: application.studentName, right, questionCount: questions.length, late }
}

// ── Documents sent later ─────────────────────────────────────────────────────

/** A document the parent uploads from their tracking page (any time; it never holds the form back). */
export async function addDocument(db: D1Database, token: string, doc: { label: string, key: string, fileName: string, type: string, size: number }) {
  const found = await applicationByToken(db, token)
  if (!found) throw new AdmissionError('Application not found.', 404)
  if (found.application.status === 'enrolled') throw new AdmissionError('This child is already enrolled; give documents to the school directly.')
  const docs = found.application.documents
  if (docs.length >= MAX_DOCS) throw new AdmissionError(`At most ${MAX_DOCS} documents. Ask the school if you need to replace one.`)
  const entry = { id: `doc_${randomCode(8)}`, label: text(doc.label, 80) || 'Document', key: doc.key, fileName: text(doc.fileName, 120), type: doc.type, size: doc.size, uploadedAt: nowIso() }
  await db.prepare(`UPDATE admission_applications SET docs_json = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify([...docs, entry]), nowIso(), found.application.id).run()
  return { tenantId: found.tenantId, application: { ...found.application, documents: [...docs, entry] } }
}

export const DOC_TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export const DOC_MAX_BYTES = 5 * 1024 * 1024
export function checkDocument(file: { type: string, size: number }) {
  if (!DOC_TYPES[file.type]) throw new AdmissionError('Send a PDF or a photo (JPG, PNG or WebP).')
  if (file.size > DOC_MAX_BYTES) throw new AdmissionError('Each document is at most 5 MB. A phone photo of the page is fine.')
}

/** What a parent sees on their tracking page: never staff notes. */
export function parentView(application: ApplicationView, settings: DeskSettings, schoolName: string) {
  return {
    id: application.id, schoolName, studentName: application.studentName, desiredClass: application.desiredClass, status: application.status,
    createdAt: application.createdAt, feeNaira: application.feeNaira, paymentStatus: application.paymentStatus,
    payment: { method: application.payment.method || '', amount: application.payment.amount || 0, paidOn: application.payment.paidOn || '', reference: application.payment.reference || '', rejectNote: application.payment.rejectNote || '',
      payerName: application.payment.payerName || application.parentName, verifiedAt: application.payment.verifiedAt || '', chargeNaira: application.payment.chargeNaira || 0 },
    payBank: settings.payBank && Boolean(settings.bank.accountNumber), payOnline: settings.payOnline && settings.onlineReady,
    bank: settings.payBank && settings.bank.accountNumber ? settings.bank : null,
    submitted: Boolean(application.submittedAt), submittedAt: application.submittedAt, parentName: application.parentName,
    // The exam code is given to the child at the school, not here.
    examMode: settings.examMode, examTaken: Boolean(application.exam.submittedAt || application.exam.score !== undefined && application.exam.score !== null),
    requiredDocs: settings.requiredDocs, documents: application.documents.map(doc => ({ id: doc.id, label: doc.label, fileName: doc.fileName, uploadedAt: doc.uploadedAt })),
    offer: application.offer.offeredAt ? { className: application.offer.className, amountNaira: application.offer.amountNaira, message: application.offer.message, respondBy: application.offer.respondBy, offeredAt: application.offer.offeredAt,
      termName: application.offer.termName || '', feeLines: application.offer.feeLines || [], termFeeNaira: application.offer.termFeeNaira || 0 } : null,
    acceptance: { status: String(application.acceptance.status || 'none'), method: application.acceptance.method || '', amount: application.acceptance.amount || 0, paidOn: application.acceptance.paidOn || '',
      reference: application.acceptance.reference || '', payerName: application.acceptance.payerName || application.parentName, chargeNaira: application.acceptance.chargeNaira || 0,
      verifiedAt: application.acceptance.verifiedAt || '', rejectNote: application.acceptance.rejectNote || '' },
  }
}
