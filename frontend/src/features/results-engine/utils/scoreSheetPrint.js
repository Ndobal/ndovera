// Score sheets on paper or in Excel: one page per subject listing each student's class, session, term, subject,
// CA parts, CA total, exam and total, with the scores already entered (an empty box where none
// is entered yet). No grade or remark. Built in the browser from the loaded sheet, so it costs
// no server request: printed (choose "Save as PDF" to download) or saved as a CSV.
import { normalizeCaComponentDefinitions, resolveResultScoreModel } from './resultEngineTransforms';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const csvCell = value => (/[",\r\n]/.test(String(value ?? '')) ? `"${String(value).replace(/"/g, '""')}"` : String(value ?? ''));

/** Score columns after Student, Class, Session, Term and Subject: CA parts, CA total, Exam, Total. */
export function scoreColumns(settings = {}) {
  const model = resolveResultScoreModel(settings);
  const parts = normalizeCaComponentDefinitions(settings);
  return [
    ...parts.map(part => ({ key: `part:${part.key}`, partKey: part.key, label: part.label, max: part.maxScore })),
    { key: 'ca', label: parts.length ? 'CA total' : 'CA', max: model.caMaxScore },
    { key: 'exam', label: 'Exam', max: model.examMaxScore },
    { key: 'total', label: 'Total', max: model.totalMaxScore },
  ];
}

const cellValue = (row, column) => {
  if (!row || row.missing) return '';
  if (column.partKey) { const score = row.caComponents?.[column.partKey]; return score === undefined || score === null || score === '' ? '' : score; }
  return row[column.key] ?? '';
};

/** Each subject with every student who takes it, and that student's row of scores. */
export function scorePages(sheet = {}) {
  const students = [...(sheet.students || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const subjects = new Map();
  (sheet.subjects || []).forEach(subject => subjects.set(String(subject.id), String(subject.name || 'Subject')));
  students.forEach(student => (student.rows || []).forEach(row => { if (!subjects.has(String(row.subjectId))) subjects.set(String(row.subjectId), String(row.subjectName || 'Subject')); }));
  return [...subjects.entries()]
    .map(([subjectId, subjectName]) => ({
      subjectId,
      subjectName,
      students: students
        .map(student => ({ student, row: (student.rows || []).find(row => String(row.subjectId) === subjectId) || null }))
        .filter(({ row }) => row), // a student who does not take the subject has no row
    }))
    .filter(page => page.students.length)
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName));
}

const headingOf = sheet => ({
  school: String(sheet.settings?.schoolName || sheet.settings?.branding?.schoolName || sheet.classroom?.schoolName || ''),
  className: String(sheet.className || sheet.classroom?.className || sheet.classroom?.name || ''),
  session: String(sheet.period?.sessionName || ''),
  term: String(sheet.period?.termName || ''),
});

export function scoreSheetHtml(sheet = {}) {
  const columns = scoreColumns(sheet.settings || {});
  const { school, className, session, term } = headingOf(sheet);
  const period = [session, term].filter(Boolean).join(' · ');
  const pages = scorePages(sheet).map(page => `
    <section class="page">
      ${school ? `<h1>${escapeHtml(school)}</h1>` : ''}
      <h2>${escapeHtml(page.subjectName)} — ${escapeHtml(className)}${period ? ` · ${escapeHtml(period)}` : ''}</h2>
      <table>
        <thead><tr><th class="name">Student name</th><th>Class</th><th>Session</th><th>Term</th><th>Subject</th>${columns.map(col => `<th>${escapeHtml(col.label)}<br><small>/${col.max}</small></th>`).join('')}</tr></thead>
        <tbody>${page.students.map(({ student, row }) => `<tr><td class="name">${escapeHtml(student.name)}</td><td>${escapeHtml(className)}</td><td>${escapeHtml(session)}</td><td>${escapeHtml(term)}</td><td>${escapeHtml(page.subjectName)}</td>${columns.map(col => `<td>${escapeHtml(cellValue(row, col))}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </section>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Score sheets — ${escapeHtml(className)}</title><style>
    body { font-family: Arial, sans-serif; color: #000; background: #fff; margin: 0; }
    .page { padding: 14mm 12mm; page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    h1 { font-size: 18px; margin: 0 0 4px; } h2 { font-size: 14px; margin: 0 0 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #000; padding: 6px 4px; text-align: center; height: 20px; }
    td.name, th.name { text-align: left; width: 24%; } small { font-weight: normal; }
    @page { size: A4 landscape; margin: 0; }
  </style></head><body>${pages || '<p style="padding:20px">No subjects to print.</p>'}</body></html>`;
}

/** Opens the sheets in a new tab with the print dialog (choose "Save as PDF" to download). */
export function printScoreSheets(sheet) {
  const win = window.open('', '_blank');
  if (!win) throw new Error('Allow pop-ups for Ndovera to print the score sheets.');
  win.document.open();
  win.document.write(scoreSheetHtml(sheet));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
}

export function scoreSheetCsv(sheet = {}) {
  const columns = scoreColumns(sheet.settings || {});
  const { className, session, term } = headingOf(sheet);
  const lines = [['Student name', 'Class', 'Session', 'Term', 'Subject', ...columns.map(col => `${col.label} (/${col.max})`)].map(csvCell).join(',')];
  for (const page of scorePages(sheet)) {
    page.students.forEach(({ student, row }) => lines.push([student.name, className, session, term, page.subjectName, ...columns.map(col => cellValue(row, col))].map(csvCell).join(',')));
  }
  return lines.join('\r\n');
}

export function downloadScoreSheetCsv(sheet) {
  const { className } = headingOf(sheet);
  const blob = new Blob([`﻿${scoreSheetCsv(sheet)}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `score-sheets-${(className || 'class').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
