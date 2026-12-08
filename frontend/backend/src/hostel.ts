// Hostel and boarding (roadmap module 19). Off until a school with boarders turns it on
// (Settings → Features).
//
// Hostels have rooms; a room has numbered beds. A student is allocated a bed from a date (full or
// weekly boarding); a bed is never given to two students for overlapping dates, and a student is
// never in two beds at once. The check is part of the insert itself, so two people allocating at
// the same moment cannot both win. Supervisors (and the Owner, Head of School, hostel staff) take
// the night and morning roll, record exeats (out and back), visitors and maintenance requests.
// Parents see their children's beds, exeats and visits. Boarders can be billed the boarding fee
// through the existing optional-fee list (Fees).

export const HOSTEL_LEADERS = ['owner', 'hos', 'hostel']
export const BOARDING_TYPES = ['full', 'weekly'] as const
const MAX_BEDS = 60
const LIST_LIMIT = 300

export class HostelError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

export type HostelActor = { id: string, name: string, leader: boolean }

const nowIso = () => new Date().toISOString()
const today = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10) // Lagos
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const text = (value: unknown, limit = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const isDate = (value: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
const parse = <T>(raw: unknown, fallback: T): T => { try { return JSON.parse(String(raw || '')) ?? fallback } catch { return fallback } }

const ready = new WeakSet<object>()
export async function ensureHostelTables(db: D1Database) {
  if (ready.has(db as object)) return
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS hostels (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, name TEXT NOT NULL, gender TEXT NOT NULL DEFAULT 'mixed', supervisors_json TEXT NOT NULL DEFAULT '[]', fee_item TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostels_tenant ON hostels(tenant_id, name)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hostel_rooms (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, hostel_id TEXT NOT NULL, name TEXT NOT NULL, floor TEXT, beds INTEGER NOT NULL, created_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_rooms_hostel ON hostel_rooms(tenant_id, hostel_id, name)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hostel_allocations (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, hostel_id TEXT NOT NULL, room_id TEXT NOT NULL, bed_no INTEGER NOT NULL, student_id TEXT NOT NULL, student_name TEXT, class_name TEXT,
      boarding_type TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT, end_reason TEXT, created_by TEXT, created_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_alloc_bed ON hostel_allocations(tenant_id, room_id, bed_no, start_date)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_alloc_student ON hostel_allocations(tenant_id, student_id, start_date)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_alloc_hostel ON hostel_allocations(tenant_id, hostel_id, end_date)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hostel_roll (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, hostel_id TEXT NOT NULL, roll_date TEXT NOT NULL, session TEXT NOT NULL, absent_json TEXT NOT NULL, present_count INTEGER NOT NULL, taken_by TEXT, taken_at TEXT NOT NULL, UNIQUE(hostel_id, roll_date, session))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hostel_exeats (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, hostel_id TEXT, student_id TEXT NOT NULL, student_name TEXT, reason TEXT NOT NULL, leaves_on TEXT NOT NULL, returns_by TEXT NOT NULL, collected_by TEXT,
      status TEXT NOT NULL, requested_by TEXT, decided_by TEXT, left_at TEXT, returned_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_exeats_status ON hostel_exeats(tenant_id, status, leaves_on)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_exeats_student ON hostel_exeats(tenant_id, student_id, created_at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hostel_visits (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, hostel_id TEXT, student_id TEXT NOT NULL, student_name TEXT, visitor_name TEXT NOT NULL, relationship TEXT, phone TEXT, arrived_at TEXT NOT NULL, left_at TEXT, recorded_by TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_visits_tenant ON hostel_visits(tenant_id, arrived_at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_visits_student ON hostel_visits(tenant_id, student_id, arrived_at)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hostel_repairs (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, hostel_id TEXT NOT NULL, room_id TEXT, issue TEXT NOT NULL, status TEXT NOT NULL, reported_by TEXT, done_note TEXT, created_at TEXT NOT NULL, done_at TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_hostel_repairs_status ON hostel_repairs(tenant_id, status, created_at)`),
  ])
  ready.add(db as object)
}

type Supervisor = { id: string, name: string }
function mapHostel(row: Record<string, any>) {
  return { id: String(row.id), name: String(row.name), gender: String(row.gender || 'mixed'), supervisors: parse<Supervisor[]>(row.supervisors_json, []), feeItem: String(row.fee_item || ''), notes: String(row.notes || '') }
}
function mapAllocation(row: Record<string, any>) {
  return {
    id: String(row.id), hostelId: String(row.hostel_id), roomId: String(row.room_id), bedNo: Number(row.bed_no), studentId: String(row.student_id), studentName: String(row.student_name || ''),
    className: String(row.class_name || ''), boardingType: String(row.boarding_type), startDate: String(row.start_date), endDate: row.end_date ? String(row.end_date) : null, endReason: String(row.end_reason || ''),
  }
}
function mapExeat(row: Record<string, any>) {
  return {
    id: String(row.id), hostelId: String(row.hostel_id || ''), studentId: String(row.student_id), studentName: String(row.student_name || ''), reason: String(row.reason), leavesOn: String(row.leaves_on), returnsBy: String(row.returns_by),
    collectedBy: String(row.collected_by || ''), status: String(row.status), requestedBy: String(row.requested_by || ''), decidedBy: String(row.decided_by || ''), leftAt: row.left_at || null, returnedAt: row.returned_at || null,
    late: row.status === 'out' && String(row.returns_by) < today(), createdAt: String(row.created_at),
  }
}

/** Can this person run this hostel (a leader, or one of its supervisors)? */
export const runs = (actor: HostelActor, hostel: { supervisors: Supervisor[] }) => actor.leader || hostel.supervisors.some(s => s.id === actor.id)

export async function listHostels(db: D1Database, tenantId: string) {
  await ensureHostelTables(db)
  const [hostels, rooms, current] = await Promise.all([
    db.prepare(`SELECT * FROM hostels WHERE tenant_id = ? ORDER BY name COLLATE NOCASE LIMIT 50`).bind(tenantId).all(),
    db.prepare(`SELECT * FROM hostel_rooms WHERE tenant_id = ? ORDER BY name COLLATE NOCASE LIMIT 1000`).bind(tenantId).all(),
    db.prepare(`SELECT * FROM hostel_allocations WHERE tenant_id = ? AND start_date <= ? AND (end_date IS NULL OR end_date >= ?) LIMIT 3000`).bind(tenantId, today(), today()).all(),
  ])
  const allocations = ((current.results || []) as Record<string, any>[]).map(mapAllocation)
  return ((hostels.results || []) as Record<string, any>[]).map(row => {
    const hostel = mapHostel(row)
    const hostelRooms = ((rooms.results || []) as Record<string, any>[]).filter(room => room.hostel_id === hostel.id).map(room => {
      const occupants = allocations.filter(a => a.roomId === String(room.id))
      return { id: String(room.id), name: String(room.name), floor: String(room.floor || ''), beds: Number(room.beds), occupants }
    })
    const beds = hostelRooms.reduce((sum, room) => sum + room.beds, 0)
    const occupied = hostelRooms.reduce((sum, room) => sum + room.occupants.length, 0)
    return { ...hostel, rooms: hostelRooms, beds, occupied, free: beds - occupied }
  })
}

async function hostelById(db: D1Database, tenantId: string, id: string) {
  await ensureHostelTables(db)
  const row = await db.prepare(`SELECT * FROM hostels WHERE id = ? AND tenant_id = ?`).bind(String(id || ''), tenantId).first() as Record<string, any> | null
  if (!row) throw new HostelError('Hostel not found.', 404)
  return mapHostel(row)
}

export async function saveHostel(db: D1Database, tenantId: string, actor: HostelActor, input: Record<string, any>, supervisors: Supervisor[]) {
  if (!actor.leader) throw new HostelError('Only the Owner, Head of School or hostel staff set up hostels.', 403)
  await ensureHostelTables(db)
  const name = text(input.name, 80)
  if (name.length < 2) throw new HostelError('Name the hostel.')
  const gender = ['boys', 'girls', 'mixed'].includes(String(input.gender)) ? String(input.gender) : 'mixed'
  const at = nowIso()
  const values = [name, gender, JSON.stringify(supervisors.slice(0, 10)), text(input.feeItem, 80) || null, text(input.notes, 400) || null]
  if (input.id) {
    await hostelById(db, tenantId, String(input.id))
    await db.prepare(`UPDATE hostels SET name = ?, gender = ?, supervisors_json = ?, fee_item = ?, notes = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`).bind(...values, at, String(input.id), tenantId).run()
    return String(input.id)
  }
  const id = newId('hst')
  await db.prepare(`INSERT INTO hostels (id, tenant_id, name, gender, supervisors_json, fee_item, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, tenantId, ...values, at, at).run()
  return id
}

export async function saveRoom(db: D1Database, tenantId: string, actor: HostelActor, input: Record<string, any>) {
  if (!actor.leader) throw new HostelError('Only the Owner, Head of School or hostel staff set up rooms.', 403)
  const hostel = await hostelById(db, tenantId, String(input.hostelId || ''))
  const name = text(input.name, 60)
  const beds = Math.floor(Number(input.beds))
  if (!name) throw new HostelError('Name the room.')
  if (!(beds >= 1 && beds <= MAX_BEDS)) throw new HostelError(`A room has between 1 and ${MAX_BEDS} beds.`)
  if (input.id) {
    const busy = await db.prepare(`SELECT MAX(bed_no) AS top FROM hostel_allocations WHERE tenant_id = ? AND room_id = ? AND (end_date IS NULL OR end_date >= ?)`).bind(tenantId, String(input.id), today()).first() as Record<string, any> | null
    if (Number(busy?.top || 0) > beds) throw new HostelError(`Bed ${busy?.top} is in use. Move that student before removing beds.`)
    await db.prepare(`UPDATE hostel_rooms SET name = ?, floor = ?, beds = ? WHERE id = ? AND tenant_id = ?`).bind(name, text(input.floor, 30) || null, beds, String(input.id), tenantId).run()
    return String(input.id)
  }
  const id = newId('hrm')
  await db.prepare(`INSERT INTO hostel_rooms (id, tenant_id, hostel_id, name, floor, beds, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, tenantId, hostel.id, name, text(input.floor, 30) || null, beds, nowIso()).run()
  return id
}

/**
 * Give a student a bed from a date (and optionally to a date). Refused when the bed, or the
 * student, is already taken for any of those days: the check is inside the insert.
 */
export async function allocateBed(db: D1Database, tenantId: string, actor: HostelActor, input: Record<string, any>, student: { id: string, name: string, className: string }) {
  await ensureHostelTables(db)
  const room = await db.prepare(`SELECT * FROM hostel_rooms WHERE id = ? AND tenant_id = ?`).bind(String(input.roomId || ''), tenantId).first() as Record<string, any> | null
  if (!room) throw new HostelError('Room not found.', 404)
  const hostel = await hostelById(db, tenantId, String(room.hostel_id))
  if (!runs(actor, hostel)) throw new HostelError('Only this hostel’s supervisors (or the Owner, Head of School or hostel staff) allocate its beds.', 403)
  const bedNo = Math.floor(Number(input.bedNo))
  if (!(bedNo >= 1 && bedNo <= Number(room.beds))) throw new HostelError(`Choose a bed from 1 to ${room.beds}.`)
  const start = isDate(input.startDate) ? String(input.startDate) : today()
  const end = isDate(input.endDate) ? String(input.endDate) : null
  if (end && end < start) throw new HostelError('The end date is before the start date.')
  const type = (BOARDING_TYPES as readonly string[]).includes(String(input.boardingType)) ? String(input.boardingType) : 'full'
  const id = newId('hal')
  const overlap = `start_date <= ? AND (end_date IS NULL OR end_date >= ?)`
  const until = end || '9999-12-31'
  const result = await db.prepare(`INSERT INTO hostel_allocations (id, tenant_id, hostel_id, room_id, bed_no, student_id, student_name, class_name, boarding_type, start_date, end_date, created_by, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM hostel_allocations WHERE tenant_id = ? AND room_id = ? AND bed_no = ? AND ${overlap})
      AND NOT EXISTS (SELECT 1 FROM hostel_allocations WHERE tenant_id = ? AND student_id = ? AND ${overlap})`)
    .bind(id, tenantId, hostel.id, String(room.id), bedNo, student.id, student.name, student.className || null, type, start, end, actor.name, nowIso(),
      tenantId, String(room.id), bedNo, until, start, tenantId, student.id, until, start).run()
  if (!result.meta?.changes) {
    const bedTaken = await db.prepare(`SELECT student_name FROM hostel_allocations WHERE tenant_id = ? AND room_id = ? AND bed_no = ? AND ${overlap} LIMIT 1`).bind(tenantId, String(room.id), bedNo, until, start).first() as Record<string, any> | null
    if (bedTaken) throw new HostelError(`Bed ${bedNo} in ${room.name} is already ${bedTaken.student_name}’s for some of those days.`, 409)
    throw new HostelError(`${student.name} already has a bed for some of those days. End that first (or move them).`, 409)
  }
  return mapAllocation(await db.prepare(`SELECT * FROM hostel_allocations WHERE id = ?`).bind(id).first() as Record<string, any>)
}

/** End a student's stay (they leave boarding, or are moving): their last night is `endDate`. */
export async function endAllocation(db: D1Database, tenantId: string, actor: HostelActor, id: string, input: Record<string, any>) {
  await ensureHostelTables(db)
  const row = await db.prepare(`SELECT * FROM hostel_allocations WHERE id = ? AND tenant_id = ?`).bind(String(id || ''), tenantId).first() as Record<string, any> | null
  if (!row) throw new HostelError('Allocation not found.', 404)
  const hostel = await hostelById(db, tenantId, String(row.hostel_id))
  if (!runs(actor, hostel)) throw new HostelError('Only this hostel’s supervisors change its beds.', 403)
  const end = isDate(input.endDate) ? String(input.endDate) : today()
  if (end < String(row.start_date)) {
    // Never started: remove it.
    await db.prepare(`DELETE FROM hostel_allocations WHERE id = ?`).bind(String(row.id)).run()
    return null
  }
  await db.prepare(`UPDATE hostel_allocations SET end_date = ?, end_reason = ? WHERE id = ?`).bind(end, text(input.reason, 200) || null, String(row.id)).run()
  return mapAllocation({ ...row, end_date: end, end_reason: text(input.reason, 200) })
}

export async function currentBoarders(db: D1Database, tenantId: string, hostelId = '') {
  await ensureHostelTables(db)
  const rows = hostelId
    ? await db.prepare(`SELECT * FROM hostel_allocations WHERE tenant_id = ? AND hostel_id = ? AND start_date <= ? AND (end_date IS NULL OR end_date >= ?) ORDER BY student_name LIMIT ?`).bind(tenantId, hostelId, today(), today(), LIST_LIMIT * 4).all()
    : await db.prepare(`SELECT * FROM hostel_allocations WHERE tenant_id = ? AND start_date <= ? AND (end_date IS NULL OR end_date >= ?) ORDER BY student_name LIMIT ?`).bind(tenantId, today(), today(), LIST_LIMIT * 4).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapAllocation)
}

/** The night or morning roll: everyone present except those ticked absent (and those out on exeat). */
export async function takeRoll(db: D1Database, tenantId: string, actor: HostelActor, input: Record<string, any>) {
  const hostel = await hostelById(db, tenantId, String(input.hostelId || ''))
  if (!runs(actor, hostel)) throw new HostelError('Only this hostel’s supervisors take its roll.', 403)
  const session = ['night', 'morning'].includes(String(input.session)) ? String(input.session) : 'night'
  const date = isDate(input.date) ? String(input.date) : today()
  const boarders = await currentBoarders(db, tenantId, hostel.id)
  const ids = new Set(boarders.map(b => b.studentId))
  const absent = [...new Set((Array.isArray(input.absentIds) ? input.absentIds : []).map(String))].filter(sid => ids.has(sid))
  await db.prepare(`INSERT INTO hostel_roll (id, tenant_id, hostel_id, roll_date, session, absent_json, present_count, taken_by, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(hostel_id, roll_date, session) DO UPDATE SET absent_json = excluded.absent_json, present_count = excluded.present_count, taken_by = excluded.taken_by, taken_at = excluded.taken_at`)
    .bind(newId('hrl'), tenantId, hostel.id, date, session, JSON.stringify(absent), boarders.length - absent.length, actor.name, nowIso()).run()
  return { date, session, present: boarders.length - absent.length, absent: absent.map(sid => boarders.find(b => b.studentId === sid)?.studentName || sid) }
}

export async function rollsFor(db: D1Database, tenantId: string, hostelId: string, date: string) {
  await ensureHostelTables(db)
  const rows = ((await db.prepare(`SELECT * FROM hostel_roll WHERE hostel_id = ? AND roll_date = ? AND tenant_id = ? LIMIT 2`).bind(hostelId, date, tenantId).all()).results || []) as Record<string, any>[]
  return rows.map(row => ({ session: String(row.session), absentIds: parse<string[]>(row.absent_json, []), present: Number(row.present_count), takenBy: String(row.taken_by || ''), takenAt: String(row.taken_at) }))
}

// ── Exeats (leave out of school) ────────────────────────────────────────────

/** A parent asks (requested) or a supervisor records it (approved). */
export async function requestExeat(db: D1Database, tenantId: string, by: { name: string, staff: boolean }, student: { id: string, name: string, hostelId: string }, input: Record<string, any>) {
  await ensureHostelTables(db)
  const reason = text(input.reason, 300)
  if (reason.length < 3) throw new HostelError('Say why the student is going out.')
  if (!isDate(input.leavesOn) || !isDate(input.returnsBy) || String(input.returnsBy) < String(input.leavesOn)) throw new HostelError('Give the day out and the day back.')
  const id = newId('hex')
  const at = nowIso()
  await db.prepare(`INSERT INTO hostel_exeats (id, tenant_id, hostel_id, student_id, student_name, reason, leaves_on, returns_by, collected_by, status, requested_by, decided_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, tenantId, student.hostelId || null, student.id, student.name, reason, String(input.leavesOn), String(input.returnsBy), text(input.collectedBy, 120) || null, by.staff ? 'approved' : 'requested', by.name, by.staff ? by.name : null, at, at).run()
  return mapExeat(await db.prepare(`SELECT * FROM hostel_exeats WHERE id = ?`).bind(id).first() as Record<string, any>)
}

const EXEAT_STEPS: Record<string, { from: string[], to: string }> = {
  approve: { from: ['requested'], to: 'approved' },
  decline: { from: ['requested'], to: 'declined' },
  out: { from: ['approved'], to: 'out' },
  back: { from: ['out'], to: 'returned' },
  cancel: { from: ['requested', 'approved'], to: 'cancelled' },
}

export async function moveExeat(db: D1Database, tenantId: string, actor: HostelActor, id: string, step: string) {
  await ensureHostelTables(db)
  const row = await db.prepare(`SELECT * FROM hostel_exeats WHERE id = ? AND tenant_id = ?`).bind(String(id || ''), tenantId).first() as Record<string, any> | null
  if (!row) throw new HostelError('Exeat not found.', 404)
  const hostel = row.hostel_id ? await hostelById(db, tenantId, String(row.hostel_id)).catch(() => null) : null
  if (!(actor.leader || (hostel && runs(actor, hostel)))) throw new HostelError('Only hostel supervisors handle exeats.', 403)
  const move = EXEAT_STEPS[step]
  if (!move) throw new HostelError('Unknown step.')
  if (!move.from.includes(String(row.status))) throw new HostelError(`This exeat is ${row.status}.`)
  const at = nowIso()
  await db.prepare(`UPDATE hostel_exeats SET status = ?, decided_by = COALESCE(decided_by, ?), left_at = CASE WHEN ? = 'out' THEN ? ELSE left_at END, returned_at = CASE WHEN ? = 'returned' THEN ? ELSE returned_at END, updated_at = ? WHERE id = ?`)
    .bind(move.to, actor.name, move.to, at, move.to, at, at, String(row.id)).run()
  return mapExeat(await db.prepare(`SELECT * FROM hostel_exeats WHERE id = ?`).bind(String(row.id)).first() as Record<string, any>)
}

export async function listExeats(db: D1Database, tenantId: string, filter: { studentIds?: string[], open?: boolean } = {}) {
  await ensureHostelTables(db)
  if (filter.studentIds) {
    const ids = filter.studentIds.slice(0, 10)
    if (!ids.length) return []
    const rows = await db.prepare(`SELECT * FROM hostel_exeats WHERE tenant_id = ? AND student_id IN (${ids.map(() => '?').join(', ')}) ORDER BY created_at DESC LIMIT 40`).bind(tenantId, ...ids).all()
    return ((rows.results || []) as Record<string, any>[]).map(mapExeat)
  }
  const rows = await db.prepare(`SELECT * FROM hostel_exeats WHERE tenant_id = ? AND status IN ('requested', 'approved', 'out') ORDER BY leaves_on ASC LIMIT ?`).bind(tenantId, LIST_LIMIT).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapExeat)
}

// ── Visitors and repairs ────────────────────────────────────────────────────

export async function recordVisit(db: D1Database, tenantId: string, actor: HostelActor, student: { id: string, name: string, hostelId: string }, input: Record<string, any>) {
  await ensureHostelTables(db)
  const visitor = text(input.visitorName, 120)
  if (visitor.length < 2) throw new HostelError('Enter the visitor’s name.')
  const id = newId('hvs')
  await db.prepare(`INSERT INTO hostel_visits (id, tenant_id, hostel_id, student_id, student_name, visitor_name, relationship, phone, arrived_at, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, tenantId, student.hostelId || null, student.id, student.name, visitor, text(input.relationship, 60) || null, text(input.phone, 30) || null, nowIso(), actor.name).run()
  return id
}

export async function visitLeft(db: D1Database, tenantId: string, id: string) {
  await ensureHostelTables(db)
  const result = await db.prepare(`UPDATE hostel_visits SET left_at = ? WHERE id = ? AND tenant_id = ? AND left_at IS NULL`).bind(nowIso(), String(id || ''), tenantId).run()
  if (!result.meta?.changes) throw new HostelError('Visit not found or already signed out.', 404)
}

export async function listVisits(db: D1Database, tenantId: string, filter: { studentIds?: string[] } = {}) {
  await ensureHostelTables(db)
  const rows = filter.studentIds
    ? (filter.studentIds.length ? await db.prepare(`SELECT * FROM hostel_visits WHERE tenant_id = ? AND student_id IN (${filter.studentIds.slice(0, 10).map(() => '?').join(', ')}) ORDER BY arrived_at DESC LIMIT 40`).bind(tenantId, ...filter.studentIds.slice(0, 10)).all() : { results: [] })
    : await db.prepare(`SELECT * FROM hostel_visits WHERE tenant_id = ? ORDER BY arrived_at DESC LIMIT 60`).bind(tenantId).all()
  return ((rows.results || []) as Record<string, any>[]).map(row => ({ id: String(row.id), studentId: String(row.student_id), studentName: String(row.student_name || ''), visitorName: String(row.visitor_name), relationship: String(row.relationship || ''), phone: String(row.phone || ''), arrivedAt: String(row.arrived_at), leftAt: row.left_at || null, recordedBy: String(row.recorded_by || '') }))
}

export async function reportRepair(db: D1Database, tenantId: string, actor: HostelActor, input: Record<string, any>) {
  const hostel = await hostelById(db, tenantId, String(input.hostelId || ''))
  if (!runs(actor, hostel)) throw new HostelError('Only hostel supervisors report repairs here.', 403)
  const issue = text(input.issue, 300)
  if (issue.length < 3) throw new HostelError('Describe what needs fixing.')
  await db.prepare(`INSERT INTO hostel_repairs (id, tenant_id, hostel_id, room_id, issue, status, reported_by, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)`).bind(newId('hrp'), tenantId, hostel.id, text(input.roomId, 80) || null, issue, actor.name, nowIso()).run()
}

export async function finishRepair(db: D1Database, tenantId: string, actor: HostelActor, id: string, note: unknown) {
  if (!actor.leader) {
    const row = await db.prepare(`SELECT hostel_id FROM hostel_repairs WHERE id = ? AND tenant_id = ?`).bind(String(id || ''), tenantId).first() as Record<string, any> | null
    if (!row || !runs(actor, await hostelById(db, tenantId, String(row.hostel_id)))) throw new HostelError('Only hostel supervisors close repairs.', 403)
  }
  const result = await db.prepare(`UPDATE hostel_repairs SET status = 'done', done_note = ?, done_at = ? WHERE id = ? AND tenant_id = ? AND status = 'open'`).bind(text(note, 300) || null, nowIso(), String(id || ''), tenantId).run()
  if (!result.meta?.changes) throw new HostelError('Repair not found or already done.', 404)
}

export async function listRepairs(db: D1Database, tenantId: string) {
  await ensureHostelTables(db)
  const rows = ((await db.prepare(`SELECT * FROM hostel_repairs WHERE tenant_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 100`).bind(tenantId).all()).results || []) as Record<string, any>[]
  return rows.map(row => ({ id: String(row.id), hostelId: String(row.hostel_id), roomId: String(row.room_id || ''), issue: String(row.issue), reportedBy: String(row.reported_by || ''), createdAt: String(row.created_at) }))
}

/** A child's boarding for their parent: current bed, exeats, visits. */
export async function childBoarding(db: D1Database, tenantId: string, studentIds: string[]) {
  await ensureHostelTables(db)
  const ids = studentIds.slice(0, 10)
  if (!ids.length) return { beds: [], exeats: [], visits: [] }
  const beds = ((await db.prepare(`SELECT a.*, h.name AS hostel_name, r.name AS room_name FROM hostel_allocations a JOIN hostels h ON h.id = a.hostel_id JOIN hostel_rooms r ON r.id = a.room_id
    WHERE a.tenant_id = ? AND a.student_id IN (${ids.map(() => '?').join(', ')}) AND a.start_date <= ? AND (a.end_date IS NULL OR a.end_date >= ?) LIMIT 10`).bind(tenantId, ...ids, today(), today()).all()).results || []) as Record<string, any>[]
  const [exeats, visits] = await Promise.all([listExeats(db, tenantId, { studentIds: ids }), listVisits(db, tenantId, { studentIds: ids })])
  return { beds: beds.map(row => ({ ...mapAllocation(row), hostelName: String(row.hostel_name), roomName: String(row.room_name) })), exeats, visits }
}
