// A school's library: its books, who has them, and what came back late, damaged or not at all.
//
// Every book and loan belongs to one school (tenant). Borrowers are the school's own students
// and staff, by user id. Copies available = copies − loans still out. Lists are bounded and read
// by index; nothing counts a whole table on a page load.

export const LIBRARY_MANAGERS = ['librarian', 'owner', 'hos', 'admin', 'ict']
export const DEFAULT_LOAN_DAYS = 14
export const MAX_LOANS_PER_BORROWER = 3
const PAGE = 100

export class LibraryError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const now = () => new Date().toISOString()
const today = () => now().slice(0, 10)
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const text = (value: unknown, limit = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const dayOf = (value: unknown, fallback: string) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : fallback)
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)

const ready = new WeakSet<object>()
export async function ensureLibraryTables(db: D1Database) {
  if (ready.has(db as object)) return
  for (const statement of [
    `CREATE TABLE IF NOT EXISTS school_library_books (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, title TEXT NOT NULL, author TEXT, isbn TEXT, category TEXT, subject TEXT, class_level TEXT,
      copies INTEGER NOT NULL DEFAULT 1, shelf TEXT, archived INTEGER NOT NULL DEFAULT 0, added_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_library_books_tenant_title ON school_library_books(tenant_id, archived, title)`,
    `CREATE INDEX IF NOT EXISTS idx_library_books_tenant_isbn ON school_library_books(tenant_id, isbn)`,
    `CREATE TABLE IF NOT EXISTS school_library_loans (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, book_id TEXT NOT NULL, borrower_id TEXT NOT NULL, borrower_name TEXT, borrower_role TEXT,
      borrowed_on TEXT NOT NULL, due_on TEXT NOT NULL, returned_on TEXT, status TEXT NOT NULL, charge_cents INTEGER NOT NULL DEFAULT 0, charge_paid INTEGER NOT NULL DEFAULT 0,
      note TEXT, issued_by TEXT, returned_by TEXT, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_library_loans_tenant_status ON school_library_loans(tenant_id, status, due_on)`,
    `CREATE INDEX IF NOT EXISTS idx_library_loans_borrower ON school_library_loans(tenant_id, borrower_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_library_loans_book ON school_library_loans(book_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_library_loans_tenant_borrowed ON school_library_loans(tenant_id, borrowed_on)`,
  ]) await db.prepare(statement).run()
  ready.add(db as object)
}

export type LibraryBook = { id: string, title: string, author: string, isbn: string, category: string, subject: string, classLevel: string, copies: number, out: number, available: number, shelf: string, archived: boolean }
export type LibraryLoan = {
  id: string, bookId: string, bookTitle: string, borrowerId: string, borrowerName: string, borrowerRole: string, borrowedOn: string, dueOn: string,
  returnedOn: string | null, status: 'out' | 'returned' | 'damaged' | 'lost', overdueDays: number, chargeCents: number, chargePaid: boolean, note: string, issuedBy: string, returnedBy: string,
}

function mapBook(row: Record<string, any>): LibraryBook {
  const copies = Number(row.copies || 0)
  const out = Number(row.out_count || 0)
  return {
    id: String(row.id), title: String(row.title || ''), author: String(row.author || ''), isbn: String(row.isbn || ''), category: String(row.category || ''),
    subject: String(row.subject || ''), classLevel: String(row.class_level || ''), copies, out, available: Math.max(0, copies - out), shelf: String(row.shelf || ''), archived: Boolean(Number(row.archived || 0)),
  }
}

function mapLoan(row: Record<string, any>, day = today()): LibraryLoan {
  const status = String(row.status) as LibraryLoan['status']
  const overdueDays = status === 'out' && String(row.due_on) < day ? Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${row.due_on}T00:00:00Z`)) / 86400000) : 0
  return {
    id: String(row.id), bookId: String(row.book_id), bookTitle: String(row.book_title || ''), borrowerId: String(row.borrower_id), borrowerName: String(row.borrower_name || ''),
    borrowerRole: String(row.borrower_role || ''), borrowedOn: String(row.borrowed_on), dueOn: String(row.due_on), returnedOn: row.returned_on || null, status, overdueDays,
    chargeCents: Number(row.charge_cents || 0), chargePaid: Boolean(Number(row.charge_paid || 0)), note: String(row.note || ''), issuedBy: String(row.issued_by || ''), returnedBy: String(row.returned_by || ''),
  }
}

const BOOK_COLUMNS = `b.*, (SELECT COUNT(*) FROM school_library_loans l WHERE l.book_id = b.id AND l.status = 'out') AS out_count`
const LOAN_COLUMNS = `l.*, (SELECT title FROM school_library_books b WHERE b.id = l.book_id) AS book_title`

/** The catalogue, a page at a time; a search matches title, author, ISBN, category or subject. */
export async function listBooks(db: D1Database, tenantId: string, options: { q?: string, offset?: number, includeArchived?: boolean } = {}) {
  await ensureLibraryTables(db)
  const q = text(options.q, 80).toLowerCase()
  const where = [`b.tenant_id = ?`, options.includeArchived ? '' : `b.archived = 0`, q ? `(lower(b.title) LIKE ? OR lower(coalesce(b.author, '')) LIKE ? OR b.isbn = ? OR lower(coalesce(b.category, '')) LIKE ? OR lower(coalesce(b.subject, '')) LIKE ?)` : ''].filter(Boolean).join(' AND ')
  const binds = [tenantId, ...(q ? [`%${q}%`, `%${q}%`, q, `%${q}%`, `%${q}%`] : [])]
  const offset = Math.max(0, Math.floor(Number(options.offset) || 0))
  const rows = await db.prepare(`SELECT ${BOOK_COLUMNS} FROM school_library_books b WHERE ${where} ORDER BY b.title COLLATE NOCASE LIMIT ? OFFSET ?`).bind(...binds, PAGE + 1, offset).all()
  const list = ((rows.results || []) as Record<string, any>[]).map(mapBook)
  return { books: list.slice(0, PAGE), nextOffset: list.length > PAGE ? offset + PAGE : null }
}

async function bookOf(db: D1Database, tenantId: string, bookId: string) {
  const row = await db.prepare(`SELECT ${BOOK_COLUMNS} FROM school_library_books b WHERE b.id = ? AND b.tenant_id = ?`).bind(bookId, tenantId).first() as Record<string, any> | null
  return row ? mapBook(row) : null
}

/** Add a book, or change one (copies cannot drop below the copies out on loan). */
export async function saveBook(db: D1Database, tenantId: string, input: Record<string, any>, by: string) {
  await ensureLibraryTables(db)
  const title = text(input.title, 200)
  if (!title) throw new LibraryError('Enter the book\'s title.')
  const copies = Math.floor(Number(input.copies ?? 1))
  if (!Number.isFinite(copies) || copies < 0 || copies > 10000) throw new LibraryError('Copies must be a number from 0 to 10,000.')
  const isbn = text(input.isbn, 20).replace(/[^0-9Xx]/g, '').toUpperCase()
  if (isbn && !(isbn.length === 10 || isbn.length === 13)) throw new LibraryError('An ISBN has 10 or 13 digits.')
  const fields = [title, text(input.author, 120), isbn, text(input.category, 60), text(input.subject, 80), text(input.classLevel, 40), copies, text(input.shelf, 40)]
  const stamp = now()
  if (input.id) {
    const current = await bookOf(db, tenantId, String(input.id))
    if (!current) throw new LibraryError('Book not found.', 404)
    if (copies < current.out) throw new LibraryError(`${current.out} cop${current.out === 1 ? 'y is' : 'ies are'} out on loan, so the school has at least that many.`)
    await db.prepare(`UPDATE school_library_books SET title = ?, author = ?, isbn = ?, category = ?, subject = ?, class_level = ?, copies = ?, shelf = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`)
      .bind(...fields, stamp, current.id, tenantId).run()
    return bookOf(db, tenantId, current.id)
  }
  // The same ISBN again adds copies to the book already there.
  if (isbn) {
    const same = await db.prepare(`SELECT id FROM school_library_books WHERE tenant_id = ? AND isbn = ? AND archived = 0 LIMIT 1`).bind(tenantId, isbn).first() as Record<string, any> | null
    if (same) {
      await db.prepare(`UPDATE school_library_books SET copies = copies + ?, updated_at = ? WHERE id = ?`).bind(Math.max(1, copies), stamp, same.id).run()
      return bookOf(db, tenantId, String(same.id))
    }
  }
  const id = newId('lbk')
  await db.prepare(`INSERT INTO school_library_books (id, tenant_id, title, author, isbn, category, subject, class_level, copies, shelf, archived, added_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`)
    .bind(id, tenantId, ...fields, by, stamp, stamp).run()
  return bookOf(db, tenantId, id)
}

/** Take a book off the shelves (kept, with its history). Not while copies are out. */
export async function archiveBook(db: D1Database, tenantId: string, bookId: string, archived = true) {
  await ensureLibraryTables(db)
  const book = await bookOf(db, tenantId, bookId)
  if (!book) throw new LibraryError('Book not found.', 404)
  if (archived && book.out) throw new LibraryError('Some copies are still out on loan. Take them back first.', 409)
  await db.prepare(`UPDATE school_library_books SET archived = ?, updated_at = ? WHERE id = ?`).bind(archived ? 1 : 0, now(), bookId).run()
  return bookOf(db, tenantId, bookId)
}

/** Lend a copy to one of the school's students or staff. */
export async function lendBook(db: D1Database, tenantId: string, input: { bookId: string, borrower: { id: string, name: string, role: string }, dueOn?: string, days?: number }, by: string) {
  await ensureLibraryTables(db)
  const book = await bookOf(db, tenantId, input.bookId)
  if (!book || book.archived) throw new LibraryError('Book not found.', 404)
  if (book.available <= 0) throw new LibraryError(`Every copy of "${book.title}" is out on loan.`, 409)
  const held = await db.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN book_id = ? THEN 1 ELSE 0 END) AS same, SUM(CASE WHEN due_on < ? THEN 1 ELSE 0 END) AS late FROM school_library_loans WHERE tenant_id = ? AND borrower_id = ? AND status = 'out'`)
    .bind(book.id, today(), tenantId, input.borrower.id).first() as Record<string, any>
  if (Number(held?.same || 0)) throw new LibraryError(`${input.borrower.name} already has a copy of this book.`, 409)
  if (Number(held?.late || 0)) throw new LibraryError(`${input.borrower.name} has an overdue book. It must come back first.`, 409)
  if (Number(held?.n || 0) >= MAX_LOANS_PER_BORROWER) throw new LibraryError(`${input.borrower.name} already has ${MAX_LOANS_PER_BORROWER} books out.`, 409)
  const day = today()
  const dueOn = input.dueOn ? dayOf(input.dueOn, addDays(day, DEFAULT_LOAN_DAYS)) : addDays(day, Math.min(120, Math.max(1, Math.floor(Number(input.days) || DEFAULT_LOAN_DAYS))))
  if (dueOn < day) throw new LibraryError('The return date cannot be in the past.')
  const id = newId('lln')
  await db.prepare(`INSERT INTO school_library_loans (id, tenant_id, book_id, borrower_id, borrower_name, borrower_role, borrowed_on, due_on, status, issued_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'out', ?, ?)`)
    .bind(id, tenantId, book.id, input.borrower.id, text(input.borrower.name, 120), text(input.borrower.role, 30), day, dueOn, by, now()).run()
  return loanOf(db, tenantId, id)
}

async function loanOf(db: D1Database, tenantId: string, loanId: string) {
  const row = await db.prepare(`SELECT ${LOAN_COLUMNS} FROM school_library_loans l WHERE l.id = ? AND l.tenant_id = ?`).bind(loanId, tenantId).first() as Record<string, any> | null
  return row ? mapLoan(row) : null
}

/** A loan comes back in good order, damaged, or not at all (lost), with any charge the school sets. */
export async function closeLoan(db: D1Database, tenantId: string, loanId: string, input: { condition?: string, charge?: unknown, note?: string }, by: string) {
  await ensureLibraryTables(db)
  const loan = await loanOf(db, tenantId, loanId)
  if (!loan) throw new LibraryError('Loan not found.', 404)
  if (loan.status !== 'out') throw new LibraryError('This book has already been returned.', 409)
  const condition = ['good', 'damaged', 'lost'].includes(String(input.condition)) ? String(input.condition) : 'good'
  const naira = Number(String(input.charge ?? '').replace(/[₦,\s]/g, '') || 0)
  if (!Number.isFinite(naira) || naira < 0 || naira > 10_000_000) throw new LibraryError('Enter the charge in naira, or leave it empty.')
  const status = condition === 'good' ? 'returned' : condition
  await db.prepare(`UPDATE school_library_loans SET status = ?, returned_on = ?, charge_cents = ?, note = ?, returned_by = ? WHERE id = ? AND status = 'out'`)
    .bind(status, condition === 'lost' ? null : today(), Math.round(naira * 100), text(input.note, 300), by, loanId).run()
  // A lost copy leaves the shelves for good.
  if (condition === 'lost') await db.prepare(`UPDATE school_library_books SET copies = MAX(0, copies - 1), updated_at = ? WHERE id = ?`).bind(now(), loan.bookId).run()
  return loanOf(db, tenantId, loanId)
}

export async function markChargePaid(db: D1Database, tenantId: string, loanId: string, paid = true) {
  await ensureLibraryTables(db)
  const loan = await loanOf(db, tenantId, loanId)
  if (!loan) throw new LibraryError('Loan not found.', 404)
  if (!loan.chargeCents) throw new LibraryError('There is no charge on this loan.', 400)
  await db.prepare(`UPDATE school_library_loans SET charge_paid = ? WHERE id = ?`).bind(paid ? 1 : 0, loanId).run()
  return loanOf(db, tenantId, loanId)
}

/** Loans for the desk: out now (overdue first), or a borrower's history. Bounded. */
export async function listLoans(db: D1Database, tenantId: string, options: { status?: 'out' | 'overdue' | 'closed' | 'charges', borrowerId?: string, borrowerIds?: string[], limit?: number } = {}) {
  await ensureLibraryTables(db)
  const limit = Math.min(300, Math.max(1, Math.floor(Number(options.limit) || 200)))
  const ids = options.borrowerIds?.length ? options.borrowerIds.slice(0, 20) : options.borrowerId ? [options.borrowerId] : []
  const clauses = [`l.tenant_id = ?`]
  const binds: unknown[] = [tenantId]
  if (ids.length) { clauses.push(`l.borrower_id IN (${ids.map(() => '?').join(', ')})`); binds.push(...ids) }
  if (options.status === 'out') clauses.push(`l.status = 'out'`)
  if (options.status === 'overdue') { clauses.push(`l.status = 'out' AND l.due_on < ?`); binds.push(today()) }
  if (options.status === 'closed') clauses.push(`l.status != 'out'`)
  if (options.status === 'charges') clauses.push(`l.charge_cents > 0 AND l.charge_paid = 0`)
  const order = options.status === 'out' || options.status === 'overdue' ? 'l.due_on, l.borrower_name' : 'l.borrowed_on DESC'
  const rows = await db.prepare(`SELECT ${LOAN_COLUMNS} FROM school_library_loans l WHERE ${clauses.join(' AND ')} ORDER BY ${order} LIMIT ?`).bind(...binds, limit).all()
  return ((rows.results || []) as Record<string, any>[]).map(row => mapLoan(row))
}

/** The library at a glance: loans out, overdue, lost this year, charges unpaid, and the most borrowed books this year. */
export async function libraryReport(db: D1Database, tenantId: string) {
  await ensureLibraryTables(db)
  const yearAgo = addDays(today(), -365)
  const [open, year, popular, books] = await db.batch([
    // Loans out now (any age), by the status index.
    db.prepare(`SELECT COUNT(*) AS out_now, SUM(CASE WHEN due_on < ? THEN 1 ELSE 0 END) AS overdue FROM school_library_loans WHERE tenant_id = ? AND status = 'out'`).bind(today(), tenantId),
    // This year's loans, by the borrowed-on index.
    db.prepare(`SELECT COUNT(*) AS loans, SUM(CASE WHEN status = 'lost' THEN 1 ELSE 0 END) AS lost, SUM(CASE WHEN status = 'damaged' THEN 1 ELSE 0 END) AS damaged,
      SUM(CASE WHEN charge_paid = 0 THEN charge_cents ELSE 0 END) AS charges_unpaid FROM school_library_loans WHERE tenant_id = ? AND borrowed_on >= ?`).bind(tenantId, yearAgo),
    db.prepare(`SELECT l.book_id, (SELECT title FROM school_library_books b WHERE b.id = l.book_id) AS title, COUNT(*) AS n FROM school_library_loans l
      WHERE l.tenant_id = ? AND l.borrowed_on >= ? GROUP BY l.book_id ORDER BY n DESC LIMIT 10`).bind(tenantId, yearAgo),
    db.prepare(`SELECT COUNT(*) AS titles, COALESCE(SUM(copies), 0) AS copies FROM school_library_books WHERE tenant_id = ? AND archived = 0`).bind(tenantId),
  ])
  const o = ((open.results || [])[0] || {}) as Record<string, any>
  const t = ((year.results || [])[0] || {}) as Record<string, any>
  const b = ((books.results || [])[0] || {}) as Record<string, any>
  return {
    titles: Number(b.titles || 0), copies: Number(b.copies || 0), loansThisYear: Number(t.loans || 0), outNow: Number(o.out_now || 0), overdue: Number(o.overdue || 0),
    lostThisYear: Number(t.lost || 0), damagedThisYear: Number(t.damaged || 0), chargesUnpaidCents: Number(t.charges_unpaid || 0),
    popular: ((popular.results || []) as Record<string, any>[]).map(row => ({ bookId: String(row.book_id), title: String(row.title || ''), loans: Number(row.n || 0) })),
  }
}
