// Last term's averages for the head's comment assistant, and saving the head's comment alone.
// Read only when a head opens the assistant (never on a score-sheet load): one indexed read of
// the last term's batches, then the class's students' scores through the (batch_id, student_id)
// index, 80 students a query.

import { termSlotOf } from './resultTemplates'
import { buildProfileId } from './results'

/** The term before this one: 2nd → 1st, 3rd → 2nd (same session), 1st → last session's 3rd. */
export function previousPeriodOf(sessionName: string, termName: string) {
  const slot = termSlotOf(termName)
  if (slot === 'second') return { sessionName, slot: 'first' as const }
  if (slot === 'third') return { sessionName, slot: 'second' as const }
  if (slot === 'first') {
    const years = String(sessionName || '').match(/(\d{4})\s*([/\-–])\s*(\d{2,4})/)
    if (!years) return null
    const start = Number(years[1]) - 1
    const end = Number(years[3]) - 1
    const endText = years[3].length === 2 ? String(end % 100).padStart(2, '0') : String(end)
    return { sessionName: String(sessionName).replace(years[0], `${start}${years[2]}${endText}`), slot: 'third' as const }
  }
  return null
}

/**
 * Each student's average (CA + exam, out of 100) in the term before `termName`, from any class
 * they were in. Students with no scores that term are left out — no comparison is made for them.
 */
export async function previousTermAverages(db: D1Database, tenantId: string, sessionName: string, termName: string, studentIds: string[]) {
  const previous = previousPeriodOf(sessionName, termName)
  const out = new Map<string, { average: number, subjects: number }>()
  if (!previous) return { previous: null, averages: out }
  const batches = ((await db.prepare(`SELECT id, term_name FROM result_batches WHERE tenant_id = ? AND session_name = ? LIMIT 400`)
    .bind(tenantId, previous.sessionName).all()).results || []) as Record<string, any>[]
  const batchIds = batches.filter(batch => termSlotOf(batch.term_name) === previous.slot).map(batch => String(batch.id))
  const termName2 = String(batches.find(batch => termSlotOf(batch.term_name) === previous.slot)?.term_name || '')
  if (!batchIds.length) return { previous: null, averages: out }
  const sums = new Map<string, { total: number, subjects: number }>()
  const ids = [...new Set(studentIds.filter(Boolean))].slice(0, 400)
  // Keep each query's bound values under D1's 100: 20 classes × 70 students a query (at most 100 classes).
  for (let batchStart = 0; batchStart < Math.min(batchIds.length, 100); batchStart += 20) {
  const batchChunk = batchIds.slice(batchStart, batchStart + 20)
  for (let start = 0; start < ids.length; start += 70) {
    const chunk = ids.slice(start, start + 70)
    // eslint-disable-next-line no-await-in-loop
    const rows = ((await db.prepare(`SELECT student_id, ca_score, exam_score FROM result_ca_entries WHERE batch_id IN (${batchChunk.map(() => '?').join(',')}) AND student_id IN (${chunk.map(() => '?').join(',')})`)
      .bind(...batchChunk, ...chunk).all()).results || []) as Record<string, any>[]
    for (const row of rows) {
      const id = String(row.student_id)
      const entry = sums.get(id) || { total: 0, subjects: 0 }
      entry.total += Math.min(100, Number(row.ca_score || 0) + Number(row.exam_score || 0))
      entry.subjects += 1
      sums.set(id, entry)
    }
  }
  }
  for (const [id, entry] of sums) if (entry.subjects) out.set(id, { average: Math.round((entry.total / entry.subjects) * 10) / 10, subjects: entry.subjects })
  return { previous: { sessionName: previous.sessionName, termName: termName2 }, averages: out }
}

/**
 * Save the head's comment for one student without touching anything else on the profile. Works on
 * a handed-in class (that is when heads write it); refused once the result is published.
 */
export async function saveHeadRemark(db: D1Database, params: { batchId: string, tenantId: string, classId: string, sessionName: string, termName: string, studentId: string, remark: string, actorId: string }) {
  const now = new Date().toISOString()
  const id = buildProfileId(params.batchId, params.studentId)
  await db.prepare(`INSERT INTO result_student_profiles (id, batch_id, tenant_id, class_id, session_name, term_name, student_id, attendance_rate, affective_json, ratings_json, teacher_remark, principal_remark, promotion_status, updated_by, updated_at, extra_json, head_remark_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, '{}', '{}', '', ?, '', ?, ?, '{}', ?)
    ON CONFLICT(batch_id, student_id) DO UPDATE SET principal_remark = excluded.principal_remark, updated_by = excluded.updated_by, updated_at = excluded.updated_at, head_remark_by = excluded.head_remark_by`)
    .bind(id, params.batchId, params.tenantId, params.classId, params.sessionName, params.termName, params.studentId, params.remark, params.actorId, now, params.remark ? params.actorId : null).run()
  return { id, updatedAt: now }
}

/** The school's head's-comment bands (lowest average per band) and pass mark, whole numbers in order; null when unset. */
export function normalizeCommentBands(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const source = value as Record<string, any>
  const defaults: Record<string, number> = { outstanding: 80, excellent: 70, very_good: 60, good: 50, average: 40, below_average: 30, passMark: 40 }
  const pick = (key: string) => {
    const number = Number(source[key])
    return source[key] !== '' && source[key] !== null && Number.isFinite(number) ? Math.round(number) : defaults[key]
  }
  const out: Record<string, number> = {}
  let ceiling = 100
  for (const key of ['outstanding', 'excellent', 'very_good', 'good', 'average', 'below_average']) {
    out[key] = Math.max(0, Math.min(ceiling, pick(key)))
    ceiling = out[key]
  }
  out.passMark = Math.max(0, Math.min(100, pick('passMark')))
  return out
}
