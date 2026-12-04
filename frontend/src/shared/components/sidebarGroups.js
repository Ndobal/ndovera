// The sidebar in groups of like things, so a long menu reads as a few headings that open on a
// click. Items keep their order inside a group; Overview stays on top; a group with a single
// page shows that page directly (no click to open one item).

export const SIDEBAR_GROUPS = [
  { key: 'teaching', label: 'Teaching & learning', pattern: /classroom|class stream|assignment|material|notes|lesson|timetable|curriculum|practice(?! pass)|exam|cbt|assessment|topic|subject|^live$|live class|homework|scheme|submission|submit|teacher review|supervision|compliance|ai assistant|ndovera ai|vera|question|study|tutor|quiz|mock|learning|academic|offline ca|skills|resource/i },
  { key: 'results', label: 'Results & attendance', pattern: /result|scores?\b|report card|class report|broadsheet|grade|attendance|punctuality|promotion|register|hand-?in|transcript|medal/i },
  { key: 'people', label: 'People', pattern: /^people$|^students?$|my students|staff|^parents?$|children|famil|admission|enrol|^teachers$|^users$|my staff file|student file|alumni|past students|guardian|discipline|colleague|evaluat/i },
  { key: 'money', label: 'Money', pattern: /fee|billing|financ|receipt|payroll|payslip|expense|reconciliation|practice pass|invoice|wallet|cash ?out|auras|budget|pricing|sales|orders|canteen|tuck|shop|inventory|requisition|receiving|store/i },
  { key: 'messages', label: 'Messages & news', pattern: /messag|notification|communication|newsroom|news|announcement|inbox|chat|meeting|birthday|broadcast|notice/i },
  { key: 'school', label: 'School life', pattern: /event|calendar|club|library|book|transport|school bus|route|health|clinic|hostel|championship|competition|sport|security|visitor|gate|sanitation|hygiene|menu|service|website|gallery|farming|excursion|^schools$|pta/i },
  { key: 'account', label: 'Settings & help', pattern: /setting|setup|help|audit|approval|close school|letterhead|profile|support|password|preferences|reports?$/i },
]

// Specific groups are tried before general ones ("Subject Scores" is results, "Practice Passes" money).
const MATCH_ORDER = ['results', 'money', 'people', 'messages', 'school', 'account', 'teaching']

const TOP = /^(overview|dashboard|home)$/i

/** Which group a sidebar item belongs to ('top' for Overview, 'more' when nothing fits). */
export function groupOf(item) {
  const name = String(item?.name || '')
  if (TOP.test(name.trim())) return 'top'
  const found = MATCH_ORDER.map(key => SIDEBAR_GROUPS.find(group => group.key === key)).find(group => group.pattern.test(name))
  return found ? found.key : 'more'
}

/**
 * Items → [{ key, label, items }], in the fixed group order. 'top' (Overview) first, 'more'
 * (anything unmatched) last. Groups with no items are dropped.
 */
export function groupSidebarItems(items = []) {
  const buckets = new Map()
  for (const item of items) {
    const key = groupOf(item)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(item)
  }
  const order = [{ key: 'top', label: '' }, ...SIDEBAR_GROUPS, { key: 'more', label: 'More' }]
  return order.filter(group => buckets.has(group.key)).map(group => ({ key: group.key, label: group.label, items: buckets.get(group.key) }))
}

/** The group holding the page now open (so it starts open). */
export function activeGroupKey(groups, pathname = '') {
  const path = String(pathname || '').split('?')[0]
  let best = null
  for (const group of groups) {
    for (const item of group.items) {
      const itemPath = String(item.path || '').split('?')[0]
      if (!itemPath || itemPath.includes('#')) continue
      if (path === itemPath || path.startsWith(`${itemPath}/`)) {
        if (!best || itemPath.length > best.length) best = { key: group.key, length: itemPath.length }
      }
    }
  }
  return best?.key || null
}
