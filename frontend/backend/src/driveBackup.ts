// Ndovera's backup to Ami's Google Drive.
//
// Every night (and when Ami presses "Back up now"):
//   1. the whole D1 database is exported by Cloudflare (D1 export API) and the .sql file is
//      streamed into Drive → "Ndovera Backups/Database"; the newest 8 are kept;
//   2. files uploaded to R2 since the last pass are copied into "Ndovera Backups/Files" (a
//      mirror: a file is copied once, then only new ones).
//
// It runs on its own cron schedule (BACKUP_CRON, odd minutes) so it has its own 50 subrequests
// on Workers Free and never takes from people imports or notifications. Each run reads one
// settings row; it does real work only in the night window or after "Back up now".
//
// Google access is drive.file: Ndovera sees only the folders and files it made, nothing else in
// Ami's Drive. A D1 export pauses other database requests while it runs, so it starts at 04:30
// Lagos, after the night's question work and sweeps.

export const DRIVE_BACKUP_KEY = 'system:drive-backup'
export const BACKUP_CRON = '1-59/2 * * * *'
export const KEEP_DATABASE_COPIES = 8
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
// 18 files × (R2 read + Drive upload) + token + list + state ≈ 42 of the 50 subrequests.
const FILES_PER_RUN = 18
const LIST_PAGES_PER_RUN = 4
const RUN_WALL_MS = 25_000
// Small files go up in one request; bigger ones are streamed (two requests, never held in memory).
const ONE_REQUEST_MAX = 5 * 1024 * 1024
// Lagos minutes of the day: the database from 04:30 (tries until 07:00), files 00:00–07:00.
const DB_FROM = 4 * 60 + 30
const NIGHT_END = 7 * 60
const DB_TRIES_PER_DAY = 3

const DRIVE = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'

export type BackupConfig = {
  clientId: string
  clientSecret: string
  cfToken: string
  accountId: string
  databaseId: string
  redirectUri: string
}

export type BackupState = {
  connection?: { refreshToken: string, email: string, connectedAt: string, rootId: string, databaseFolderId: string, filesFolderId: string }
  access?: { token: string, expiresAt: number }
  requested?: { database?: boolean, files?: boolean, at?: string, by?: string }
  database?: {
    status?: 'idle' | 'exporting'
    bookmark?: string
    startedAt?: string
    lastDay?: string
    triesDay?: string
    tries?: number
    last?: { at: string, name: string, size: number, fileId: string, link: string }
    lastError?: string
    lastErrorAt?: string
  }
  files?: {
    status?: 'idle' | 'running'
    manual?: boolean
    cursor?: string
    pos?: number
    passStartedAt?: string
    since?: string
    lastPassDay?: string
    lastPassAt?: string
    copiedThisPass?: number
    bytesThisPass?: number
    totalCopied?: number
    failedThisPass?: number
    lastError?: string
    lastErrorAt?: string
  }
}

export type BackupDeps = {
  fetch: typeof fetch
  load: () => Promise<BackupState | null>
  save: (state: BackupState) => Promise<void>
  bucket?: R2Bucket | null
  config: BackupConfig
  now?: Date
  clock?: () => number
}

/** Lagos (UTC+1, no daylight saving): the date and the minute of the day. */
export function lagosParts(now: Date) {
  const lagos = new Date(now.getTime() + 3600_000)
  return { day: lagos.toISOString().slice(0, 10), minutes: lagos.getUTCHours() * 60 + lagos.getUTCMinutes() }
}

export function databaseDue(state: BackupState, now: Date) {
  if (!state.connection) return false
  const db = state.database || {}
  if (db.status === 'exporting') return false
  if (state.requested?.database) return true
  const { day, minutes } = lagosParts(now)
  if (minutes < DB_FROM || minutes >= NIGHT_END || db.lastDay === day) return false
  return db.triesDay !== day || Number(db.tries || 0) < DB_TRIES_PER_DAY
}

export function filesDue(state: BackupState, now: Date) {
  if (!state.connection) return false
  const files = state.files || {}
  const { day, minutes } = lagosParts(now)
  const night = minutes < NIGHT_END
  if (files.status === 'running') return night || Boolean(files.manual)
  if (state.requested?.files) return true
  return night && files.lastPassDay !== day
}

class DriveError extends Error {
  constructor(message: string, public status = 0) { super(message) }
}

async function readError(response: Response, fallback: string) {
  const data = await response.json().catch(() => null) as any
  return String(data?.error?.message || data?.errors?.[0]?.message || data?.error_description || data?.error || `${fallback} (${response.status})`)
}

/** A Google access token: the saved one while it lasts, else a new one from the refresh token. */
export async function accessToken(deps: BackupDeps, state: BackupState) {
  const now = (deps.clock || Date.now)()
  if (state.access?.token && Number(state.access.expiresAt) > now + 60_000) return state.access.token
  const refreshToken = state.connection?.refreshToken
  if (!refreshToken) throw new DriveError('Google Drive is not connected.')
  const response = await deps.fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: deps.config.clientId, client_secret: deps.config.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  })
  const data = await response.json().catch(() => ({})) as any
  if (!response.ok || !data.access_token) throw new DriveError('The Google Drive connection has stopped working. Reconnect it in Ami → Backups.', 401)
  state.access = { token: String(data.access_token), expiresAt: now + Number(data.expires_in || 3600) * 1000 }
  return state.access.token
}

export async function createFolder(deps: BackupDeps, token: string, name: string, parent = '') {
  const response = await deps.fetch(`${DRIVE}/files?fields=id`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) }),
  })
  if (!response.ok) throw new DriveError(await readError(response, 'Could not make the Drive folder'), response.status)
  return String(((await response.json()) as any).id)
}

type DriveFile = { id: string, name: string, size: number, link: string }

/** One small file in a single request (metadata and content together). */
async function uploadInOne(deps: BackupDeps, token: string, meta: Record<string, unknown>, data: ArrayBuffer, mime: string): Promise<DriveFile> {
  const boundary = `ndovera${Math.random().toString(36).slice(2)}`
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
    data,
    `\r\n--${boundary}--`,
  ])
  const response = await deps.fetch(`${UPLOAD}/files?uploadType=multipart&fields=id,name,size,webViewLink`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  if (!response.ok) throw new DriveError(await readError(response, 'Drive upload failed'), response.status)
  const file = await response.json() as any
  return { id: String(file.id), name: String(file.name || meta.name), size: Number(file.size || data.byteLength), link: String(file.webViewLink || '') }
}

/** A large file streamed into Drive (a resumable session, then one PUT of the whole body). */
async function uploadStreamed(deps: BackupDeps, token: string, meta: Record<string, unknown>, body: ReadableStream | ArrayBuffer, length: number, mime: string): Promise<DriveFile> {
  const session = await deps.fetch(`${UPLOAD}/files?uploadType=resumable&fields=id,name,size,webViewLink`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(length) },
    body: JSON.stringify(meta),
  })
  const location = session.headers.get('Location') || session.headers.get('location')
  if (!session.ok || !location) throw new DriveError(await readError(session, 'Drive would not start the upload'), session.status)
  let payload: BodyInit = body as any
  // Workers send a stream with a known length only through a FixedLengthStream.
  const Fixed = (globalThis as any).FixedLengthStream
  if (body instanceof ReadableStream && Fixed) {
    const fixed = new Fixed(length)
    body.pipeTo(fixed.writable).catch(() => null)
    payload = fixed.readable
  }
  const response = await deps.fetch(location, { method: 'PUT', headers: { 'Content-Type': mime, 'Content-Length': String(length) }, body: payload })
  if (!response.ok) throw new DriveError(await readError(response, 'Drive upload failed'), response.status)
  const file = await response.json() as any
  return { id: String(file.id), name: String(file.name || meta.name), size: Number(file.size || length), link: String(file.webViewLink || '') }
}

export async function listFolder(deps: BackupDeps, token: string, folderId: string, pageSize = 50) {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`)
  const response = await deps.fetch(`${DRIVE}/files?q=${q}&orderBy=createdTime%20desc&pageSize=${pageSize}&fields=files(id,name,size,createdTime,webViewLink)`, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new DriveError(await readError(response, 'Could not list the backups'), response.status)
  const data = await response.json() as any
  return (Array.isArray(data.files) ? data.files : []).map((file: any) => ({ id: String(file.id), name: String(file.name || ''), size: Number(file.size || 0), createdAt: String(file.createdTime || ''), link: String(file.webViewLink || '') }))
}

/** Keeps the newest KEEP_DATABASE_COPIES database copies; deletes up to five older ones a run. */
export async function pruneDatabaseCopies(deps: BackupDeps, token: string, folderId: string) {
  const files = await listFolder(deps, token, folderId)
  const old = files.slice(KEEP_DATABASE_COPIES, KEEP_DATABASE_COPIES + 5)
  for (const file of old) {
    await deps.fetch(`${DRIVE}/files/${encodeURIComponent(file.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }).catch(() => null)
  }
  return old.length
}

function exportUrl(config: BackupConfig) {
  return `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/d1/database/${config.databaseId}/export`
}

async function cloudflareExport(deps: BackupDeps, payload: Record<string, unknown>) {
  const response = await deps.fetch(exportUrl(deps.config), {
    method: 'POST',
    headers: { Authorization: `Bearer ${deps.config.cfToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await response.json().catch(() => ({})) as any
  if (!response.ok || data?.success === false) throw new Error(`Cloudflare export: ${String(data?.errors?.[0]?.message || data?.result?.error || response.status)}`)
  return (data?.result || {}) as Record<string, any>
}

/** The database step: start an export, or check one that is running and send it to Drive. */
async function databaseStep(deps: BackupDeps, state: BackupState, now: Date) {
  const db = (state.database = state.database || {})
  const { day } = lagosParts(now)
  if (db.status !== 'exporting') {
    if (!databaseDue(state, now)) return 'idle'
    if (state.requested) state.requested.database = false
    if (db.triesDay !== day) { db.triesDay = day; db.tries = 0 }
    db.tries = Number(db.tries || 0) + 1
    const result = await cloudflareExport(deps, { output_format: 'polling' })
    if (!result.at_bookmark) throw new Error('Cloudflare did not start the export.')
    db.status = 'exporting'
    db.bookmark = String(result.at_bookmark)
    db.startedAt = now.toISOString()
    return 'started'
  }
  const result = await cloudflareExport(deps, { output_format: 'polling', current_bookmark: db.bookmark })
  if (result.error || result.status === 'error') throw new Error(`Cloudflare export: ${String(result.error || 'failed')}`)
  if (!result.signed_url) {
    // Still exporting; a stuck export is given up after an hour and tried again.
    if (now.getTime() - new Date(db.startedAt || now).getTime() > 3600_000) throw new Error('The export took over an hour and was abandoned.')
    return 'waiting'
  }
  const token = await accessToken(deps, state)
  const dump = await deps.fetch(String(result.signed_url))
  if (!dump.ok || !dump.body) throw new Error(`Could not read the export (${dump.status}).`)
  const stamp = now.toISOString().slice(0, 16).replace('T', ' ').replace(':', '')
  const meta = { name: `Ndovera database ${stamp} UTC.sql`, parents: [state.connection!.databaseFolderId], description: 'Ndovera D1 database export (SQL). Restore with: wrangler d1 execute <database> --remote --file=<this file>' }
  let length = Number(dump.headers.get('Content-Length') || 0)
  let body: ReadableStream | ArrayBuffer = dump.body
  if (!length) { body = await dump.arrayBuffer(); length = body.byteLength }
  const file = await uploadStreamed(deps, token, meta, body, length, 'application/sql')
  db.status = 'idle'
  db.bookmark = ''
  db.lastDay = day
  db.last = { at: now.toISOString(), name: file.name, size: file.size, fileId: file.id, link: file.link }
  db.lastError = ''
  await pruneDatabaseCopies(deps, token, state.connection!.databaseFolderId).catch(() => 0)
  return 'saved'
}

/** The files step: copy R2 objects uploaded since the last pass, a few at a time. */
async function filesStep(deps: BackupDeps, state: BackupState, now: Date) {
  if (!deps.bucket || !filesDue(state, now)) return { copied: 0 }
  const files = (state.files = state.files || {})
  const { day } = lagosParts(now)
  if (files.status !== 'running') {
    files.status = 'running'
    files.manual = Boolean(state.requested?.files)
    files.cursor = ''
    files.pos = 0
    files.passStartedAt = now.toISOString()
    files.copiedThisPass = 0
    files.bytesThisPass = 0
    files.failedThisPass = 0
    if (state.requested) state.requested.files = false
  }
  const clock = deps.clock || Date.now
  const startedAt = clock()
  const since = files.since ? new Date(files.since).getTime() : 0
  const token = await accessToken(deps, state)
  let copied = 0
  for (let pages = 0; pages < LIST_PAGES_PER_RUN; pages += 1) {
    const page = await deps.bucket.list({ limit: 100, ...(files.cursor ? { cursor: files.cursor } : {}) })
    let index = Number(files.pos || 0)
    for (; index < page.objects.length; index += 1) {
      if (copied >= FILES_PER_RUN || clock() - startedAt > RUN_WALL_MS) break
      const item = page.objects[index]
      if (since && new Date(item.uploaded).getTime() <= since) continue
      const object = await deps.bucket.get(item.key)
      copied += 1
      if (!object) continue
      const mime = object.httpMetadata?.contentType || 'application/octet-stream'
      const meta = { name: item.key, parents: [state.connection!.filesFolderId], description: `R2 ${item.key}` }
      try {
        if (object.size <= ONE_REQUEST_MAX) await uploadInOne(deps, token, meta, await object.arrayBuffer(), mime)
        else await uploadStreamed(deps, token, meta, object.body, object.size, mime)
        files.copiedThisPass = Number(files.copiedThisPass || 0) + 1
        files.totalCopied = Number(files.totalCopied || 0) + 1
        files.bytesThisPass = Number(files.bytesThisPass || 0) + Number(object.size || 0)
      } catch (error) {
        // The connection itself failing stops the run; one file Drive refuses is noted and skipped.
        if (error instanceof DriveError && (error.status === 401 || error.status === 403)) { files.pos = index; throw error }
        files.failedThisPass = Number(files.failedThisPass || 0) + 1
        files.lastError = `${item.key}: ${(error as Error)?.message || 'not copied'}`
        files.lastErrorAt = now.toISOString()
      }
    }
    if (index < page.objects.length) { files.pos = index; return { copied } }
    if (page.truncated && (page as any).cursor) {
      files.cursor = (page as any).cursor
      files.pos = 0
      continue
    }
    // The whole bucket has been looked at: the next pass copies only what arrives after this one began.
    files.status = 'idle'
    files.manual = false
    files.cursor = ''
    files.pos = 0
    files.since = files.passStartedAt
    files.lastPassDay = day
    files.lastPassAt = now.toISOString()
    return { copied, finished: true }
  }
  return { copied }
}

/**
 * One backup run (the BACKUP_CRON schedule). Reads one settings row; when there is nothing to
 * do, that is all it does. The state is saved once at the end.
 */
export async function runBackupTick(deps: BackupDeps) {
  const now = deps.now || new Date()
  const state = await deps.load()
  if (!state?.connection) return { skipped: 'not connected' }
  const db = databaseDue(state, now) || state.database?.status === 'exporting'
  const files = filesDue(state, now)
  if (!db && !files) return { skipped: 'nothing due' }
  const result: Record<string, unknown> = {}
  if (db) {
    try {
      result.database = await databaseStep(deps, state, now)
    } catch (error) {
      const database = (state.database = state.database || {})
      database.status = 'idle'
      database.bookmark = ''
      database.lastError = (error as Error)?.message || 'The database backup failed.'
      database.lastErrorAt = now.toISOString()
      result.database = 'failed'
    }
  }
  // While the export runs, the database answers nothing else: the files wait for the next run.
  if (files && state.database?.status !== 'exporting') {
    try {
      result.files = await filesStep(deps, state, now)
    } catch (error) {
      const list = (state.files = state.files || {})
      list.lastError = (error as Error)?.message || 'Copying files failed.'
      list.lastErrorAt = now.toISOString()
      result.files = 'failed'
    }
  }
  await deps.save(state)
  return result
}

/** What Ami's Backups page shows (never the tokens). */
export function publicBackupStatus(state: BackupState | null, config: BackupConfig) {
  const s = state || {}
  return {
    googleReady: Boolean(config.clientId && config.clientSecret),
    exportReady: Boolean(config.cfToken && config.accountId && config.databaseId),
    redirectUri: config.redirectUri,
    connected: Boolean(s.connection?.refreshToken),
    email: s.connection?.email || '',
    connectedAt: s.connection?.connectedAt || '',
    requested: { database: Boolean(s.requested?.database), files: Boolean(s.requested?.files), at: s.requested?.at || '' },
    database: {
      status: s.database?.status || 'idle',
      startedAt: s.database?.startedAt || '',
      last: s.database?.last || null,
      lastError: s.database?.lastError || '',
      lastErrorAt: s.database?.lastErrorAt || '',
    },
    files: {
      status: s.files?.status || 'idle',
      passStartedAt: s.files?.passStartedAt || '',
      lastPassAt: s.files?.lastPassAt || '',
      copiedThisPass: Number(s.files?.copiedThisPass || 0),
      bytesThisPass: Number(s.files?.bytesThisPass || 0),
      failedThisPass: Number(s.files?.failedThisPass || 0),
      totalCopied: Number(s.files?.totalCopied || 0),
      lastError: s.files?.lastError || '',
      lastErrorAt: s.files?.lastErrorAt || '',
    },
    keep: KEEP_DATABASE_COPIES,
  }
}
