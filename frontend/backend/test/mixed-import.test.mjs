import test from 'node:test'
import assert from 'node:assert/strict'
import { buildKnownSubjects, headingOf, splitBySubject, parseSortReply, sortQuestionsBySubject, subjectNameOf } from './build/mixedImport.mjs'

const known = buildKnownSubjects(['mathematics', 'biology', 'christian religious studies', 'basic science', 'agricultural science', 'further-mathematics', 'english', 'business studies', 'physics'])

test('headings name a subject and/or a class; questions, options and sentences are not headings', () => {
  assert.deepEqual(headingOf('SS 2 BIOLOGY', known), { subjectKey: 'biology', level: { rank: 11, section: 'senior', label: 'SS 2' } })
  assert.equal(headingOf('Subject: Mathematics', known).subjectKey, 'mathematics')
  assert.equal(headingOf('## FURTHER MATHEMATICS — FIRST TERM EXAMINATION 2025/2026', known).subjectKey, 'further-mathematics')
  assert.equal(headingOf('CHRISTIAN RELIGIOUS STUDIES', known).subjectKey, 'crs')
  assert.equal(headingOf('C.R.S', known).subjectKey, 'crs')
  assert.equal(headingOf('MATHS', known).subjectKey, 'mathematics')
  assert.equal(headingOf('Agric', known).subjectKey, 'agricultural-science')
  assert.equal(headingOf('JSS 3', known).level.rank, 9)
  assert.equal(headingOf('JSS 3', known).subjectKey, undefined)
  assert.equal(headingOf('Basic Science', known).subjectKey, 'basic-science')
  assert.equal(headingOf('Basic Science', known).level, undefined)
  // Not headings.
  assert.equal(headingOf('1. Biology is the study of', known), null)
  assert.equal(headingOf('A. Biology', known), null)
  assert.equal(headingOf('Which branch of biology studies cells?', known), null)
  assert.equal(headingOf('Biology is the study of living things.', known), null)
  assert.equal(headingOf('SECTION A: OBJECTIVES', known), null)
  assert.equal(headingOf('Answer all questions', known), null)
})

test('a document is cut at its headings and the subject carries into the next piece', () => {
  const text = ['SS 1 PHYSICS', '1. What is the unit of force?', 'A. Newton B. Joule', 'BIOLOGY', '1. The cell is the unit of', 'A. life B. rock'].join('\n')
  const { segments, carry } = splitBySubject(text, {}, known)
  assert.deepEqual(segments.map(segment => [segment.subjectKey, segment.rank]), [['physics', 10], ['biology', 10]])
  assert.deepEqual(carry, { subjectKey: 'biology', rank: 10 })
  // The next piece starts under Biology, SS 1, with no heading of its own.
  const next = splitBySubject('2. Which organ pumps blood?\nA. heart B. lung', carry, known)
  assert.deepEqual(next.segments.map(segment => [segment.subjectKey, segment.rank]), [['biology', 10]])
  // Questions before any heading wait for Ndovera AI.
  assert.equal(splitBySubject('1. What is 2 + 2?\nA. 3 B. 4', {}, known).segments[0].subjectKey, '')
})

test('the sorting reply keeps only known subjects; unknown or missing answers are unsorted', async () => {
  const reply = '```json\n[{"n":1,"subject":"mathematics"},{"n":2,"subject":"astrology"},{"n":3,"subject":"none"},{"n":9,"subject":"biology"}]\n```'
  const map = parseSortReply(reply, 4, known)
  assert.deepEqual([...map], [[1, 'mathematics']])
  let calls = 0
  const runAi = async (messages) => {
    calls += 1
    const lines = [...messages[1].content.matchAll(/^(\d+)\. (.*)$/gm)]
    return JSON.stringify(lines.map(([, n, prompt]) => ({ n: Number(n), subject: /cell|organ/i.test(prompt) ? 'biology' : /\d \+ \d/.test(prompt) ? 'mathematics' : 'none' })))
  }
  const prompts = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? `What is ${i} + 1?` : i % 3 === 1 ? 'Which organ pumps blood?' : 'Who won the 1990 World Cup?'))
  const keys = await sortQuestionsBySubject(runAi, prompts, known)
  assert.equal(calls, 2, 'one call per 25 questions')
  assert.equal(keys[0], 'mathematics')
  assert.equal(keys[1], 'biology')
  assert.equal(keys[2], '')
  assert.equal(subjectNameOf('crs'), 'Christian Religious Studies')
  assert.equal(subjectNameOf('basic-science'), 'Basic Science')
})

test('the subjects Ndovera knows are read from indexes once per document, never from the table rows', async () => {
  const { D1Shim } = await import('./d1-shim.mjs')
  const { readFileSync } = await import('node:fs')
  const db = new D1Shim()
  const library = readFileSync(new URL('../src/curriculumLibrary.ts', import.meta.url), 'utf8')
  db.db.exec(/`(CREATE TABLE IF NOT EXISTS curriculum_topics \([^`]+)`/.exec(library)[1])
  db.db.exec(/`(CREATE INDEX IF NOT EXISTS idx_curriculum_topics_lookup [^`]+)`/.exec(library)[1])
  const harvester = readFileSync(new URL('../src/harvester.ts', import.meta.url), 'utf8')
  const sql = /`(SELECT DISTINCT subject_key AS k FROM curriculum_topics)`/.exec(harvester)[1]
  const plan = db.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map(row => row.detail).join('\n')
  assert.match(plan, /COVERING INDEX idx_curriculum_topics_lookup/)
  // Read when a mixed document is first opened, not on every piece of it.
  const at = harvester.indexOf('const mixedSetup')
  assert.match(harvester.slice(at, at + 200), /defaults\.mixed && !defaults\.known/)
})
