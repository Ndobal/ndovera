// Uploads the split question bundle to R2 and starts the server loading it (20 questions a minute).
//
//   node scripts/split_question_bundle.mjs        (once, after npm run bundle:questions)
//   node scripts/send_question_bundle.mjs [folder] (from frontend/backend, signed in to the Ndovera account)
//
// The Worker that has runBundleImportTick must be deployed first. Progress: Ami → GET
// /api/ami/question-bank/bundle-import, or the question_bundle_imports row in D1.

import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BUCKET = 'dovera-files'
const DATABASE = 'ndovera-db'
const partsRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../question-data/build/parts')
const folder = process.argv[2] || join(partsRoot, readdirSync(partsRoot).sort().at(-1))
const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'))
const wrangler = args => execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['wrangler', ...args], { stdio: 'inherit', shell: process.platform === 'win32' })

const parts = readdirSync(folder).filter(name => /^part-\d{4}\.json$/.test(name)).sort()
if (parts.length !== manifest.parts) throw new Error(`Expected ${manifest.parts} parts in ${folder}, found ${parts.length}.`)
for (const [index, name] of parts.entries()) {
  console.log(`Uploading ${index + 1} of ${parts.length}: ${name}`)
  wrangler(['r2', 'object', 'put', `${BUCKET}/${manifest.prefix}/${name}`, '--file', join(folder, name), '--content-type', 'application/json', '--remote'])
}
const stamp = new Date().toISOString()
const state = JSON.stringify({ prefix: manifest.prefix, total: manifest.total, cursor: 0, added: 0, refused: 0, status: 'running', startedAt: stamp, updatedAt: stamp }).replace(/'/g, "''")
wrangler(['d1', 'execute', DATABASE, '--remote', '--command',
  `CREATE TABLE IF NOT EXISTS question_bundle_imports (id TEXT PRIMARY KEY, state_json TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL); INSERT OR REPLACE INTO question_bundle_imports (id, state_json, status, updated_at) VALUES ('live', '${state}', 'running', '${stamp}')`])
console.log(`Started: ${manifest.total} questions (${manifest.classQuestions} class, ${manifest.objectives} exam objectives). The server loads 20 a minute, about ${Math.ceil(manifest.total / 20 / 60)} hours.`)
