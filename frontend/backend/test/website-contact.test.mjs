import test from 'node:test'
import assert from 'node:assert/strict'
import { D1Shim, createLegacySchema } from './d1-shim.mjs'

// A school website shows the school's contact details even before the school fills in its
// Contact section: the saved address and the public contact email and phone. The owner's own
// sign-in email and phone stay private.

test('a school website shows its saved address, contact email and phone, never the owner sign-in details', async () => {
  const worker = (await import(`./build/worker.mjs?contact=${Math.random()}`)).default
  const db = new D1Shim()
  createLegacySchema(db)
  db.db.exec(`CREATE TABLE IF NOT EXISTS tenants (id TEXT PRIMARY KEY, requested_subdomain TEXT, website_domain TEXT, school_name TEXT, owner_email TEXT, owner_phone TEXT, status TEXT, metadata TEXT, country TEXT, state TEXT, local_government_area TEXT, city TEXT, address_line TEXT)`)
  db.db.prepare(`INSERT INTO tenants (id, requested_subdomain, school_name, owner_email, owner_phone, status, metadata, country, state, city, address_line) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`)
    .run('school-c', 'cotters', 'Cotters Academy', 'owner.private@mail.ng', '08000000001', JSON.stringify({ contactEmail: 'office@cotters.ng', contactPhone: '+234 703 111 8489' }), 'Nigeria', 'Federal Capital Territory', 'Abuja 900110', 'Wumba')
  db.db.prepare(`INSERT INTO tenants (id, requested_subdomain, school_name, owner_email, owner_phone, status, metadata) VALUES ('school-d', 'quiet', 'Quiet School', 'quiet.owner@mail.ng', '08000000002', 'active', '{}')`).run()
  const page = async (sub, path) => {
    const response = await worker.fetch(new Request(`https://${sub}.ndovera.com${path}`, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/130' } }), { APP_DB: db, JWT_SECRET: 'x' }, { waitUntil() {}, passThroughOnException() {} })
    return { status: response.status, html: await response.text() }
  }
  for (const path of ['/contact', '/', '/about']) {
    const { status, html } = await page('cotters', path)
    assert.equal(status, 200, path)
    assert.match(html, /Wumba, Abuja 900110, Federal Capital Territory, Nigeria/, path)
    assert.match(html, /office@cotters\.ng/, path)
    assert.match(html, /\+234 703 111 8489/, path)
    assert.doesNotMatch(html, /owner\.private@mail\.ng|08000000001/, path)
  }
  const quiet = await page('quiet', '/contact')
  assert.equal(quiet.status, 200)
  assert.doesNotMatch(quiet.html, /quiet\.owner@mail\.ng|08000000002/)
})
