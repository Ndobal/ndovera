// Search for the sidebar: finds any page the person can open — their sidebar items, each
// Settings section (Owner / Head of School), and everyday tasks by the words people use
// ("receipt", "unplaced students", "promote") — and links straight to it.

/** Words people use for each kind of page (and related words), matched against the sidebar item's name. */
const ITEM_WORDS = [
  [/fees|billing|finance|financial/i, 'fees payment pay paid record payment receipt receipts invoice debt debts debtor balance owing owe bill bills accounts school fees term fees money tuition levy discount scholarship waiver arrears outstanding bursar bursary installment instalment part payment refund collection revenue income'],
  [/practice pass/i, 'buy pass passes waec neco jamb bece common entrance subscription pay unlock subject'],
  [/people|children/i, 'students staff parents teachers pupils learners add person import upload users accounts password reset family families roles role permissions permission access assign role login sign in deactivate turn off remove past students siblings link parent guardian phone email employee employees hire workers'],
  [/result/i, 'scores report card report cards grades ca continuous assessment exam results broadsheet position terminal marks remarks comments publish approve printing pdf zip cumulative'],
  [/attendance|punctuality/i, 'register absent present late roll call clock in lateness absence times opened days present'],
  [/timetable/i, 'periods schedule lessons time table lesson times'],
  [/classroom|supervision/i, 'class stream materials notes topics live class posts announcements subjects classes homework assignments lessons'],
  [/assignment/i, 'homework classwork task tasks submit submission'],
  [/material|notes/i, 'notes materials documents handouts offline pdf files lesson notes'],
  [/^practice$|exam readiness/i, 'quiz quizzes questions waec neco jamb bece exam prep revision past questions'],
  [/club/i, 'extracurricular club clubs society press debate patron jets'],
  [/messag/i, 'chat message messages inbox conversation dm text talk contact'],
  [/payroll|payslip/i, 'salary salaries payslip pay staff wages allowance deductions tax pension bonus'],
  [/notification|communication/i, 'sms whatsapp email parent alerts reminders broadcast bulk message text parents'],
  [/submission|teacher review|compliance/i, 'lesson plan lesson plans lesson notes review approve scheme of work weekly'],
  [/admission/i, 'applicants applications enrol enroll enrolment new students intake entrance prospective'],
  [/library/i, 'books borrow lend return overdue isbn'],
  [/newsroom/i, 'news blog announcements post article'],
  [/curriculum/i, 'syllabus scheme of work topics nerdc ai lesson'],
  [/exam/i, 'exams cbt test tests paper papers questions examination mock'],
  [/ai|vera/i, 'ndovera ai assistant tutor ask chatbot help me explain'],
  [/birthday/i, 'birthday birthdays celebrate card'],
  [/calendar|school event/i, 'calendar events holiday holidays dates term dates mid term break excursion sports day'],
  [/championship|competition/i, 'competition contest championships quiz prizes'],
  [/audit/i, 'audit trail log history who did changes activity'],
  [/meeting/i, 'pta parent teacher meeting appointment book slot conference'],
  [/canteen|tuck/i, 'food snacks lunch drinks shop store sell sales allowance kitchen chef'],
  [/transport|bus/i, 'bus driver route pick up drop off van'],
  [/health/i, 'sick nurse clinic medical allergy illness injury first aid'],
  [/settings|setup/i, 'settings setup configure school profile logo branding classes subjects sessions terms promotion class levels website location'],
  [/discipline/i, 'behaviour behavior punishment detention conduct merit demerit'],
  [/store/i, 'inventory stock store items supplies requisition'],
  [/expense/i, 'spending expenses purchases costs'],
  [/reconciliation/i, 'bank reconcile match transfers statement'],
  [/report/i, 'reports report analytics statistics summary'],
  [/academic history/i, 'past results previous terms history'],
  [/live/i, 'video lesson online class zoom stream'],
  [/approval/i, 'approve pending requests sign off'],
  [/close school/i, 'shut down close school end'],
  [/letterhead/i, 'exam paper header logo print'],
  [/staff evaluation|evaluate/i, 'appraisal review performance colleague'],
  [/auras|farming/i, 'points rewards coins earn'],
  [/medal/i, 'awards medals badges'],
  [/children/i, 'my child kids son daughter ward'],
]

/** Everyday words → the words the app uses (so "salary" finds Payroll, "pupil" finds students). */
const SYNONYMS = {
  pupil: 'student', pupils: 'students', learner: 'student', learners: 'students', kid: 'child', kids: 'children', ward: 'child',
  salary: 'payroll', wages: 'payroll', pay: 'payment', bursar: 'fees', tuition: 'fees', money: 'fees', debt: 'owing', owe: 'owing',
  role: 'roles', permission: 'roles', permissions: 'roles', access: 'roles', staffs: 'staff', worker: 'staff', employee: 'staff',
  homework: 'assignments', classwork: 'assignments', marks: 'scores', grade: 'results', grades: 'results', exam: 'exams', test: 'exams',
  holiday: 'calendar', event: 'events', bus: 'transport', nurse: 'health', sick: 'health', food: 'canteen', lunch: 'canteen', snack: 'canteen',
  sms: 'notifications', whatsapp: 'notifications', text: 'messaging', chat: 'messaging', dm: 'messaging', logo: 'branding', colour: 'branding', color: 'branding',
  enrol: 'admissions', enroll: 'admissions', register: 'attendance', absent: 'attendance', late: 'attendance', book: 'library', books: 'library',
}

/** Settings sections (Owner and Head of School), each opened directly with ?tab=. */
export const SETTINGS_SECTIONS = [
  ['Profile', 'School', 'school name contact profile motto'],
  ['School Location', 'School', 'address map gps location geofence'],
  ['School Branding', 'School', 'logo colours colors brand theme'],
  ['Website', 'School', 'public site homepage website pages'],
  ['Events', 'School', 'calendar event events holiday'],
  ['Classes', 'Academic', 'add class classes arms class teacher rename delete class'],
  ['Class Levels', 'Academic', 'class level levels sections section junior senior secondary jss sss grade reception preschool early explorers primary nursery curriculum match standard'],
  ['Class Register', 'Academic', 'unplaced students without class no class assign class place students move students session register'],
  ['Subjects', 'Academic', 'add subjects subject teacher'],
  ['Sessions & Terms', 'Academic', 'academic session sessions term terms open term new session calendar'],
  ['Promotion', 'Academic', 'promote promotion students next class graduate repeat'],
  ['Promotion Flow', 'Academic', 'promotion map progression flow'],
  ['Attendance Management', 'Staff', 'staff attendance clock in qr policy late'],
]

const tokens = text => String(text || '').toLowerCase().split(/[^a-z0-9&]+/).filter(Boolean)

/** A rough stem, so "payments", "paying" and "paid" meet "pay". */
const stem = word => word.replace(/(ings?|ed|es|s)$/, '') || word

/** How many single-letter changes turn a into b (stops early past `max`). */
function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    let best = i
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, current[j])
    }
    if (best > max) return max + 1
    previous = current
  }
  return previous[b.length]
}

/** How well one typed word fits one word of an entry: 3 exact/start, 2 stem or inside, 1 near-typo, 0 not at all. */
function fit(typed, candidate) {
  if (candidate.startsWith(typed)) return 3
  if (typed.length >= 3 && (candidate.includes(typed) || stem(candidate) === stem(typed))) return 2
  if (typed.length >= 4 && candidate.length >= 4 && editDistance(typed, candidate, typed.length >= 7 ? 2 : 1) <= (typed.length >= 7 ? 2 : 1)) return 1
  return 0
}

const bestFit = (typed, words) => words.reduce((best, word) => Math.max(best, fit(typed, word)), 0)

export function buildSearchIndex(roleKey, items = [], helpArticles = []) {
  const entries = items
    .filter(item => item?.path && item.path !== '#submit-work')
    .map(item => ({
      name: item.name, path: item.path, section: 'Menu',
      words: `${item.name} ${ITEM_WORDS.filter(([pattern]) => pattern.test(item.name)).map(([, words]) => words).join(' ')}`,
    }))
  const settings = items.find(item => /\/settings$/.test(String(item.path || '')))
  if (settings && ['owner', 'hos'].includes(roleKey)) {
    for (const [name, group, words] of SETTINGS_SECTIONS) {
      entries.push({ name: `Settings › ${name}`, path: `${settings.path}?tab=${encodeURIComponent(name)}`, section: `Settings · ${group}`, words: `${name} settings ${words}` })
    }
  }
  // How-to guides for this role: "how do I record a payment" finds the guide.
  if (roleKey) {
    for (const article of helpArticles.filter(item => (item.roles || []).includes(roleKey))) {
      entries.push({ name: `How to: ${article.title}`, path: `/roles/${roleKey}/help?article=${encodeURIComponent(article.id)}`, section: `Help · ${article.category}`, words: `${article.title} ${article.category} ${article.keywords || ''} help how guide`, help: true })
    }
  }
  return entries
}

const FILLER = new Set(['how', 'do', 'i', 'to', 'the', 'a', 'an', 'my', 'of', 'for', 'in', 'on', 'where', 'is', 'can', 'what', 'and', 'with', 'see', 'find', 'open', 'page', 'want', 'go'])

/**
 * Entries that fit what was typed. Each typed word (and its everyday synonym) is matched to
 * an entry's words by start, stem, inside a word, or a small typo; most words must fit. Names
 * that match rank above keyword-only matches; menu pages above settings, then help guides.
 */
export function searchIndex(index, query, limit = 12) {
  const typed = tokens(query)
  const wanted = typed.filter(word => !FILLER.has(word))
  const words = wanted.length ? wanted : typed
  if (!words.length) return []
  const needed = words.length <= 2 ? words.length : Math.ceil(words.length * 0.6)
  const scored = []
  for (const entry of index) {
    const nameWords = tokens(entry.name)
    const allWords = tokens(entry.words)
    let score = 0
    let matched = 0
    for (const word of words) {
      const alternatives = [word, ...(SYNONYMS[word] ? [SYNONYMS[word]] : [])]
      const inName = Math.max(...alternatives.map(option => bestFit(option, nameWords)))
      const inWords = inName ? 0 : Math.max(...alternatives.map(option => bestFit(option, allWords)))
      if (inName) { score += 2 + inName; matched += 1 } else if (inWords) { score += inWords; matched += 1 }
    }
    // Pages first, then Settings sections, then how-to guides for the same words.
    if (matched >= needed) scored.push({ entry, score: entry.help ? score * 0.7 : score + (entry.section === 'Menu' ? 1 : 0.5) })
  }
  return scored.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name)).slice(0, limit).map(item => item.entry)
}
