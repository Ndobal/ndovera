// The features a school uses (Settings → Features). A school turns off what it does not need —
// one that only wants school fees turns everything else off — and turns features on as it grows.
// Everything is on by default except Hostel, which a school turns on only if it has boarders.
//
// `paths` are the sidebar pages (the part after /roles/<role>/) a feature owns: they disappear for
// every role when the feature is off. `api` are the server routes it owns: they refuse requests
// from that school while it is off. People, classes, sessions and settings are core: always on.
//
// One row per school, read by primary key and cached in memory for a minute.

export type ModuleDef = { key: string, label: string, group: string, description: string, paths: string[], api?: string[], defaultOn?: boolean }

export const MODULES: ModuleDef[] = [
  { key: 'fees', group: 'Money', label: 'School fees and finance', description: 'Fee setup, invoices, payments, receipts, reconciliation and expenses.', paths: ['fees', 'finance', 'finance-report', 'receipts', 'reconciliation', 'expenses'] },
  { key: 'payroll', group: 'Money', label: 'Payroll and payslips', description: 'Monthly payroll and staff payslips.', paths: ['payroll', 'payslip'] },
  { key: 'wallet', group: 'Money', label: 'Wallets', description: 'Student pocket-money wallets, AI credits and staff withdrawals.', paths: ['wallet'], api: ['/api/wallet'] },
  { key: 'canteen', group: 'Money', label: 'Canteen and tuck shop', description: 'Selling, stock and student accounts.', paths: ['canteen', 'tuck-shop', 'menu', 'orders', 'sales'], api: ['/api/canteen', '/api/tuck'] },
  { key: 'procurement', group: 'Money', label: 'Store, inventory and procurement', description: 'Stock, assets, purchase requests, purchase orders, goods received and supplier invoices.', paths: ['store', 'inventory', 'assets', 'requisitions', 'receiving', 'procurement'], api: ['/api/procurement'] },

  { key: 'results', group: 'Teaching', label: 'Results and report cards', description: 'Score sheets, approval and published results.', paths: ['results', 'scores', 'offline-ca', 'class-report', 'academic-history', 'exam-letterhead'] },
  { key: 'exams', group: 'Teaching', label: 'Exams and CBT', description: 'Exam papers, sittings, question bank and invigilation.', paths: ['exams', 'exam-readiness', 'invigilation', 'questionbank', 'question-bank', 'assessments', 'exam-requests'], api: ['/api/exam-sittings', '/api/exam-requests'] },
  { key: 'classroom', group: 'Teaching', label: 'Classroom and learning materials', description: 'Classwork, assignments, lesson notes and materials.', paths: ['classroom', 'assignments', 'materials', 'lessons', 'offline-notes', 'resources', 'curriculum', 'submissions'] },
  { key: 'practice', group: 'Teaching', label: 'Practice', description: 'Student practice questions and passes.', paths: ['practice', 'practice-passes', 'pass-codes'] },
  { key: 'attendance', group: 'Teaching', label: 'Attendance', description: 'Student and staff attendance, punctuality.', paths: ['attendance', 'punctuality'] },
  { key: 'timetable', group: 'Teaching', label: 'Timetable', description: 'Class and teacher timetables.', paths: ['timetable'] },
  { key: 'ai', group: 'Teaching', label: 'Ndovera AI', description: 'The AI tutor and AI helpers.', paths: ['professor-vera', 'ai-assistant'] },
  { key: 'library', group: 'Teaching', label: 'Library', description: 'Books, loans and the digital library.', paths: ['library', 'library-admin', 'borrowing', 'catalogue', 'digital-library', 'returns'], api: ['/api/school-library'] },

  { key: 'messaging', group: 'People and communication', label: 'Messaging and announcements', description: 'School messages, announcements and parent notices.', paths: ['messaging', 'communications', 'communication'] },
  { key: 'meetings', group: 'People and communication', label: 'Parent–teacher meetings', description: 'Booking and recording meetings.', paths: ['meetings'], api: ['/api/meetings'] },
  { key: 'helpdesk', group: 'People and communication', label: 'Help and complaints', description: 'Tickets for complaints, requests and support.', paths: ['helpdesk'], api: ['/api/tickets'] },
  { key: 'documents', group: 'People and communication', label: 'Official documents', description: 'Certificates and letters anyone can check online.', paths: ['documents'], api: ['/api/documents'] },
  { key: 'admissions', group: 'People and communication', label: 'Admissions', description: 'Enquiries, applications, offers and enrolment.', paths: ['admissions', 'admission-pipeline', 'admission-office'], api: ['/api/admissions-crm'] },
  { key: 'frontoffice', group: 'People and communication', label: 'Front office and visitors', description: 'Visitor sign-in, passes and enquiries.', paths: ['visits', 'visitors', 'front-office'], api: ['/api/front-office'] },
  { key: 'alumni', group: 'People and communication', label: 'Alumni', description: 'Past students and their records.', paths: ['alumni'], api: ['/api/alumni'] },
  { key: 'evaluations', group: 'People and communication', label: 'Staff evaluations', description: 'Staff appraisals and colleague reviews.', paths: ['staff-evaluation', 'evaluate-colleagues'], api: ['/api/staff-evaluations'] },

  { key: 'transport', group: 'School life', label: 'School bus', description: 'Routes, riders and bus runs.', paths: ['transport', 'routes', 'fleet'], api: ['/api/transport'] },
  { key: 'health', group: 'School life', label: 'Clinic and health records', description: 'Sick-bay visits and health profiles.', paths: ['health', 'patients', 'medication', 'emergencies', 'hygiene'], api: ['/api/health'] },
  { key: 'hostel', group: 'School life', label: 'Hostel and boarding', description: 'Hostels, rooms, beds, boarders and exeat. Turn on only if the school has boarders.', paths: ['hostel'], api: ['/api/hostel'], defaultOn: false },
  { key: 'events', group: 'School life', label: 'School events', description: 'Events, registration and event budgets.', paths: ['school-events', 'events'], api: ['/api/events', '/api/events-report', '/api/events-people'] },
  { key: 'clubs', group: 'School life', label: 'Clubs', description: 'Clubs, members and club activities.', paths: ['clubs'], api: ['/api/clubs'] },
  { key: 'championships', group: 'School life', label: 'Championships', description: 'Inter-school competitions and medals.', paths: ['championships', 'competitions', 'medals'] },
  { key: 'birthdays', group: 'School life', label: 'Birthdays', description: 'Birthday cards and wishes.', paths: ['birthdays'], api: ['/api/birthdays'] },
  { key: 'safety', group: 'School life', label: 'Safety and discipline', description: 'Security, incidents, behaviour and welfare records.', paths: ['security', 'incidents', 'discipline', 'behavior', 'welfare'] },
  { key: 'website', group: 'School life', label: 'School website', description: 'The school’s public website.', paths: ['website', 'own-website'] },
]

export const MODULE_KEYS = MODULES.map(module => module.key)
export const MODULE_EDITORS = ['owner', 'hos']
const byKey = new Map(MODULES.map(module => [module.key, module]))

export class ModuleError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const ready = new WeakSet<object>()
async function ensureTable(db: D1Database) {
  if (ready.has(db as object)) return
  await db.prepare(`CREATE TABLE IF NOT EXISTS school_modules (tenant_id TEXT PRIMARY KEY, choices_json TEXT NOT NULL, updated_at TEXT, updated_by TEXT)`).run()
  ready.add(db as object)
}

const cache = new Map<string, { at: number, choices: Record<string, boolean> }>()
const CACHE_MS = 60_000

/** The school's own choices (only features it has switched away from the default). */
export async function loadChoices(db: D1Database, tenantId: string, fresh = false): Promise<Record<string, boolean>> {
  const hit = cache.get(tenantId)
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.choices
  await ensureTable(db)
  const row = await db.prepare(`SELECT choices_json FROM school_modules WHERE tenant_id = ?`).bind(tenantId).first().catch(() => null) as Record<string, any> | null
  let choices: Record<string, boolean> = {}
  try { choices = JSON.parse(String(row?.choices_json || '{}')) || {} } catch { choices = {} }
  cache.set(tenantId, { at: Date.now(), choices })
  return choices
}

export const isOn = (choices: Record<string, boolean>, key: string) => (typeof choices[key] === 'boolean' ? choices[key] : byKey.get(key)?.defaultOn !== false)

export async function schoolModules(db: D1Database, tenantId: string, fresh = false) {
  const choices = tenantId ? await loadChoices(db, tenantId, fresh) : {}
  const modules = MODULES.map(module => ({ key: module.key, label: module.label, group: module.group, description: module.description, paths: module.paths, on: isOn(choices, module.key) }))
  return { modules, offPaths: modules.filter(module => !module.on).flatMap(module => module.paths) }
}

export async function isModuleOn(db: D1Database, tenantId: string, key: string) {
  if (!tenantId) return true
  return isOn(await loadChoices(db, tenantId), key)
}

export async function saveModuleChoices(db: D1Database, tenantId: string, input: Record<string, unknown>, by: string) {
  await ensureTable(db)
  const current = await loadChoices(db, tenantId, true)
  const next: Record<string, boolean> = { ...current }
  for (const [key, value] of Object.entries(input || {})) {
    if (!byKey.has(key)) throw new ModuleError(`Unknown feature: ${key}.`)
    next[key] = Boolean(value)
  }
  await db.prepare(`INSERT INTO school_modules (tenant_id, choices_json, updated_at, updated_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(tenant_id) DO UPDATE SET choices_json = excluded.choices_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .bind(tenantId, JSON.stringify(next), new Date().toISOString(), by).run()
  cache.set(tenantId, { at: Date.now(), choices: next })
  return schoolModules(db, tenantId)
}

/** The feature that owns this API path, if any (the longest matching prefix). */
export function moduleForApiPath(path: string) {
  let found: ModuleDef | null = null
  let length = 0
  for (const module of MODULES) {
    for (const prefix of module.api || []) {
      if ((path === prefix || path.startsWith(`${prefix}/`)) && prefix.length > length) { found = module; length = prefix.length }
    }
  }
  return found
}

/** Clears the in-memory cache (tests). */
export function resetModuleCache() { cache.clear() }
