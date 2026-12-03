// Splits question-data/build/ndovera-live-bundle.json into parts the server loads by itself.
//
//   npm run bundle:questions && node scripts/split_question_bundle.mjs
//
// Writes question-data/build/parts/<name>/part-0000.json … (100 questions each: class questions
// first, as they fill subjects that are empty, then exam objectives) and manifest.json with the
// R2 prefix and total. Upload the parts to R2 under that prefix, then start the import
// (POST /api/ami/question-bank/bundle-import { prefix, total }); the cron loads 20 a minute.
// Theory papers are not in the parts: they are drafts Ami reads, imported on Ami's Mock papers page.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PART = 100
const root = join(dirname(fileURLToPath(import.meta.url)), '../../../question-data/build')
const bundle = JSON.parse(readFileSync(join(root, 'ndovera-live-bundle.json'), 'utf8'))
const items = [...(bundle.classQuestions || []), ...(bundle.objectives || [])]
const name = `bundle-${new Date().toISOString().slice(0, 10)}-${items.length}`
const out = join(root, 'parts', name)
mkdirSync(out, { recursive: true })
for (let at = 0, part = 0; at < items.length; at += PART, part += 1) {
  writeFileSync(join(out, `part-${String(part).padStart(4, '0')}.json`), JSON.stringify(items.slice(at, at + PART)))
}
const manifest = { prefix: `question-bank/bundles/${name}`, total: items.length, parts: Math.ceil(items.length / PART), classQuestions: (bundle.classQuestions || []).length, objectives: (bundle.objectives || []).length }
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2))
console.log(JSON.stringify({ folder: out, ...manifest }, null, 2))
