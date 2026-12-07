// Staff signatures: each member of staff uploads their own (the Owner, HoS or ICT may upload one
// for them). Documents that need signing carry them — published results take the class teacher's
// and the head's at the moment of publishing, so a result keeps the signatures it was issued with.
//
// The image lives in R2 under an unguessable key (it is public once printed on a result anyway);
// one row per school and person points at it.

export const SIGNATURE_MAX_BYTES = 300 * 1024
export const SIGNATURE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
/** Who may upload or remove a signature for another member of staff. */
export const SIGNATURE_ADMINS = ['owner', 'hos', 'ict', 'ict_manager']

export class SignatureError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

const ready = new WeakSet<object>()
export async function ensureSignatureTable(db: D1Database) {
  if (ready.has(db as object)) return
  await db.prepare(`CREATE TABLE IF NOT EXISTS staff_signatures (tenant_id TEXT NOT NULL, user_id TEXT NOT NULL, file_key TEXT NOT NULL, content_type TEXT, updated_at TEXT NOT NULL, updated_by TEXT, PRIMARY KEY (tenant_id, user_id))`).run()
  ready.add(db as object)
}

export const signatureUrl = (fileKey: string) => (fileKey ? `/files/${fileKey}` : '')

export async function getSignatures(db: D1Database, tenantId: string, userIds: string[]) {
  await ensureSignatureTable(db)
  const ids = Array.from(new Set(userIds.map(id => String(id || '').trim()).filter(Boolean))).slice(0, 40)
  if (!ids.length) return new Map<string, string>()
  const rows = await db.prepare(`SELECT user_id, file_key FROM staff_signatures WHERE tenant_id = ? AND user_id IN (${ids.map(() => '?').join(', ')})`).bind(tenantId, ...ids).all()
  return new Map(((rows.results || []) as Record<string, any>[]).map(row => [String(row.user_id), signatureUrl(String(row.file_key))]))
}

/** Save a signature image (PNG, JPG or WebP, at most 300 KB); the old image is removed. */
export async function saveSignature(db: D1Database, bucket: { put(key: string, value: any, options?: any): Promise<any> }, input: { tenantId: string, userId: string, bytes: ArrayBuffer, contentType: string, by: string }) {
  await ensureSignatureTable(db)
  const ext = SIGNATURE_TYPES[String(input.contentType || '').toLowerCase()]
  if (!ext) throw new SignatureError('Upload the signature as a PNG, JPG or WebP picture.')
  if (!input.bytes.byteLength) throw new SignatureError('The picture is empty.')
  if (input.bytes.byteLength > SIGNATURE_MAX_BYTES) throw new SignatureError('The picture is larger than 300 KB. Crop it to the signature, or take a smaller photo.')
  const key = `signatures/${input.tenantId}/${crypto.randomUUID().replace(/-/g, '')}.${ext}`
  await bucket.put(key, input.bytes, { httpMetadata: { contentType: input.contentType } })
  await db.prepare(`INSERT INTO staff_signatures (tenant_id, user_id, file_key, content_type, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id, user_id) DO UPDATE SET file_key = excluded.file_key, content_type = excluded.content_type, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .bind(input.tenantId, input.userId, key, input.contentType, new Date().toISOString(), input.by).run()
  // Results already published keep the image they were issued with, so an earlier file stays in R2.
  return signatureUrl(key)
}

export async function removeSignature(db: D1Database, tenantId: string, userId: string) {
  await ensureSignatureTable(db)
  await db.prepare(`DELETE FROM staff_signatures WHERE tenant_id = ? AND user_id = ?`).bind(tenantId, userId).run()
}

/**
 * The signatures a class's results carry: its class teacher's, and the head's (the Head of School,
 * else the Owner). Names come with them; a missing image leaves the line for a pen.
 */
/**
 * The class teacher's and the head's signatures for a class's results. The head is whoever approved
 * (or published) the results when that is the Head of School or the Owner; otherwise the school's
 * Head of School, or the Owner when there is none.
 */
export async function resultSignatures(db: D1Database, tenantId: string, classId: string, headUserId = '') {
  await ensureSignatureTable(db)
  const classRow = classId ? await db.prepare(`SELECT c.classTeacherId AS id, (SELECT name FROM users u WHERE u.id = c.classTeacherId) AS name FROM classes c WHERE c.id = ? AND c.tenantId = ?`).bind(classId, tenantId).first().catch(() => null) as Record<string, any> | null : null
  const approver = headUserId
    ? await db.prepare(`SELECT id, name, role FROM users WHERE tenantId = ? AND (id = ? OR email = ?) AND lower(coalesce(role, '')) IN ('hos', 'owner') LIMIT 1`).bind(tenantId, headUserId, headUserId).first().catch(() => null) as Record<string, any> | null
    : null
  const head = approver || await db.prepare(`SELECT id, name, role FROM users WHERE tenantId = ? AND lower(coalesce(role, '')) IN ('hos', 'owner') AND (status IS NULL OR lower(status) = 'active')
    ORDER BY CASE WHEN lower(role) = 'hos' THEN 0 ELSE 1 END LIMIT 1`).bind(tenantId).first().catch(() => null) as Record<string, any> | null
  const urls = await getSignatures(db, tenantId, [String(classRow?.id || ''), String(head?.id || '')])
  return {
    classTeacher: classRow?.id ? { name: String(classRow.name || '').trim(), url: urls.get(String(classRow.id)) || '' } : null,
    head: head?.id ? { name: String(head.name || '').trim(), title: String(head.role).toLowerCase() === 'hos' ? 'Head of School' : 'Proprietor', url: urls.get(String(head.id)) || '' } : null,
  }
}
