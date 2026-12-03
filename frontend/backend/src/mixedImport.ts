// Mixed question documents: one file holding several subjects (and often several classes).
//
// Ami uploads it once; Ndovera files each question under its own subject.
//
//   1. Headings, read by plain code (no AI): a short line such as "SS 2 BIOLOGY",
//      "Subject: Mathematics" or "C.R.S — JSS 1" starts that subject (and class) for
//      the questions under it, until the next heading. The subject and class carry over
//      from one piece of the document to the next.
//   2. Questions under no subject heading are sorted by Ndovera AI (the small model),
//      25 at a time, choosing only from subjects Ndovera already knows. A question it
//      cannot place is counted as "unsorted" and left out, never guessed into a subject.
//   3. Afterwards the nightly subject check looks at every question again, as it does for
//      all questions, and moves or holds any that are filed wrongly.
//
// Cost: headings cost no AI. Unheaded questions cost one small-model call per 25
// (about 2,500 tokens in, 400 out: roughly 25 neurons, about 1 neuron a question).

import { levelOf, subjectKeyOf, BUILT_IN_SUBJECT_KEYS } from './levels'
import type { Level } from './levels'
import type { AiRunner } from './subjectCheck'

/** Subjects Ndovera knows: canonical key → the phrases that name it ("christian religious studies", "crs"). */
export type KnownSubjects = Record<string, string[]>
/** Where the reader is in the document: the subject and class of the last heading. */
export type Carry = { subjectKey?: string, rank?: number | null }
export type Segment = { subjectKey: string, rank: number | null, text: string }

export const SORT_BATCH = 25

// Words a heading carries besides the subject and class ("FIRST TERM EXAMINATION 2025/2026").
const NOISE = new Set(['subject', 'subjects', 'class', 'term', 'first', 'second', 'third', '1st', '2nd', '3rd', 'examination', 'examinations', 'exam', 'exams',
  'test', 'tests', 'question', 'questions', 'objective', 'objectives', 'theory', 'paper', 'practice', 'past', 'revision', 'quiz', 'for', 'and', 'the', 'of', 'in',
  'ca', 'continuous', 'assessment', 'mid', 'midterm', 'end', 'year', 'session', 'section', 'part', 'mock', 'promotion', 'promotional', 'common', 'entrance',
  'waec', 'neco', 'bece', 'jamb', 'utme', 'ssce', 'wassce', 'junior', 'senior', 'secondary', 'school', 'primary', 'nursery', 'basic', 'jss', 'sss', 'ss', 'js',
  'pry', 'pri', 'grade', 'time', 'hour', 'hours', 'hr', 'hrs', 'mins', 'minutes', 'instruction', 'instructions', 'answer', 'all', 'name'])

const SPECIAL_NAMES: Record<string, string> = {
  crs: 'Christian Religious Studies', irs: 'Islamic Religious Studies', phe: 'Physical and Health Education', english: 'English Language',
  literature: 'Literature in English', 'computer-studies': 'Computer Studies',
}

/** The name a subject key is shown under. */
export function subjectNameOf(key: string) {
  return SPECIAL_NAMES[key] || key.split('-').map(word => (word.length <= 3 && word !== 'and' ? word : word[0].toUpperCase() + word.slice(1))).join(' ').replace(/\bAnd\b/g, 'and')
}

const words = (text: string) => String(text || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Ndovera's known subjects, from raw keys or names (bank counts, the curriculum library,
 * the built-in list), each under its one key. `canonicalOf` joins aliases ("maths" → "mathematics").
 */
export function buildKnownSubjects(raw: string[], canonicalOf: (key: string) => string = key => key): KnownSubjects {
  const known: KnownSubjects = {}
  for (const item of [...raw, ...BUILT_IN_SUBJECT_KEYS]) {
    const name = words(String(item || '').replace(/-/g, ' '))
    if (!name || name.length < 2) continue
    const key = canonicalOf(subjectKeyOf(name))
    if (!key || key === '-') continue
    const phrases = known[key] || (known[key] = [])
    for (const phrase of [name, words(key.replace(/-/g, ' ')), words(subjectNameOf(key))]) if (phrase && !phrases.includes(phrase)) phrases.push(phrase)
  }
  return known
}

const QUESTION_START = /^\s*(?:Q(?:uestion)?\.?\s*)?\d{1,3}\s*[.):]/i
// "C. Newton" is an option; "C.R.S" is a subject.
const OPTION_START = /^\s*\(?[A-Ea-e]\s*[.)](?![A-Za-z]\.)/

/**
 * A heading line → the subject and/or class it names, or null when it is not a heading.
 * Plain code only. A line is a heading when it is short, is not a question or an option,
 * and is (almost) nothing but a subject name and/or a class with exam words around it.
 */
export function headingOf(line: string, known: KnownSubjects): { subjectKey?: string, level?: Level | null } | null {
  const raw = String(line || '').replace(/^[#>*\s_|-]+|[*_|\s:]+$/g, '').trim()
  if (raw.length < 2 || raw.length > 90) return null
  if (QUESTION_START.test(raw) || OPTION_START.test(raw) || /\?\s*$/.test(raw)) return null
  const text = words(raw)
  if (!text) return null
  const level = levelOf(text)
  // The subject: the longest known phrase found whole in the line.
  let subjectKey = ''
  let matched = ''
  for (const [key, phrases] of Object.entries(known)) {
    for (const phrase of phrases) {
      if (phrase.length <= matched.length) continue
      // Very short names ("crs", "phe") must stand alone as words; everything else as a whole phrase.
      if (` ${text} `.includes(` ${phrase} `)) { subjectKey = key; matched = phrase }
    }
  }
  // "C.R.S", "Maths", "Agric": the line itself (minus exam words) may be a subject's other spelling.
  let rest = text.split(' ').filter(word => !NOISE.has(word) && !/^\d+$/.test(word) && !/^(i{1,3}|iv|vi?)$/.test(word))
  if (!subjectKey && rest.length && rest.length <= 4) {
    const key = subjectKeyOf(rest.join(' '))
    if (known[key]) { subjectKey = key; matched = rest.join(' ') }
    else {
      const initials = subjectKeyOf(raw.replace(/[^A-Za-z]/g, '').length <= 4 ? raw.replace(/[^A-Za-z]/g, '') : '')
      if (initials && known[initials]) { subjectKey = initials; matched = rest.join(' ') }
    }
  }
  if (subjectKey) {
    const used = new Set(matched.split(' '))
    rest = rest.filter(word => !used.has(word))
  }
  // Anything else on the line must be little: "BIOLOGY" is a heading, a sentence about biology is not.
  if (!subjectKey && !level) return null
  if (rest.length > (subjectKey ? 2 : 1)) return null
  // A sentence ("Biology is the study of life.") is not a heading.
  if (/[.;]\s*$/.test(raw) && text.split(' ').length > 3) return null
  if (/\b(is|are|was|were|has|have|which|what|how|why|who)\b/.test(text)) return null
  return { ...(subjectKey ? { subjectKey } : {}), ...(level ? { level } : {}) }
}

/** Cut a piece of the document at its headings; each part keeps the subject and class it falls under. */
export function splitBySubject(text: string, carry: Carry, known: KnownSubjects): { segments: Segment[], carry: Carry } {
  const segments: Segment[] = []
  let subjectKey = carry.subjectKey || ''
  let rank: number | null = carry.rank ?? null
  let lines: string[] = []
  const flush = () => {
    const body = lines.join('\n').trim()
    if (body) segments.push({ subjectKey, rank, text: body })
    lines = []
  }
  for (const line of String(text || '').split('\n')) {
    const heading = headingOf(line, known)
    if (heading && ((heading.subjectKey && heading.subjectKey !== subjectKey) || (heading.level && heading.level.rank !== rank))) {
      flush()
      // A new subject heading with no class keeps the class already in force; a class heading keeps the subject.
      if (heading.subjectKey) subjectKey = heading.subjectKey
      if (heading.level) rank = heading.level.rank
      continue
    }
    lines.push(line)
  }
  flush()
  return { segments, carry: { subjectKey, rank } }
}

const SORT_SYSTEM = [
  'You sort Nigerian school practice questions into their school subject.',
  'For each numbered question give the key of its subject, chosen ONLY from the list of subject keys given.',
  'If no key in the list fits, or you cannot tell, give "none". Never invent a key.',
  'Reply with JSON only: an array of {"n": <question number>, "subject": "<key>"|"none"}.',
].join('\n')

/** Parse the model's reply into question number → subject key, keeping only known keys. */
export function parseSortReply(reply: string, count: number, known: KnownSubjects) {
  const text = String(reply || '').replace(/```(?:json)?/g, '')
  let list: any[] = []
  try { list = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)) } catch { list = [] }
  const out = new Map<number, string>()
  for (const item of Array.isArray(list) ? list : []) {
    const n = Number(item?.n)
    const key = String(item?.subject || '').trim().toLowerCase()
    if (Number.isInteger(n) && n >= 1 && n <= count && known[key]) out.set(n, key)
  }
  return out
}

/**
 * Sort questions with no subject heading. Returns each question's subject key ('' when
 * unsorted). One small-model call per SORT_BATCH questions; a failed call throws, so the
 * document step is retried later rather than dropping the questions.
 */
export async function sortQuestionsBySubject(runAi: AiRunner, prompts: string[], known: KnownSubjects, section = '') {
  const keys = Object.keys(known).sort()
  const result: string[] = []
  for (let start = 0; start < prompts.length; start += SORT_BATCH) {
    const batch = prompts.slice(start, start + SORT_BATCH)
    const items = batch.map((prompt, index) => `${index + 1}. ${String(prompt).replace(/\s+/g, ' ').slice(0, 400)}`).join('\n')
    const reply = await runAi([
      { role: 'system', content: SORT_SYSTEM },
      { role: 'user', content: `Subject keys: ${JSON.stringify(keys)}${section ? `\nSchool section: ${section}` : ''}\n\nQuestions:\n${items}` },
    ], { maxTokens: 40 + 16 * batch.length, temperature: 0 })
    const sorted = parseSortReply(reply, batch.length, known)
    batch.forEach((_, index) => result.push(sorted.get(index + 1) || ''))
  }
  return result
}
