// Hostel and boarding (roadmap 19): off until the school turns it on; a bed is never given to two
// students for overlapping dates, nor a student two beds; the roll, exeats (parents told),
// visitors and repairs; parents see their own child's boarding only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sign } from '@tsndr/cloudflare-worker-jwt'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

const SECRET = 'hostel-test-secret'
const PEOPLE = {
  owner: ['o-1', 'owner@a.test', 'owner', 'school-a', 'Mrs Owner'],
  matron: ['m-1', 'matron@a.test', 'teacher', 'school-a', 'Mrs Matron'],
  teacher: ['t-1', 'teacher@a.test', 'teacher', 'school-a', 'Mr Teacher'],
  parent: ['p-1', 'mum@a.test', 'parent', 'school-a', 'Mrs Obi'],
  otherParent: ['p-2', 'dad@a.test', 'parent', 'school-a', 'Mr Ade'],
  ada: ['s-ada', 'ada@a.test', 'student', 'school-a', 'Ada Obi'],
  bola: ['s-bola', 'bola@a.test', 'student', 'school-a', 'Bola Ade'],
}

async function setup() {
  const worker = (await import(`./build/worker.mjs?hostel=${Math.random()}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE IF NOT EXISTS parent_student_links (id TEXT PRIMARY KEY, parent_id TEXT, student_id TEXT, tenant_id TEXT, created_at TEXT);
    INSERT INTO parent_student_links VALUES ('l1', 'p-1', 's-ada', 'school-a', 'x'), ('l2', 'p-2', 's-bola', 'school-a', 'x');`)
  for (const [id, email, role, tenant, name] of Object.values(PEOPLE)) {
    await db.prepare('INSERT INTO users (id, email, name, role, tenantId, status) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, role, tenant, 'active').run()
    await db.prepare('INSERT INTO settings (studentId, payload) VALUES (?, ?)').bind(email, JSON.stringify({ name, email, role, tenantId: tenant, schoolId: tenant, status: 'active', ...(role === 'student' ? { classId: 'c1', className: 'JSS 1' } : {}) })).run()
  }
  const env = { APP_DB: db, JWT_SECRET: SECRET }
  const call = async (person, method, path, body) => {
    const [id, email, role, tenantId, name] = PEOPLE[person]
    const token = await sign({ id, email, role, roles: [role], tenantId, name, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    const response = await worker.fetch(new Request(`https://ndovera.com${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { db, call }
}
const day = offset => new Date(Date.now() + 3600_000 + offset * 86400_000).toISOString().slice(0, 10)

test('off until turned on; beds are never double-booked; roll, exeat, visits and repairs', async () => {
  const { call, db } = await setup()
  assert.equal((await call('owner', 'GET', '/api/hostel/context')).body.featureOff, 'hostel', 'a school without boarders never sees it')
  await call('owner', 'PUT', '/api/school/modules', { choices: { hostel: true } })

  assert.equal((await call('teacher', 'POST', '/api/hostel/hostels', { name: 'Queens House' })).status, 403)
  const made = await call('owner', 'POST', '/api/hostel/hostels', { name: 'Queens House', gender: 'girls', supervisorIds: ['m-1', 's-ada'], feeItem: 'Boarding fee' })
  assert.equal(made.status, 200, JSON.stringify(made.body))
  const hostel = made.body.hostels[0]
  assert.deepEqual(hostel.supervisors.map(s => s.name), ['Mrs Matron'], 'students cannot supervise')
  const withRoom = (await call('owner', 'POST', '/api/hostel/rooms', { hostelId: hostel.id, name: 'Room 1', floor: 'Ground', beds: 4 })).body.hostels[0]
  const room = withRoom.rooms[0]
  assert.equal(withRoom.beds, 4)

  // The matron (a supervisor) allocates; another teacher cannot.
  assert.equal((await call('teacher', 'POST', '/api/hostel/allocations', { roomId: room.id, bedNo: 1, studentId: 's-ada' })).status, 403)
  const first = await call('matron', 'POST', '/api/hostel/allocations', { roomId: room.id, bedNo: 1, studentId: 's-ada', boardingType: 'weekly', startDate: day(0) })
  assert.equal(first.status, 201, JSON.stringify(first.body))
  assert.equal((await call('matron', 'POST', '/api/hostel/allocations', { roomId: room.id, bedNo: 5, studentId: 's-bola' })).status, 400, 'no bed 5')
  const clash = await call('matron', 'POST', '/api/hostel/allocations', { roomId: room.id, bedNo: 1, studentId: 's-bola', startDate: day(30) })
  assert.equal(clash.status, 409, 'bed 1 is Ada’s with no end date')
  assert.match(clash.body.error, /already Ada Obi’s/)
  assert.equal((await call('matron', 'POST', '/api/hostel/allocations', { roomId: room.id, bedNo: 2, studentId: 's-ada', startDate: day(5) })).status, 409, 'Ada cannot have two beds')
  // Ada's stay ends in ten days; Bola can have bed 1 from the day after, not the same day.
  const allocationId = first.body.allocation.id
  await call('matron', 'POST', `/api/hostel/allocations/${allocationId}/end`, { endDate: day(10), reason: 'Moving to day school' })
  assert.equal((await call('matron', 'POST', '/api/hostel/allocations', { roomId: room.id, bedNo: 1, studentId: 's-bola', startDate: day(10) })).status, 409)
  assert.equal((await call('matron', 'POST', '/api/hostel/allocations', { roomId: room.id, bedNo: 1, studentId: 's-bola', startDate: day(11) })).status, 201)
  assert.equal(db.db.prepare(`SELECT COUNT(*) AS n FROM comm_inbox WHERE user_id = 'p-1'`).get().n, 1, 'Ada’s mother was told about the bed')

  // The night roll: Ada (the only boarder tonight) absent.
  const roll = (await call('matron', 'POST', '/api/hostel/roll', { hostelId: hostel.id, session: 'night', absentIds: ['s-ada', 's-bola'] })).body.roll
  assert.deepEqual([roll.present, roll.absent], [0, ['Ada Obi']], 'Bola is not boarding yet, so not on tonight’s roll')

  // Ada's mother asks for an exeat; the matron approves; out; back. Bola's father cannot ask for Ada.
  assert.equal((await call('otherParent', 'POST', '/api/hostel/exeats', { studentId: 's-ada', reason: 'Wedding', leavesOn: day(1), returnsBy: day(3) })).status, 400)
  const asked = await call('parent', 'POST', '/api/hostel/exeats', { studentId: 's-ada', reason: 'Family wedding', leavesOn: day(1), returnsBy: day(3), collectedBy: 'Mrs Obi' })
  assert.equal(asked.body.exeat.status, 'requested')
  assert.equal((await call('parent', 'POST', `/api/hostel/exeats/${asked.body.exeat.id}/approve`)).status, 403)
  for (const step of ['approve', 'out', 'back']) assert.equal((await call('matron', 'POST', `/api/hostel/exeats/${asked.body.exeat.id}/${step}`)).status, 200, step)
  assert.equal((await call('matron', 'POST', `/api/hostel/exeats/${asked.body.exeat.id}/out`)).status, 400, 'already back')
  assert.ok(db.db.prepare(`SELECT COUNT(*) AS n FROM comm_inbox WHERE user_id = 'p-1'`).get().n >= 4)

  await call('matron', 'POST', '/api/hostel/visits', { studentId: 's-ada', visitorName: 'Aunty Ngozi', relationship: 'Aunt' })
  const repairs = (await call('matron', 'POST', '/api/hostel/repairs', { hostelId: hostel.id, roomId: room.id, issue: 'Window latch broken' })).body.repairs
  assert.equal((await call('matron', 'POST', `/api/hostel/repairs/${repairs[0].id}/done`, { note: 'Fixed' })).body.repairs.length, 0)

  // Parents see only their own child; the fee list groups boarders by the hostel's fee item.
  const mine = (await call('parent', 'GET', '/api/hostel/context')).body
  assert.equal(mine.view, 'parent')
  assert.deepEqual(mine.beds.map(b => [b.studentName, b.hostelName, b.roomName, b.bedNo]), [['Ada Obi', 'Queens House', 'Room 1', 1]])
  assert.equal(mine.exeats.length, 1)
  assert.equal(mine.visits[0].visitorName, 'Aunty Ngozi')
  assert.equal((await call('otherParent', 'GET', '/api/hostel/context')).body.exeats.length, 0)
  assert.deepEqual((await call('owner', 'GET', '/api/hostel/fee-takers')).body.items, [{ item: 'Boarding fee', studentIds: ['s-ada'] }])
})
