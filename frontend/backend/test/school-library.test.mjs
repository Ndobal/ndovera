// The school library: books and loans per school, lent to the school's own students and staff,
// returns (good, damaged, lost) with charges, the report, and loans seen by students and parents.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'library-test-secret'
let generation = 0
const PEOPLE = {
  librarian: ['lib-1', 'lib@a.test', 'librarian', 'school-a', 'Mrs Books'],
  teacher: ['t-1', 'teach@a.test', 'teacher', 'school-a', 'Mr Teacher'],
  ada: ['s-ada', 'ada@a.test', 'student', 'school-a', 'Ada Obi'],
  bola: ['s-bola', 'bola@a.test', 'student', 'school-a', 'Bola Ade'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  otherLibrarian: ['lib-2', 'lib@b.test', 'librarian', 'school-b', 'Other Librarian'],
  otherStudent: ['s-b', 'kid@b.test', 'student', 'school-b', 'Other Kid'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?library=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE tenants (id TEXT PRIMARY KEY, school_name TEXT); INSERT INTO tenants VALUES ('school-a', 'A'), ('school-b', 'B');
    CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'p-1', 's-ada', 'school-a', 'x');`)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active' })).run()
  }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), { APP_DB: db, JWT_SECRET: SECRET }, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call }
}

test('the librarian adds books, lends them to the school\'s own people, and takes them back good, damaged or lost', async () => {
  const { db, call } = await setup()
  assert.equal((await call('teacher', 'POST', '/api/school-library/books', { title: 'Things Fall Apart' })).status, 403)
  assert.equal((await call('librarian', 'POST', '/api/school-library/books', { title: '' })).status, 400)
  assert.equal((await call('librarian', 'POST', '/api/school-library/books', { title: 'X', isbn: '123' })).status, 400)
  const novel = (await call('librarian', 'POST', '/api/school-library/books', { title: 'Things Fall Apart', author: 'Chinua Achebe', isbn: '978-0-385-47454-2', copies: 1, category: 'Literature' })).body.book
  assert.deepEqual([novel.copies, novel.available], [1, 1])
  // The same ISBN again adds a copy to the same book.
  const again = (await call('librarian', 'POST', '/api/school-library/books', { title: 'Things Fall Apart', isbn: '9780385474542', copies: 1 })).body.book
  assert.deepEqual([again.id, again.copies], [novel.id, 2])
  const maths = (await call('librarian', 'POST', '/api/school-library/books', { title: 'New General Mathematics', copies: 1 })).body.book

  // Everyone in the school browses; another school sees nothing of it.
  assert.equal((await call('ada', 'GET', '/api/school-library/books?q=achebe')).body.books.length, 1)
  assert.equal((await call('otherStudent', 'GET', '/api/school-library/books')).body.books.length, 0)
  assert.equal((await call('otherLibrarian', 'POST', '/api/school-library/loans', { bookId: novel.id, borrowerId: 's-b' })).status, 404, 'not their book')
  assert.equal((await call('librarian', 'POST', '/api/school-library/loans', { bookId: novel.id, borrowerId: 's-b' })).status, 400, 'not their student')

  // Lend: copies, no second copy of the same book.
  const loan = await call('librarian', 'POST', '/api/school-library/loans', { bookId: novel.id, borrowerId: 's-ada', days: 7 })
  assert.equal(loan.status, 201, JSON.stringify(loan.body))
  assert.equal(loan.body.loan.borrowerName, 'Ada Obi')
  assert.equal((await call('librarian', 'POST', '/api/school-library/loans', { bookId: novel.id, borrowerId: 's-ada' })).status, 409)
  assert.equal((await call('librarian', 'POST', '/api/school-library/loans', { bookId: novel.id, borrowerId: 's-bola' })).status, 201)
  const full = await call('librarian', 'POST', '/api/school-library/loans', { bookId: novel.id, borrowerId: 't-1' })
  assert.equal(full.status, 409)
  assert.match(full.body.error, /Every copy/)
  assert.equal((await call('librarian', 'POST', `/api/school-library/books/${novel.id}/archive`, {})).status, 409, 'not while copies are out')

  // Overdue: a borrower with a late book borrows nothing more until it is back.
  db.db.prepare(`UPDATE school_library_loans SET due_on = '2020-01-01' WHERE id = ?`).run(loan.body.loan.id)
  assert.equal((await call('librarian', 'POST', '/api/school-library/loans', { bookId: maths.id, borrowerId: 's-ada' })).status, 409)
  const overdue = (await call('librarian', 'GET', '/api/school-library/loans?status=overdue')).body.loans
  assert.equal(overdue.length, 1)
  assert.ok(overdue[0].overdueDays > 0)

  // Students see their own loans; the parent sees their child's.
  assert.equal((await call('ada', 'GET', '/api/school-library/mine')).body.loans.length, 1)
  assert.equal((await call('parent', 'GET', '/api/school-library/mine')).body.loans[0].borrowerName, 'Ada Obi')
  assert.equal((await call('bola', 'GET', '/api/school-library/mine')).body.loans[0].bookTitle, 'Things Fall Apart')

  // Back damaged with a ₦2,000 charge; lost with ₦5,000 (the copy leaves the shelf).
  const damaged = await call('librarian', 'POST', `/api/school-library/loans/${loan.body.loan.id}/return`, { condition: 'damaged', charge: '2,000', note: 'Torn cover' })
  assert.deepEqual([damaged.body.loan.status, damaged.body.loan.chargeCents], ['damaged', 200000])
  assert.equal((await call('librarian', 'POST', `/api/school-library/loans/${loan.body.loan.id}/return`, {})).status, 409)
  const bolaLoan = (await call('librarian', 'GET', '/api/school-library/loans?status=out')).body.loans[0]
  await call('librarian', 'POST', `/api/school-library/loans/${bolaLoan.id}/return`, { condition: 'lost', charge: 5000 })
  const after = (await call('librarian', 'GET', '/api/school-library/books?q=things')).body.books[0]
  assert.deepEqual([after.copies, after.out, after.available], [1, 0, 1])
  assert.equal((await call('librarian', 'GET', '/api/school-library/loans?status=charges')).body.loans.length, 2)
  await call('librarian', 'POST', `/api/school-library/loans/${loan.body.loan.id}/charge-paid`, {})

  const report = (await call('librarian', 'GET', '/api/school-library/report')).body.report
  assert.deepEqual([report.titles, report.copies, report.loansThisYear, report.outNow, report.lostThisYear, report.damagedThisYear, report.chargesUnpaidCents], [2, 2, 2, 0, 1, 1, 500000])
  assert.equal(report.popular[0].title, 'Things Fall Apart')
  assert.equal((await call('teacher', 'GET', '/api/school-library/report')).status, 403)
})

test('a borrower holds three books at most', async () => {
  const { call } = await setup()
  const ids = []
  for (let i = 0; i < 4; i += 1) ids.push((await call('librarian', 'POST', '/api/school-library/books', { title: `Book ${i}` })).body.book.id)
  for (let i = 0; i < 3; i += 1) assert.equal((await call('librarian', 'POST', '/api/school-library/loans', { bookId: ids[i], borrowerId: 's-ada' })).status, 201)
  const fourth = await call('librarian', 'POST', '/api/school-library/loans', { bookId: ids[3], borrowerId: 's-ada' })
  assert.equal(fourth.status, 409)
  assert.match(fourth.body.error, /already has 3 books/)
})

test('library lists read by index: the shelf, the desk, a borrower and the copies out', async () => {
  const db = new D1Shim()
  const plan = sql => db.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(row => row.detail).join('\n')
  // The tables and indexes exactly as the module makes them.
  const { ensureLibraryTables } = await import('./build/schoolLibrary.mjs')
  await ensureLibraryTables(db)
  assert.match(plan(`SELECT id FROM school_library_books b WHERE b.tenant_id = 't' AND b.archived = 0 ORDER BY b.title COLLATE NOCASE LIMIT 101`), /idx_library_books_tenant_title/)
  assert.match(plan(`SELECT id FROM school_library_loans l WHERE l.tenant_id = 't' AND l.status = 'out' ORDER BY l.due_on LIMIT 200`), /idx_library_loans_tenant_status/)
  assert.match(plan(`SELECT id FROM school_library_loans l WHERE l.tenant_id = 't' AND l.borrower_id IN ('a', 'b') LIMIT 60`), /idx_library_loans_borrower/)
  assert.match(plan(`SELECT COUNT(*) FROM school_library_loans l WHERE l.book_id = 'x' AND l.status = 'out'`), /COVERING INDEX idx_library_loans_book/)
})
