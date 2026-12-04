// How many people each school really has, for Ami's planning: current students, past students,
// teachers, other staff and parents. Counted from `users` (each person's main role) one school at
// a time through the (tenantId, role, status) index, and kept in a small summary table, so a page
// load reads the summary and only recounts schools whose numbers are older than half an hour.

export type PeopleCounts = {
  tenantId: string
  students: number
  pastStudents: number
  teachers: number
  staff: number
  pastStaff: number
  parents: number
  updatedAt: string
}

const PAST_STATUSES = ['inactive', 'alumni', 'graduated', 'withdrawn', 'transferred', 'archived', 'removed', 'suspended', 'deleted']
const PARENT_ROLES = new Set(['parent', 'caregiver', 'guardian'])
const NOT_SCHOOL_PEOPLE = new Set(['ami', 'shareholder', 'growthpartner'])
const MAX_AGE_MS = 30 * 60_000

let tableReady: D1Database | null = null
export async function ensurePeopleCountsTable(db: D1Database) {
  if (tableReady === db) return
  await db.prepare(`CREATE TABLE IF NOT EXISTS tenant_people_counts (tenant_id TEXT PRIMARY KEY, students INTEGER NOT NULL DEFAULT 0, past_students INTEGER NOT NULL DEFAULT 0, teachers INTEGER NOT NULL DEFAULT 0, staff INTEGER NOT NULL DEFAULT 0, past_staff INTEGER NOT NULL DEFAULT 0, parents INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)`).run()
  tableReady = db
}

const mapRow = (row: Record<string, any>): PeopleCounts => ({
  tenantId: String(row.tenant_id), students: Number(row.students || 0), pastStudents: Number(row.past_students || 0), teachers: Number(row.teachers || 0),
  staff: Number(row.staff || 0), pastStaff: Number(row.past_staff || 0), parents: Number(row.parents || 0), updatedAt: String(row.updated_at || ''),
})

/** Count one school (one indexed query) and keep the result. Staff includes teachers and the owner. */
export async function countSchoolPeople(db: D1Database, tenantId: string, at = new Date()): Promise<PeopleCounts> {
  await ensurePeopleCountsTable(db)
  const rows = ((await db.prepare(`SELECT lower(trim(coalesce(role, ''))) AS role, lower(trim(coalesce(status, ''))) AS status, COUNT(*) AS n FROM users WHERE tenantId = ? GROUP BY 1, 2`).bind(tenantId).all()).results || []) as Record<string, any>[]
  const counts: PeopleCounts = { tenantId, students: 0, pastStudents: 0, teachers: 0, staff: 0, pastStaff: 0, parents: 0, updatedAt: at.toISOString() }
  for (const row of rows) {
    const role = String(row.role || '')
    const past = PAST_STATUSES.includes(String(row.status || ''))
    const n = Number(row.n || 0)
    if (!role || NOT_SCHOOL_PEOPLE.has(role)) continue
    if (role === 'student') { if (past) counts.pastStudents += n; else counts.students += n }
    else if (PARENT_ROLES.has(role)) { if (!past) counts.parents += n }
    else if (past) counts.pastStaff += n
    else { counts.staff += n; if (role === 'teacher' || role === 'classteacher') counts.teachers += n }
  }
  await db.prepare(`INSERT INTO tenant_people_counts (tenant_id, students, past_students, teachers, staff, past_staff, parents, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id) DO UPDATE SET students = excluded.students, past_students = excluded.past_students, teachers = excluded.teachers, staff = excluded.staff, past_staff = excluded.past_staff, parents = excluded.parents, updated_at = excluded.updated_at`)
    .bind(tenantId, counts.students, counts.pastStudents, counts.teachers, counts.staff, counts.pastStaff, counts.parents, counts.updatedAt).run()
  return counts
}

/**
 * Every school's counts: the summary in one read, recounting at most `maxRefresh` schools whose
 * numbers are missing or older than half an hour (oldest first) — or all of them, up to that
 * bound, when `force` is set. Keeps each request well inside Workers Free's 50 queries.
 */
export async function peopleCountsFor(db: D1Database, tenantIds: string[], options: { force?: boolean, maxRefresh?: number, at?: Date } = {}) {
  await ensurePeopleCountsTable(db)
  const at = options.at || new Date()
  const byTenant = new Map<string, PeopleCounts>()
  for (const row of ((await db.prepare(`SELECT * FROM tenant_people_counts LIMIT 5000`).all()).results || []) as Record<string, any>[]) byTenant.set(String(row.tenant_id), mapRow(row))
  const stale = tenantIds
    .filter(id => options.force || !byTenant.has(id) || at.getTime() - new Date(byTenant.get(id)!.updatedAt).getTime() > MAX_AGE_MS)
    .sort((a, b) => String(byTenant.get(a)?.updatedAt || '').localeCompare(String(byTenant.get(b)?.updatedAt || '')))
    .slice(0, options.maxRefresh ?? 12)
  for (const id of stale) {
    // eslint-disable-next-line no-await-in-loop
    byTenant.set(id, await countSchoolPeople(db, id, at).catch(() => byTenant.get(id) || { tenantId: id, students: 0, pastStudents: 0, teachers: 0, staff: 0, pastStaff: 0, parents: 0, updatedAt: '' }))
  }
  return byTenant
}

export function totalsOf(counts: Iterable<PeopleCounts>) {
  const totals = { students: 0, pastStudents: 0, teachers: 0, staff: 0, pastStaff: 0, parents: 0 }
  for (const item of counts) {
    totals.students += item.students; totals.pastStudents += item.pastStudents; totals.teachers += item.teachers
    totals.staff += item.staff; totals.pastStaff += item.pastStaff; totals.parents += item.parents
  }
  return totals
}
