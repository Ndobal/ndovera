// Official documents a school issues, verifiable online (roadmap module 24).
//
// An authorised officer (Owner, Head of School, ICT) issues a certificate,
// transcript, leaving or transfer certificate, testimonial, appointment or admission letter.
// Ndovera gives it a random verification code (NDV-XXXX-XXXX-XX: about 50 bits, so codes cannot
// be guessed) and a link / QR code. Anyone holding the document opens the link: the page shows
// only what proves it genuine — the school, the kind of document, the holder's name, the date,
// the few lines the school chose to show, and whether it is still valid, revoked or replaced.
// The document's full wording stays private to the school and the holder (and their parents).
//
// Every read is by index: the code (unique), the school's newest documents, a holder's own.

export const DOCUMENT_ISSUERS = ['owner', 'hos', 'ict', 'ict_manager']
export const DOCUMENT_KINDS: Record<string, string> = {
  certificate: 'Certificate',
  transcript: 'Academic transcript',
  leaving: 'School leaving certificate',
  transfer: 'Transfer certificate',
  completion: 'Completion certificate',
  testimonial: 'Testimonial',
  appointment: 'Staff appointment letter',
  admission: 'Admission letter',
  other: 'Official document',
}
const HOLDER_TYPES = ['student', 'staff', 'applicant'] as const
const LIST_LIMIT = 100
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ' // no 0/O, 1/I/L

export class DocumentError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const now = () => new Date().toISOString()
const text = (value: unknown, limit = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const longText = (value: unknown, limit = 8000) => String(value ?? '').replace(/\r/g, '').trim().slice(0, limit)
const dayOf = (value: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : now().slice(0, 10))

/** A fresh verification code: NDV-XXXX-XXXX-XX. */
export function newDocumentCode() {
  const bytes = new Uint8Array(10)
  crypto.getRandomValues(bytes)
  const chars = [...bytes].map(byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('')
  return `NDV-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 10)}`
}

/** What someone typed or scanned, in the stored form (spaces, dashes and case forgiven). */
export function normalizeDocumentCode(value: unknown) {
  const raw = String(value || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
  const body = raw.startsWith('NDV') ? raw.slice(3) : raw
  if (body.length !== 10) return ''
  return `NDV-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 10)}`
}

let ready = new WeakSet<object>()
export function resetDocumentTables() { ready = new WeakSet() }

export async function ensureDocumentTables(db: D1Database) {
  if (ready.has(db as object)) return
  for (const statement of [
    `CREATE TABLE IF NOT EXISTS school_documents (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, title TEXT NOT NULL,
      holder_type TEXT NOT NULL, holder_id TEXT, holder_name TEXT NOT NULL, holder_class TEXT,
      summary TEXT, body TEXT, issued_on TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'valid', status_reason TEXT, replaced_by_code TEXT, replaces_code TEXT,
      issued_by TEXT, issued_by_name TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, status_changed_by TEXT, status_changed_at TEXT,
      verify_count INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_school_documents_tenant ON school_documents(tenant_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_school_documents_holder ON school_documents(tenant_id, holder_id, created_at)`,
  ]) await db.prepare(statement).run()
  ready.add(db as object)
}

export type SchoolDocument = ReturnType<typeof mapDocument>

export function mapDocument(row: Record<string, any>, withBody = true) {
  return {
    id: String(row.id), code: String(row.code), kind: String(row.kind), kindLabel: DOCUMENT_KINDS[String(row.kind)] || DOCUMENT_KINDS.other,
    title: String(row.title || ''), holderType: String(row.holder_type), holderId: String(row.holder_id || ''), holderName: String(row.holder_name || ''),
    holderClass: String(row.holder_class || ''), summary: String(row.summary || ''), ...(withBody ? { body: String(row.body || '') } : {}),
    issuedOn: String(row.issued_on || ''), status: String(row.status || 'valid'), statusReason: String(row.status_reason || ''),
    replacedByCode: String(row.replaced_by_code || ''), replacesCode: String(row.replaces_code || ''),
    issuedBy: String(row.issued_by_name || ''), createdAt: String(row.created_at || ''), statusChangedAt: String(row.status_changed_at || ''),
    verifyCount: Number(row.verify_count || 0), lastVerifiedAt: String(row.last_verified_at || ''),
  }
}

export type DocumentInput = { kind?: unknown, title?: unknown, holderType?: unknown, holderId?: unknown, holderName?: unknown, holderClass?: unknown, summary?: unknown, body?: unknown, issuedOn?: unknown }
export type Holder = { id: string, name: string, className: string } | null

/**
 * Issue a document. `holder` is the student or staff member found in this school (the caller
 * checks); an applicant (admission letter) is named in the form and has no account yet.
 */
export async function issueDocument(db: D1Database, options: { tenantId: string, actor: { id: string, name: string }, input: DocumentInput, holder: Holder, replaces?: string }) {
  await ensureDocumentTables(db)
  const input = options.input
  const kind = DOCUMENT_KINDS[String(input.kind)] ? String(input.kind) : ''
  if (!kind) throw new DocumentError('Choose the kind of document.')
  const holderType = (HOLDER_TYPES as readonly string[]).includes(String(input.holderType)) ? String(input.holderType) : 'student'
  if (holderType !== 'applicant' && !options.holder) throw new DocumentError(`Choose the ${holderType === 'staff' ? 'staff member' : 'student'} this document is for.`)
  const holderName = text(options.holder?.name || input.holderName, 160)
  if (!holderName) throw new DocumentError('Enter the name of the person this document is for.')
  const title = text(input.title, 160) || DOCUMENT_KINDS[kind]
  const summary = longText(input.summary, 600)
  const body = longText(input.body, 8000)
  if (!summary && !body) throw new DocumentError('Write the document, or at least the lines the verification page shows.')
  const id = `doc_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
  const stamp = now()
  // A clash on the code (one in about 10^15) just takes a new one.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = newDocumentCode()
    try {
      await db.prepare(`INSERT INTO school_documents (id, tenant_id, code, kind, title, holder_type, holder_id, holder_name, holder_class, summary, body, issued_on, status, replaces_code, issued_by, issued_by_name, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid', ?, ?, ?, ?, ?)`).bind(
        id, options.tenantId, code, kind, title, holderType, options.holder?.id || null, holderName, text(options.holder?.className || input.holderClass, 80) || null,
        summary || null, body || null, dayOf(input.issuedOn), options.replaces || null, options.actor.id || null, options.actor.name || null, stamp, stamp).run()
      return getDocument(db, options.tenantId, id)
    } catch (error) {
      if (attempt === 2 || !/UNIQUE/i.test(String((error as Error)?.message || ''))) throw error
    }
  }
  throw new DocumentError('Could not issue the document. Try again.', 500)
}

export async function getDocument(db: D1Database, tenantId: string, id: string) {
  await ensureDocumentTables(db)
  const row = await db.prepare(`SELECT * FROM school_documents WHERE id = ? AND tenant_id = ?`).bind(id, tenantId).first() as Record<string, any> | null
  if (!row) throw new DocumentError('Document not found.', 404)
  return mapDocument(row)
}

/** The school's documents, newest first (bounded); `q` matches a name, title or code. */
export async function listDocuments(db: D1Database, tenantId: string, filters: { q?: unknown, holderIds?: string[] } = {}) {
  await ensureDocumentTables(db)
  if (filters.holderIds) {
    const ids = filters.holderIds.filter(Boolean).slice(0, 20)
    if (!ids.length) return []
    const rows = await db.prepare(`SELECT * FROM school_documents INDEXED BY idx_school_documents_holder WHERE tenant_id = ? AND holder_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT ?`).bind(tenantId, ...ids, LIST_LIMIT).all()
    return ((rows.results || []) as Record<string, any>[]).map(row => mapDocument(row))
  }
  const q = text(filters.q, 80)
  const code = normalizeDocumentCode(q)
  if (code) {
    const row = await db.prepare(`SELECT * FROM school_documents WHERE code = ? AND tenant_id = ?`).bind(code, tenantId).first() as Record<string, any> | null
    return row ? [mapDocument(row, false)] : []
  }
  const rows = q
    ? await db.prepare(`SELECT * FROM school_documents WHERE tenant_id = ? AND (holder_name LIKE ? OR title LIKE ?) ORDER BY created_at DESC LIMIT ?`).bind(tenantId, `%${q}%`, `%${q}%`, LIST_LIMIT).all()
    : await db.prepare(`SELECT * FROM school_documents WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?`).bind(tenantId, LIST_LIMIT).all()
  return ((rows.results || []) as Record<string, any>[]).map(row => mapDocument(row, false))
}

/** Revoke: the link then says the document is no longer valid, with the reason. */
export async function revokeDocument(db: D1Database, options: { tenantId: string, actor: { id: string, name: string }, id: string, reason: unknown }) {
  const current = await getDocument(db, options.tenantId, options.id)
  if (current.status !== 'valid') throw new DocumentError(`This document is already ${current.status === 'replaced' ? 'replaced' : 'revoked'}.`, 409)
  const reason = text(options.reason, 300)
  if (reason.length < 3) throw new DocumentError('Say why the document is being revoked. The verification page shows it.')
  const stamp = now()
  await db.prepare(`UPDATE school_documents SET status = 'revoked', status_reason = ?, status_changed_by = ?, status_changed_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND status = 'valid'`)
    .bind(reason, options.actor.name || null, stamp, stamp, options.id, options.tenantId).run()
  return getDocument(db, options.tenantId, options.id)
}

/** Reissue a corrected copy: a new code; the old one says it was replaced and names the new one. */
export async function reissueDocument(db: D1Database, options: { tenantId: string, actor: { id: string, name: string }, id: string, input: DocumentInput, reason: unknown }) {
  const current = await getDocument(db, options.tenantId, options.id)
  if (current.status !== 'valid') throw new DocumentError('Only a valid document can be reissued.', 409)
  const holder = current.holderType === 'applicant' ? null : { id: current.holderId, name: current.holderName, className: current.holderClass }
  const next = await issueDocument(db, {
    tenantId: options.tenantId, actor: options.actor, replaces: current.code, holder,
    input: {
      kind: current.kind, holderType: current.holderType, holderName: current.holderName, holderClass: current.holderClass,
      title: options.input.title ?? current.title, summary: options.input.summary ?? current.summary, body: options.input.body ?? current.body, issuedOn: options.input.issuedOn,
    },
  })
  const stamp = now()
  await db.prepare(`UPDATE school_documents SET status = 'replaced', replaced_by_code = ?, status_reason = ?, status_changed_by = ?, status_changed_at = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`)
    .bind(next.code, text(options.reason, 300) || 'A corrected copy was issued', options.actor.name || null, stamp, stamp, current.id, options.tenantId).run()
  return { document: next, replaced: await getDocument(db, options.tenantId, current.id) }
}

/**
 * The public check: only what proves the document genuine. Counts the check (one small write),
 * so the school sees its documents are being verified.
 */
export async function verifyDocument(db: D1Database, rawCode: unknown) {
  const code = normalizeDocumentCode(rawCode)
  if (!code) return { found: false, code: String(rawCode || '').slice(0, 40) }
  await ensureDocumentTables(db)
  const row = await db.prepare(`SELECT d.*, t.school_name AS school_name FROM school_documents d LEFT JOIN tenants t ON t.id = d.tenant_id WHERE d.code = ?`).bind(code).first()
    .catch(() => db.prepare(`SELECT * FROM school_documents WHERE code = ?`).bind(code).first()) as Record<string, any> | null
  if (!row) return { found: false, code }
  await db.prepare(`UPDATE school_documents SET verify_count = verify_count + 1, last_verified_at = ? WHERE id = ?`).bind(now(), row.id).run().catch(() => null)
  return {
    found: true,
    code,
    status: String(row.status || 'valid'),
    statusReason: String(row.status_reason || ''),
    replacedByCode: String(row.replaced_by_code || ''),
    statusChangedAt: String(row.status_changed_at || ''),
    schoolName: String(row.school_name || 'The school'),
    kindLabel: DOCUMENT_KINDS[String(row.kind)] || DOCUMENT_KINDS.other,
    title: String(row.title || ''),
    holderName: String(row.holder_name || ''),
    issuedOn: String(row.issued_on || ''),
    summary: String(row.summary || ''),
  }
}

const esc = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const longDate = (value: string) => {
  const parsed = Date.parse(value.length === 10 ? `${value}T12:00:00Z` : value)
  return Number.isNaN(parsed) ? value : new Date(parsed).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** The verification page (no script, no tracking; readable on any phone). */
export function renderDocumentVerificationHtml(result: Awaited<ReturnType<typeof verifyDocument>>) {
  const found = result.found === true
  const r = result as Record<string, any>
  const state = !found ? 'unknown' : r.status
  const [heading, tone, note] = state === 'valid'
    ? ['Genuine document', '#1a5c38', 'This document was issued by the school named below through Ndovera, and it is still valid.']
    : state === 'replaced'
      ? ['Replaced by a newer copy', '#8a5a00', `The school issued a corrected copy${r.replacedByCode ? ` with code ${esc(r.replacedByCode)}` : ''}. Ask for that copy.`]
      : state === 'revoked'
        ? ['No longer valid', '#800020', 'The school has revoked this document.']
        : ['Not found', '#800020', 'No document has this code. Check the code, or ask the school directly.']
  const row = (label: string, value: string) => (value ? `<tr><th>${esc(label)}</th><td>${esc(value)}</td></tr>` : '')
  const details = found ? `
      <table>
        ${row('School', r.schoolName)}
        ${row('Document', r.kindLabel)}
        ${r.title && r.title !== r.kindLabel ? row('Title', r.title) : ''}
        ${row('Issued to', r.holderName)}
        ${row('Date issued', longDate(r.issuedOn))}
        ${state !== 'valid' && r.statusReason ? row(state === 'replaced' ? 'Why' : 'Reason', r.statusReason) : ''}
        ${state !== 'valid' && r.statusChangedAt ? row(state === 'replaced' ? 'Replaced on' : 'Revoked on', longDate(r.statusChangedAt)) : ''}
      </table>
      ${r.summary ? `<p class="summary">${esc(r.summary).replace(/\n/g, '<br />')}</p>` : ''}` : ''
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${esc(heading)} | Ndovera document check</title>
    <style>
      :root { color-scheme: light; }
      body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: #f4f6fb; color: #191970; }
      main { max-width: 560px; margin: 0 auto; padding: 24px 16px; }
      .card { background: #ffffff; border-radius: 20px; border: 1px solid #d8c7a0; overflow: hidden; }
      .band { background: ${tone}; color: #ffffff; padding: 18px 20px; }
      .band h1 { margin: 0; font-size: 22px; }
      .band p { margin: 6px 0 0; font-size: 14px; color: #ffffff; }
      .inner { padding: 16px 20px 20px; }
      table { width: 100%; border-collapse: collapse; font-size: 15px; }
      th { text-align: left; color: #4a4a68; font-weight: 600; padding: 6px 10px 6px 0; width: 38%; vertical-align: top; }
      td { padding: 6px 0; color: #191970; font-weight: 700; }
      .summary { margin: 14px 0 0; padding: 12px; background: #f7f3ea; border-radius: 12px; font-size: 14px; color: #191970; }
      .code { margin-top: 14px; font-size: 13px; color: #3d3d5c; }
      footer { margin-top: 14px; font-size: 12px; color: #3d3d5c; text-align: center; }
    </style>
  </head>
  <body>
    <main>
      <div class="card">
        <div class="band"><h1>${esc(heading)}</h1><p>${note}</p></div>
        <div class="inner">
          ${details}
          <p class="code">Verification code: <strong>${esc(result.code || '—')}</strong></p>
        </div>
      </div>
      <footer>Ndovera shows only what is needed to confirm a document. For anything else, contact the school.</footer>
    </main>
  </body>
</html>`
}
