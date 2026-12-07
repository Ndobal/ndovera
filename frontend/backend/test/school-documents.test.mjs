// Official documents (roadmap 24): the Owner / Head of School / ICT issue them with a random code;
// anyone checks the code online and sees only what proves it genuine; revoking and reissuing show
// on the check; holders and their parents see their own documents, nobody else's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'documents-test-secret'
let generation = 0
const PEOPLE = {
  owner: ['o-1', 'owner@a.test', 'owner', 'school-a', 'Mrs Owner'],
  head: ['h-1', 'head@a.test', 'hos', 'school-a', 'Dr Head'],
  teacher: ['t-1', 'teacher@a.test', 'teacher', 'school-a', 'Mr Teacher'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  otherParent: ['p-2', 'dad@a.test', 'parent', 'school-a', 'Mr Ade'],
  ada: ['s-ada', 'ada@a.test', 'student', 'school-a', 'Ada Obi'],
  bola: ['s-bola', 'bola@a.test', 'student', 'school-a', 'Bola Ade'],
  outsider: ['o-2', 'owner@b.test', 'owner', 'school-b', 'Other Owner'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?documents=${generation++}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, school_name TEXT); INSERT INTO tenants VALUES ('school-a', 'Greenfield School'), ('school-b', 'Other School');
    CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'p-1', 's-ada', 'school-a', 'x'), ('l2', 'p-2', 's-bola', 'school-a', 'x');`)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active', ...(role === 'student' ? { classId: 'c3', className: 'JSS 3' } : {}) })).run()
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const fetchRaw = (path, init = {}) => worker.fetch(new Request(`https://ndovera.com${path}`, init), env, { waitUntil() {}, passThroughOnException() {} })
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await fetchRaw(path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call, fetchRaw }
}

test('issue a leaving certificate: anyone can check its code and sees only what proves it genuine', async () => {
  const { call, fetchRaw, db } = await setup()
  assert.equal((await call('teacher', 'POST', '/api/documents', { kind: 'leaving', holderType: 'student', holderId: 's-ada', summary: 'x' })).status, 403, 'teachers do not issue')
  assert.equal((await call('owner', 'POST', '/api/documents', { kind: 'leaving', holderType: 'student', holderId: 'p-1', summary: 'x' })).status, 400, 'a parent is not a student')
  assert.equal((await call('outsider', 'POST', '/api/documents', { kind: 'leaving', holderType: 'student', holderId: 's-ada', summary: 'x' })).status, 404, 'another school\'s student')

  const issued = await call('head', 'POST', '/api/documents', {
    kind: 'leaving', holderType: 'student', holderId: 's-ada', issuedOn: '2026-12-07',
    summary: 'Completed JSS 3 in the 2025/2026 session.', body: 'This is to certify that Ada Obi attended Greenfield School from 2023 to 2026. Conduct: excellent. Private remarks.',
  })
  assert.equal(issued.status, 200, JSON.stringify(issued.body))
  const doc = issued.body.document
  assert.match(doc.code, /^NDV-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{2}$/)
  assert.equal(doc.holderName, 'Ada Obi')
  assert.equal(doc.holderClass, 'JSS 3')
  assert.ok(doc.link.endsWith(`/api/public/verify/${doc.code}`))

  // The public check, typed loosely (lower case, no dashes): no sign-in needed.
  const page = await fetchRaw(`/api/public/verify/${doc.code.toLowerCase().replace(/-/g, '')}`)
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /Genuine document/)
  assert.match(html, /Greenfield School/)
  assert.match(html, /School leaving certificate/)
  assert.match(html, /Ada Obi/)
  assert.match(html, /Completed JSS 3/)
  assert.doesNotMatch(html, /Private remarks/, 'the document\'s wording stays private')
  assert.doesNotMatch(html, /JSS 3<\/td>/)
  const json = await (await fetchRaw(`/api/public/verify/${doc.code}?format=json`)).json()
  assert.equal(json.status, 'valid')
  assert.equal(json.body, undefined)
  assert.equal(db.db.prepare('SELECT verify_count FROM school_documents WHERE id = ?').get(doc.id).verify_count, 2)

  const missing = await fetchRaw('/api/public/verify/NDV-2222-2222-22')
  assert.equal(missing.status, 404)
  assert.match(await missing.text(), /Not found/)
})

test('revoked and replaced documents say so on the check; holders and their parents see their own', async () => {
  const { call, fetchRaw } = await setup()
  const first = (await call('owner', 'POST', '/api/documents', { kind: 'transcript', holderType: 'student', holderId: 's-ada', summary: 'Transcript, JSS 1–3' })).body.document
  const second = (await call('owner', 'POST', '/api/documents', { kind: 'testimonial', holderType: 'student', holderId: 's-bola', summary: 'Testimonial' })).body.document
  const letter = (await call('owner', 'POST', '/api/documents', { kind: 'admission', holderType: 'applicant', holderName: 'Chidi Eze', summary: 'Admitted to JSS 1, 2027/2028' })).body.document
  assert.equal(letter.holderName, 'Chidi Eze')

  assert.equal((await call('owner', 'POST', `/api/documents/${second.id}/revoke`, {})).status, 400, 'a reason is required')
  assert.equal((await call('owner', 'POST', `/api/documents/${second.id}/revoke`, { reason: 'Issued in error' })).status, 200)
  const revoked = await (await fetchRaw(`/api/public/verify/${second.code}`)).text()
  assert.match(revoked, /No longer valid/)
  assert.match(revoked, /Issued in error/)

  const again = await call('owner', 'POST', `/api/documents/${first.id}/reissue`, { summary: 'Transcript, JSS 1–3 (corrected)', reason: 'Wrong grade in JSS 2' })
  assert.equal(again.status, 200, JSON.stringify(again.body))
  const replaced = await (await fetchRaw(`/api/public/verify/${first.code}`)).text()
  assert.match(replaced, /Replaced by a newer copy/)
  assert.ok(replaced.includes(again.body.document.code))
  assert.match(await (await fetchRaw(`/api/public/verify/${again.body.document.code}`)).text(), /Genuine document/)

  const ada = (await call('ada', 'GET', '/api/documents')).body
  assert.equal(ada.view, 'holder')
  assert.deepEqual(ada.documents.map(doc => doc.code).sort(), [first.code, again.body.document.code].sort())
  const mum = (await call('parent', 'GET', '/api/documents')).body
  assert.equal(mum.documents.length, 2)
  assert.equal((await call('parent', 'GET', `/api/documents/${again.body.document.id}`)).body.document.body, '')
  assert.equal((await call('otherParent', 'GET', `/api/documents/${first.id}`)).status, 404, 'another family\'s document')
  assert.equal((await call('teacher', 'GET', `/api/documents/${first.id}`)).status, 404)

  const school = (await call('head', 'GET', '/api/documents')).body
  assert.equal(school.view, 'issuer')
  assert.equal(school.documents.length, 4)
  assert.equal((await call('head', 'GET', `/api/documents?q=${encodeURIComponent(letter.code)}`)).body.documents[0].holderName, 'Chidi Eze')
  assert.equal((await call('outsider', 'GET', '/api/documents')).body.documents.length, 0)
  const found = (await call('head', 'GET', '/api/documents/people?q=ad')).body.people
  assert.deepEqual(found.map(person => person.name), ['Ada Obi', 'Bola Ade'])
})

test('every document read uses its index: the code check, the school\'s list and a holder\'s own', async () => {
  const { call, db } = await setup()
  await call('owner', 'GET', '/api/documents') // creates the tables
  const plan = sql => db.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(row => row.detail).join('\n')
  assert.match(plan(`SELECT d.*, t.school_name FROM school_documents d LEFT JOIN tenants t ON t.id = d.tenant_id WHERE d.code = 'NDV-2222-2222-22'`), /SEARCH d USING INDEX sqlite_autoindex_school_documents/)
  assert.match(plan(`SELECT * FROM school_documents WHERE tenant_id = 'a' ORDER BY created_at DESC LIMIT 100`), /idx_school_documents_tenant/)
  assert.match(plan(`SELECT * FROM school_documents INDEXED BY idx_school_documents_holder WHERE tenant_id = 'a' AND holder_id IN ('x', 'y') ORDER BY created_at DESC LIMIT 100`), /idx_school_documents_holder/)
})
