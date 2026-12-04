// Parent–teacher meetings (roadmap module 25).
//
// A teacher (or the Owner / Head of School) offers times; a parent picks a child and books one
// of that child's teachers: an offered time confirms at once, any other time is a request the
// teacher accepts, moves (the parent then accepts) or declines. Afterwards the teacher records
// whether it held, an outcome the parent sees, private notes only staff in charge see, and
// follow-up actions anyone in the meeting can tick off.
//
// Times are the school's local wall-clock time, "YYYY-MM-DDTHH:MM". Every list is bounded and
// read by index; reminders are one indexed read a day.

export const MEETING_LEADERS = ['owner', 'hos']
export const MEETING_MODES = ['in_person', 'phone', 'video'] as const
export const MAX_PENDING_PER_TEACHER = 3
const MAX_SLOTS_PER_CALL = 24
const MAX_FOLLOW_UPS = 10
const LIST_LIMIT = 120

export class MeetingError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

export type Person = { id: string, name: string }
export type Viewer = { id: string, side: 'teacher' | 'parent' | 'leader' }
export type FollowUp = { text: string, dueOn: string, owner: 'school' | 'parent', done: boolean, doneBy: string }
export type Meeting = {
  id: string, studentId: string, studentName: string, className: string, parentId: string, parentName: string, teacherId: string, teacherName: string,
  slotId: string, startsAt: string, minutes: number, mode: string, place: string, topic: string, status: string, waitingFor: 'teacher' | 'parent' | '',
  reason: string, attendance: string, outcome: string, privateNotes?: string, followUps: FollowUp[], createdAt: string, updatedAt: string,
}

const now = () => new Date().toISOString()
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
const text = (value: unknown, limit = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const longText = (value: unknown, limit = 4000) => String(value ?? '').replace(/\r/g, '').trim().slice(0, limit)

/** The school's local time now (Lagos, UTC+1), as "YYYY-MM-DDTHH:MM". */
export function localNow(at = new Date()) {
  return new Date(at.getTime() + 3600_000).toISOString().slice(0, 16)
}

/** "2026-12-10" + "09:30" (or a full "2026-12-10T09:30") → "2026-12-10T09:30", or '' if not a real time. */
export function timeOf(day: unknown, clock?: unknown) {
  const raw = clock === undefined ? String(day || '') : `${String(day || '')}T${String(clock || '')}`
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})/.exec(raw.trim())
  if (!match) return ''
  const [, date, hours, minutes] = match
  const value = `${date}T${hours.padStart(2, '0')}:${minutes}`
  const parsed = Date.parse(`${value}:00Z`)
  if (Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 16) !== value) return ''
  return value
}

const modeOf = (value: unknown) => (MEETING_MODES as readonly string[]).includes(String(value)) ? String(value) : 'in_person'
const minutesOf = (value: unknown) => {
  const minutes = Math.round(Number(value) || 15)
  if (minutes < 5 || minutes > 120) throw new MeetingError('A meeting lasts from 5 to 120 minutes.')
  return minutes
}

const ready = new WeakSet<object>()
export async function ensureMeetingTables(db: D1Database) {
  if (ready.has(db as object)) return
  for (const statement of [
    `CREATE TABLE IF NOT EXISTS ptm_slots (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, teacher_id TEXT NOT NULL, teacher_name TEXT, starts_at TEXT NOT NULL, minutes INTEGER NOT NULL,
      mode TEXT NOT NULL, place TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_ptm_slots_teacher ON ptm_slots(tenant_id, teacher_id, starts_at)`,
    `CREATE TABLE IF NOT EXISTS ptm_meetings (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, student_id TEXT NOT NULL, student_name TEXT, class_name TEXT, parent_id TEXT NOT NULL, parent_name TEXT,
      teacher_id TEXT NOT NULL, teacher_name TEXT, slot_id TEXT, starts_at TEXT NOT NULL, minutes INTEGER NOT NULL, mode TEXT NOT NULL, place TEXT, topic TEXT,
      status TEXT NOT NULL, waiting_for TEXT, reason TEXT, attendance TEXT, outcome TEXT, private_notes TEXT, follow_ups TEXT, reminded INTEGER NOT NULL DEFAULT 0,
      decided_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE INDEX IF NOT EXISTS idx_ptm_meetings_teacher ON ptm_meetings(tenant_id, teacher_id, starts_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ptm_meetings_parent ON ptm_meetings(tenant_id, parent_id, starts_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ptm_meetings_student ON ptm_meetings(tenant_id, student_id, starts_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ptm_meetings_tenant_time ON ptm_meetings(tenant_id, starts_at)`,
    `CREATE INDEX IF NOT EXISTS idx_ptm_meetings_reminders ON ptm_meetings(status, reminded, starts_at)`,
  ]) await db.prepare(statement).run()
  ready.add(db as object)
}

function followUpsOf(raw: unknown): FollowUp[] {
  try {
    const list = JSON.parse(String(raw || '[]'))
    return Array.isArray(list) ? list.slice(0, MAX_FOLLOW_UPS).map((item: any) => ({ text: text(item?.text, 300), dueOn: /^\d{4}-\d{2}-\d{2}$/.test(String(item?.dueOn || '')) ? String(item.dueOn) : '', owner: item?.owner === 'parent' ? 'parent' : 'school', done: Boolean(item?.done), doneBy: text(item?.doneBy, 120) })).filter(item => item.text) : []
  } catch { return [] }
}

/** A meeting as this viewer may see it: private notes only for its teacher and the school's leaders. */
export function mapMeeting(row: Record<string, any>, viewer?: Viewer): Meeting {
  const showPrivate = Boolean(viewer && (viewer.side === 'leader' || (viewer.side === 'teacher' && viewer.id === String(row.teacher_id))))
  return {
    id: String(row.id), studentId: String(row.student_id), studentName: String(row.student_name || ''), className: String(row.class_name || ''),
    parentId: String(row.parent_id), parentName: String(row.parent_name || ''), teacherId: String(row.teacher_id), teacherName: String(row.teacher_name || ''),
    slotId: String(row.slot_id || ''), startsAt: String(row.starts_at), minutes: Number(row.minutes || 15), mode: String(row.mode || 'in_person'), place: String(row.place || ''),
    topic: String(row.topic || ''), status: String(row.status), waitingFor: (['teacher', 'parent'].includes(String(row.waiting_for)) ? String(row.waiting_for) : '') as Meeting['waitingFor'],
    reason: String(row.reason || ''), attendance: String(row.attendance || ''), outcome: String(row.outcome || ''),
    ...(showPrivate ? { privateNotes: String(row.private_notes || '') } : {}),
    followUps: followUpsOf(row.follow_ups), createdAt: String(row.created_at), updatedAt: String(row.updated_at),
  }
}

async function meetingRow(db: D1Database, tenantId: string, meetingId: string) {
  return await db.prepare(`SELECT * FROM ptm_meetings WHERE id = ? AND tenant_id = ?`).bind(meetingId, tenantId).first() as Record<string, any> | null
}

// ─── Offered times ────────────────────────────────────────────────────────────

export type Slot = { id: string, teacherId: string, teacherName: string, startsAt: string, minutes: number, mode: string, place: string, status: string }
const mapSlot = (row: Record<string, any>): Slot => ({ id: String(row.id), teacherId: String(row.teacher_id), teacherName: String(row.teacher_name || ''), startsAt: String(row.starts_at), minutes: Number(row.minutes || 15), mode: String(row.mode || 'in_person'), place: String(row.place || ''), status: String(row.status) })

/** Offer times on one day: given start times, or a run from `from` to `to` every `minutes`. */
export async function addSlots(db: D1Database, tenantId: string, teacher: Person, input: Record<string, any>, at = new Date()) {
  await ensureMeetingTables(db)
  const day = String(input.date || '')
  const minutes = minutesOf(input.minutes)
  let starts: string[] = Array.isArray(input.times) ? input.times.map((clock: unknown) => timeOf(day, clock)) : []
  if (!starts.length && input.from && input.to) {
    const first = timeOf(day, input.from)
    const last = timeOf(day, input.to)
    if (!first || !last || last <= first) throw new MeetingError('Choose a start and an end time on the same day.')
    for (let at = Date.parse(`${first}:00Z`); at + minutes * 60000 <= Date.parse(`${last}:00Z`) && starts.length <= MAX_SLOTS_PER_CALL; at += minutes * 60000) starts.push(new Date(at).toISOString().slice(0, 16))
  }
  if (starts.some(value => !value) || !starts.length) throw new MeetingError('Choose a date and the times you are free.')
  starts = [...new Set(starts)].sort()
  if (starts.length > MAX_SLOTS_PER_CALL) throw new MeetingError(`At most ${MAX_SLOTS_PER_CALL} times at once.`)
  if (starts[0] <= localNow(at)) throw new MeetingError('Those times have already passed.')
  const existing = await db.prepare(`SELECT starts_at FROM ptm_slots WHERE tenant_id = ? AND teacher_id = ? AND starts_at >= ? AND starts_at <= ? AND status != 'closed' LIMIT 200`)
    .bind(tenantId, teacher.id, starts[0], starts[starts.length - 1]).all()
  const taken = new Set(((existing.results || []) as Record<string, any>[]).map(row => String(row.starts_at)))
  const fresh = starts.filter(value => !taken.has(value))
  const mode = modeOf(input.mode)
  const place = text(input.place, 200)
  const stamp = now()
  if (fresh.length) {
    await db.batch(fresh.map(value => db.prepare(`INSERT INTO ptm_slots (id, tenant_id, teacher_id, teacher_name, starts_at, minutes, mode, place, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`)
      .bind(newId('pts'), tenantId, teacher.id, text(teacher.name, 120), value, minutes, mode, place, stamp)))
  }
  return { added: fresh.length, skipped: starts.length - fresh.length }
}

/** A teacher's own offered times from now on (open and booked). */
export async function listTeacherSlots(db: D1Database, tenantId: string, teacherId: string, at = new Date()) {
  await ensureMeetingTables(db)
  const rows = await db.prepare(`SELECT * FROM ptm_slots WHERE tenant_id = ? AND teacher_id = ? AND starts_at >= ? AND status != 'closed' ORDER BY starts_at LIMIT ?`)
    .bind(tenantId, teacherId, localNow(at), LIST_LIMIT).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapSlot)
}

/** Open times these teachers offer, from now on (what a parent can book). */
export async function openSlotsFor(db: D1Database, tenantId: string, teacherIds: string[], at = new Date()) {
  await ensureMeetingTables(db)
  const slots: Slot[] = []
  for (const teacherId of [...new Set(teacherIds)].slice(0, 20)) {
    // eslint-disable-next-line no-await-in-loop
    const rows = await db.prepare(`SELECT * FROM ptm_slots WHERE tenant_id = ? AND teacher_id = ? AND starts_at > ? AND status = 'open' ORDER BY starts_at LIMIT 12`)
      .bind(tenantId, teacherId, localNow(at)).all()
    slots.push(...((rows.results || []) as Record<string, any>[]).map(mapSlot))
  }
  return slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
}

/** Withdraw an offered time nobody has booked. */
export async function removeSlot(db: D1Database, tenantId: string, teacherId: string, slotId: string) {
  await ensureMeetingTables(db)
  const result = await db.prepare(`UPDATE ptm_slots SET status = 'closed' WHERE id = ? AND tenant_id = ? AND teacher_id = ? AND status = 'open'`).bind(slotId, tenantId, teacherId).run()
  if (!Number(result?.meta?.changes || 0)) throw new MeetingError('That time is booked or already gone. Cancel the meeting instead.', 409)
  return { removed: true }
}

// ─── Booking and answering ────────────────────────────────────────────────────

/** A parent books a teacher for a child: an offered time (confirmed) or a time they propose (requested). */
export async function requestMeeting(db: D1Database, tenantId: string, input: {
  parent: Person, student: Person & { className: string }, teacher: Person, slotId?: string, startsAt?: string, minutes?: number, mode?: string, place?: string, topic?: string,
}, at = new Date()) {
  await ensureMeetingTables(db)
  const topic = text(input.topic, 500)
  if (!topic) throw new MeetingError('Say briefly what you would like to talk about.')
  const pending = await db.prepare(`SELECT COUNT(*) AS n FROM ptm_meetings WHERE tenant_id = ? AND parent_id = ? AND teacher_id = ? AND status IN ('requested', 'proposed') AND starts_at >= ?`)
    .bind(tenantId, input.parent.id, input.teacher.id, localNow(at)).first() as Record<string, any> | null
  if (Number(pending?.n || 0) >= MAX_PENDING_PER_TEACHER) throw new MeetingError('You already have requests waiting for this teacher. Wait for an answer first.', 429)
  let slot: Slot | null = null
  let startsAt = ''
  let minutes = 15
  let mode = modeOf(input.mode)
  let place = text(input.place, 200)
  if (input.slotId) {
    const row = await db.prepare(`SELECT * FROM ptm_slots WHERE id = ? AND tenant_id = ? AND teacher_id = ?`).bind(String(input.slotId), tenantId, input.teacher.id).first() as Record<string, any> | null
    if (!row) throw new MeetingError('That time is not offered.', 404)
    slot = mapSlot(row)
    if (slot.startsAt <= localNow(at)) throw new MeetingError('That time has passed. Choose another.', 409)
    // Claim it first: two parents cannot book the same time.
    const claimed = await db.prepare(`UPDATE ptm_slots SET status = 'booked' WHERE id = ? AND status = 'open'`).bind(slot.id).run()
    if (!Number(claimed?.meta?.changes || 0)) throw new MeetingError('Someone has just booked that time. Choose another.', 409)
    startsAt = slot.startsAt
    minutes = slot.minutes
    mode = slot.mode
    place = slot.place
  } else {
    startsAt = timeOf(input.startsAt)
    if (!startsAt) throw new MeetingError('Choose a date and time, or one of the times the teacher offers.')
    if (startsAt <= localNow(at)) throw new MeetingError('Choose a time that has not passed.')
    minutes = minutesOf(input.minutes ?? 15)
  }
  const id = newId('ptm')
  const stamp = now()
  await db.prepare(`INSERT INTO ptm_meetings (id, tenant_id, student_id, student_name, class_name, parent_id, parent_name, teacher_id, teacher_name, slot_id, starts_at, minutes, mode, place, topic, status, waiting_for, follow_ups, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`)
    .bind(id, tenantId, input.student.id, text(input.student.name, 120), text(input.student.className, 60), input.parent.id, text(input.parent.name, 120), input.teacher.id, text(input.teacher.name, 120),
      slot?.id || null, startsAt, minutes, mode, place, topic, slot ? 'confirmed' : 'requested', slot ? '' : 'teacher', stamp, stamp).run()
  return mapMeeting((await meetingRow(db, tenantId, id))!, { id: input.parent.id, side: 'parent' })
}

const OPEN = ['requested', 'proposed', 'confirmed']

/**
 * Answer or change a meeting.
 *   teacher (or a leader): accept, propose (a new time), decline, cancel
 *   parent:                accept (a proposed time), cancel
 */
export async function respondToMeeting(db: D1Database, tenantId: string, meetingId: string, viewer: Viewer & { name: string }, input: Record<string, any>, at = new Date()) {
  await ensureMeetingTables(db)
  const row = await meetingRow(db, tenantId, meetingId)
  if (!row) throw new MeetingError('Meeting not found.', 404)
  const isTeacherSide = viewer.side === 'leader' || (viewer.side === 'teacher' && viewer.id === String(row.teacher_id))
  const isParent = viewer.side === 'parent' && viewer.id === String(row.parent_id)
  if (!isTeacherSide && !isParent) throw new MeetingError('This is not your meeting.', 403)
  const status = String(row.status)
  if (!OPEN.includes(status)) throw new MeetingError(`This meeting is already ${status}.`, 409)
  const action = String(input.action || '')
  const reason = text(input.reason, 300)
  let next: Record<string, unknown> = {}
  if (action === 'accept') {
    const waiting = String(row.waiting_for || '')
    if (status === 'confirmed') throw new MeetingError('This meeting is already confirmed.', 409)
    if ((waiting === 'teacher' && !isTeacherSide) || (waiting === 'parent' && !isParent)) throw new MeetingError('The other side has to answer this one.', 409)
    if (String(row.starts_at) <= localNow(at)) throw new MeetingError('That time has passed. Suggest another time instead.', 409)
    next = { status: 'confirmed', waiting_for: '', place: input.place !== undefined && isTeacherSide ? text(input.place, 200) : row.place, mode: input.mode && isTeacherSide ? modeOf(input.mode) : row.mode }
  } else if (action === 'propose') {
    if (!isTeacherSide) throw new MeetingError('Cancel this request and ask for a new time instead.', 403)
    const startsAt = timeOf(input.startsAt)
    if (!startsAt || startsAt <= localNow(at)) throw new MeetingError('Choose a new time that has not passed.')
    next = { status: 'proposed', waiting_for: 'parent', starts_at: startsAt, minutes: input.minutes ? minutesOf(input.minutes) : row.minutes, mode: input.mode ? modeOf(input.mode) : row.mode, place: input.place !== undefined ? text(input.place, 200) : row.place, reason }
  } else if (action === 'decline') {
    if (!isTeacherSide) throw new MeetingError('Use cancel to withdraw your request.', 403)
    if (status === 'confirmed') throw new MeetingError('This meeting is confirmed. Cancel it instead, with a reason.', 409)
    next = { status: 'declined', waiting_for: '', reason }
  } else if (action === 'cancel') {
    if (status === 'confirmed' && !reason) throw new MeetingError('Give a reason, so the other side knows why.')
    next = { status: 'cancelled', waiting_for: '', reason }
  } else throw new MeetingError('Unknown action.')
  // An offered time comes free again when the meeting on it ends without happening, or moves.
  const freesSlot = row.slot_id && (['declined', 'cancelled'].includes(String(next.status)) || (next.starts_at && next.starts_at !== row.starts_at))
  const columns = Object.keys(next)
  const statements = [db.prepare(`UPDATE ptm_meetings SET ${columns.map(column => `${column} = ?`).join(', ')}, ${freesSlot ? 'slot_id = NULL, ' : ''}decided_by = ?, updated_at = ? WHERE id = ? AND status = ?`)
    .bind(...columns.map(column => next[column] as any), text(viewer.name, 120), now(), meetingId, status)]
  if (freesSlot) statements.push(db.prepare(`UPDATE ptm_slots SET status = CASE WHEN starts_at > ? THEN 'open' ELSE 'closed' END WHERE id = ? AND tenant_id = ?`).bind(localNow(at), String(row.slot_id), tenantId))
  await db.batch(statements)
  return mapMeeting((await meetingRow(db, tenantId, meetingId))!, viewer)
}

/** After the meeting: held or missed, the outcome the parent sees, private notes, follow-up actions. */
export async function recordMeeting(db: D1Database, tenantId: string, meetingId: string, viewer: Viewer & { name: string }, input: Record<string, any>, at = new Date()) {
  await ensureMeetingTables(db)
  const row = await meetingRow(db, tenantId, meetingId)
  if (!row) throw new MeetingError('Meeting not found.', 404)
  if (!(viewer.side === 'leader' || (viewer.side === 'teacher' && viewer.id === String(row.teacher_id)))) throw new MeetingError('Only the teacher in the meeting records it.', 403)
  if (!['confirmed', 'held', 'missed'].includes(String(row.status))) throw new MeetingError('Only a confirmed meeting can be recorded.', 409)
  if (String(row.starts_at) > localNow(at)) throw new MeetingError('Record the meeting once it has started.', 409)
  const attendance = ['held', 'missed_parent', 'missed_teacher'].includes(String(input.attendance)) ? String(input.attendance) : ''
  if (!attendance) throw new MeetingError('Say whether the meeting held, or who missed it.')
  const previous = followUpsOf(row.follow_ups)
  const followUps = Array.isArray(input.followUps) ? followUpsOf(JSON.stringify(input.followUps)) : previous
  await db.prepare(`UPDATE ptm_meetings SET status = ?, attendance = ?, outcome = ?, private_notes = ?, follow_ups = ?, decided_by = ?, updated_at = ? WHERE id = ?`)
    .bind(attendance === 'held' ? 'held' : 'missed', attendance, longText(input.outcome ?? row.outcome, 2000), longText(input.privateNotes ?? row.private_notes, 4000), JSON.stringify(followUps), text(viewer.name, 120), now(), meetingId).run()
  return mapMeeting((await meetingRow(db, tenantId, meetingId))!, viewer)
}

/** Tick a follow-up action done (or not): the teacher, a leader, or the parent for their own actions. */
export async function setFollowUpDone(db: D1Database, tenantId: string, meetingId: string, viewer: Viewer & { name: string }, index: number, done: boolean) {
  await ensureMeetingTables(db)
  const row = await meetingRow(db, tenantId, meetingId)
  if (!row) throw new MeetingError('Meeting not found.', 404)
  const list = followUpsOf(row.follow_ups)
  const item = list[index]
  if (!item) throw new MeetingError('Follow-up not found.', 404)
  const schoolSide = viewer.side === 'leader' || (viewer.side === 'teacher' && viewer.id === String(row.teacher_id))
  const parentSide = viewer.side === 'parent' && viewer.id === String(row.parent_id) && item.owner === 'parent'
  if (!schoolSide && !parentSide) throw new MeetingError('Only the people in this meeting can tick its actions.', 403)
  list[index] = { ...item, done, doneBy: done ? text(viewer.name, 120) : '' }
  await db.prepare(`UPDATE ptm_meetings SET follow_ups = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify(list), now(), meetingId).run()
  return mapMeeting((await meetingRow(db, tenantId, meetingId))!, viewer)
}

// ─── Lists, the report and reminders ──────────────────────────────────────────

/** Meetings by teacher, parent, students or (leaders) the whole school, newest window first. */
export async function listMeetings(db: D1Database, tenantId: string, viewer: Viewer, filter: { teacherId?: string, parentId?: string, studentIds?: string[], from?: string, to?: string, limit?: number } = {}) {
  await ensureMeetingTables(db)
  const limit = Math.min(Math.max(1, Math.floor(Number(filter.limit) || LIST_LIMIT)), 300)
  const from = timeOf(filter.from) || '0000-01-01T00:00'
  const to = timeOf(filter.to) || '9999-12-31T23:59'
  let rows: Record<string, any>[] = []
  if (filter.teacherId) {
    rows = ((await db.prepare(`SELECT * FROM ptm_meetings WHERE tenant_id = ? AND teacher_id = ? AND starts_at BETWEEN ? AND ? ORDER BY starts_at DESC LIMIT ?`).bind(tenantId, filter.teacherId, from, to, limit).all()).results || []) as Record<string, any>[]
  } else if (filter.parentId) {
    rows = ((await db.prepare(`SELECT * FROM ptm_meetings WHERE tenant_id = ? AND parent_id = ? AND starts_at BETWEEN ? AND ? ORDER BY starts_at DESC LIMIT ?`).bind(tenantId, filter.parentId, from, to, limit).all()).results || []) as Record<string, any>[]
  } else if (filter.studentIds?.length) {
    for (const studentId of filter.studentIds.slice(0, 10)) {
      // eslint-disable-next-line no-await-in-loop
      rows.push(...(((await db.prepare(`SELECT * FROM ptm_meetings WHERE tenant_id = ? AND student_id = ? AND starts_at BETWEEN ? AND ? ORDER BY starts_at DESC LIMIT ?`).bind(tenantId, studentId, from, to, limit).all()).results || []) as Record<string, any>[]))
    }
  } else if (viewer.side === 'leader') {
    rows = ((await db.prepare(`SELECT * FROM ptm_meetings WHERE tenant_id = ? AND starts_at BETWEEN ? AND ? ORDER BY starts_at DESC LIMIT ?`).bind(tenantId, from, to, limit).all()).results || []) as Record<string, any>[]
  }
  return rows.sort((a, b) => String(b.starts_at).localeCompare(String(a.starts_at))).slice(0, limit).map(row => mapMeeting(row, viewer))
}

/** The school's meetings over a period: how many, by outcome and by teacher, and open actions. */
export async function meetingReport(db: D1Database, tenantId: string, from: string, to: string) {
  await ensureMeetingTables(db)
  const rows = ((await db.prepare(`SELECT teacher_id, teacher_name, status, follow_ups FROM ptm_meetings WHERE tenant_id = ? AND starts_at BETWEEN ? AND ? ORDER BY starts_at LIMIT 2000`)
    .bind(tenantId, timeOf(from) || '0000-01-01T00:00', timeOf(to) || '9999-12-31T23:59').all()).results || []) as Record<string, any>[]
  const byStatus: Record<string, number> = {}
  const byTeacher = new Map<string, { teacherId: string, teacherName: string, total: number, held: number, missed: number, waiting: number }>()
  let openActions = 0
  for (const row of rows) {
    const status = String(row.status)
    byStatus[status] = (byStatus[status] || 0) + 1
    const entry = byTeacher.get(String(row.teacher_id)) || { teacherId: String(row.teacher_id), teacherName: String(row.teacher_name || ''), total: 0, held: 0, missed: 0, waiting: 0 }
    entry.total += 1
    if (status === 'held') entry.held += 1
    if (status === 'missed') entry.missed += 1
    if (status === 'requested' || status === 'proposed') entry.waiting += 1
    byTeacher.set(entry.teacherId, entry)
    openActions += followUpsOf(row.follow_ups).filter(item => !item.done).length
  }
  return { total: rows.length, capped: rows.length >= 2000, byStatus, teachers: [...byTeacher.values()].sort((a, b) => b.total - a.total), openActions }
}

/** Confirmed meetings today that have not been reminded (100 at most), marked reminded. */
export async function takeTodaysReminders(db: D1Database, at = new Date()) {
  await ensureMeetingTables(db)
  const day = localNow(at).slice(0, 10)
  const rows = ((await db.prepare(`SELECT * FROM ptm_meetings WHERE status = 'confirmed' AND reminded = 0 AND starts_at BETWEEN ? AND ? ORDER BY starts_at LIMIT 100`)
    .bind(`${day}T00:00`, `${day}T23:59`).all()).results || []) as Record<string, any>[]
  if (rows.length) await db.prepare(`UPDATE ptm_meetings SET reminded = 1 WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(rows.map(row => row.id))).run()
  return rows.map(row => ({ ...mapMeeting(row), tenantId: String(row.tenant_id) }))
}

export const MODE_LABELS: Record<string, string> = { in_person: 'At school', phone: 'Phone call', video: 'Video call' }
/** "Wed 10 Dec, 09:30" */
export function whenLabel(startsAt: string) {
  const parsed = new Date(`${startsAt}:00Z`)
  if (Number.isNaN(parsed.getTime())) return startsAt
  const day = parsed.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  return `${day}, ${startsAt.slice(11, 16)}`
}
