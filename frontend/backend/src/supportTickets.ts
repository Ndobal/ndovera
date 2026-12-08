// Complaints, requests and support tickets (roadmap module 26).
//
// Parents, students and staff raise a ticket under a category; the category decides the
// department that handles it (Accounts, ICT, the clinic…). Handlers reply (the person sees it),
// write internal notes (staff only), assign it, change its priority, and resolve it with a
// resolution. Each priority has a first-response and a resolution deadline; a late ticket can be
// escalated to the Head of School and Owner, who see every ticket and the report. The person who
// raised it confirms the resolution with a satisfaction rating, or reopens it.
//
// Every list is bounded and read by index; overdue is worked out when a ticket is read (no cron).

export const TICKET_LEADERS = ['owner', 'hos']

export const DEPARTMENTS: Record<string, { label: string, roles: string[] }> = {
  accounts: { label: 'Accounts', roles: ['accountant', 'bursar'] },
  academics: { label: 'Teaching and results', roles: ['principal', 'viceprincipal', 'headteacher', 'examofficer'] },
  ict: { label: 'ICT and technical support', roles: ['ict', 'ict_manager'] },
  transport: { label: 'Transport', roles: ['transport'] },
  health: { label: 'Clinic', roles: ['clinic'] },
  welfare: { label: 'Welfare and discipline', roles: ['principal', 'viceprincipal', 'headteacher'] },
  facilities: { label: 'Facilities and supplies', roles: ['storekeeper', 'admin'] },
  office: { label: 'School office', roles: ['admin'] },
}

export const CATEGORIES: Record<string, { label: string, department: string, staffOnly?: boolean, minPriority?: string }> = {
  payment: { label: 'A payment has not reflected', department: 'accounts' },
  fees: { label: 'Fees, invoices or receipts', department: 'accounts' },
  results: { label: 'Results or scores', department: 'academics' },
  teaching: { label: 'Teaching or classwork', department: 'academics' },
  technical: { label: 'Ndovera app or sign-in problem', department: 'ict' },
  transport: { label: 'School bus', department: 'transport' },
  health: { label: 'Health or the sick bay', department: 'health' },
  welfare: { label: 'Bullying, behaviour or safety', department: 'welfare', minPriority: 'high' },
  facilities: { label: 'Buildings, equipment or supplies', department: 'facilities' },
  staff_request: { label: 'Staff request (leave, materials, approvals)', department: 'office', staffOnly: true },
  other: { label: 'Something else', department: 'office' },
}

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const
/** Hours to the first reply and to resolution, by priority. */
export const DEADLINE_HOURS: Record<string, { response: number, resolve: number }> = {
  urgent: { response: 4, resolve: 24 },
  high: { response: 24, resolve: 72 },
  normal: { response: 48, resolve: 168 },
  low: { response: 72, resolve: 336 },
}
export const STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'] as const
const ACTIVE = ['open', 'in_progress', 'waiting']
const REOPEN_DAYS = 14
const LIST_LIMIT = 100
const REPORT_LIMIT = 2000

export class TicketError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

export type TicketViewer = { id: string, name: string, role: string, roles: string[], leader: boolean, departments: string[], staff: boolean }

const nowIso = () => new Date().toISOString()
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const text = (value: unknown, limit = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const longText = (value: unknown, limit = 4000) => String(value ?? '').replace(/\r/g, '').trim().slice(0, limit)
const addHours = (iso: string, hours: number) => new Date(Date.parse(iso) + hours * 3600_000).toISOString()
const rank = (priority: string) => PRIORITIES.indexOf(priority as any)

/** The departments a person handles, from their roles. */
export function departmentsFor(roles: string[]) {
  return Object.entries(DEPARTMENTS).filter(([, dept]) => dept.roles.some(role => roles.includes(role))).map(([key]) => key)
}

const ready = new WeakSet<object>()
export async function ensureTicketTables(db: D1Database) {
  if (ready.has(db as object)) return
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, ref TEXT NOT NULL, requester_id TEXT NOT NULL, requester_name TEXT, requester_role TEXT,
      student_id TEXT, student_name TEXT, category TEXT NOT NULL, department TEXT NOT NULL, priority TEXT NOT NULL, subject TEXT NOT NULL, description TEXT,
      status TEXT NOT NULL DEFAULT 'open', assignee_id TEXT, assignee_name TEXT, escalation_level INTEGER NOT NULL DEFAULT 0, escalated_at TEXT, escalation_reason TEXT,
      first_response_due TEXT, first_responded_at TEXT, resolve_due TEXT, resolved_at TEXT, resolution TEXT, closed_at TEXT, reopened_count INTEGER NOT NULL DEFAULT 0,
      rating INTEGER, rating_comment TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_support_tickets_requester ON support_tickets(tenant_id, requester_id, created_at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_support_tickets_department ON support_tickets(tenant_id, department, status, created_at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(tenant_id, status, created_at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_support_tickets_assignee ON support_tickets(tenant_id, assignee_id, status)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_support_tickets_created ON support_tickets(tenant_id, created_at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS support_ticket_notes (
      id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL, tenant_id TEXT NOT NULL, author_id TEXT, author_name TEXT, author_side TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'comment', internal INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL, created_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_support_ticket_notes_ticket ON support_ticket_notes(ticket_id, created_at)`),
  ])
  ready.add(db as object)
}

export function mapTicket(row: Record<string, any>, at = new Date()) {
  const status = String(row.status || 'open')
  const active = ACTIVE.includes(status)
  const now = at.toISOString()
  return {
    id: String(row.id), ref: String(row.ref), requesterId: String(row.requester_id), requesterName: String(row.requester_name || ''), requesterRole: String(row.requester_role || ''),
    studentId: String(row.student_id || ''), studentName: String(row.student_name || ''),
    category: String(row.category), categoryLabel: CATEGORIES[String(row.category)]?.label || 'Something else',
    department: String(row.department), departmentLabel: DEPARTMENTS[String(row.department)]?.label || 'School office',
    priority: String(row.priority), subject: String(row.subject || ''), description: String(row.description || ''), status,
    assigneeId: String(row.assignee_id || ''), assigneeName: String(row.assignee_name || ''),
    escalationLevel: Number(row.escalation_level || 0), escalatedAt: row.escalated_at || null, escalationReason: String(row.escalation_reason || ''),
    firstResponseDue: row.first_response_due || null, firstRespondedAt: row.first_responded_at || null, resolveDue: row.resolve_due || null,
    resolvedAt: row.resolved_at || null, resolution: String(row.resolution || ''), closedAt: row.closed_at || null, reopenedCount: Number(row.reopened_count || 0),
    rating: row.rating == null ? null : Number(row.rating), ratingComment: String(row.rating_comment || ''),
    responseOverdue: active && !row.first_responded_at && Boolean(row.first_response_due) && now > String(row.first_response_due),
    resolveOverdue: active && Boolean(row.resolve_due) && now > String(row.resolve_due),
    createdAt: String(row.created_at), updatedAt: String(row.updated_at),
  }
}
export type Ticket = ReturnType<typeof mapTicket>

/** Can this person work on the ticket (reply, note, assign, resolve)? */
export function canHandle(ticket: { department: string, assigneeId: string }, viewer: TicketViewer) {
  return viewer.leader || viewer.departments.includes(ticket.department) || (Boolean(ticket.assigneeId) && ticket.assigneeId === viewer.id)
}

async function loadRow(db: D1Database, tenantId: string, id: string) {
  await ensureTicketTables(db)
  const row = await db.prepare(`SELECT * FROM support_tickets WHERE id = ? AND tenant_id = ?`).bind(String(id || ''), tenantId).first() as Record<string, any> | null
  if (!row) throw new TicketError('Ticket not found.', 404)
  return row
}

async function visibleTicket(db: D1Database, tenantId: string, id: string, viewer: TicketViewer) {
  const ticket = mapTicket(await loadRow(db, tenantId, id))
  const handler = canHandle(ticket, viewer)
  if (!handler && ticket.requesterId !== viewer.id) throw new TicketError('Ticket not found.', 404)
  return { ticket, handler }
}

function note(db: D1Database, tenantId: string, ticketId: string, author: { id: string, name: string }, side: 'requester' | 'staff' | 'system', body: string, kind = 'comment', internal = false, at = nowIso()) {
  return db.prepare(`INSERT INTO support_ticket_notes (id, ticket_id, tenant_id, author_id, author_name, author_side, kind, internal, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(newId('stn'), ticketId, tenantId, author.id, author.name, side, kind, internal ? 1 : 0, body.slice(0, 4000), at)
}

export async function createTicket(db: D1Database, tenantId: string, requester: TicketViewer, input: Record<string, any>, student: { id: string, name: string } | null = null, at = new Date()) {
  await ensureTicketTables(db)
  const category = CATEGORIES[String(input.category)] ? String(input.category) : ''
  if (!category) throw new TicketError('Choose what the ticket is about.')
  if (CATEGORIES[category].staffOnly && !requester.staff) throw new TicketError('Staff requests are for members of staff.')
  const subject = text(input.subject, 160)
  if (subject.length < 3) throw new TicketError('Give the ticket a short title.')
  const description = longText(input.description, 4000)
  if (description.length < 5) throw new TicketError('Describe the problem or request.')
  let priority = (PRIORITIES as readonly string[]).includes(String(input.priority)) ? String(input.priority) : 'normal'
  // Only staff mark a ticket urgent; a welfare concern is never below high.
  if (priority === 'urgent' && !requester.staff) priority = 'high'
  const floor = CATEGORIES[category].minPriority
  if (floor && rank(priority) < rank(floor)) priority = floor
  const created = at.toISOString()
  const id = newId('tkt')
  const ref = `T-${id.slice(4, 10).toUpperCase()}`
  const deadlines = DEADLINE_HOURS[priority]
  await db.prepare(`INSERT INTO support_tickets (id, tenant_id, ref, requester_id, requester_name, requester_role, student_id, student_name, category, department, priority, subject, description,
    status, first_response_due, resolve_due, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`)
    .bind(id, tenantId, ref, requester.id, requester.name, requester.role, student?.id || null, student?.name || null, category, CATEGORIES[category].department, priority, subject, description,
      addHours(created, deadlines.response), addHours(created, deadlines.resolve), created, created).run()
  return mapTicket(await loadRow(db, tenantId, id), at)
}

export async function getTicket(db: D1Database, tenantId: string, id: string, viewer: TicketViewer, at = new Date()) {
  const { ticket, handler } = await visibleTicket(db, tenantId, id, viewer)
  const rows = ((await db.prepare(`SELECT * FROM support_ticket_notes WHERE ticket_id = ? ORDER BY created_at ASC LIMIT 200`).bind(ticket.id).all()).results || []) as Record<string, any>[]
  const notes = rows.filter(row => handler || !Number(row.internal)).map(row => ({
    id: String(row.id), authorName: String(row.author_name || ''), side: String(row.author_side), kind: String(row.kind), internal: Boolean(Number(row.internal)), body: String(row.body), createdAt: String(row.created_at),
  }))
  return { ticket: mapTicket(await loadRow(db, tenantId, id), at), notes, canHandle: handler, isRequester: ticket.requesterId === viewer.id }
}

export type ListScope = 'mine' | 'queue' | 'assigned' | 'all' | 'escalated'
export async function listTickets(db: D1Database, tenantId: string, viewer: TicketViewer, scope: ListScope, filter: { status?: string } = {}, at = new Date()) {
  await ensureTicketTables(db)
  const open = filter.status === 'closed' ? ['resolved', 'closed'] : filter.status && (STATUSES as readonly string[]).includes(filter.status) ? [filter.status] : ACTIVE
  const marks = (list: unknown[]) => list.map(() => '?').join(', ')
  let rows: Record<string, any>[] = []
  if (scope === 'mine') {
    rows = ((await db.prepare(`SELECT * FROM support_tickets WHERE tenant_id = ? AND requester_id = ? ORDER BY created_at DESC LIMIT 50`).bind(tenantId, viewer.id).all()).results || []) as Record<string, any>[]
  } else if (scope === 'assigned') {
    rows = ((await db.prepare(`SELECT * FROM support_tickets INDEXED BY idx_support_tickets_assignee WHERE tenant_id = ? AND assignee_id = ? AND status IN (${marks(open)}) ORDER BY created_at DESC LIMIT ?`).bind(tenantId, viewer.id, ...open, LIST_LIMIT).all()).results || []) as Record<string, any>[]
  } else if (scope === 'queue') {
    const departments = viewer.departments.slice(0, 8)
    if (!departments.length) return []
    rows = ((await db.prepare(`SELECT * FROM support_tickets INDEXED BY idx_support_tickets_department WHERE tenant_id = ? AND department IN (${marks(departments)}) AND status IN (${marks(open)}) ORDER BY created_at DESC LIMIT ?`)
      .bind(tenantId, ...departments, ...open, LIST_LIMIT).all()).results || []) as Record<string, any>[]
  } else {
    if (!viewer.leader) throw new TicketError('Only the Head of School or Owner see every ticket.', 403)
    rows = ((await db.prepare(`SELECT * FROM support_tickets WHERE tenant_id = ? AND status IN (${marks(open)})${scope === 'escalated' ? ' AND escalation_level > 0' : ''} ORDER BY created_at DESC LIMIT ?`)
      .bind(tenantId, ...open, LIST_LIMIT).all()).results || []) as Record<string, any>[]
  }
  return rows.map(row => mapTicket(row, at))
}

export async function addNote(db: D1Database, tenantId: string, id: string, viewer: TicketViewer, input: Record<string, any>, at = new Date()) {
  const { ticket, handler } = await visibleTicket(db, tenantId, id, viewer)
  const body = longText(input.body, 4000)
  if (!body) throw new TicketError('Write the message.')
  if (ticket.status === 'closed') throw new TicketError('This ticket is closed. Reopen it to add more.')
  const internal = Boolean(input.internal) && handler
  const fromRequester = ticket.requesterId === viewer.id && !internal
  const stamp = at.toISOString()
  const statements = [note(db, tenantId, ticket.id, viewer, fromRequester ? 'requester' : 'staff', body, 'comment', internal, stamp)]
  if (!fromRequester && !internal && handler) {
    // The first reply the person sees stops the response clock; an open ticket is now being worked on.
    statements.push(db.prepare(`UPDATE support_tickets SET first_responded_at = COALESCE(first_responded_at, ?), status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END, updated_at = ? WHERE id = ?`).bind(stamp, stamp, ticket.id))
  } else if (fromRequester && ticket.status === 'waiting') {
    statements.push(db.prepare(`UPDATE support_tickets SET status = 'in_progress', updated_at = ? WHERE id = ?`).bind(stamp, ticket.id))
  } else {
    statements.push(db.prepare(`UPDATE support_tickets SET updated_at = ? WHERE id = ?`).bind(stamp, ticket.id))
  }
  await db.batch(statements)
  return { ticket: mapTicket(await loadRow(db, tenantId, ticket.id), at), fromRequester, internal }
}

const STATUS_WORDS: Record<string, string> = { open: 'Open', in_progress: 'Being worked on', waiting: 'Waiting for your reply', resolved: 'Resolved', closed: 'Closed' }

/** A handler changes the status, priority, department or assignee, or resolves the ticket. */
export async function updateTicket(db: D1Database, tenantId: string, id: string, viewer: TicketViewer, input: Record<string, any>, assignee: { id: string, name: string } | null | undefined, at = new Date()) {
  const { ticket, handler } = await visibleTicket(db, tenantId, id, viewer)
  if (!handler) throw new TicketError('Only the department handling this ticket can change it.', 403)
  if (ticket.status === 'closed') throw new TicketError('This ticket is closed.')
  const stamp = at.toISOString()
  const sets: string[] = []
  const values: unknown[] = []
  const events: Array<{ body: string, internal: boolean }> = []
  if (input.priority !== undefined && input.priority !== ticket.priority) {
    const priority = String(input.priority)
    if (!(PRIORITIES as readonly string[]).includes(priority)) throw new TicketError('Choose a priority.')
    const deadlines = DEADLINE_HOURS[priority]
    sets.push('priority = ?', 'first_response_due = ?', 'resolve_due = ?')
    values.push(priority, addHours(ticket.createdAt, deadlines.response), addHours(ticket.createdAt, deadlines.resolve))
    events.push({ body: `Priority set to ${priority}.`, internal: true })
  }
  if (input.department !== undefined && input.department !== ticket.department) {
    const department = String(input.department)
    if (!DEPARTMENTS[department]) throw new TicketError('Choose a department.')
    sets.push('department = ?'); values.push(department)
    events.push({ body: `Passed to ${DEPARTMENTS[department].label}.`, internal: false })
  }
  if (assignee !== undefined && (assignee?.id || '') !== ticket.assigneeId) {
    sets.push('assignee_id = ?', 'assignee_name = ?'); values.push(assignee?.id || null, assignee?.name || null)
    events.push({ body: assignee ? `Assigned to ${assignee.name}.` : 'No longer assigned to anyone.', internal: true })
  }
  if (input.status !== undefined && input.status !== ticket.status) {
    const status = String(input.status)
    if (!['open', 'in_progress', 'waiting', 'resolved'].includes(status)) throw new TicketError('Choose a status.')
    if (status === 'resolved') {
      const resolution = longText(input.resolution, 2000)
      if (resolution.length < 3) throw new TicketError('Say how it was resolved.')
      sets.push('resolution = ?', 'resolved_at = ?', 'first_responded_at = COALESCE(first_responded_at, ?)'); values.push(resolution, stamp, stamp)
      events.push({ body: `Resolved: ${resolution}`, internal: false })
    } else {
      events.push({ body: `Status: ${STATUS_WORDS[status]}.`, internal: false })
    }
    sets.push('status = ?'); values.push(status)
  }
  if (!sets.length) return { ticket, events: [] }
  sets.push('updated_at = ?'); values.push(stamp)
  await db.batch([
    db.prepare(`UPDATE support_tickets SET ${sets.join(', ')} WHERE id = ?`).bind(...values, ticket.id),
    ...events.map(event => note(db, tenantId, ticket.id, viewer, 'staff', event.body, 'event', event.internal, stamp)),
  ])
  return { ticket: mapTicket(await loadRow(db, tenantId, ticket.id), at), events }
}

/** Escalate to the Head of School and Owner: the handler at any time; the person who raised it once it is late. */
export async function escalateTicket(db: D1Database, tenantId: string, id: string, viewer: TicketViewer, reasonInput: unknown, at = new Date()) {
  const { ticket, handler } = await visibleTicket(db, tenantId, id, viewer)
  if (!ACTIVE.includes(ticket.status)) throw new TicketError('Only an open ticket can be escalated.')
  if (ticket.escalationLevel >= 2) throw new TicketError('This ticket is already with the Owner and Head of School.')
  const mapped = mapTicket(await loadRow(db, tenantId, id), at)
  if (!handler && !(mapped.responseOverdue || mapped.resolveOverdue || mapped.reopenedCount > 0)) {
    throw new TicketError('You can escalate once the reply or resolution deadline has passed.')
  }
  const reason = text(reasonInput, 300)
  if (reason.length < 3) throw new TicketError('Say why it needs escalating.')
  const stamp = at.toISOString()
  await db.batch([
    db.prepare(`UPDATE support_tickets SET escalation_level = escalation_level + 1, escalated_at = ?, escalation_reason = ?, updated_at = ? WHERE id = ?`).bind(stamp, reason, stamp, ticket.id),
    note(db, tenantId, ticket.id, viewer, handler && ticket.requesterId !== viewer.id ? 'staff' : 'requester', `Escalated to the Head of School and Owner: ${reason}`, 'event', false, stamp),
  ])
  return mapTicket(await loadRow(db, tenantId, ticket.id), at)
}

/** The person who raised it confirms the resolution and rates it (1–5); the ticket closes. */
export async function confirmTicket(db: D1Database, tenantId: string, id: string, viewer: TicketViewer, input: Record<string, any>, at = new Date()) {
  const { ticket } = await visibleTicket(db, tenantId, id, viewer)
  if (ticket.requesterId !== viewer.id) throw new TicketError('Only the person who raised the ticket confirms it.', 403)
  if (ticket.status !== 'resolved') throw new TicketError('The ticket has not been resolved yet.')
  const rating = Math.round(Number(input.rating))
  if (!(rating >= 1 && rating <= 5)) throw new TicketError('Choose a rating from 1 to 5.')
  const stamp = at.toISOString()
  const comment = text(input.comment, 500)
  await db.batch([
    db.prepare(`UPDATE support_tickets SET status = 'closed', closed_at = ?, rating = ?, rating_comment = ?, updated_at = ? WHERE id = ?`).bind(stamp, rating, comment || null, stamp, ticket.id),
    note(db, tenantId, ticket.id, viewer, 'requester', `Confirmed resolved. Rating ${rating}/5${comment ? `: ${comment}` : '.'}`, 'event', false, stamp),
  ])
  return mapTicket(await loadRow(db, tenantId, ticket.id), at)
}

/** The person who raised it reopens a resolved ticket (within 14 days) when the problem is back. */
export async function reopenTicket(db: D1Database, tenantId: string, id: string, viewer: TicketViewer, reasonInput: unknown, at = new Date()) {
  const { ticket } = await visibleTicket(db, tenantId, id, viewer)
  if (ticket.requesterId !== viewer.id) throw new TicketError('Only the person who raised the ticket reopens it.', 403)
  if (!['resolved', 'closed'].includes(ticket.status) || !ticket.resolvedAt) throw new TicketError('Only a resolved ticket can be reopened.')
  if (at.getTime() - Date.parse(ticket.resolvedAt) > REOPEN_DAYS * 86400_000) throw new TicketError(`A ticket can be reopened within ${REOPEN_DAYS} days. Raise a new one.`)
  const reason = text(reasonInput, 500)
  if (reason.length < 3) throw new TicketError('Say what is still wrong.')
  const stamp = at.toISOString()
  const deadlines = DEADLINE_HOURS[ticket.priority] || DEADLINE_HOURS.normal
  await db.batch([
    db.prepare(`UPDATE support_tickets SET status = 'open', resolved_at = NULL, closed_at = NULL, rating = NULL, rating_comment = NULL, reopened_count = reopened_count + 1, resolve_due = ?, updated_at = ? WHERE id = ?`)
      .bind(addHours(stamp, deadlines.resolve), stamp, ticket.id),
    note(db, tenantId, ticket.id, viewer, 'requester', `Reopened: ${reason}`, 'event', false, stamp),
  ])
  return mapTicket(await loadRow(db, tenantId, ticket.id), at)
}

/** Counts, times and satisfaction for tickets raised between two dates (YYYY-MM-DD, end exclusive). */
export async function ticketReport(db: D1Database, tenantId: string, from: string, to: string, at = new Date()) {
  await ensureTicketTables(db)
  const rows = ((await db.prepare(`SELECT category, department, priority, status, first_responded_at, first_response_due, resolved_at, resolve_due, rating, escalation_level, created_at
    FROM support_tickets WHERE tenant_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT ?`).bind(tenantId, from, to, REPORT_LIMIT).all()).results || []) as Record<string, any>[]
  const now = at.toISOString()
  const count = (key: string) => rows.reduce((map, row) => ({ ...map, [String(row[key])]: (map[String(row[key])] || 0) + 1 }), {} as Record<string, number>)
  const hours = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 3600_000
  const responded = rows.filter(row => row.first_responded_at)
  const resolved = rows.filter(row => row.resolved_at)
  const rated = rows.filter(row => row.rating != null)
  const avg = (list: number[]) => list.length ? Math.round((list.reduce((sum, value) => sum + value, 0) / list.length) * 10) / 10 : null
  return {
    from, to, total: rows.length, capped: rows.length >= REPORT_LIMIT,
    byStatus: count('status'), byCategory: count('category'), byDepartment: count('department'), byPriority: count('priority'),
    open: rows.filter(row => ACTIVE.includes(String(row.status))).length,
    overdue: rows.filter(row => ACTIVE.includes(String(row.status)) && row.resolve_due && now > String(row.resolve_due)).length,
    escalated: rows.filter(row => Number(row.escalation_level) > 0).length,
    respondedOnTime: responded.filter(row => !row.first_response_due || String(row.first_responded_at) <= String(row.first_response_due)).length,
    responded: responded.length,
    resolvedOnTime: resolved.filter(row => !row.resolve_due || String(row.resolved_at) <= String(row.resolve_due)).length,
    resolved: resolved.length,
    averageResponseHours: avg(responded.map(row => hours(String(row.created_at), String(row.first_responded_at)))),
    averageResolveHours: avg(resolved.map(row => hours(String(row.created_at), String(row.resolved_at)))),
    averageRating: avg(rated.map(row => Number(row.rating))), rated: rated.length,
  }
}
