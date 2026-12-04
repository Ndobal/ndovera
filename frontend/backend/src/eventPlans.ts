// School events from planning to the report (roadmap module 22).
//
// An event is a school calendar entry (school_calendar_events: date, time, audience, reminder,
// cancellation). Its plan adds what the calendar does not: a category, registration (who may
// register, how many places, until when), the people taking part and whether they came, the
// budget, spending and income, report notes, and whether it shows on the school website.
//
// Every read is by the event or the school with an index and a limit.

export const EVENT_CATEGORIES = ['academic', 'sports', 'cultural', 'graduation', 'excursion', 'open_day', 'competition', 'meeting', 'religious', 'other'] as const
export const REGISTRATION_MODES = ['none', 'open'] as const
export const COST_KINDS = ['budget', 'spend', 'income'] as const
const PEOPLE_LIMIT = 500
const COSTS_LIMIT = 200

export class EventError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const now = () => new Date().toISOString()
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const text = (value: unknown, limit = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const dayOf = (value: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : '')
/** Naira as typed ("150,000.50") → kobo; null when it is not a sensible amount. */
export function koboFrom(value: unknown) {
  const number = Number(String(value ?? '').replace(/[₦,\s]/g, ''))
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000_000) return null
  return Math.round(number * 100)
}

const ready = new WeakSet<object>()
export async function ensureEventPlanTables(db: D1Database) {
  if (ready.has(db as object)) return
  for (const statement of [
    `CREATE TABLE IF NOT EXISTS school_event_plans (
      event_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, category TEXT NOT NULL, registration TEXT NOT NULL, capacity INTEGER, closes_on TEXT,
      on_website INTEGER NOT NULL DEFAULT 0, report_notes TEXT, updated_by TEXT, updated_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_event_plans_tenant ON school_event_plans(tenant_id, registration)`,
    `CREATE TABLE IF NOT EXISTS school_event_people (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, event_id TEXT NOT NULL, person_id TEXT NOT NULL, person_name TEXT, person_role TEXT,
      for_student_id TEXT NOT NULL DEFAULT '', for_student_name TEXT, status TEXT NOT NULL, attended INTEGER, added_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(event_id, person_id, for_student_id))`,
    `CREATE INDEX IF NOT EXISTS idx_event_people_event ON school_event_people(event_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_event_people_person ON school_event_people(tenant_id, person_id, event_id)`,
    `CREATE TABLE IF NOT EXISTS school_event_costs (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, event_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, amount_kobo INTEGER NOT NULL,
      paid_on TEXT, added_by TEXT, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_event_costs_event ON school_event_costs(event_id, created_at)`,
  ]) await db.prepare(statement).run()
  ready.add(db as object)
}

export type EventPlan = { eventId: string, category: string, registration: string, capacity: number | null, closesOn: string, onWebsite: boolean, reportNotes: string, updatedBy: string, updatedAt: string }
export type EventPerson = { id: string, personId: string, personName: string, personRole: string, forStudentId: string, forStudentName: string, status: string, attended: boolean | null, addedBy: string, createdAt: string }
export type EventCost = { id: string, kind: string, label: string, amountKobo: number, paidOn: string, addedBy: string, createdAt: string }

const DEFAULT_PLAN = (eventId: string): EventPlan => ({ eventId, category: 'other', registration: 'none', capacity: null, closesOn: '', onWebsite: false, reportNotes: '', updatedBy: '', updatedAt: '' })
const mapPlan = (row: Record<string, any> | null, eventId: string): EventPlan => (row ? {
  eventId, category: String(row.category || 'other'), registration: String(row.registration || 'none'), capacity: row.capacity == null ? null : Number(row.capacity),
  closesOn: String(row.closes_on || ''), onWebsite: Boolean(Number(row.on_website || 0)), reportNotes: String(row.report_notes || ''), updatedBy: String(row.updated_by || ''), updatedAt: String(row.updated_at || ''),
} : DEFAULT_PLAN(eventId))
const mapPerson = (row: Record<string, any>): EventPerson => ({
  id: String(row.id), personId: String(row.person_id), personName: String(row.person_name || ''), personRole: String(row.person_role || ''),
  forStudentId: String(row.for_student_id || ''), forStudentName: String(row.for_student_name || ''), status: String(row.status),
  attended: row.attended == null ? null : Boolean(Number(row.attended)), addedBy: String(row.added_by || ''), createdAt: String(row.created_at),
})
const mapCost = (row: Record<string, any>): EventCost => ({ id: String(row.id), kind: String(row.kind), label: String(row.label || ''), amountKobo: Number(row.amount_kobo || 0), paidOn: String(row.paid_on || ''), addedBy: String(row.added_by || ''), createdAt: String(row.created_at) })

export async function getPlan(db: D1Database, tenantId: string, eventId: string) {
  await ensureEventPlanTables(db)
  return mapPlan(await db.prepare(`SELECT * FROM school_event_plans WHERE event_id = ? AND tenant_id = ?`).bind(eventId, tenantId).first() as Record<string, any> | null, eventId)
}

/** Plans of these events (one read), for lists. */
export async function plansFor(db: D1Database, tenantId: string, eventIds: string[]) {
  await ensureEventPlanTables(db)
  const plans = new Map<string, EventPlan & { registered: number }>()
  if (!eventIds.length) return plans
  const ids = JSON.stringify(eventIds.slice(0, 200))
  const [rows, counts] = await Promise.all([
    db.prepare(`SELECT * FROM school_event_plans WHERE event_id IN (SELECT value FROM json_each(?)) AND tenant_id = ?`).bind(ids, tenantId).all(),
    db.prepare(`SELECT event_id, COUNT(*) AS n FROM school_event_people WHERE event_id IN (SELECT value FROM json_each(?)) AND status = 'registered' GROUP BY event_id`).bind(ids).all(),
  ])
  const count = new Map(((counts.results || []) as Record<string, any>[]).map(row => [String(row.event_id), Number(row.n || 0)]))
  for (const row of (rows.results || []) as Record<string, any>[]) plans.set(String(row.event_id), { ...mapPlan(row, String(row.event_id)), registered: count.get(String(row.event_id)) || 0 })
  for (const id of eventIds) if (!plans.has(id)) plans.set(id, { ...DEFAULT_PLAN(id), registered: count.get(id) || 0 })
  return plans
}

/** Set the plan: category, registration, places, closing date, report notes. */
export async function savePlan(db: D1Database, tenantId: string, eventId: string, input: Record<string, any>, by: string) {
  await ensureEventPlanTables(db)
  const current = await getPlan(db, tenantId, eventId)
  const category = (EVENT_CATEGORIES as readonly string[]).includes(String(input.category)) ? String(input.category) : current.category
  const registration = (REGISTRATION_MODES as readonly string[]).includes(String(input.registration)) ? String(input.registration) : current.registration
  let capacity = current.capacity
  if (input.capacity !== undefined) {
    if (input.capacity === '' || input.capacity === null) capacity = null
    else {
      capacity = Math.floor(Number(input.capacity))
      if (!Number.isFinite(capacity) || capacity < 1 || capacity > 100000) throw new EventError('Places must be a number from 1 to 100,000, or empty for no limit.')
      const taken = await registeredCount(db, eventId)
      if (capacity < taken) throw new EventError(`${taken} people have already registered, so there must be at least ${taken} places.`)
    }
  }
  const closesOn = input.closesOn !== undefined ? dayOf(input.closesOn) : current.closesOn
  const reportNotes = input.reportNotes !== undefined ? String(input.reportNotes ?? '').trim().slice(0, 4000) : current.reportNotes
  const onWebsite = input.onWebsite !== undefined ? Boolean(input.onWebsite) : current.onWebsite
  await db.prepare(`INSERT INTO school_event_plans (event_id, tenant_id, category, registration, capacity, closes_on, on_website, report_notes, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(event_id) DO UPDATE SET category = excluded.category, registration = excluded.registration, capacity = excluded.capacity, closes_on = excluded.closes_on,
      on_website = excluded.on_website, report_notes = excluded.report_notes, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .bind(eventId, tenantId, category, registration, capacity, closesOn || null, onWebsite ? 1 : 0, reportNotes, text(by, 120), now()).run()
  return getPlan(db, tenantId, eventId)
}

async function registeredCount(db: D1Database, eventId: string) {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM school_event_people WHERE event_id = ? AND status = 'registered'`).bind(eventId).first() as Record<string, any> | null
  return Number(row?.n || 0)
}

/**
 * Put people on the event: a person registering themselves or a parent registering a child
 * (checks the plan's registration, places and closing date), or the school adding them (places only).
 */
export async function addPeople(db: D1Database, tenantId: string, eventId: string, people: Array<{ id: string, name: string, role: string, forStudentId?: string, forStudentName?: string }>, options: { by: string, bySchool: boolean, eventDate: string, today: string }) {
  await ensureEventPlanTables(db)
  const plan = await getPlan(db, tenantId, eventId)
  if (!options.bySchool) {
    if (plan.registration !== 'open') throw new EventError('Registration is not open for this event.', 409)
    if (plan.closesOn && options.today > plan.closesOn) throw new EventError('Registration has closed.', 409)
    if (options.eventDate && options.today > options.eventDate) throw new EventError('This event has passed.', 409)
  }
  const list = people.slice(0, 300)
  if (!list.length) throw new EventError('Choose who takes part.')
  const keys = JSON.stringify(list.map(person => `${person.id}|${person.forStudentId || ''}`))
  const existing = ((await db.prepare(`SELECT person_id, for_student_id, status FROM school_event_people WHERE event_id = ? AND (person_id || '|' || for_student_id) IN (SELECT value FROM json_each(?))`).bind(eventId, keys).all()).results || []) as Record<string, any>[]
  const already = new Set(existing.filter(row => row.status === 'registered').map(row => `${row.person_id}|${row.for_student_id}`))
  const fresh = list.filter(person => !already.has(`${person.id}|${person.forStudentId || ''}`))
  if (plan.capacity != null) {
    const taken = await registeredCount(db, eventId)
    if (taken + fresh.length > plan.capacity) throw new EventError(plan.capacity - taken > 0 ? `Only ${plan.capacity - taken} place${plan.capacity - taken === 1 ? ' is' : 's are'} left.` : 'The event is full.', 409)
  }
  const stamp = now()
  const statements = fresh.map(person => db.prepare(`INSERT INTO school_event_people (id, tenant_id, event_id, person_id, person_name, person_role, for_student_id, for_student_name, status, attended, added_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'registered', NULL, ?, ?, ?)
    ON CONFLICT(event_id, person_id, for_student_id) DO UPDATE SET status = 'registered', added_by = excluded.added_by, updated_at = excluded.updated_at`)
    .bind(newId('evp'), tenantId, eventId, person.id, text(person.name, 120), text(person.role, 40), person.forStudentId || '', text(person.forStudentName, 120), text(options.by, 120), stamp, stamp))
  for (let index = 0; index < statements.length; index += 50) await db.batch(statements.slice(index, index + 50))
  return { added: fresh.length, already: list.length - fresh.length }
}

/** Take someone off the event (kept on file as withdrawn). */
export async function withdrawPerson(db: D1Database, tenantId: string, eventId: string, match: { rowId?: string, personId?: string, forStudentId?: string }) {
  await ensureEventPlanTables(db)
  const result = match.rowId
    ? await db.prepare(`UPDATE school_event_people SET status = 'withdrawn', updated_at = ? WHERE id = ? AND event_id = ? AND tenant_id = ?`).bind(now(), match.rowId, eventId, tenantId).run()
    : await db.prepare(`UPDATE school_event_people SET status = 'withdrawn', updated_at = ? WHERE event_id = ? AND tenant_id = ? AND person_id = ? AND for_student_id = ? AND status = 'registered'`).bind(now(), eventId, tenantId, String(match.personId || ''), String(match.forStudentId || '')).run()
  if (!Number(result?.meta?.changes || 0)) throw new EventError('Not registered.', 404)
  return { withdrawn: true }
}

/** Who came: [{ id, attended: true | false | null }]. */
export async function markAttendance(db: D1Database, tenantId: string, eventId: string, entries: Array<{ id: string, attended: boolean | null }>) {
  await ensureEventPlanTables(db)
  const stamp = now()
  const statements = entries.slice(0, PEOPLE_LIMIT).map(entry => db.prepare(`UPDATE school_event_people SET attended = ?, updated_at = ? WHERE id = ? AND event_id = ? AND tenant_id = ? AND status = 'registered'`)
    .bind(entry.attended == null ? null : entry.attended ? 1 : 0, stamp, String(entry.id), eventId, tenantId))
  for (let index = 0; index < statements.length; index += 50) await db.batch(statements.slice(index, index + 50))
  return { marked: statements.length }
}

export async function listPeople(db: D1Database, tenantId: string, eventId: string) {
  await ensureEventPlanTables(db)
  const rows = await db.prepare(`SELECT * FROM school_event_people WHERE event_id = ? AND status = 'registered' AND tenant_id = ? ORDER BY person_name COLLATE NOCASE LIMIT ?`).bind(eventId, tenantId, PEOPLE_LIMIT).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapPerson)
}

/** This person's registrations (themselves, or their children) on these events. */
export async function myRegistrations(db: D1Database, tenantId: string, personId: string, eventIds: string[]) {
  await ensureEventPlanTables(db)
  if (!eventIds.length) return [] as EventPerson[]
  const rows = await db.prepare(`SELECT * FROM school_event_people WHERE tenant_id = ? AND person_id = ? AND event_id IN (SELECT value FROM json_each(?)) AND status = 'registered' LIMIT 200`)
    .bind(tenantId, personId, JSON.stringify(eventIds.slice(0, 200))).all()
  return ((rows.results || []) as Record<string, any>[]).map(row => ({ ...mapPerson(row), eventId: String(row.event_id) }))
}

export async function addCost(db: D1Database, tenantId: string, eventId: string, input: Record<string, any>, by: string) {
  await ensureEventPlanTables(db)
  const kind = (COST_KINDS as readonly string[]).includes(String(input.kind)) ? String(input.kind) : ''
  if (!kind) throw new EventError('Choose budget, money spent or money received.')
  const label = text(input.label, 120)
  if (!label) throw new EventError('Say what it is for.')
  const amountKobo = koboFrom(input.amount)
  if (amountKobo === null || amountKobo === 0) throw new EventError('Enter the amount in naira.')
  const count = await db.prepare(`SELECT COUNT(*) AS n FROM school_event_costs WHERE event_id = ?`).bind(eventId).first() as Record<string, any> | null
  if (Number(count?.n || 0) >= COSTS_LIMIT) throw new EventError(`An event keeps at most ${COSTS_LIMIT} lines.`, 409)
  const id = newId('evc')
  await db.prepare(`INSERT INTO school_event_costs (id, tenant_id, event_id, kind, label, amount_kobo, paid_on, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, tenantId, eventId, kind, label, amountKobo, dayOf(input.paidOn) || null, text(by, 120), now()).run()
  return mapCost((await db.prepare(`SELECT * FROM school_event_costs WHERE id = ?`).bind(id).first()) as Record<string, any>)
}

export async function removeCost(db: D1Database, tenantId: string, eventId: string, costId: string) {
  await ensureEventPlanTables(db)
  const result = await db.prepare(`DELETE FROM school_event_costs WHERE id = ? AND event_id = ? AND tenant_id = ?`).bind(costId, eventId, tenantId).run()
  if (!Number(result?.meta?.changes || 0)) throw new EventError('Line not found.', 404)
  return { removed: true }
}

export async function listCosts(db: D1Database, tenantId: string, eventId: string) {
  await ensureEventPlanTables(db)
  const rows = await db.prepare(`SELECT * FROM school_event_costs WHERE event_id = ? AND tenant_id = ? ORDER BY created_at LIMIT ?`).bind(eventId, tenantId, COSTS_LIMIT).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapCost)
}

/** Budget, spent, received and what is left, from the lines (plain sums, no estimates). */
export function moneyOf(costs: EventCost[]) {
  const sum = (kind: string) => costs.filter(cost => cost.kind === kind).reduce((total, cost) => total + cost.amountKobo, 0)
  const budget = sum('budget')
  const spent = sum('spend')
  const received = sum('income')
  return { budgetKobo: budget, spentKobo: spent, receivedKobo: received, leftKobo: budget - spent, netKobo: received - spent }
}

/** Attendance of the people registered: how many came, did not, not marked. */
export function attendanceOf(people: EventPerson[]) {
  return { registered: people.length, came: people.filter(person => person.attended === true).length, absent: people.filter(person => person.attended === false).length, unmarked: people.filter(person => person.attended === null).length }
}

/** Per event over a period: places, registered, came, budget and spending (one read each table, bounded). */
export async function eventsReport(db: D1Database, tenantId: string, eventIds: string[]) {
  await ensureEventPlanTables(db)
  const ids = JSON.stringify(eventIds.slice(0, 200))
  const [people, costs] = await Promise.all([
    db.prepare(`SELECT event_id, COUNT(*) AS registered, SUM(CASE WHEN attended = 1 THEN 1 ELSE 0 END) AS came FROM school_event_people WHERE event_id IN (SELECT value FROM json_each(?)) AND status = 'registered' AND tenant_id = ? GROUP BY event_id`).bind(ids, tenantId).all(),
    db.prepare(`SELECT event_id, kind, SUM(amount_kobo) AS total FROM school_event_costs WHERE event_id IN (SELECT value FROM json_each(?)) AND tenant_id = ? GROUP BY event_id, kind`).bind(ids, tenantId).all(),
  ])
  const out = new Map<string, { registered: number, came: number, budgetKobo: number, spentKobo: number, receivedKobo: number }>()
  const entry = (id: string) => { const value = out.get(id) || { registered: 0, came: 0, budgetKobo: 0, spentKobo: 0, receivedKobo: 0 }; out.set(id, value); return value }
  for (const row of (people.results || []) as Record<string, any>[]) Object.assign(entry(String(row.event_id)), { registered: Number(row.registered || 0), came: Number(row.came || 0) })
  for (const row of (costs.results || []) as Record<string, any>[]) {
    const value = entry(String(row.event_id))
    if (row.kind === 'budget') value.budgetKobo = Number(row.total || 0)
    if (row.kind === 'spend') value.spentKobo = Number(row.total || 0)
    if (row.kind === 'income') value.receivedKobo = Number(row.total || 0)
  }
  return out
}

export const CATEGORY_LABELS: Record<string, string> = {
  academic: 'Academic', sports: 'Sports', cultural: 'Cultural', graduation: 'Graduation', excursion: 'Excursion', open_day: 'Open day',
  competition: 'Competition', meeting: 'Meeting', religious: 'Religious', other: 'Other',
}
