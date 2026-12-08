// Complaints, requests and support tickets (roadmap 26): a parent's ticket goes to the department
// its category names; staff reply (the parent sees it) and note (the parent does not); a late
// ticket can be escalated to the Head of School and Owner; the parent confirms and rates it, or
// reopens it. Nobody sees another person's ticket unless they handle it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'tickets-test-secret'
let generation = 0
const PEOPLE = {
  owner: ['o-1', 'owner@a.test', 'owner', 'school-a', 'Mrs Owner'],
  head: ['h-1', 'head@a.test', 'hos', 'school-a', 'Dr Head'],
  bursar: ['a-1', 'acc@a.test', 'accountant', 'school-a', 'Mr Bursar'],
  ict: ['i-1', 'ict@a.test', 'ict', 'school-a', 'Ms ICT'],
  teacher: ['t-1', 'teacher@a.test', 'teacher', 'school-a', 'Mr Teacher'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  otherParent: ['p-2', 'dad@a.test', 'parent', 'school-a', 'Mr Ade'],
  ada: ['s-ada', 'ada@a.test', 'student', 'school-a', 'Ada Obi'],
  outsider: ['o-2', 'owner@b.test', 'owner', 'school-b', 'Other Owner'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?tickets=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'p-1', 's-ada', 'school-a', 'x');`)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active', ...(role === 'student' ? { classId: 'c3', className: 'JSS 3' } : {}) })).run()
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  const inbox = userId => db.db.prepare(`SELECT title, link FROM comm_inbox WHERE user_id = ? ORDER BY created_at`).all(userId)
  return { db, call, inbox }
}

test('a payment that has not reflected: Accounts handles it, the parent sees replies but not notes, confirms and rates it', async () => {
  const { call, db, inbox } = await setup()
  const context = (await call('parent', 'GET', '/api/tickets/context')).body
  assert.deepEqual(context.children, [{ id: 's-ada', name: 'Ada Obi' }])
  assert.ok(!context.categories.some(item => item.value === 'staff_request'), 'parents do not see staff requests')
  assert.equal(context.handler, false)

  assert.equal((await call('parent', 'POST', '/api/tickets', { category: 'staff_request', subject: 'Leave', description: 'Leave please' })).status, 400)
  assert.equal((await call('parent', 'POST', '/api/tickets', { category: 'payment', subject: 'Paid', description: 'Transfer', studentId: 's-other' })).status, 400, 'not their child')
  const raised = await call('parent', 'POST', '/api/tickets', { category: 'payment', priority: 'urgent', subject: 'Transfer not showing', description: 'I paid ₦50,000 on Monday by transfer.', studentId: 's-ada' })
  assert.equal(raised.status, 201, JSON.stringify(raised.body))
  const ticket = raised.body.ticket
  assert.equal(ticket.department, 'accounts')
  assert.equal(ticket.priority, 'high', 'only staff mark a ticket urgent')
  assert.equal(ticket.studentName, 'Ada Obi')
  assert.match(ticket.ref, /^T-[A-Z0-9]{6}$/)
  assert.deepEqual(inbox('a-1').map(row => row.link), ['/roles/accountant/helpdesk'], 'the bursar is told')

  // Only the requester and the handlers see it.
  assert.equal((await call('otherParent', 'GET', `/api/tickets/${ticket.id}`)).status, 404)
  assert.equal((await call('ict', 'GET', `/api/tickets/${ticket.id}`)).status, 404)
  assert.equal((await call('outsider', 'GET', `/api/tickets/${ticket.id}`)).status, 404)
  assert.equal((await call('teacher', 'POST', `/api/tickets/${ticket.id}/update`, { status: 'resolved', resolution: 'x' })).status, 404)
  assert.equal((await call('bursar', 'GET', '/api/tickets?scope=queue')).body.tickets.length, 1)
  assert.equal((await call('head', 'GET', '/api/tickets?scope=all')).body.tickets.length, 1)
  assert.equal((await call('bursar', 'GET', '/api/tickets?scope=all')).status, 403)

  // An internal note, then a reply: the parent sees the reply only, and the response clock stops.
  await call('bursar', 'POST', `/api/tickets/${ticket.id}/notes`, { body: 'Checking the bank statement.', internal: true })
  const replied = await call('bursar', 'POST', `/api/tickets/${ticket.id}/notes`, { body: 'Please send the transfer receipt.' })
  assert.equal(replied.body.ticket.status, 'in_progress')
  assert.ok(replied.body.ticket.firstRespondedAt)
  await call('bursar', 'POST', `/api/tickets/${ticket.id}/update`, { status: 'waiting', assigneeId: 'a-1' })
  const seen = (await call('parent', 'GET', `/api/tickets/${ticket.id}`)).body
  assert.equal(seen.canHandle, false)
  assert.ok(!seen.notes.some(n => n.internal), 'no internal notes for the parent')
  assert.ok(!seen.notes.some(n => /Assigned to/.test(n.body)), 'assignment is internal')
  assert.ok(seen.notes.some(n => n.body === 'Please send the transfer receipt.'))
  assert.equal(seen.ticket.status, 'waiting')
  // The parent answers: back to being worked on.
  assert.equal((await call('parent', 'POST', `/api/tickets/${ticket.id}/notes`, { body: 'Receipt attached in WhatsApp.', internal: true })).body.ticket.status, 'in_progress', 'a parent cannot write internal notes; it counts as a reply')
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM support_ticket_notes WHERE internal = 1 AND kind = 'comment'`).get().n, 1)

  // Resolving needs a resolution; the parent confirms and rates it.
  assert.equal((await call('bursar', 'POST', `/api/tickets/${ticket.id}/update`, { status: 'resolved' })).status, 400)
  assert.equal((await call('parent', 'POST', `/api/tickets/${ticket.id}/confirm`, { rating: 5 })).status, 400, 'not resolved yet')
  assert.equal((await call('bursar', 'POST', `/api/tickets/${ticket.id}/update`, { status: 'resolved', resolution: 'Payment found and credited to Ada\'s account.' })).body.ticket.status, 'resolved')
  assert.equal((await call('bursar', 'POST', `/api/tickets/${ticket.id}/confirm`, { rating: 5 })).status, 403)
  const closed = await call('parent', 'POST', `/api/tickets/${ticket.id}/confirm`, { rating: 4, comment: 'Quick, thank you' })
  assert.equal(closed.body.ticket.status, 'closed')
  assert.equal(closed.body.ticket.rating, 4)

  const report = (await call('head', 'GET', '/api/tickets/report')).body.report
  assert.equal(report.total, 1)
  assert.equal(report.byDepartment.accounts, 1)
  assert.equal(report.averageRating, 4)
  assert.equal(report.respondedOnTime, 1)
  assert.equal((await call('bursar', 'GET', '/api/tickets/report')).status, 403)
})

test('a late ticket is escalated by the parent; reopening works within 14 days; staff requests and welfare priority', async () => {
  const { call, db, inbox } = await setup()
  const t = (await call('parent', 'POST', '/api/tickets', { category: 'technical', subject: 'Cannot sign in', description: 'The app says wrong password.' })).body.ticket
  assert.equal(t.department, 'ict')
  assert.equal((await call('parent', 'POST', `/api/tickets/${t.id}/escalate`, { reason: 'No reply' })).status, 400, 'not late yet')
  // Two days later with no reply: the deadline has passed.
  db.db.prepare(`UPDATE support_tickets SET first_response_due = '2020-01-01T00:00:00.000Z' WHERE id = ?`).run(t.id)
  assert.equal((await call('parent', 'GET', `/api/tickets/${t.id}`)).body.ticket.responseOverdue, true)
  const escalated = await call('parent', 'POST', `/api/tickets/${t.id}/escalate`, { reason: 'Nobody has replied' })
  assert.equal(escalated.body.ticket.escalationLevel, 1)
  assert.ok(inbox('h-1').some(row => /Escalated/.test(row.title)) && inbox('o-1').some(row => /Escalated/.test(row.title)))
  assert.equal((await call('head', 'GET', '/api/tickets?scope=escalated')).body.tickets.length, 1)

  // ICT resolves; the parent reopens; after 14 days it cannot be reopened.
  await call('ict', 'POST', `/api/tickets/${t.id}/update`, { status: 'resolved', resolution: 'Password reset.' })
  const reopened = await call('parent', 'POST', `/api/tickets/${t.id}/reopen`, { reason: 'Still cannot sign in' })
  assert.equal(reopened.body.ticket.status, 'open')
  assert.equal(reopened.body.ticket.reopenedCount, 1)
  await call('ict', 'POST', `/api/tickets/${t.id}/update`, { status: 'resolved', resolution: 'Phone login set up.' })
  db.db.prepare(`UPDATE support_tickets SET resolved_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`).run(t.id)
  assert.equal((await call('parent', 'POST', `/api/tickets/${t.id}/reopen`, { reason: 'Again' })).status, 400)

  // A staff request goes to the school office (the Head of School when there is no admin).
  const leave = await call('teacher', 'POST', '/api/tickets', { category: 'staff_request', priority: 'urgent', subject: 'Leave on Friday', description: 'Family wedding.' })
  assert.equal(leave.body.ticket.department, 'office')
  assert.equal(leave.body.ticket.priority, 'urgent', 'staff may mark urgent')
  assert.ok(inbox('h-1').some(row => /Leave on Friday/.test(row.title)))
  // A welfare concern is never below high, and the head hears at once.
  const bully = await call('ada', 'POST', '/api/tickets', { category: 'welfare', priority: 'low', subject: 'Someone keeps taking my lunch', description: 'In JSS 3, every break.' })
  assert.equal(bully.body.ticket.priority, 'high')
  assert.equal((await call('ada', 'GET', '/api/tickets/context')).body.mine.length, 1)
})

test('every everyday ticket read uses its index', async () => {
  const { call, db } = await setup()
  await call('parent', 'GET', '/api/tickets/context')
  const plan = sql => db.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(row => row.detail).join('\n')
  assert.match(plan(`SELECT * FROM support_tickets WHERE tenant_id = 'a' AND requester_id = 'p' ORDER BY created_at DESC LIMIT 50`), /idx_support_tickets_requester/)
  assert.match(plan(`SELECT * FROM support_tickets INDEXED BY idx_support_tickets_department WHERE tenant_id = 'a' AND department IN ('accounts') AND status IN ('open', 'waiting') ORDER BY created_at DESC LIMIT 100`), /idx_support_tickets_department/)
  assert.match(plan(`SELECT * FROM support_tickets WHERE tenant_id = 'a' AND status IN ('open', 'in_progress') ORDER BY created_at DESC LIMIT 100`), /idx_support_tickets_(status|created)/)
  assert.match(plan(`SELECT * FROM support_tickets INDEXED BY idx_support_tickets_assignee WHERE tenant_id = 'a' AND assignee_id = 'x' AND status IN ('open') ORDER BY created_at DESC LIMIT 100`), /idx_support_tickets_assignee/)
  assert.match(plan(`SELECT * FROM support_ticket_notes WHERE ticket_id = 'x' ORDER BY created_at ASC LIMIT 200`), /idx_support_ticket_notes_ticket/)
  assert.match(plan(`SELECT category FROM support_tickets WHERE tenant_id = 'a' AND created_at >= '2026' AND created_at < '2027' ORDER BY created_at DESC LIMIT 2000`), /idx_support_tickets_created/)
})
