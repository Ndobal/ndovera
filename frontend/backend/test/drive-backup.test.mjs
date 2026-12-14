import test from 'node:test'
import assert from 'node:assert/strict'
import { databaseDue, filesDue, lagosParts, publicBackupStatus, runBackupTick, KEEP_DATABASE_COPIES } from './build/driveBackup.mjs'

const config = { clientId: 'cid', clientSecret: 'secret', cfToken: 'cf', accountId: 'acc', databaseId: 'db1', redirectUri: 'https://ndovera.com/api/ami/backups/callback' }
const connection = { refreshToken: 'refresh', email: 'ami@example.com', connectedAt: '2026-12-01T00:00:00Z', rootId: 'root', databaseFolderId: 'dbf', filesFolderId: 'ff' }
// 04:30 Lagos = 03:30 UTC.
const at = (utc) => new Date(`2026-12-14T${utc}:00Z`)

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

/** A fake Google + Cloudflare: records every call; the export finishes on the second poll. */
function fakeServices({ existingCopies = 0 } = {}) {
  const calls = []
  const uploads = []
  const deleted = []
  let polls = 0
  const fetch = async (input, init = {}) => {
    const url = String(input)
    calls.push({ url, method: init.method || 'GET' })
    if (url.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'access', expires_in: 3600 })
    if (url.includes('/d1/database/db1/export')) {
      const body = JSON.parse(init.body)
      if (!body.current_bookmark) return json({ success: true, result: { at_bookmark: 'bm1', status: 'active' } })
      polls += 1
      return json({ success: true, result: polls < 2 ? { status: 'active' } : { status: 'complete', signed_url: 'https://export.example/dump.sql', filename: 'dump.sql' } })
    }
    if (url === 'https://export.example/dump.sql') return new Response('CREATE TABLE t(x);', { status: 200, headers: { 'Content-Length': '18' } })
    if (url.includes('uploadType=resumable')) return new Response('', { status: 200, headers: { Location: 'https://upload.example/session' } })
    if (url === 'https://upload.example/session') { uploads.push({ kind: 'streamed', size: Number(init.headers['Content-Length']) }); return json({ id: `f${uploads.length}`, name: 'Ndovera database.sql', size: '18', webViewLink: 'https://drive/x' }) }
    if (url.includes('uploadType=multipart')) { const text = await new Response(init.body).text(); uploads.push({ kind: 'one', name: JSON.parse(text.split('\r\n\r\n')[1].split('\r\n')[0]).name }); return json({ id: `f${uploads.length}` }) }
    if (url.includes('/drive/v3/files?q=')) return json({ files: Array.from({ length: KEEP_DATABASE_COPIES + existingCopies }, (_, i) => ({ id: `copy${i}`, name: `copy ${i}` })) })
    if (init.method === 'DELETE') { deleted.push(url.split('/files/')[1]); return new Response(null, { status: 204 }) }
    throw new Error(`unexpected ${url}`)
  }
  return { fetch, calls, uploads, deleted }
}

function fakeBucket(objects) {
  return {
    async list({ cursor = '', limit = 100 } = {}) {
      const start = Number(cursor || 0)
      const page = objects.slice(start, start + limit)
      const next = start + page.length
      return { objects: page.map(o => ({ key: o.key, uploaded: new Date(o.uploaded), size: o.size || 10 })), truncated: next < objects.length, cursor: String(next) }
    },
    async get(key) {
      const o = objects.find(item => item.key === key)
      return o ? { size: o.size || 10, httpMetadata: { contentType: 'image/png' }, arrayBuffer: async () => new ArrayBuffer(o.size || 10), body: new Response('x').body } : null
    },
  }
}

function harness(state, options = {}) {
  const services = fakeServices(options)
  let saved = structuredClone(state)
  const deps = { fetch: services.fetch, load: async () => structuredClone(saved), save: async next => { saved = structuredClone(next) }, bucket: options.bucket || null, config, clock: () => 0 }
  return { services, deps, saved: () => saved }
}

test('Lagos time: the date and minute of the day (UTC+1)', () => {
  assert.deepEqual(lagosParts(new Date('2026-12-14T23:30:00Z')), { day: '2026-12-15', minutes: 30 })
})

test('the database is due once a day from 04:30 Lagos, or at once when Ami presses Back up now', () => {
  const state = { connection, database: {} }
  assert.equal(databaseDue(state, at('03:00')), false)
  assert.equal(databaseDue(state, at('03:30')), true)
  assert.equal(databaseDue({ ...state, database: { lastDay: '2026-12-14' } }, at('04:00')), false)
  assert.equal(databaseDue({ ...state, database: { triesDay: '2026-12-14', tries: 3 } }, at('04:00')), false)
  assert.equal(databaseDue({ ...state, requested: { database: true } }, at('12:00')), true)
  assert.equal(databaseDue({ database: {} }, at('03:30')), false)
})

test('a run with nothing due reads the state and stops: no Google or Cloudflare calls', async () => {
  const { services, deps } = harness({ connection, database: { lastDay: '2026-12-14' }, files: { lastPassDay: '2026-12-14' } })
  const result = await runBackupTick({ ...deps, now: at('12:00') })
  assert.equal(result.skipped, 'nothing due')
  assert.equal(services.calls.length, 0)
})

test('the nightly database copy: export started, polled, streamed into Drive, then only the newest 8 kept', async () => {
  const { services, deps, saved } = harness({ connection, database: {}, files: { lastPassDay: '2026-12-14' } }, { existingCopies: 2 })
  assert.equal((await runBackupTick({ ...deps, now: at('03:31') })).database, 'started')
  assert.equal(saved().database.status, 'exporting')
  assert.equal((await runBackupTick({ ...deps, now: at('03:33') })).database, 'waiting')
  assert.equal((await runBackupTick({ ...deps, now: at('03:35') })).database, 'saved')
  const db = saved().database
  assert.equal(db.status, 'idle')
  assert.equal(db.lastDay, '2026-12-14')
  assert.equal(db.last.size, 18)
  assert.deepEqual(services.uploads, [{ kind: 'streamed', size: 18 }])
  assert.deepEqual(services.deleted, ['copy8', 'copy9'])
  // Done for the day.
  assert.equal((await runBackupTick({ ...deps, now: at('04:00') })).skipped, 'nothing due')
})

test('a failed export is noted for Ami and tried again, at most three times a night', async () => {
  const { deps, saved } = harness({ connection, database: {}, files: { lastPassDay: '2026-12-14' } })
  deps.fetch = async () => json({ success: false, errors: [{ message: 'token lacks D1 Edit' }] }, 403)
  for (const time of ['03:31', '03:33', '03:35', '03:37']) await runBackupTick({ ...deps, now: at(time) })
  assert.equal(saved().database.tries, 3)
  assert.match(saved().database.lastError, /D1 Edit/)
})

test('files: the first pass copies every file, the next only files uploaded since the last pass began', async () => {
  const objects = Array.from({ length: 25 }, (_, i) => ({ key: `logos/school${i}.png`, uploaded: '2026-12-10T00:00:00Z' }))
  const bucket = fakeBucket(objects)
  // 00:10 Lagos: the files window, database not due yet.
  const { services, deps, saved } = harness({ connection, database: { lastDay: '2026-12-15' } }, { bucket })
  const night = new Date('2026-12-14T23:10:00Z')
  await runBackupTick({ ...deps, now: night })
  assert.equal(saved().files.status, 'running')
  assert.equal(services.uploads.length, 18)
  await runBackupTick({ ...deps, now: new Date('2026-12-14T23:12:00Z') })
  assert.equal(services.uploads.length, 25)
  assert.equal(saved().files.status, 'idle')
  assert.equal(saved().files.since, night.toISOString())
  assert.equal(services.uploads[0].name, 'logos/school0.png')
  // The next night: one new file only.
  objects.push({ key: 'photos/new.png', uploaded: '2026-12-15T10:00:00Z' })
  await runBackupTick({ ...deps, now: new Date('2026-12-15T23:10:00Z') })
  assert.equal(services.uploads.length, 26)
  assert.equal(services.uploads[25].name, 'photos/new.png')
  assert.equal(saved().files.totalCopied, 26)
})

test("Ami's page never sees the Google tokens", () => {
  const status = publicBackupStatus({ connection, access: { token: 'secret-access', expiresAt: 1 } }, config)
  assert.equal(status.connected, true)
  assert.equal(status.email, 'ami@example.com')
  assert.doesNotMatch(JSON.stringify(status), /refresh|secret-access/)
})
