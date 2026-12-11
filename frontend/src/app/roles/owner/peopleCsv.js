// Reading a people sheet (CSV) before it is uploaded: the template's columns under their own
// names, and the problems a school can fix before anyone is added.

// Column names as people write them, matched to the template's ("Class Name", "classname", "Parent Phone" …).
const HEADER_ALIASES = {
  name: 'name', fullname: 'name', studentname: 'name', email: 'email', emailaddress: 'email', role: 'role', password: 'password',
  classname: 'className', class: 'className', classid: 'classId', parentname: 'parentName', parent: 'parentName', guardianname: 'parentName',
  parentphone: 'parentPhone', phone: 'parentPhone', parentphonenumber: 'parentPhone', parentemail: 'parentEmail', guardianemail: 'parentEmail', roles: 'roles',
  // Students: this term's fee and what was already paid (the balance is the difference).
  fee: 'fee', fees: 'fee', schoolfee: 'fee', schoolfees: 'fee', termfee: 'fee', termfees: 'fee',
  amountpaid: 'amountPaid', paid: 'amountPaid', alreadypaid: 'amountPaid', amountalreadypaid: 'amountPaid',
  // A discount off this term's fee, and what is still owed from last term.
  discount: 'discount', discountamount: 'discount', amountdiscount: 'discount', feediscount: 'discount', scholarship: 'discount',
  previousbalance: 'previousBalance', balancefrompreviousterm: 'previousBalance', previoustermbalance: 'previousBalance', lasttermbalance: 'previousBalance',
  balancebroughtforward: 'previousBalance', broughtforward: 'previousBalance', arrears: 'previousBalance', outstanding: 'previousBalance', previousdebt: 'previousBalance', owing: 'previousBalance',
  // Staff: subjects and the classes they teach them in, and the class they are class teacher of.
  subjects: 'subjects', subject: 'subjects', subjectsandclasses: 'subjects', subjectstaught: 'subjects',
  classteacher: 'classTeacherOf', classteacherof: 'classTeacherOf',
};

/** "teacher; hod" (or commas, or bars) → ['teacher', 'hod']. */
export const roleList = text => String(text || '').split(/[;,|]/).map(role => role.trim().toLowerCase().replace(/\s+/g, '')).filter(Boolean);

/** Case and spacing do not make a different class: "jss 1a" is "JSS 1A". */
export const classKey = name => String(name || '').toLowerCase().replace(/\s+/g, '');

/** Every class a sheet names: students' classes, staff subjects' classes and the classes they are class teacher of. */
export function sheetClassNames(rows = []) {
  const names = new Map();
  const add = name => { const clean = String(name || '').replace(/\s+/g, ' ').trim(); if (clean && !names.has(classKey(clean))) names.set(classKey(clean), clean); };
  for (const row of rows) {
    if (row.skip) continue;
    add(row.className);
    for (const part of String(row.subjects || '').split(/[;\n]/)) {
      const classes = part.split(':')[1] || '';
      classes.split(/[,|/]/).forEach(add);
    }
    String(row.classTeacherOf || '').split(/[;,|/]/).forEach(add);
  }
  return [...names.values()];
}
const headerKey = header => HEADER_ALIASES[String(header || '').replace(/^\uFEFF/, '').toLowerCase().replace(/[^a-z]/g, '')] || '';

/** One CSV line → its cells, honouring quotes ("Smith, John") and doubled quotes. */
function splitCsvLine(line) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { cells.push(cell); cell = ''; } else cell += ch;
  }
  cells.push(cell);
  return cells.map(value => value.replace(/\uFFFD/g, '').replace(/\s+/g, ' ').trim());
}

export const nameKey = name => String(name || '').toLowerCase().replace(/[\s.\-']/g, '');

/**
 * The sheet's rows, with each column under the template's name, and what is wrong with each row
 * found before upload: a repeat of an earlier row (same email, or the same name however it is
 * capitalised or spaced), a parent email that is not an email.
 */
export function parseCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2) return [];
  const keys = splitCsvLine(lines[0]).map(headerKey);
  const seenEmail = new Map();
  const seenName = new Map();
  return lines.slice(1).map((line, index) => {
    const cells = splitCsvLine(line);
    const row = {};
    keys.forEach((key, i) => { if (key && cells[i] !== undefined && !row[key]) row[key] = cells[i]; });
    const problems = [];
    const email = String(row.email || '').toLowerCase();
    const name = nameKey(row.name);
    if (email && seenEmail.has(email)) problems.push(`repeats row ${seenEmail.get(email)} (same email) — left out`);
    else if (name && seenName.has(name)) problems.push(`same name as row ${seenName.get(name)} — left out; give each person a different name`);
    if (email && !seenEmail.has(email)) seenEmail.set(email, index + 2);
    if (name && !seenName.has(name)) seenName.set(name, index + 2);
    // Parents sign in by phone too: a bad email is skipped and the phone used instead.
    const hasPhone = String(row.parentPhone || '').replace(/\D/g, '').length >= 10;
    if (row.parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.parentEmail)) {
      problems.push(hasPhone
        ? `parent email "${row.parentEmail}" is not an email — skipped; the parent signs in with their phone`
        : `parent email "${row.parentEmail}" is not an email and there is no phone — the student is added, the parent is not`);
    }
    return { ...row, line: index + 2, problems, skip: problems.some(problem => problem.endsWith('left out') || problem.includes('left out;')) };
  }).filter(row => row.name || row.email);
}

/** A students sheet that puts money on accounts needs a running term to put it in. */
export const sheetHasFees = (rows = []) => rows.some(row => !row.skip && ['fee', 'discount', 'previousBalance', 'amountPaid'].some(key => String(row[key] || '').replace(/[^0-9.]/g, '') > 0));

export const TERM_NAMES = ['First Term', 'Second Term', 'Third Term'];

const isoDay = date => date.toISOString().slice(0, 10);

/** What the upload page suggests when the school has no session yet: today's session and term. */
export function suggestedTerm(today = new Date()) {
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth(); // 0 = January
  const first = month >= 8 ? year : year - 1;
  const sequence = month >= 8 ? 1 : month <= 3 ? 2 : 3;
  return { sessionName: `${first}/${first + 1}`, sequence, startDate: isoDay(today), endDate: isoDay(new Date(today.getTime() + 90 * 86400000)) };
}

/**
 * The session to create for the term the sheet's fees belong to: September to August of the
 * session's years (stretched if the term runs outside them), holding that one term. The other
 * terms are added in Academic Sessions later. Returns { error } when something is missing.
 */
export function importSessionPlan({ sessionName, sequence, startDate, endDate }) {
  const name = String(sessionName || '').trim();
  if (!name) return { error: 'Give the session a name, e.g. 2026/2027.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(endDate || '')) return { error: 'Choose the term’s start and end dates.' };
  if (endDate <= startDate) return { error: 'The term must end after it starts.' };
  const seq = Math.min(3, Math.max(1, Number(sequence) || 1));
  const firstYear = Number((name.match(/\d{4}/) || [])[0]) || Number(startDate.slice(0, 4)) - (seq === 1 ? 0 : 1);
  const sessionStart = [`${firstYear}-09-01`, startDate].sort()[0];
  const sessionEnd = [`${firstYear + 1}-08-31`, endDate].sort()[1];
  return {
    body: {
      name, startDate: sessionStart, endDate: sessionEnd,
      terms: [{ sequence: seq, name: TERM_NAMES[seq - 1], startDate, endDate }],
    },
  };
}
