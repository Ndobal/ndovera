function parseJsonField<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value) return fallback

  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function normalizeKeyPart(value: unknown) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'na'
}

function normalizeEntryCaComponents(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {} as Record<string, number>

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .map(([key, componentScore]) => {
        const normalizedKey = normalizeKeyPart(key)
        const numeric = Number(componentScore || 0)
        return [normalizedKey, Number.isFinite(numeric) ? Math.max(0, numeric) : 0]
      })
      .filter(([key]) => Boolean(key))
  )
}

function buildBatchId(tenantId: string, classId: string, sessionName: string, termName: string) {
  return `resultbatch_${normalizeKeyPart(tenantId)}_${normalizeKeyPart(classId)}_${normalizeKeyPart(sessionName)}_${normalizeKeyPart(termName)}`
}

function buildEntryId(batchId: string, studentId: string, subjectId: string) {
  return `resultentry_${normalizeKeyPart(batchId)}_${normalizeKeyPart(studentId)}_${normalizeKeyPart(subjectId)}`
}

function buildPublicationId(tenantId: string, studentId: string, sessionName: string, termName: string) {
  return `resultpub_${normalizeKeyPart(tenantId)}_${normalizeKeyPart(studentId)}_${normalizeKeyPart(sessionName)}_${normalizeKeyPart(termName)}`
}

export function buildProfileId(batchId: string, studentId: string) {
  return `resultprofile_${normalizeKeyPart(batchId)}_${normalizeKeyPart(studentId)}`
}

const RESULT_SETTINGS_DDL = `CREATE TABLE IF NOT EXISTS result_settings (
  tenant_id TEXT PRIMARY KEY,
  template_key TEXT,
  grading_scale_json TEXT,
  rating_scale_json TEXT,
  affective_scale_json TEXT,
  affective_domains_json TEXT,
  metadata_json TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL
)`

// Per-section overrides (Nursery / Primary / Secondary). A missing section row
// falls back to the school-wide result_settings above, so existing schools are
// unaffected until they configure a section.
const RESULT_SETTINGS_SECTIONS_DDL = `CREATE TABLE IF NOT EXISTS result_settings_sections (
  tenant_id TEXT,
  section TEXT,
  template_key TEXT,
  grading_scale_json TEXT,
  rating_scale_json TEXT,
  affective_scale_json TEXT,
  affective_domains_json TEXT,
  metadata_json TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, section)
)`

const RESULT_BATCHES_DDL = `CREATE TABLE IF NOT EXISTS result_batches (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  session_name TEXT NOT NULL,
  term_name TEXT NOT NULL,
  status TEXT NOT NULL,
  template_key TEXT,
  settings_snapshot_json TEXT,
  entry_count INTEGER NOT NULL DEFAULT 0,
  publication_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  submitted_by TEXT,
  submitted_at TEXT,
  approved_by TEXT,
  approved_at TEXT,
  published_at TEXT,
  UNIQUE(tenant_id, class_id, session_name, term_name)
)`

const RESULT_ENTRIES_DDL = `CREATE TABLE IF NOT EXISTS result_ca_entries (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  session_name TEXT NOT NULL,
  term_name TEXT NOT NULL,
  student_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  teacher_id TEXT,
  ca_components_json TEXT,
  ca_score REAL NOT NULL DEFAULT 0,
  exam_score REAL NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(batch_id, student_id, subject_id)
)`

const RESULT_STUDENT_PROFILES_DDL = `CREATE TABLE IF NOT EXISTS result_student_profiles (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  session_name TEXT NOT NULL,
  term_name TEXT NOT NULL,
  student_id TEXT NOT NULL,
  attendance_rate REAL NOT NULL DEFAULT 0,
  affective_json TEXT,
  ratings_json TEXT,
  teacher_remark TEXT,
  principal_remark TEXT,
  promotion_status TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(batch_id, student_id)
)`

const RESULT_PUBLICATIONS_DDL = `CREATE TABLE IF NOT EXISTS result_publications (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  session_name TEXT NOT NULL,
  term_name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  published_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(tenant_id, student_id, session_name, term_name)
)`

const RESULT_DOCUMENTS_DDL = `CREATE TABLE IF NOT EXISTS result_documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  session_name TEXT NOT NULL,
  term_name TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  file_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  uploaded_by TEXT,
  uploaded_at TEXT NOT NULL,
  metadata_json TEXT
)`

// Every override of someone else's score row (class teacher over a subject
// teacher, HoS/owner over anyone) is written here with the before and after.
const RESULT_ENTRY_AUDIT_DDL = `CREATE TABLE IF NOT EXISTS result_entry_audit (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_name TEXT,
  actor_id TEXT,
  actor_name TEXT,
  actor_role TEXT,
  replaced_by TEXT,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  created_at TEXT NOT NULL
)`

// One row per school per term once the HoS/owner opens the exam period. No row
// means exams have not been activated for that term.
const RESULT_EXAM_PERIODS_DDL = `CREATE TABLE IF NOT EXISTS result_exam_periods (
  tenant_id TEXT NOT NULL,
  session_name TEXT NOT NULL,
  term_name TEXT NOT NULL,
  status TEXT NOT NULL,
  activated_by TEXT,
  activated_at TEXT,
  ended_by TEXT,
  ended_at TEXT,
  PRIMARY KEY (tenant_id, session_name, term_name)
)`

// A subject teacher hands in one C.A. (or all of them) for a class and subject:
// submitted → approved by the section head → approved by the HoS/Owner (locked
// into the result), or returned for correction at either step.
const CA_SUBMISSIONS_DDL = `CREATE TABLE IF NOT EXISTS ca_submissions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  session_name TEXT NOT NULL,
  term_name TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_name TEXT,
  component_key TEXT NOT NULL,
  component_label TEXT,
  teacher_id TEXT,
  teacher_name TEXT,
  status TEXT NOT NULL,
  submitted_at TEXT,
  section_approved_by_name TEXT,
  section_approved_at TEXT,
  approved_by_name TEXT,
  approved_at TEXT,
  returned_by_name TEXT,
  returned_at TEXT,
  return_note TEXT,
  history_json TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(batch_id, subject_id, component_key)
)`

// Every publish, republish and unpublish of a class's results: who, when, which students, why.
const RESULT_PUBLISH_LOG_DDL = `CREATE TABLE IF NOT EXISTS result_publish_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  session_name TEXT NOT NULL,
  term_name TEXT NOT NULL,
  action TEXT NOT NULL,
  scope TEXT NOT NULL,
  student_count INTEGER NOT NULL DEFAULT 0,
  student_ids_json TEXT,
  reason TEXT,
  actor_name TEXT,
  created_at TEXT NOT NULL
)`

/**
 * Practice results live in the same tables as real ones, under a period name no
 * school can type, so the real engine computes them exactly as it would a real
 * term. They are never written to result_publications, and real routes refuse
 * this period name.
 */
export const PRACTICE_PERIOD_KEY = '__practice__'
export const PRACTICE_SESSION_LABEL = 'Practice Session'
export const PRACTICE_TERM_LABEL = 'Practice Term'

// The DDL above runs once per database handle per isolate, not on every read.
const _resultsTablesReady = new WeakSet<object>()

export async function ensureResultsTables(db: D1Database) {
  if (_resultsTablesReady.has(db as object)) return
  await db.prepare(RESULT_SETTINGS_DDL).run()
  await db.prepare(RESULT_SETTINGS_SECTIONS_DDL).run()
  await db.prepare(RESULT_BATCHES_DDL).run()
  // Batches created from now on also carry the academic calendar's stable ids.
  // Older batches keep only their names and are left exactly where they are.
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN session_id TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN term_id TEXT') } catch {}
  // The class teacher can schedule the class hand-in; the minute cron hands it in when it falls due.
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN scheduled_handin_at TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN scheduled_handin_by TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN scheduled_handin_name TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN handin_note TEXT') } catch {}
  // The account of whoever approved (approved_by keeps their name): their name and signature go on the result.
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN approved_by_id TEXT') } catch {}
  // Published once: later publishes replace the results silently (no new parent message).
  // Unpublished: when and by whom the last results were taken down.
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN first_published_at TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN unpublished_at TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_batches ADD COLUMN unpublished_by TEXT') } catch {}
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_result_batches_scheduled ON result_batches(scheduled_handin_at) WHERE scheduled_handin_at IS NOT NULL').run()
  await db.prepare(RESULT_ENTRIES_DDL).run()
  try { await db.exec('ALTER TABLE result_ca_entries ADD COLUMN ca_components_json TEXT') } catch {}
  // 0 = the subject teacher's own entry, 1 = class teacher override, 2 = HoS/owner override.
  try { await db.exec('ALTER TABLE result_ca_entries ADD COLUMN override_rank INTEGER NOT NULL DEFAULT 0') } catch {}
  try { await db.exec('ALTER TABLE result_ca_entries ADD COLUMN override_by TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_ca_entries ADD COLUMN override_name TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_ca_entries ADD COLUMN override_role TEXT') } catch {}
  try { await db.exec('ALTER TABLE result_ca_entries ADD COLUMN override_at TEXT') } catch {}
  // Parts left empty ('exam', 'ca' or a C.A. component key) as JSON; NULL on older rows, where a 0 counts as not entered.
  try { await db.exec('ALTER TABLE result_ca_entries ADD COLUMN blank_parts TEXT') } catch {}
  await db.prepare(RESULT_STUDENT_PROFILES_DDL).run()
  // Report-card extras: physical development, attendance figures and page-2 answers.
  try { await db.exec('ALTER TABLE result_student_profiles ADD COLUMN extra_json TEXT') } catch {}
  // Who wrote the head's comment (HoS, Owner, Head Teacher, Principal): kept when a teacher saves.
  try { await db.exec('ALTER TABLE result_student_profiles ADD COLUMN head_remark_by TEXT') } catch {}
  await db.prepare(RESULT_PUBLICATIONS_DDL).run()
  await db.prepare(RESULT_DOCUMENTS_DDL).run()
  await db.prepare(RESULT_ENTRY_AUDIT_DDL).run()
  await db.prepare(RESULT_EXAM_PERIODS_DDL).run()
  await db.prepare(CA_SUBMISSIONS_DDL).run()
  await db.prepare(RESULT_PUBLISH_LOG_DDL).run()
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_result_publish_log_class ON result_publish_log(tenant_id, class_id, session_name, term_name, created_at)').run()
  _resultsTablesReady.add(db as object)
}

function mapResultSettingsRow(row: Record<string, any> | null, tenantId: string) {
  return row ? {
    tenantId: row.tenant_id,
    templateKey: String(row.template_key || ''),
    gradingScale: parseJsonField(row.grading_scale_json, [] as Record<string, any>[]),
    ratingScale: parseJsonField(row.rating_scale_json, [] as Record<string, any>[]),
    affectiveScale: parseJsonField(row.affective_scale_json, [] as Record<string, any>[]),
    affectiveDomains: parseJsonField(row.affective_domains_json, [] as Record<string, any>[]),
    metadata: parseJsonField(row.metadata_json, {} as Record<string, any>),
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  } : {
    tenantId,
    templateKey: '',
    gradingScale: [],
    ratingScale: [],
    affectiveScale: [],
    affectiveDomains: [],
    metadata: {},
    updatedBy: null,
    updatedAt: null,
  }
}

// section '' = school-wide (default). A named section (nursery/primary/secondary)
// returns its own overrides if configured, otherwise falls back to the school-wide row.
export async function getResultSettings(db: D1Database, tenantId: string, section = '') {
  await ensureResultsTables(db)
  const sec = String(section || '').trim().toLowerCase()
  if (sec) {
    const sectionRow = await db.prepare('SELECT * FROM result_settings_sections WHERE tenant_id = ? AND section = ?').bind(tenantId, sec).first() as Record<string, any> | null
    if (sectionRow) return { ...mapResultSettingsRow(sectionRow, tenantId), section: sec, inherited: false }
  }
  const row = await db.prepare('SELECT * FROM result_settings WHERE tenant_id = ?').bind(tenantId).first() as Record<string, any> | null
  return { ...mapResultSettingsRow(row, tenantId), section: sec, inherited: Boolean(sec) }
}

export async function saveResultSettings(db: D1Database, tenantId: string, settings: Record<string, any>, actorId: string, section = '') {
  await ensureResultsTables(db)
  const now = new Date().toISOString()
  const sec = String(section || '').trim().toLowerCase()
  const args = [
    String(settings.templateKey || ''),
    JSON.stringify(settings.gradingScale || []),
    JSON.stringify(settings.ratingScale || []),
    JSON.stringify(settings.affectiveScale || []),
    JSON.stringify(settings.affectiveDomains || []),
    JSON.stringify(settings.metadata || {}),
    actorId,
    now,
  ]
  if (sec) {
    await db.prepare(
      `INSERT OR REPLACE INTO result_settings_sections
       (tenant_id, section, template_key, grading_scale_json, rating_scale_json, affective_scale_json, affective_domains_json, metadata_json, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(tenantId, sec, ...args).run()
    return getResultSettings(db, tenantId, sec)
  }
  await db.prepare(
    `INSERT OR REPLACE INTO result_settings
     (tenant_id, template_key, grading_scale_json, rating_scale_json, affective_scale_json, affective_domains_json, metadata_json, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(tenantId, ...args).run()
  return getResultSettings(db, tenantId)
}

export async function getResultBatch(db: D1Database, tenantId: string, classId: string, sessionName: string, termName: string) {
  await ensureResultsTables(db)
  const row = await db.prepare(
    'SELECT * FROM result_batches WHERE tenant_id = ? AND class_id = ? AND session_name = ? AND term_name = ?'
  ).bind(tenantId, classId, sessionName, termName).first() as Record<string, any> | null
  return row ? {
    id: row.id,
    tenantId: row.tenant_id,
    classId: row.class_id,
    sessionName: row.session_name,
    termName: row.term_name,
    status: row.status,
    templateKey: String(row.template_key || ''),
    settingsSnapshot: parseJsonField(row.settings_snapshot_json, {} as Record<string, any>),
    entryCount: Number(row.entry_count || 0),
    publicationCount: Number(row.publication_count || 0),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    submittedBy: row.submitted_by,
    submittedAt: row.submitted_at,
    approvedBy: row.approved_by,
    approvedById: String(row.approved_by_id || ''),
    approvedAt: row.approved_at,
    publishedAt: row.published_at,
    scheduledHandInAt: row.scheduled_handin_at || null,
    scheduledHandInName: String(row.scheduled_handin_name || ''),
    handInNote: String(row.handin_note || ''),
    // Batches published before this column existed count as published once.
    firstPublishedAt: row.first_published_at || (row.status === 'published' ? row.published_at : null) || (Number(row.publication_count || 0) > 0 ? (row.published_at || row.updated_at) : null) || null,
    unpublishedAt: row.unpublished_at || null,
    unpublishedBy: String(row.unpublished_by || ''),
  } : {
    id: buildBatchId(tenantId, classId, sessionName, termName),
    tenantId,
    classId,
    sessionName,
    termName,
    status: 'draft',
    templateKey: '',
    settingsSnapshot: {},
    entryCount: 0,
    publicationCount: 0,
    createdBy: null,
    createdAt: null,
    updatedBy: null,
    updatedAt: null,
    submittedBy: null,
    submittedAt: null,
    approvedBy: null,
    approvedAt: null,
    publishedAt: null,
    scheduledHandInAt: null,
    scheduledHandInName: '',
    handInNote: '',
    firstPublishedAt: null,
    unpublishedAt: null,
    unpublishedBy: '',
  }
}

export async function listResultBatches(db: D1Database, tenantId: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM result_batches WHERE tenant_id = ? AND session_name != ? ORDER BY updated_at DESC').bind(tenantId, PRACTICE_PERIOD_KEY).all()
  return (rows.results || []).map((row: any) => ({
    id: row.id,
    classId: row.class_id,
    sessionName: row.session_name,
    termName: row.term_name,
    status: row.status,
    templateKey: String(row.template_key || ''),
    entryCount: Number(row.entry_count || 0),
    publicationCount: Number(row.publication_count || 0),
    updatedAt: row.updated_at,
    submittedAt: row.submitted_at,
    approvedAt: row.approved_at,
    approvedBy: row.approved_by,
    publishedAt: row.published_at,
    firstPublishedAt: row.first_published_at || (row.status === 'published' ? row.published_at : null) || (Number(row.publication_count || 0) > 0 ? (row.published_at || row.updated_at) : null) || null,
    unpublishedAt: row.unpublished_at || null,
    unpublishedBy: String(row.unpublished_by || ''),
  }))
}

async function ensureBatchRow(db: D1Database, tenantId: string, classId: string, sessionName: string, termName: string, actorId: string, templateKey = '', settingsSnapshot: Record<string, any> = {}, ids: { sessionId?: string, termId?: string } = {}) {
  const batchId = buildBatchId(tenantId, classId, sessionName, termName)
  const now = new Date().toISOString()
  await db.prepare(
    `INSERT OR IGNORE INTO result_batches
     (id, tenant_id, class_id, session_name, term_name, status, template_key, settings_snapshot_json, created_by, created_at, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)`
  ).bind(batchId, tenantId, classId, sessionName, termName, templateKey, JSON.stringify(settingsSnapshot || {}), actorId, now, actorId, now).run()
  if (ids.sessionId || ids.termId) {
    await db.prepare(`UPDATE result_batches SET session_id = COALESCE(session_id, ?), term_id = COALESCE(term_id, ?) WHERE id = ?`)
      .bind(ids.sessionId || null, ids.termId || null, batchId).run()
  }
  return batchId
}

type ResultEntryWriter = {
  name: string,
  role: string,
  // 0 subject teacher, 1 class teacher, 2 HoS/owner. A row overridden at a
  // higher rank cannot be changed from a lower one.
  rank: number,
  reason?: string,
}

/**
 * The parts of a score row still empty, as sent by the sheet. Only a part that is still 0 can be
 * empty. Undefined (an exam posting or older client) stores NULL: a 0 then counts as not entered.
 */
export function cleanBlankParts(row: Record<string, any>): string[] | null {
  if (!Array.isArray(row.blankParts)) return null
  const components = normalizeEntryCaComponents(row.caComponents)
  const parts = row.blankParts.map((part: unknown) => String(part || '').trim()).filter(Boolean).slice(0, 20)
  return [...new Set(parts)].filter(part => part === 'exam' ? Number(row.examScore || 0) === 0
    : part === 'ca' ? Number(row.caScore || 0) === 0
    : Number(components[part] || 0) === 0)
}

function sameBlankParts(before: Record<string, any>, row: Record<string, any>) {
  const next = cleanBlankParts(row)
  if (next === null) return true
  const prev = Array.isArray(before.blankParts) ? before.blankParts : null
  return prev !== null && prev.length === next.length && next.every(part => prev.includes(part))
}

function sameEntryScores(left: Record<string, any>, right: Record<string, any>) {
  if (Number(left.caScore || 0) !== Number(right.caScore || 0)) return false
  if (Number(left.examScore || 0) !== Number(right.examScore || 0)) return false
  const a = normalizeEntryCaComponents(left.caComponents)
  const b = normalizeEntryCaComponents(right.caComponents)
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) if (Number(a[key] || 0) !== Number(b[key] || 0)) return false
  return true
}

/** Which C.A. components a save changes ('all' when only a bare C.A. total is given). */
function changedCaKeys(before: Record<string, any> | undefined, row: Record<string, any>) {
  const a = normalizeEntryCaComponents(before?.caComponents)
  const b = normalizeEntryCaComponents(row.caComponents)
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key => Number(a[key] || 0) !== Number(b[key] || 0))
  if (!keys.length && Number(before?.caScore || 0) !== Number(row.caScore || 0)) return ['all']
  return keys
}

function isBlankEntry(row: Record<string, any>) {
  return Number(row.caScore || 0) === 0 && Number(row.examScore || 0) === 0
    && Object.values(normalizeEntryCaComponents(row.caComponents)).every(value => Number(value || 0) === 0)
}

function entryScoreSnapshot(row: Record<string, any> | undefined) {
  return row ? { caComponents: normalizeEntryCaComponents(row.caComponents), caScore: Number(row.caScore || 0), examScore: Number(row.examScore || 0) } : null
}

/**
 * Writes score rows into a batch. Without `writer` every row is written as
 * given (the exam-sitting posting path). With `writer` only rows whose scores
 * changed are written; a row counts as an override when `ownSubject` is false,
 * and is logged to result_entry_audit; and a row overridden at a higher rank
 * than the writer's is left alone and reported back as locked.
 */
export async function writeResultEntries(db: D1Database, params: {
  tenantId: string, classId: string, sessionName: string, termName: string, sessionId?: string, termId?: string, actorId: string, templateKey?: string, settingsSnapshot?: Record<string, any>,
  rows: Array<Record<string, any>>, writer?: ResultEntryWriter,
  // C.A. components handed in or approved, per subject: teachers cannot change them; the HoS/Owner can, with a reason.
  frozen?: Map<string, { keys: Set<string>, status: string }>, frozenOverride?: boolean,
}) {
  await ensureResultsTables(db)
  const batchId = await ensureBatchRow(db, params.tenantId, params.classId, params.sessionName, params.termName, params.actorId, params.templateKey, params.settingsSnapshot, { sessionId: params.sessionId, termId: params.termId })
  const existing = await getResultBatch(db, params.tenantId, params.classId, params.sessionName, params.termName)
  if (String(existing.status || '') === 'published') throw new Error('This result batch is locked. Ask HoS or owner to reopen it.')
  // After the class hand-in only students with no scores at all (added to the class
  // since) can still be scored; the batch stays handed in.
  const handedIn = String(existing.status || '') === 'submitted'
  if (handedIn && !params.writer) throw new Error('This result batch is locked. Ask HoS or owner to reopen it.')

  const writer = params.writer
  const current = writer
    ? new Map((await listResultEntries(db, batchId)).map(entry => [`${entry.studentId}::${entry.subjectId}`, entry]))
    : new Map<string, Record<string, any>>()
  // Students scored before the hand-in are locked with it; anyone first scored after it is a late student.
  const handInAt = String(existing.submittedAt || '')
  const scoredStudents = new Set([...current.values()].filter(entry => !handInAt || String(entry.updatedAt || '') <= handInAt).map(entry => String(entry.studentId)))
  const now = new Date().toISOString()
  const locked: Array<{ studentId: string, subjectId: string, subjectName: string, overrideName: string, overrideRole: string, reason?: string }> = []
  let saved = 0
  let overrides = 0

  for (const row of params.rows || []) {
    const studentId = String(row.studentId || '')
    const subjectId = String(row.subjectId || '')
    const before = current.get(`${studentId}::${subjectId}`)
    let override: { rank: number, by: string, name: string, role: string } | null = null

    if (handedIn && scoredStudents.has(studentId)) {
      if (!before || !sameEntryScores(before, row)) locked.push({ studentId, subjectId, subjectName: String(row.subjectName || before?.subjectName || ''), overrideName: '', overrideRole: '', reason: 'handed_in' })
      continue
    }
    if (writer) {
      // A row the teacher typed into is kept even when every score is zero (an absent student).
      if (before ? (sameEntryScores(before, row) && sameBlankParts(before, row)) : (isBlankEntry(row) && !row.entered)) continue
      const heldRank = Number(before?.overrideRank || 0)
      if (heldRank > writer.rank) {
        locked.push({ studentId, subjectId, subjectName: String(row.subjectName || before?.subjectName || ''), overrideName: String(before?.overrideName || ''), overrideRole: String(before?.overrideRole || ''), reason: 'override' })
        continue
      }
      if (!row.ownSubject && writer.rank > 0) override = { rank: writer.rank, by: params.actorId, name: writer.name, role: writer.role }
      // Frozen C.A. covers the scores that were handed in; a student with no row yet (new to the class) can still be scored.
      const frozen = before ? params.frozen?.get(subjectId) : undefined
      if (frozen) {
        const changed = changedCaKeys(before, row)
        if (changed.length && (frozen.keys.has('all') || changed.some(key => frozen.keys.has(key)))) {
          if (!params.frozenOverride) {
            locked.push({ studentId, subjectId, subjectName: String(row.subjectName || before?.subjectName || ''), overrideName: '', overrideRole: '', reason: frozen.status })
            continue
          }
          if (!String(writer.reason || '').trim()) throw new Error('These C.A. scores have been submitted or approved. Give a reason for changing them.')
          override = { rank: Math.max(writer.rank, 2), by: params.actorId, name: writer.name, role: writer.role }
        }
      }
    }

    const caComponentsJson = JSON.stringify(normalizeEntryCaComponents(row.caComponents))
    await db.prepare(
      `INSERT INTO result_ca_entries
       (id, batch_id, tenant_id, class_id, session_name, term_name, student_id, subject_id, subject_name, teacher_id, ca_components_json, ca_score, exam_score, updated_by, updated_at, override_rank, override_by, override_name, override_role, override_at, blank_parts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         subject_name = excluded.subject_name, teacher_id = excluded.teacher_id, ca_components_json = excluded.ca_components_json,
         ca_score = excluded.ca_score, exam_score = excluded.exam_score, updated_by = excluded.updated_by, updated_at = excluded.updated_at,
         blank_parts = excluded.blank_parts,
         override_rank = CASE WHEN excluded.override_by IS NOT NULL THEN excluded.override_rank ELSE override_rank END,
         override_by = COALESCE(excluded.override_by, override_by),
         override_name = COALESCE(excluded.override_name, override_name),
         override_role = COALESCE(excluded.override_role, override_role),
         override_at = COALESCE(excluded.override_at, override_at)`
    ).bind(
      buildEntryId(batchId, studentId, subjectId),
      batchId,
      params.tenantId,
      params.classId,
      params.sessionName,
      params.termName,
      studentId,
      subjectId,
      String(row.subjectName || ''),
      String(row.teacherId || params.actorId || ''),
      caComponentsJson,
      Number(row.caScore || 0),
      Number(row.examScore || 0),
      params.actorId,
      now,
      override ? override.rank : 0,
      override ? override.by : null,
      override ? override.name : null,
      override ? override.role : null,
      override ? now : null,
      (() => { const blank = cleanBlankParts(row); return blank === null ? null : JSON.stringify(blank) })(),
    ).run()
    saved += 1

    if (override && writer) {
      overrides += 1
      await db.prepare(
        `INSERT INTO result_entry_audit (id, tenant_id, batch_id, class_id, student_id, subject_id, subject_name, actor_id, actor_name, actor_role, replaced_by, before_json, after_json, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        `resultaudit_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        params.tenantId, batchId, params.classId, studentId, subjectId, String(row.subjectName || ''),
        params.actorId, writer.name, writer.role, String(before?.overrideName || before?.updatedBy || ''),
        JSON.stringify(entryScoreSnapshot(before)), JSON.stringify(entryScoreSnapshot({ caComponents: row.caComponents, caScore: row.caScore, examScore: row.examScore })),
        String(writer.reason || '').slice(0, 500), now,
      ).run()
    }
  }

  const countRow = await db.prepare('SELECT COUNT(*) as count FROM result_ca_entries WHERE batch_id = ?').bind(batchId).first() as any
  await db.prepare('UPDATE result_batches SET status = ?, template_key = ?, settings_snapshot_json = ?, entry_count = ?, updated_by = ?, updated_at = ? WHERE id = ?')
    .bind(handedIn ? 'submitted' : 'draft', String(params.templateKey || existing.templateKey || ''), JSON.stringify(params.settingsSnapshot || existing.settingsSnapshot || {}), Number(countRow?.count || 0), params.actorId, now, batchId).run()

  return { batch: await getResultBatch(db, params.tenantId, params.classId, params.sessionName, params.termName), saved, overrides, locked }
}

export async function upsertResultEntries(db: D1Database, params: { tenantId: string, classId: string, sessionName: string, termName: string, sessionId?: string, termId?: string, actorId: string, templateKey?: string, settingsSnapshot?: Record<string, any>, rows: Array<Record<string, any>> }) {
  return (await writeResultEntries(db, params)).batch
}

export async function listResultEntryAudit(db: D1Database, batchId: string, limit = 300) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM result_entry_audit WHERE batch_id = ? ORDER BY created_at DESC LIMIT ?').bind(batchId, limit).all()
  return (rows.results || []).map((row: any) => ({
    id: row.id,
    studentId: row.student_id,
    subjectId: row.subject_id,
    subjectName: String(row.subject_name || ''),
    actorId: row.actor_id,
    actorName: String(row.actor_name || ''),
    actorRole: String(row.actor_role || ''),
    replacedBy: String(row.replaced_by || ''),
    before: parseJsonField(row.before_json, null as Record<string, any> | null),
    after: parseJsonField(row.after_json, null as Record<string, any> | null),
    reason: String(row.reason || ''),
    createdAt: row.created_at,
  }))
}

// ─── Exam period (per school, per term) ──────────────────────────────────────

export async function getResultExamPeriod(db: D1Database, tenantId: string, sessionName: string, termName: string) {
  await ensureResultsTables(db)
  const row = await db.prepare('SELECT * FROM result_exam_periods WHERE tenant_id = ? AND session_name = ? AND term_name = ?').bind(tenantId, sessionName, termName).first() as Record<string, any> | null
  return {
    sessionName,
    termName,
    status: (row ? String(row.status) : 'none') as 'none' | 'active' | 'ended',
    activatedBy: row?.activated_by || null,
    activatedAt: row?.activated_at || null,
    endedBy: row?.ended_by || null,
    endedAt: row?.ended_at || null,
  }
}

export async function setResultExamPeriod(db: D1Database, params: { tenantId: string, sessionName: string, termName: string, status: 'active' | 'ended', actorName: string }) {
  await ensureResultsTables(db)
  const now = new Date().toISOString()
  if (params.status === 'active') {
    await db.prepare(
      `INSERT INTO result_exam_periods (tenant_id, session_name, term_name, status, activated_by, activated_at, ended_by, ended_at)
       VALUES (?, ?, ?, 'active', ?, ?, NULL, NULL)
       ON CONFLICT(tenant_id, session_name, term_name) DO UPDATE SET status = 'active', activated_by = excluded.activated_by, activated_at = excluded.activated_at, ended_by = NULL, ended_at = NULL`
    ).bind(params.tenantId, params.sessionName, params.termName, params.actorName, now).run()
  } else {
    await db.prepare(`UPDATE result_exam_periods SET status = 'ended', ended_by = ?, ended_at = ? WHERE tenant_id = ? AND session_name = ? AND term_name = ?`)
      .bind(params.actorName, now, params.tenantId, params.sessionName, params.termName).run()
  }
  return getResultExamPeriod(db, params.tenantId, params.sessionName, params.termName)
}

export async function countPublishedResultBatches(db: D1Database, tenantId: string, sessionName: string, termName: string) {
  await ensureResultsTables(db)
  const row = await db.prepare(`SELECT COUNT(*) as count FROM result_batches WHERE tenant_id = ? AND session_name = ? AND term_name = ? AND status = 'published'`).bind(tenantId, sessionName, termName).first() as any
  return Number(row?.count || 0)
}

// Wipes one class's practice sheet, or the whole school's when classId is empty.
export async function clearPracticeResults(db: D1Database, tenantId: string, classId = '') {
  await ensureResultsTables(db)
  const scope = classId ? ' AND class_id = ?' : ''
  const binds = classId ? [tenantId, PRACTICE_PERIOD_KEY, classId] : [tenantId, PRACTICE_PERIOD_KEY]
  const batchIds = ((await db.prepare(`SELECT id FROM result_batches WHERE tenant_id = ? AND session_name = ?${scope}`).bind(...binds).all()).results || []).map((row: any) => String(row.id))
  for (const table of ['result_ca_entries', 'result_student_profiles', 'result_batches']) {
    await db.prepare(`DELETE FROM ${table} WHERE tenant_id = ? AND session_name = ?${scope}`).bind(...binds).run()
  }
  for (const batchId of batchIds) await db.prepare('DELETE FROM result_entry_audit WHERE batch_id = ?').bind(batchId).run()
}

export async function listResultEntries(db: D1Database, batchId: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM result_ca_entries WHERE batch_id = ? ORDER BY subject_name, student_id').bind(batchId).all()
  return (rows.results || []).map((row: any) => ({
    id: row.id,
    batchId: row.batch_id,
    studentId: row.student_id,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    teacherId: row.teacher_id,
    caComponents: normalizeEntryCaComponents(parseJsonField(row.ca_components_json, {} as Record<string, unknown>)),
    caScore: Number(row.ca_score || 0),
    examScore: Number(row.exam_score || 0),
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    overrideRank: Number(row.override_rank || 0),
    overrideBy: row.override_by || null,
    overrideName: String(row.override_name || ''),
    overrideRole: String(row.override_role || ''),
    overrideAt: row.override_at || null,
    // null on rows saved before blank parts were kept.
    blankParts: row.blank_parts == null ? null : parseJsonField(row.blank_parts, [] as string[]),
  }))
}

export async function upsertResultStudentProfiles(db: D1Database, params: { tenantId: string, classId: string, sessionName: string, termName: string, sessionId?: string, termId?: string, actorId: string, templateKey?: string, settingsSnapshot?: Record<string, any>, rows: Array<Record<string, any>>, headWriter?: boolean }) {
  await ensureResultsTables(db)
  const batchId = await ensureBatchRow(db, params.tenantId, params.classId, params.sessionName, params.termName, params.actorId, params.templateKey, params.settingsSnapshot, { sessionId: (params as any).sessionId, termId: (params as any).termId })
  const existing = await getResultBatch(db, params.tenantId, params.classId, params.sessionName, params.termName)
  if (['submitted', 'published'].includes(String(existing.status || ''))) throw new Error('This result batch is locked. Ask HoS or owner to reopen it.')

  const now = new Date().toISOString()
  for (const row of params.rows || []) {
    await db.prepare(
      // A head's comment (head_remark_by set) is kept when someone else saves the profile; a
      // head saving it here owns it from then on.
      `INSERT INTO result_student_profiles
       (id, batch_id, tenant_id, class_id, session_name, term_name, student_id, attendance_rate, affective_json, ratings_json, teacher_remark, principal_remark, promotion_status, updated_by, updated_at, extra_json, head_remark_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(batch_id, student_id) DO UPDATE SET attendance_rate = excluded.attendance_rate, affective_json = excluded.affective_json, ratings_json = excluded.ratings_json,
         teacher_remark = excluded.teacher_remark, promotion_status = excluded.promotion_status, updated_by = excluded.updated_by, updated_at = excluded.updated_at, extra_json = excluded.extra_json,
         principal_remark = CASE WHEN excluded.head_remark_by IS NULL AND coalesce(result_student_profiles.head_remark_by, '') != '' THEN result_student_profiles.principal_remark ELSE excluded.principal_remark END,
         head_remark_by = coalesce(excluded.head_remark_by, result_student_profiles.head_remark_by)`
    ).bind(
      buildProfileId(batchId, String(row.studentId || '')),
      batchId,
      params.tenantId,
      params.classId,
      params.sessionName,
      params.termName,
      String(row.studentId || ''),
      Number(row.attendanceRate || 0),
      JSON.stringify(row.affective || {}),
      JSON.stringify(row.ratings || {}),
      String(row.teacherRemark || ''),
      String(row.principalRemark || ''),
      String(row.promotionStatus || ''),
      params.actorId,
      now,
      JSON.stringify(row.extra && typeof row.extra === 'object' ? row.extra : {}),
      params.headWriter && String(row.principalRemark || '').trim() ? params.actorId : null,
    ).run()
  }

  await db.prepare('UPDATE result_batches SET status = ?, template_key = ?, settings_snapshot_json = ?, updated_by = ?, updated_at = ? WHERE id = ?')
    .bind('draft', String(params.templateKey || existing.templateKey || ''), JSON.stringify(params.settingsSnapshot || existing.settingsSnapshot || {}), params.actorId, now, batchId).run()

  return getResultBatch(db, params.tenantId, params.classId, params.sessionName, params.termName)
}

export async function listResultStudentProfiles(db: D1Database, batchId: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM result_student_profiles WHERE batch_id = ? ORDER BY student_id').bind(batchId).all()
  return (rows.results || []).map((row: any) => ({
    id: row.id,
    batchId: row.batch_id,
    studentId: row.student_id,
    attendanceRate: Number(row.attendance_rate || 0),
    affective: parseJsonField(row.affective_json, {} as Record<string, number | string>),
    ratings: parseJsonField(row.ratings_json, {} as Record<string, number | string>),
    teacherRemark: String(row.teacher_remark || ''),
    principalRemark: String(row.principal_remark || ''),
    promotionStatus: String(row.promotion_status || ''),
    extra: parseJsonField(row.extra_json, {} as Record<string, any>),
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  }))
}

export class ResultApprovalError extends Error {
  status: number
  constructor(message: string, status = 409) { super(message); this.status = status }
}

/**
 * The HoS or Owner approves a class's handed-in results for the term (or withdraws the
 * approval). Approved classes are what "Publish all approved" sends out. Handing in again or
 * reopening the batch clears the approval (updateResultBatchStatus sets it only on publish).
 */
export async function setResultBatchApproval(db: D1Database, params: { tenantId: string, classId: string, sessionName: string, termName: string, actorId: string, approverUserId?: string, approve: boolean }) {
  await ensureResultsTables(db)
  const row = await db.prepare('SELECT status FROM result_batches WHERE tenant_id = ? AND class_id = ? AND session_name = ? AND term_name = ?')
    .bind(params.tenantId, params.classId, params.sessionName, params.termName).first() as Record<string, any> | null
  const status = String(row?.status || 'draft')
  if (status === 'published') throw new ResultApprovalError('These results are already published.')
  if (status !== 'submitted') throw new ResultApprovalError('The class teacher has not submitted these results yet.')
  const now = new Date().toISOString()
  await db.prepare('UPDATE result_batches SET approved_by = ?, approved_by_id = ?, approved_at = ?, updated_at = ? WHERE tenant_id = ? AND class_id = ? AND session_name = ? AND term_name = ?')
    .bind(params.approve ? params.actorId : null, params.approve ? (params.approverUserId || null) : null, params.approve ? now : null, now, params.tenantId, params.classId, params.sessionName, params.termName).run()
  return getResultBatch(db, params.tenantId, params.classId, params.sessionName, params.termName)
}

/** The classes whose results for the term are handed in and approved, waiting to be published. */
export async function listApprovedResultClassIds(db: D1Database, tenantId: string, sessionName: string, termName: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare(`SELECT class_id FROM result_batches WHERE tenant_id = ? AND session_name = ? AND term_name = ? AND status = 'submitted' AND approved_at IS NOT NULL LIMIT 500`)
    .bind(tenantId, sessionName, termName).all()
  return ((rows.results || []) as Record<string, any>[]).map(row => String(row.class_id))
}

export async function updateResultBatchStatus(db: D1Database, params: { tenantId: string, classId: string, sessionName: string, termName: string, actorId: string, status: 'draft' | 'submitted' | 'published', templateKey?: string, settingsSnapshot?: Record<string, any> }) {
  await ensureResultsTables(db)
  const batchId = await ensureBatchRow(db, params.tenantId, params.classId, params.sessionName, params.termName, params.actorId, params.templateKey, params.settingsSnapshot, { sessionId: (params as any).sessionId, termId: (params as any).termId })
  const now = new Date().toISOString()
  const submittedBy = params.status === 'submitted' ? params.actorId : null
  const submittedAt = params.status === 'submitted' ? now : null
  const approvedBy = params.status === 'published' ? params.actorId : null
  const approvedAt = params.status === 'published' ? now : null
  const publishedAt = params.status === 'published' ? now : null

  await db.prepare(
    `UPDATE result_batches
     SET status = ?, template_key = ?, settings_snapshot_json = ?, updated_by = ?, updated_at = ?, submitted_by = COALESCE(?, submitted_by), submitted_at = COALESCE(?, submitted_at), approved_by = ?, approved_at = ?, published_at = ?,
       first_published_at = COALESCE(first_published_at, CASE WHEN status = 'published' THEN published_at END, CASE WHEN publication_count > 0 THEN updated_at END)
     WHERE id = ?`
  ).bind(params.status, String(params.templateKey || ''), JSON.stringify(params.settingsSnapshot || {}), params.actorId, now, submittedBy, submittedAt, approvedBy, approvedAt, publishedAt, batchId).run()

  return getResultBatch(db, params.tenantId, params.classId, params.sessionName, params.termName)
}

export async function saveResultPublications(db: D1Database, params: { tenantId: string, classId: string, sessionName: string, termName: string, actorId: string, templateKey?: string, settingsSnapshot?: Record<string, any>, publications: Array<{ studentId: string, payload: Record<string, any> }> }) {
  await ensureResultsTables(db)
  const batchId = await ensureBatchRow(db, params.tenantId, params.classId, params.sessionName, params.termName, params.actorId, params.templateKey, params.settingsSnapshot, { sessionId: (params as any).sessionId, termId: (params as any).termId })
  const now = new Date().toISOString()

  for (const item of params.publications || []) {
    await db.prepare(
      `INSERT OR REPLACE INTO result_publications
       (id, batch_id, tenant_id, student_id, session_name, term_name, payload_json, approved_by, approved_at, published_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      buildPublicationId(params.tenantId, item.studentId, params.sessionName, params.termName),
      batchId,
      params.tenantId,
      item.studentId,
      params.sessionName,
      params.termName,
      JSON.stringify(item.payload || {}),
      params.actorId,
      now,
      now,
      now,
    ).run()
  }

  // A republish of chosen students leaves the class's other results as they are, so the count is
  // what the class now has (read by idx_result_publications_batch).
  const countRow = await db.prepare('SELECT COUNT(*) AS n FROM result_publications WHERE batch_id = ?').bind(batchId).first() as Record<string, any> | null
  await db.prepare(`UPDATE result_batches SET status = ?, template_key = ?, settings_snapshot_json = ?, publication_count = ?, approved_by = ?, approved_at = ?, published_at = ?,
      first_published_at = COALESCE(first_published_at, CASE WHEN status = 'published' OR publication_count > 0 THEN COALESCE(published_at, updated_at) END, ?), unpublished_at = NULL, unpublished_by = NULL, updated_by = ?, updated_at = ? WHERE id = ?`)
    .bind('published', String(params.templateKey || ''), JSON.stringify(params.settingsSnapshot || {}), Number(countRow?.n || 0), params.actorId, now, now, now, params.actorId, now, batchId).run()

  return getResultBatch(db, params.tenantId, params.classId, params.sessionName, params.termName)
}

export class ResultUnpublishError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

/**
 * Takes published results down for the term: one class, chosen students of one class, or the
 * whole school. Students and parents stop seeing them at once. The batch reopens as a draft so
 * scores can be corrected, keeps first_published_at (so the next publish replaces silently),
 * and every class touched gets a line in result_publish_log. At most 5 queries, whatever the
 * scope: the whole school is done with set-based statements, not one per class.
 */
export async function unpublishResults(db: D1Database, params: { tenantId: string, sessionName: string, termName: string, scope: 'class' | 'students' | 'school', classId?: string, studentIds?: string[], actorName: string, reason?: string }) {
  await ensureResultsTables(db)
  const now = new Date().toISOString()
  const reason = String(params.reason || '').trim().slice(0, 500)
  const actor = String(params.actorName || '').slice(0, 120)
  const logId = `rpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  if (params.scope === 'school') {
    const term = [params.tenantId, params.sessionName, params.termName]
    // Logged first, while the classes still show as published.
    await db.prepare(`INSERT INTO result_publish_log (id, tenant_id, class_id, session_name, term_name, action, scope, student_count, student_ids_json, reason, actor_name, created_at)
      SELECT ? || '_' || class_id, tenant_id, class_id, session_name, term_name, 'unpublished', 'school', publication_count, NULL, ?, ?, ?
      FROM result_batches WHERE tenant_id = ? AND session_name = ? AND term_name = ? AND publication_count > 0`)
      .bind(logId, reason, actor, now, ...term).run()
    const removed = await db.prepare(`DELETE FROM result_publications WHERE batch_id IN (SELECT id FROM result_batches WHERE tenant_id = ? AND session_name = ? AND term_name = ?)`).bind(...term).run()
    const batches = await db.prepare(`UPDATE result_batches SET status = 'draft', approved_by = NULL, approved_by_id = NULL, approved_at = NULL, publication_count = 0,
        first_published_at = COALESCE(first_published_at, published_at, updated_at), unpublished_at = ?, unpublished_by = ?, updated_by = ?, updated_at = ?
      WHERE tenant_id = ? AND session_name = ? AND term_name = ? AND (status = 'published' OR publication_count > 0)`).bind(now, actor, actor, now, ...term).run()
    return { classes: Number(batches.meta?.changes || 0), removed: Number(removed.meta?.changes || 0) }
  }
  const classId = String(params.classId || '').trim()
  if (!classId) throw new ResultUnpublishError('Choose a class.')
  const batch = await getResultBatch(db, params.tenantId, classId, params.sessionName, params.termName)
  if (!batch.createdAt || !batch.firstPublishedAt && !batch.publicationCount) throw new ResultUnpublishError('This class has no published results for the term.', 409)
  const studentIds = params.scope === 'students'
    ? [...new Set((params.studentIds || []).map(id => String(id || '').trim()).filter(Boolean))].slice(0, 100)
    : []
  if (params.scope === 'students' && !studentIds.length) throw new ResultUnpublishError('Choose the students whose results come down.')
  const removed = studentIds.length
    ? await db.prepare(`DELETE FROM result_publications WHERE batch_id = ? AND student_id IN (${studentIds.map(() => '?').join(',')})`).bind(batch.id, ...studentIds).run()
    : await db.prepare('DELETE FROM result_publications WHERE batch_id = ?').bind(batch.id).run()
  const count = Number(removed.meta?.changes || 0)
  if (!count) throw new ResultUnpublishError(studentIds.length ? 'None of these students has a published result for the term.' : 'This class has no published results for the term.', 409)
  // The class's sheet reopens so the scores can be corrected; others' results stay up until a republish replaces them.
  await db.prepare(`UPDATE result_batches SET status = 'draft', approved_by = NULL, approved_by_id = NULL, approved_at = NULL, publication_count = MAX(publication_count - ?, 0),
      first_published_at = COALESCE(first_published_at, published_at, updated_at), unpublished_at = ?, unpublished_by = ?, updated_by = ?, updated_at = ? WHERE id = ?`)
    .bind(count, now, actor, actor, now, batch.id).run()
  await logResultPublishAction(db, { tenantId: params.tenantId, classId, sessionName: params.sessionName, termName: params.termName, action: 'unpublished', scope: params.scope, studentIds, studentCount: count, reason, actorName: actor })
  return { classes: 1, removed: count }
}

export async function logResultPublishAction(db: D1Database, entry: { tenantId: string, classId: string, sessionName: string, termName: string, action: 'published' | 'republished' | 'unpublished', scope: string, studentCount: number, studentIds?: string[], reason?: string, actorName: string }) {
  await ensureResultsTables(db)
  await db.prepare(`INSERT INTO result_publish_log (id, tenant_id, class_id, session_name, term_name, action, scope, student_count, student_ids_json, reason, actor_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(`rpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`, entry.tenantId, entry.classId, entry.sessionName, entry.termName, entry.action, entry.scope,
      Number(entry.studentCount || 0), entry.studentIds?.length ? JSON.stringify(entry.studentIds.slice(0, 100)) : null, String(entry.reason || '').slice(0, 500) || null, String(entry.actorName || '').slice(0, 120), new Date().toISOString()).run()
}

/** A class's publish history for the term, newest first (idx_result_publish_log_class), at most 30 lines. */
export async function listResultPublishLog(db: D1Database, tenantId: string, classId: string, sessionName: string, termName: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare(`SELECT action, scope, student_count, student_ids_json, reason, actor_name, created_at FROM result_publish_log
    WHERE tenant_id = ? AND class_id = ? AND session_name = ? AND term_name = ? ORDER BY created_at DESC LIMIT 30`).bind(tenantId, classId, sessionName, termName).all()
  return ((rows.results || []) as Record<string, any>[]).map(row => ({
    action: String(row.action || ''),
    scope: String(row.scope || ''),
    studentCount: Number(row.student_count || 0),
    studentIds: parseJsonField(row.student_ids_json, [] as string[]),
    reason: String(row.reason || ''),
    actorName: String(row.actor_name || ''),
    at: String(row.created_at || ''),
  }))
}

/** The term's classes that have been published at least once: "Republish the whole school" sends these again. */
export async function listEverPublishedResultClassIds(db: D1Database, tenantId: string, sessionName: string, termName: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare(`SELECT class_id FROM result_batches WHERE tenant_id = ? AND session_name = ? AND term_name = ? AND (first_published_at IS NOT NULL OR status = 'published' OR publication_count > 0) LIMIT 500`)
    .bind(tenantId, sessionName, termName).all()
  return ((rows.results || []) as Record<string, any>[]).map(row => String(row.class_id))
}

// Newest results first: newest session at the top, and within a session the
// newest term (Term 3 → 2 → 1) on top — so each new term cascades above older ones.
function resultTermRank(termName: unknown): number {
  const value = String(termName || '').toLowerCase()
  if (/(third|(^|[^0-9])3)/.test(value)) return 3
  if (/(second|(^|[^0-9])2)/.test(value)) return 2
  if (/(first|(^|[^0-9])1)/.test(value)) return 1
  return 0
}
function compareResultPeriodDesc(a: { sessionName?: unknown; termName?: unknown }, b: { sessionName?: unknown; termName?: unknown }) {
  const sessionA = String(a.sessionName || '')
  const sessionB = String(b.sessionName || '')
  if (sessionA !== sessionB) return sessionB.localeCompare(sessionA, undefined, { numeric: true })
  return resultTermRank(b.termName) - resultTermRank(a.termName)
}

export async function listStudentResultPublications(db: D1Database, tenantId: string, studentId: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM result_publications WHERE tenant_id = ? AND student_id = ? ORDER BY published_at DESC, updated_at DESC').bind(tenantId, studentId).all()
  return (rows.results || []).map((row: any) => ({
    id: row.id,
    batchId: row.batch_id,
    sessionName: row.session_name,
    termName: row.term_name,
    payload: parseJsonField(row.payload_json, {} as Record<string, any>),
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
  })).sort(compareResultPeriodDesc)
}

/**
 * One class's published results for the term, a page at a time, with each payload left as the
 * stored JSON text (no parse and re-stringify: a class's results can approach 1 MB, and the
 * Worker has 10 ms of CPU). Read by idx_result_publications_batch.
 */
export async function listBatchPublicationsRaw(db: D1Database, tenantId: string, batchId: string, offset = 0, limit = 15) {
  await ensureResultsTables(db)
  const rows = await db.prepare(`SELECT id, student_id, session_name, term_name, payload_json, published_at FROM result_publications WHERE batch_id = ? AND tenant_id = ? ORDER BY student_id LIMIT ? OFFSET ?`)
    .bind(batchId, tenantId, limit + 1, offset).all()
  const list = (rows.results || []) as Record<string, any>[]
  return { rows: list.slice(0, limit), more: list.length > limit }
}

export async function saveResultDocuments(db: D1Database, docs: Array<Record<string, any>>) {
  await ensureResultsTables(db)
  for (const doc of docs || []) {
    await db.prepare(
      `INSERT OR REPLACE INTO result_documents
       (id, tenant_id, student_id, session_name, term_name, source_kind, file_url, file_name, uploaded_by, uploaded_at, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(doc.id, doc.tenantId, doc.studentId, doc.sessionName, doc.termName, doc.sourceKind, doc.fileUrl, doc.fileName, doc.uploadedBy, doc.uploadedAt, JSON.stringify(doc.metadata || {})).run()
  }
}

export async function listStudentResultDocuments(db: D1Database, tenantId: string, studentId: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM result_documents WHERE tenant_id = ? AND student_id = ? ORDER BY uploaded_at DESC').bind(tenantId, studentId).all()
  return (rows.results || []).map((row: any) => ({
    id: row.id,
    studentId: row.student_id,
    sessionName: row.session_name,
    termName: row.term_name,
    sourceKind: row.source_kind,
    fileUrl: row.file_url,
    fileName: row.file_name,
    uploadedBy: row.uploaded_by,
    uploadedAt: row.uploaded_at,
    metadata: parseJsonField(row.metadata_json, {} as Record<string, any>),
  })).sort(compareResultPeriodDesc)
}

export async function listResultDocumentsForPeriod(db: D1Database, tenantId: string, sessionName: string, termName: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare(
    'SELECT * FROM result_documents WHERE tenant_id = ? AND session_name = ? AND term_name = ? ORDER BY uploaded_at DESC'
  ).bind(tenantId, sessionName, termName).all()

  return (rows.results || []).map((row: any) => ({
    id: row.id,
    studentId: row.student_id,
    sessionName: row.session_name,
    termName: row.term_name,
    sourceKind: row.source_kind,
    fileUrl: row.file_url,
    fileName: row.file_name,
    uploadedBy: row.uploaded_by,
    uploadedAt: row.uploaded_at,
    metadata: parseJsonField(row.metadata_json, {} as Record<string, any>),
  }))
}

export async function listRecentResultDocuments(db: D1Database, tenantId: string, limit = 50) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM result_documents WHERE tenant_id = ? ORDER BY uploaded_at DESC LIMIT ?').bind(tenantId, limit).all()
  return (rows.results || []).map((row: any) => ({
    id: row.id,
    studentId: row.student_id,
    sessionName: row.session_name,
    termName: row.term_name,
    fileUrl: row.file_url,
    fileName: row.file_name,
    uploadedAt: row.uploaded_at,
    metadata: parseJsonField(row.metadata_json, {} as Record<string, any>),
  }))
}

// ─── C.A. submissions ────────────────────────────────────────────────────────

function mapCaSubmission(row: Record<string, any>) {
  return {
    id: String(row.id), batchId: row.batch_id, classId: row.class_id, sessionName: row.session_name, termName: row.term_name,
    subjectId: row.subject_id, subjectName: row.subject_name || '', componentKey: row.component_key, componentLabel: row.component_label || row.component_key,
    teacherId: row.teacher_id || '', teacherName: row.teacher_name || '', status: row.status as 'submitted' | 'section_approved' | 'approved' | 'returned',
    submittedAt: row.submitted_at || null, sectionApprovedByName: row.section_approved_by_name || '', sectionApprovedAt: row.section_approved_at || null,
    approvedByName: row.approved_by_name || '', approvedAt: row.approved_at || null, returnedByName: row.returned_by_name || '', returnedAt: row.returned_at || null,
    returnNote: row.return_note || '', history: parseJsonField(row.history_json, [] as Array<Record<string, any>>), updatedAt: row.updated_at,
  }
}
export type CaSubmission = ReturnType<typeof mapCaSubmission>

export async function listCaSubmissions(db: D1Database, batchId: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM ca_submissions WHERE batch_id = ? ORDER BY subject_name, component_key').bind(batchId).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapCaSubmission)
}

export async function listCaSubmissionsForPeriod(db: D1Database, tenantId: string, sessionName: string, termName: string) {
  await ensureResultsTables(db)
  const rows = await db.prepare('SELECT * FROM ca_submissions WHERE tenant_id = ? AND session_name = ? AND term_name = ?').bind(tenantId, sessionName, termName).all()
  return ((rows.results || []) as Record<string, any>[]).map(mapCaSubmission)
}

export async function getCaSubmission(db: D1Database, tenantId: string, id: string) {
  await ensureResultsTables(db)
  const row = await db.prepare('SELECT * FROM ca_submissions WHERE tenant_id = ? AND id = ?').bind(tenantId, id).first() as Record<string, any> | null
  return row ? mapCaSubmission(row) : null
}

/** What is frozen for teachers: everything handed in and not returned. */
export function frozenCaComponents(submissions: CaSubmission[]) {
  const frozen = new Map<string, { keys: Set<string>, status: string }>()
  for (const submission of submissions) {
    if (submission.status === 'returned') continue
    const entry = frozen.get(submission.subjectId) || { keys: new Set<string>(), status: submission.status }
    entry.keys.add(submission.componentKey)
    if (submission.status === 'approved') entry.status = 'approved'
    frozen.set(submission.subjectId, entry)
  }
  return frozen
}

export async function submitCaComponent(db: D1Database, params: {
  tenantId: string, batchId: string, classId: string, sessionName: string, termName: string, subjectId: string, subjectName: string,
  componentKey: string, componentLabel: string, teacher: { id: string, name: string },
}) {
  await ensureResultsTables(db)
  const existing = (await listCaSubmissions(db, params.batchId)).filter(item => item.subjectId === params.subjectId)
  const same = existing.find(item => item.componentKey === params.componentKey)
  if (same && same.status !== 'returned') throw new Error(`${params.componentLabel} for ${params.subjectName} has already been submitted.`)
  if (params.componentKey !== 'all' && existing.some(item => item.componentKey === 'all' && item.status !== 'returned')) throw new Error(`All C.A. for ${params.subjectName} has already been submitted.`)
  const now = new Date().toISOString()
  const history = [...(same?.history || []), { at: now, by: params.teacher.name, action: same ? 'resubmitted' : 'submitted' }]
  const id = same?.id || `casub_${normalizeKeyPart(params.batchId)}_${normalizeKeyPart(params.subjectId)}_${normalizeKeyPart(params.componentKey)}`
  await db.prepare(`INSERT INTO ca_submissions (id, tenant_id, batch_id, class_id, session_name, term_name, subject_id, subject_name, component_key, component_label, teacher_id, teacher_name, status, submitted_at, history_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = 'submitted', teacher_id = excluded.teacher_id, teacher_name = excluded.teacher_name, submitted_at = excluded.submitted_at,
      section_approved_by_name = NULL, section_approved_at = NULL, approved_by_name = NULL, approved_at = NULL, history_json = excluded.history_json, updated_at = excluded.updated_at`)
    .bind(id, params.tenantId, params.batchId, params.classId, params.sessionName, params.termName, params.subjectId, params.subjectName, params.componentKey, params.componentLabel,
      params.teacher.id, params.teacher.name, now, JSON.stringify(history), now).run()
  return (await getCaSubmission(db, params.tenantId, id))!
}

/**
 * section_approve: the section head accepts it (the teacher's requirement is met).
 * approve: the HoS/Owner accepts it — it is now part of the result and locked.
 * return: sent back for correction, with a note; the teacher can edit and hand it in again.
 */
export async function reviewCaSubmission(db: D1Database, params: { tenantId: string, id: string, action: string, note?: string, actor: { name: string }, finalApprover: boolean }) {
  const submission = await getCaSubmission(db, params.tenantId, params.id)
  if (!submission) throw new Error('Submission not found.')
  const now = new Date().toISOString()
  const note = String(params.note || '').trim().slice(0, 1000)
  const history = [...submission.history, { at: now, by: params.actor.name, action: params.action, note }]
  if (params.action === 'return') {
    if (!note) throw new Error('Say what needs correcting.')
    if (submission.status === 'approved' && !params.finalApprover) throw new Error('Only the HoS or Owner can reopen approved scores.')
    await db.prepare(`UPDATE ca_submissions SET status = 'returned', returned_by_name = ?, returned_at = ?, return_note = ?, history_json = ?, updated_at = ? WHERE id = ?`)
      .bind(params.actor.name, now, note, JSON.stringify(history), now, submission.id).run()
  } else if (params.action === 'section_approve') {
    if (submission.status !== 'submitted') throw new Error('Only handed-in scores waiting for review can be approved here.')
    await db.prepare(`UPDATE ca_submissions SET status = 'section_approved', section_approved_by_name = ?, section_approved_at = ?, history_json = ?, updated_at = ? WHERE id = ?`)
      .bind(params.actor.name, now, JSON.stringify(history), now, submission.id).run()
  } else if (params.action === 'approve') {
    if (!params.finalApprover) throw new Error('Final approval is for the HoS or Owner.')
    if (!['submitted', 'section_approved'].includes(submission.status)) throw new Error('These scores are not waiting for approval.')
    await db.prepare(`UPDATE ca_submissions SET status = 'approved', approved_by_name = ?, approved_at = ?, history_json = ?, updated_at = ? WHERE id = ?`)
      .bind(params.actor.name, now, JSON.stringify(history), now, submission.id).run()
  } else {
    throw new Error('Choose approve or return.')
  }
  return (await getCaSubmission(db, params.tenantId, submission.id))!
}

// ─── Class hand-in schedule ──────────────────────────────────────────────────

export async function setScheduledHandIn(db: D1Database, batchId: string, at: string | null, by: { id: string, name: string }) {
  await ensureResultsTables(db)
  await db.prepare('UPDATE result_batches SET scheduled_handin_at = ?, scheduled_handin_by = ?, scheduled_handin_name = ?, handin_note = NULL, updated_at = ? WHERE id = ?')
    .bind(at, at ? by.id : null, at ? by.name : null, new Date().toISOString(), batchId).run()
}

/** Clears a schedule that could not be carried out and says why on the sheet. */
export async function setHandInNote(db: D1Database, batchId: string, note: string) {
  await db.prepare('UPDATE result_batches SET handin_note = ?, scheduled_handin_at = NULL WHERE id = ?').bind(note.slice(0, 1000) || null, batchId).run()
}

/** Batches whose scheduled hand-in has come (an indexed read; nothing when none are scheduled). */
export async function listDueScheduledHandIns(db: D1Database, nowIso: string, limit = 10) {
  await ensureResultsTables(db)
  const rows = await db.prepare(`SELECT id, tenant_id, class_id, session_name, term_name, status, scheduled_handin_by, scheduled_handin_name
    FROM result_batches WHERE scheduled_handin_at IS NOT NULL AND scheduled_handin_at <= ? ORDER BY scheduled_handin_at LIMIT ?`).bind(nowIso, limit).all()
  return (rows.results || []) as Array<Record<string, any>>
}

// ─── Combined subjects ───────────────────────────────────────────────────────
//
// A special subject (Fashion and Design, Catering…) is often taught to students
// from several classes at once. A group joins the same subject across classes of
// one section so its teacher enters every student's score on one sheet; each
// score still lands in the student's own class result. Trade subjects are grouped
// automatically unless the school switches the group off; any other subject taught
// in two or more classes can be grouped by the school.

const SUBJECT_GROUPS_DDL = `CREATE TABLE IF NOT EXISTS subject_groups (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  section TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  name TEXT NOT NULL,
  class_ids_json TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(tenant_id, section, subject_key)
)`

const groupTablesReady = new WeakSet<object>()
async function ensureSubjectGroupTables(db: D1Database) {
  if (groupTablesReady.has(db as object)) return
  await db.prepare(SUBJECT_GROUPS_DDL).run()
  groupTablesReady.add(db as object)
}

export function subjectGroupKey(name: unknown) {
  return String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
}

// Trade and vocational subjects, usually taught across classes.
const SPECIAL_SUBJECT_PATTERN = /(fashion|garment|clothing|tailor|dyeing|bleaching|catering|cosmetology|hair ?dress|photograph|tourism|leather|upholster|printing|salesmanship|store ?keeping|book ?keeping|animal husbandry|fishery|gsm|computer hardware|auto ?mechanic|electrical installation|plumbing|carpentry|joinery|welding|block ?laying|marketing|insurance|data processing)/

export function isSpecialSubject(name: unknown) {
  return SPECIAL_SUBJECT_PATTERN.test(subjectGroupKey(name))
}

export type SubjectGroup = {
  id: string, section: string, subjectKey: string, name: string, classIds: string[], enabled: boolean,
  automatic: boolean, special: boolean, availableClassIds: string[],
  /** The section whose score settings the combined sheet uses (nursery / primary / secondary). */
  settingsSection: string, custom: boolean, label: string,
}

/** Where a class sits for combining: nursery, primary, junior (JSS 1–3) or senior (SS 1–3). */
export const GROUP_BANDS: Record<string, { label: string, settingsSection: string }> = {
  nursery: { label: 'Nursery', settingsSection: 'nursery' },
  primary: { label: 'Primary', settingsSection: 'primary' },
  junior: { label: 'JSS 1–3', settingsSection: 'secondary' },
  senior: { label: 'SS 1–3', settingsSection: 'secondary' },
  secondary: { label: 'Secondary', settingsSection: 'secondary' },
}

export function subjectGroupId(tenantId: string, section: string, subjectKey: string) {
  return `sgrp_${normalizeKeyPart(tenantId)}_${normalizeKeyPart(section)}_${normalizeKeyPart(subjectKey)}`
}

/**
 * Every subject taught in two or more classes of a section, with its grouping:
 * the school's saved choice, otherwise on for trade subjects and off for the rest.
 */
/**
 * Combined subjects. Automatically: every subject taught in two or more classes of a band
 * (Nursery, Primary, JSS 1–3, SS 1–3), on for trade subjects and off for the rest unless the
 * school chose. The school can also make its own groups (custom, any classes taking the
 * subject — e.g. "SS 1–2 only"); classes in a custom group leave the band's automatic group.
 * A choice saved before bands (section "secondary") still applies to the JSS and SS groups.
 */
export async function listSubjectGroups(db: D1Database, tenantId: string, classes: Array<{ id: string, section: string, band?: string }>, subjects: Array<{ id: string, name: string, classId: string }>) {
  await ensureSubjectGroupTables(db)
  const saved = new Map<string, Record<string, any>>()
  const customRows: Record<string, any>[] = []
  const rows = await db.prepare('SELECT * FROM subject_groups WHERE tenant_id = ?').bind(tenantId).all().catch(() => ({ results: [] }))
  for (const row of (rows.results || []) as Record<string, any>[]) {
    if (String(row.section).startsWith('custom:')) customRows.push(row)
    else saved.set(`${row.section}::${row.subject_key}`, row)
  }
  const bandOf = new Map(classes.map(item => [String(item.id), String(item.band || item.section)]))
  const sectionOf = new Map(classes.map(item => [String(item.id), String(item.section)]))
  const teaching = new Map<string, Set<string>>() // subjectKey → classes taking it
  const nameOfKey = new Map<string, string>()
  for (const subject of subjects) {
    const subjectKey = subjectGroupKey(subject.name)
    if (!subjectKey) continue
    if (!teaching.has(subjectKey)) teaching.set(subjectKey, new Set())
    teaching.get(subjectKey)!.add(String(subject.classId))
    if (!nameOfKey.has(subjectKey)) nameOfKey.set(subjectKey, String(subject.name || ''))
  }

  const groups: SubjectGroup[] = []
  const inCustom = new Map<string, Set<string>>() // subjectKey → classes already in an enabled custom group
  for (const row of customRows) {
    const subjectKey = String(row.subject_key)
    const available = [...(teaching.get(subjectKey) || [])]
    const classIds = parseJsonField(row.class_ids_json, [] as string[]).map(String).filter(id => available.includes(id))
    if (!classIds.length) continue
    const enabled = Number(row.enabled) === 1
    if (enabled) {
      if (!inCustom.has(subjectKey)) inCustom.set(subjectKey, new Set())
      classIds.forEach(id => inCustom.get(subjectKey)!.add(id))
    }
    groups.push({
      id: String(row.id), section: String(row.section), subjectKey, name: String(row.name || nameOfKey.get(subjectKey) || ''), classIds, enabled,
      automatic: false, special: isSpecialSubject(row.name), availableClassIds: available, custom: true,
      settingsSection: sectionOf.get(classIds[0]) || 'secondary', label: String(row.name || ''),
    })
  }

  const found = new Map<string, { band: string, subjectKey: string, name: string, classIds: Set<string> }>()
  for (const subject of subjects) {
    const band = bandOf.get(String(subject.classId))
    const subjectKey = subjectGroupKey(subject.name)
    if (!band || !subjectKey) continue
    if (inCustom.get(subjectKey)?.has(String(subject.classId))) continue
    const key = `${band}::${subjectKey}`
    const entry = found.get(key) || { band, subjectKey, name: String(subject.name || ''), classIds: new Set<string>() }
    entry.classIds.add(String(subject.classId))
    found.set(key, entry)
  }
  for (const [key, entry] of found) {
    if (entry.classIds.size < 2) continue
    const legacy = (entry.band === 'junior' || entry.band === 'senior') ? saved.get(`secondary::${entry.subjectKey}`) : null
    const row = saved.get(key) || legacy
    const special = isSpecialSubject(entry.name)
    const available = [...entry.classIds]
    const chosen = row ? parseJsonField(row.class_ids_json, [] as string[]).map(String).filter(id => entry.classIds.has(id)) : []
    const band = GROUP_BANDS[entry.band] || { label: entry.band, settingsSection: entry.band }
    groups.push({
      id: subjectGroupId(tenantId, entry.band, entry.subjectKey), section: entry.band, subjectKey: entry.subjectKey, name: entry.name,
      classIds: chosen.length >= 2 ? chosen : available, enabled: row ? Number(row.enabled) === 1 : special,
      automatic: !saved.has(key), special, availableClassIds: available, custom: false,
      settingsSection: band.settingsSection, label: band.label,
    })
  }
  return groups.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.label.localeCompare(b.label) || Number(b.enabled) - Number(a.enabled))
}

/** A school's own group of classes for one subject ("SS 1–2"), or an update to it. */
export async function saveCustomSubjectGroup(db: D1Database, params: { tenantId: string, id?: string, subjectKey: string, name: string, classIds: string[], enabled: boolean, actorId: string }) {
  await ensureSubjectGroupTables(db)
  const token = params.id && params.id.startsWith('sgrp_custom_') ? params.id.slice('sgrp_custom_'.length) : crypto.randomUUID().replace(/-/g, '').slice(0, 16)
  const id = `sgrp_custom_${token}`
  await db.prepare(`INSERT INTO subject_groups (id, tenant_id, section, subject_key, name, class_ids_json, enabled, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, class_ids_json = excluded.class_ids_json, enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .bind(id, params.tenantId, `custom:${token}`, params.subjectKey, params.name.slice(0, 120), JSON.stringify(params.classIds), params.enabled ? 1 : 0, params.actorId, new Date().toISOString()).run()
  return id
}

export async function deleteCustomSubjectGroup(db: D1Database, tenantId: string, id: string) {
  await ensureSubjectGroupTables(db)
  if (!id.startsWith('sgrp_custom_')) return false
  const result = await db.prepare('DELETE FROM subject_groups WHERE tenant_id = ? AND id = ?').bind(tenantId, id).run()
  return Number(result?.meta?.changes || 0) > 0
}

export async function saveSubjectGroup(db: D1Database, params: { tenantId: string, section: string, subjectKey: string, name: string, classIds: string[], enabled: boolean, actorId: string }) {
  await ensureSubjectGroupTables(db)
  const id = subjectGroupId(params.tenantId, params.section, params.subjectKey)
  await db.prepare(`INSERT INTO subject_groups (id, tenant_id, section, subject_key, name, class_ids_json, enabled, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, class_ids_json = excluded.class_ids_json, enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .bind(id, params.tenantId, params.section, params.subjectKey, params.name.slice(0, 120), JSON.stringify(params.classIds), params.enabled ? 1 : 0, params.actorId, new Date().toISOString()).run()
  return id
}

/**
 * Scores saved under the wrong period, moved back: while a school was between terms (Dec 2026),
 * the score sheet opened the school's old pre-calendar period, and teachers' scores were saved
 * there. For one class, every entry and report-card detail in `from` saved after `since` for a
 * student now in the class moves into `to`; where both hold one, the newer wins. Last year's real
 * results are untouched (saved earlier, and their students have moved up). Runs when a sheet
 * opens; once moved there is nothing left to move.
 */
export async function moveMisfiledResults(db: D1Database, params: {
  tenantId: string, classId: string, from: { sessionName: string, termName: string },
  to: { sessionName: string, termName: string, sessionId?: string, termId?: string },
  since: string, studentIds: string[], actorId: string,
}) {
  if (!params.since || !params.studentIds.length) return { entries: 0, profiles: 0 }
  if (params.from.sessionName === params.to.sessionName && params.from.termName === params.to.termName) return { entries: 0, profiles: 0 }
  const source = await getResultBatch(db, params.tenantId, params.classId, params.from.sessionName, params.from.termName)
  if (!source) return { entries: 0, profiles: 0 }
  const inClass = new Set(params.studentIds.map(String))
  const pick = async (table: string) => (((await db.prepare(`SELECT * FROM ${table} WHERE batch_id = ? AND updated_at >= ?`).bind(source.id, params.since).all()).results || []) as Record<string, any>[])
    .filter(row => inClass.has(String(row.student_id)))
  const entries = await pick('result_ca_entries')
  const profiles = await pick('result_student_profiles')
  if (!entries.length && !profiles.length) return { entries: 0, profiles: 0 }

  const targetId = await ensureBatchRow(db, params.tenantId, params.classId, params.to.sessionName, params.to.termName, params.actorId, '', {}, { sessionId: params.to.sessionId, termId: params.to.termId })
  const statements: D1PreparedStatement[] = []
  const move = (table: string, row: Record<string, any>, id: string) => {
    const moved: Record<string, any> = { ...row, id, batch_id: targetId, session_name: params.to.sessionName, term_name: params.to.termName }
    const columns = Object.keys(moved)
    const updates = columns.filter(column => !['id', 'batch_id', 'tenant_id', 'class_id', 'session_name', 'term_name', 'student_id', 'subject_id'].includes(column))
    statements.push(db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
      ON CONFLICT(id) DO UPDATE SET ${updates.map(column => `${column} = excluded.${column}`).join(', ')} WHERE excluded.updated_at > ${table}.updated_at`)
      .bind(...columns.map(column => moved[column] ?? null)))
    statements.push(db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(String(row.id)))
  }
  for (const row of entries) move('result_ca_entries', row, buildEntryId(targetId, String(row.student_id), String(row.subject_id)))
  for (const row of profiles) move('result_student_profiles', row, buildProfileId(targetId, String(row.student_id)))
  for (let index = 0; index < statements.length; index += 60) await db.batch(statements.slice(index, index + 60))
  for (const batchId of [targetId, source.id]) {
    await db.prepare(`UPDATE result_batches SET entry_count = (SELECT COUNT(*) FROM result_ca_entries WHERE batch_id = ?) WHERE id = ?`).bind(batchId, batchId).run()
  }
  return { entries: entries.length, profiles: profiles.length }
}
