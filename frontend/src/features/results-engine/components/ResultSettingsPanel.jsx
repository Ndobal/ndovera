import React, { useEffect, useMemo, useState } from 'react';
import { normalizeCommentBands } from '../comments/headComments';
import QRCode from 'qrcode';
import ResultReportCard from './ResultReportCard';
import ProgressReportCard from './ProgressReportCard';
import {
  RESULT_BODY,
  RESULT_BUTTON,
  RESULT_HEADING,
  RESULT_INPUT,
  RESULT_INNER_SURFACE,
  RESULT_LABEL,
  RESULT_SECONDARY_BUTTON,
  RESULT_SURFACE,
} from './resultSheetTheme';
import { uniqueComponentKeys } from '../utils/resultEngineTransforms';

const COMMENT_BAND_FIELDS = [
  ['outstanding', 'Outstanding from %'], ['excellent', 'Excellent from %'], ['very_good', 'Very good from %'], ['good', 'Good from %'],
  ['average', 'Average from %'], ['below_average', 'Below average from %'], ['passMark', 'Pass mark %'],
];

function normalizeDomainKey(label, index) {
  return String(label || `Domain ${index + 1}`)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || `domain_${index + 1}`;
}

function toLines(entries = [], mode = 'grading') {
  return (Array.isArray(entries) ? entries : []).map(entry => {
    if (mode === 'grading') return `${entry.minScore || 0}|${entry.grade || ''}|${entry.remark || ''}`;
    return `${entry.value || 0}|${entry.label || ''}`;
  }).join('\n');
}

function toDomainText(entries = []) {
  return (Array.isArray(entries) ? entries : []).map(entry => entry.label || entry.key || '').filter(Boolean).join(', ');
}

function toCaComponentLines(entries = []) {
  // The key rides along, so renaming a part keeps the scores already entered under it.
  return (Array.isArray(entries) ? entries : []).map(entry => `${entry.maxScore || 0}|${entry.label || ''}|${entry.key || ''}`).join('\n');
}

function parseLines(text = '', mode = 'grading') {
  return String(text || '').split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const [first = '', second = '', third = ''] = line.split('|').map(part => part.trim());
    if (mode === 'grading') return { minScore: Number(first || 0), grade: second, remark: third };
    return { value: Number(first || 0), label: second };
  }).filter(entry => (mode === 'grading' ? entry.grade : entry.label));
}

function parseDomains(text = '') {
  return String(text || '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((label, index) => ({ key: normalizeDomainKey(label, index), label }));
}

// A sample student for the template preview: the school's own grading, behaviour areas and
// branding, on the real report card that students and parents see.
const SAMPLE_SUBJECTS = [['English Language', 28, 52], ['Mathematics', 34, 55], ['Basic Science', 25, 41], ['Civic Education', 31, 47], ['Computer Studies', 22, 36], ['Agricultural Science', 19, 33]];
/** The catch-all band: any score under the lowest "from" score gets this grade (a band from 0). */
export function BelowBand({ rows, onChange, disabled }) {
  const graded = rows.filter(row => String(row.grade || '').trim());
  const lowest = graded.filter(row => Number(row.minScore) > 0).map(row => Number(row.minScore)).sort((a, b) => a - b)[0];
  const index = rows.findIndex(row => String(row.grade || '').trim() && !(Number(row.minScore) > 0));
  const band = index >= 0 ? rows[index] : { minScore: 0, grade: '', remark: '' };
  if (!lowest) return null;
  const set = (key, value) => {
    const next = { ...band, minScore: 0, [key]: value };
    if (index >= 0) onChange(rows.map((row, i) => (i === index ? next : row)));
    else onChange([...rows.filter(row => String(row.grade || '').trim() || String(row.remark || '').trim()), next]);
  };
  return (
    <div className="rounded-2xl border border-[#c9a96e]/40 bg-white p-3 text-slate-900 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" aria-label="Below the lowest grade">
      <p className="text-sm font-black">Below {lowest}%</p>
      <p className="text-xs text-slate-700 dark:text-slate-300">Any score under {lowest}% gets this grade, so no score is left without one.</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Grade
          <input className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white" value={band.grade || ''} placeholder="F9" disabled={disabled} onChange={event => set('grade', event.target.value)} />
        </label>
        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Remark
          <input className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white" value={band.remark || ''} placeholder="Fail" disabled={disabled} onChange={event => set('remark', event.target.value)} />
        </label>
      </div>
      {index < 0 ? <p className="mt-2 text-xs font-bold text-amber-900 dark:text-amber-200">Not set: scores under {lowest}% get the lowest grade above. Set a grade for them here.</p> : null}
    </div>
  );
}

function buildSampleRecord({ form, gradeRows, caMax, examMax }) {
  const scale = [...gradeRows].filter(row => row.grade).sort((a, b) => Number(b.minScore) - Number(a.minScore));
  const total = caMax + examMax;
  const gradeOf = score => scale.find(row => (score / total) * 100 >= Number(row.minScore || 0)) || {};
  const subjects = SAMPLE_SUBJECTS.map(([subjectName, ca, exam], index) => {
    const caScore = Math.round((ca / 40) * caMax);
    const examScore = Math.round((exam / 60) * examMax);
    const sum = caScore + examScore;
    const band = gradeOf(sum);
    return { subjectId: `sample-${index}`, subjectName, caScore, examScore, total: sum, grade: band.grade || '', remark: band.remark || '', classAverage: Math.round(sum * 0.86), classHighest: Math.min(total, sum + 9), classLowest: Math.max(0, sum - 31) };
  });
  const average = Math.round(subjects.reduce((acc, row) => acc + (row.total / total) * 100, 0) / subjects.length);
  const rate = [5, 4, 4, 3, 5, 4, 3, 4];
  return {
    id: 'template-sample', termName: 'First Term', sessionName: '2026/2027', publishedAt: '',
    payload: { preview: true, approvals: {} },
    student: { name: 'Adaeze Chukwuma Okafor', displayId: 'NDV/2026/014', className: 'JSS 2 A' },
    summary: { average, grade: gradeOf((average / 100) * total).grade || '', position: 4, classSize: 32, classAverage: 61.4, highestAverage: 88, lowestAverage: 34, attendanceRate: 96,
      totalScore: subjects.reduce((acc, row) => acc + row.total, 0), totalObtainable: subjects.length * total, subjectsTaken: subjects.length, promotionStatus: 'Promoted',
      teacherRemark: 'A hardworking and respectful pupil. Keep it up.', principalRemark: 'Good result. Aim higher in Agricultural Science.' },
    subjects,
    affective: parseDomains(form.affectiveDomainsText).map((item, index) => ({ ...item, score: rate[index % rate.length] })),
    ratings: parseDomains(form.ratingDomainsText).map((item, index) => ({ ...item, score: rate[(index + 3) % rate.length] })),
  };
}

// Ndovera's default report card per section and term (same as the server's); a school's own
// per-term choice replaces it.
const DEFAULT_TERM_TEMPLATES = {
  nursery: { first: 'nursery-progress-term', second: 'nursery-progress-term', third: 'nursery-progress-session' },
  primary: { first: 'primary-result-term', second: 'primary-result-term', third: 'primary-result-session' },
  secondary: { first: 'secondary-report-term', second: 'secondary-report-term', third: 'secondary-report-session' },
};
const TERM_LABELS = [['first', '1st term'], ['second', '2nd term'], ['third', '3rd term']];

/** Page 2 as editable text: "## Section" lines start a section; every other line is an item. */
function page2ToText(page2) {
  return (page2?.sections || []).map(section => [`## ${section.title}`, ...section.items.map(item => item.label)].join('\n')).join('\n\n');
}
function textToSections(text = '') {
  const sections = [];
  String(text || '').split('\n').map(line => line.trim()).filter(Boolean).forEach(line => {
    if (line.startsWith('#')) sections.push({ title: line.replace(/^#+\s*/, ''), items: [] });
    else {
      if (!sections.length) sections.push({ title: 'Skills', items: [] });
      sections[sections.length - 1].items.push({ label: line });
    }
  });
  return sections.filter(section => section.items.length);
}
const SCALES = {
  checklist: [{ value: 'not_yet', label: 'Not yet' }, { value: 'progressing', label: 'Progressing' }, { value: 'yes', label: 'Yes' }],
  rating: [{ value: '5', label: 'Excellent' }, { value: '4', label: 'Good' }, { value: '3', label: 'Acceptable level' }, { value: '2', label: 'Below acceptable level' }, { value: '1', label: 'Poor' }],
};

/** The sample student on a progress template: C.A. columns, earlier terms, extras and page 2. */
function buildProgressSample(record, template, form) {
  const layout = template.layout;
  const components = parseCaComponentLines(form.caComponentsText);
  // Page 2 switched off: the sample is one page, as the real results will be.
  const own = form.page2Enabled === false ? null : form.page2Own && textToSections(form.page2Text).length
    ? { title: form.page2Title, mode: form.page2Mode === 'rating' ? 'rating' : 'checklist', sections: textToSections(form.page2Text).map((section, s) => ({ key: `s${s}`, title: section.title, items: section.items.map((item, i) => ({ key: `s${s}_${i}`, label: item.label })) })) }
    : layout.page2;
  const page2 = own ? { ...own, scale: own.scale || SCALES[own.mode], answers: Object.fromEntries(own.sections.flatMap(section => section.items).map((item, index) => [item.key, own.mode === 'rating' ? String([4, 5, 4, 3, 5][index % 5]) : (index % 7 === 3 ? 'progressing' : 'yes')])) } : null;
  const subjects = record.subjects.map((row, index) => {
    const caComponents = components.map((component, c) => ({ key: component.key, label: component.label, maxScore: component.maxScore, score: Math.round(Number(component.maxScore) * (0.7 + ((index + c) % 3) * 0.1)) }));
    const caScore = caComponents.length ? caComponents.reduce((sum, item) => sum + item.score, 0) : row.caScore;
    const total = caScore + row.examScore;
    const firstTerm = Math.min(100, total + 3);
    const secondTerm = Math.max(0, total - 4);
    const cumulative = Math.round(((firstTerm + secondTerm + total) / 3) * 100) / 100;
    return { ...row, caComponents, caScore, total, firstTerm, secondTerm, cumulative, position: (index % 4) + 1 };
  });
  const scoreOf = row => (layout.cumulative ? row.cumulative : row.total);
  const average = Math.round((subjects.reduce((sum, row) => sum + scoreOf(row), 0) / subjects.length) * 100) / 100;
  return {
    ...record,
    termName: layout.cumulative ? 'Third Term' : 'Second Term',
    subjects,
    summary: { ...record.summary, average, totalScore: subjects.reduce((sum, row) => sum + row.total, 0), cumulativeTotal: Math.round(subjects.reduce((sum, row) => sum + row.cumulative, 0) * 100) / 100 },
    payload: {
      ...record.payload, templateLayout: { level: layout.level, cumulative: layout.cumulative, title: layout.title }, page2,
      extra: { timesOpened: '108', daysPresent: '106', daysAbsent: '2', age: layout.level === 'nursery' ? '4' : layout.level === 'primary' ? '8' : '12', resumptionDate: 'Monday, 27th April, 2026', heightStart: '117', heightEnd: '118', weightStart: '24', weightEnd: '26' },
      settingsSnapshot: { gradingScale: parseLines(form.gradingScaleText, 'grading') },
    },
  };
}

function parseCaComponentLines(text = '') {
  return uniqueComponentKeys(String(text || '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const [first = '', second = '', third = ''] = line.split('|').map(part => part.trim());
      return {
        // A saved part keeps its key when renamed; a new part takes one from its name.
        key: normalizeDomainKey(third || second, index),
        label: second || `CA ${index + 1}`,
        maxScore: Number(first || 0),
      };
    })
    .filter(entry => entry.label && Number(entry.maxScore || 0) > 0));
}

function toNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function buildTemplatePreviewHtml(template = {}, branding = {}) {
  const strengths = Array.isArray(template?.preview?.strengths) ? template.preview.strengths : [];
  const schoolName = String(branding.schoolName || 'School Result Office').trim() || 'School Result Office';
  const reportTitle = String(branding.reportTitle || template?.name || 'Result Template Preview').trim() || 'Result Template Preview';
  const primaryColor = String(branding.primaryColor || '#800000').trim() || '#800000';
  const accentColor = String(branding.accentColor || '#1a5c38').trim() || '#1a5c38';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${template?.name || 'Result Template'} Preview</title>
    <style>
      body { font-family: Georgia, "Times New Roman", serif; margin: 0; padding: 32px; background: #fdf7ec; color: #191970; }
      .sheet { max-width: 900px; margin: 0 auto; border: 1px solid rgba(128, 0, 0, 0.18); border-radius: 24px; overflow: hidden; background: #fffaf0; }
      .hero { padding: 28px 32px; color: #ffffff; background: linear-gradient(135deg, ${primaryColor} 0%, ${accentColor} 100%); }
      .hero p { margin: 0; opacity: 0.85; letter-spacing: 0.14em; text-transform: uppercase; font-size: 12px; }
      .hero h1 { margin: 12px 0 0; font-size: 32px; }
      .content { padding: 28px 32px 32px; }
      .summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-bottom: 24px; }
      .card { border: 1px solid rgba(128, 0, 0, 0.16); border-radius: 18px; padding: 16px; background: #fff; }
      .card p { margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.12em; color: #800020; }
      .card strong { display: block; margin-top: 8px; font-size: 24px; color: #191970; }
      h2 { margin: 0 0 12px; color: #800000; }
      ul { margin: 0; padding-left: 20px; }
      li + li { margin-top: 8px; }
      table { width: 100%; border-collapse: collapse; margin-top: 16px; }
      th, td { padding: 12px; border-bottom: 1px solid rgba(25, 25, 112, 0.12); text-align: left; }
      th { font-size: 12px; text-transform: uppercase; letter-spacing: 0.12em; color: #800020; }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="hero">
        <p>${schoolName}</p>
        <h1>${reportTitle}</h1>
      </div>
      <div class="content">
        <div class="summary">
          <div class="card"><p>Template</p><strong>${template?.name || 'Configured Template'}</strong></div>
          <div class="card"><p>Mood</p><strong>${template?.preview?.mood || 'Official'}</strong></div>
          <div class="card"><p>Use Case</p><strong>${template?.description || 'Published result records'}</strong></div>
        </div>
        <h2>Preview Highlights</h2>
        <ul>
          ${strengths.map(item => `<li>${item}</li>`).join('') || '<li>Structured subject table</li><li>Summary header</li><li>Approval and remark space</li>'}
        </ul>
        <h2 style="margin-top: 28px;">Sample Result Layout</h2>
        <table>
          <thead>
            <tr>
              <th>Subject</th>
              <th>CA</th>
              <th>Exam</th>
              <th>Total</th>
              <th>Grade</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Mathematics</td>
              <td>32</td>
              <td>58</td>
              <td>90</td>
              <td>A</td>
            </tr>
            <tr>
              <td>English Language</td>
              <td>28</td>
              <td>54</td>
              <td>82</td>
              <td>B+</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </body>
</html>`;
}

function downloadTemplatePreview(template = {}, branding = {}) {
  if (!template?.key || typeof window === 'undefined') return;

  const blob = new Blob([buildTemplatePreviewHtml(template, branding)], { type: 'text/html;charset=utf-8' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${template.key}-preview.html`;
  link.click();
  window.URL.revokeObjectURL(url);
}

function buildFormState(settings = {}, suggestedSettings = {}) {
  const source = settings?.templateKey || settings?.updatedAt ? settings : suggestedSettings;
  const branding = source?.metadata?.branding || suggestedSettings?.metadata?.branding || {};
  return {
    templateKey: source?.templateKey || '',
    gradingScaleText: toLines(source?.gradingScale || suggestedSettings?.gradingScale || [], 'grading'),
    ratingScaleText: toLines(source?.ratingScale || suggestedSettings?.ratingScale || [], 'value'),
    affectiveScaleText: toLines(source?.affectiveScale || suggestedSettings?.affectiveScale || [], 'value'),
    affectiveDomainsText: toDomainText(source?.affectiveDomains || suggestedSettings?.affectiveDomains || []),
    ratingDomainsText: toDomainText(source?.metadata?.ratingDomains || suggestedSettings?.metadata?.ratingDomains || []),
    caComponentsText: toCaComponentLines(source?.metadata?.caComponents || suggestedSettings?.metadata?.caComponents || []),
    caMaxScore: source?.metadata?.caMaxScore ?? suggestedSettings?.metadata?.caMaxScore ?? 40,
    examMaxScore: source?.metadata?.examMaxScore ?? suggestedSettings?.metadata?.examMaxScore ?? 60,
    examScoreEntry: source?.metadata?.examScoreEntry === 'raw' ? 'raw' : 'convert',
    examScoreDecimals: [0, 1, 2].includes(Number(source?.metadata?.examScoreDecimals)) && source?.metadata?.examScoreDecimals !== undefined ? Number(source.metadata.examScoreDecimals) : 1,
    feeLockUnpaidResults: source?.metadata?.feeLockUnpaidResults === true,
    affectiveWriteUp: source?.metadata?.affectiveWriteUp || suggestedSettings?.metadata?.affectiveWriteUp || '',
    brandingSchoolName: branding.schoolName || '',
    brandingReportTitle: branding.reportTitle || '',
    brandingLogoUrl: branding.logoUrl || '',
    brandingPrimaryColor: branding.primaryColor || '#800000',
    brandingAccentColor: branding.accentColor || '#1a5c38',
    termTemplates: { ...(source?.metadata?.termTemplates || {}) },
    positionsOnResult: source?.metadata?.positionsOnResult !== false,
    commentBands: normalizeCommentBands(source?.metadata?.commentBands),
    page2Enabled: source?.metadata?.page2Enabled !== false,
    page2Own: Boolean(source?.metadata?.page2?.sections?.length),
    page2Title: source?.metadata?.page2?.title || '',
    page2Mode: source?.metadata?.page2?.mode || '',
    page2Text: page2ToText(source?.metadata?.page2),
    brandingMotto: branding.motto || '',
    brandingAddress: branding.address || '',
    brandingSealUrl: branding.sealUrl || '',
  };
}

// Kid-friendly editor: each entry is a labeled row with add/remove buttons,
// instead of pipe-delimited text. Rows serialize back to the same text the
// save logic already understands, so nothing downstream changes.
function RowEditor({ title, help, rows, columns, addLabel, emptyRow, disabled, onChange }) {
  function update(index, key, value) {
    onChange(rows.map((row, idx) => (idx === index ? { ...row, [key]: value } : row)));
  }
  return (
    <div className={`${RESULT_INNER_SURFACE} p-4`}>
      <p className={`micro-label ${RESULT_LABEL}`}>{title}</p>
      {help && <p className={`text-xs mt-1 ${RESULT_BODY}`}>{help}</p>}
      <div className="mt-3 space-y-2">
        {rows.length === 0 && <p className={`text-xs ${RESULT_BODY}`}>Nothing yet — tap “{addLabel}” to add the first one.</p>}
        {rows.map((row, index) => (
          <div key={index} className="flex flex-wrap items-end gap-2">
            {columns.map(col => (
              <label key={col.key} className="flex-1 min-w-[100px]">
                <span className={`block text-[11px] font-semibold ${RESULT_LABEL}`}>{col.label}</span>
                <input
                  type={col.type || 'text'}
                  inputMode={col.type === 'number' ? 'numeric' : undefined}
                  disabled={disabled}
                  value={row[col.key] ?? ''}
                  placeholder={col.placeholder || ''}
                  onChange={event => update(index, col.key, event.target.value)}
                  className={`mt-1 ${RESULT_INPUT}`}
                />
              </label>
            ))}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(rows.filter((_, idx) => idx !== index))}
              className={`${RESULT_SECONDARY_BUTTON} px-3`}
              aria-label="Remove"
              title="Remove"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange([...rows, { ...emptyRow }])}
        className={`mt-3 ${RESULT_SECONDARY_BUTTON}`}
      >
        + {addLabel}
      </button>
    </div>
  );
}

export default function ResultSettingsPanel({
  section = '',
  settings = {},
  templates = [],
  suggestedSettings = {},
  canManageSettings = false,
  saving = false,
  onSave = async () => {},
}) {
  const [form, setForm] = useState(buildFormState(settings, suggestedSettings));
  const [previewTemplateKey, setPreviewTemplateKey] = useState('');
  const [configOpen, setConfigOpen] = useState(true);
  // Beginner-friendly row state, kept in sync with the text fields the save uses.
  const [gradeRows, setGradeRows] = useState(() => parseLines(form.gradingScaleText, 'grading'));
  const [ratingRows, setRatingRows] = useState(() => parseLines(form.ratingScaleText, 'value'));
  const [affectiveRows, setAffectiveRows] = useState(() => parseLines(form.affectiveScaleText, 'value'));
  const [caRows, setCaRows] = useState(() => parseCaComponentLines(form.caComponentsText));

  useEffect(() => {
    const next = buildFormState(settings, suggestedSettings);
    setForm(next);
    setGradeRows(parseLines(next.gradingScaleText, 'grading'));
    setRatingRows(parseLines(next.ratingScaleText, 'value'));
    setAffectiveRows(parseLines(next.affectiveScaleText, 'value'));
    setCaRows(parseCaComponentLines(next.caComponentsText));
  }, [settings, suggestedSettings]);

  function applyGradeRows(rows) {
    setGradeRows(rows);
    setForm(current => ({ ...current, gradingScaleText: rows.map(r => `${r.minScore ?? ''}|${r.grade ?? ''}|${r.remark ?? ''}`).join('\n') }));
  }
  function applyRatingRows(rows) {
    setRatingRows(rows);
    setForm(current => ({ ...current, ratingScaleText: rows.map(r => `${r.value ?? ''}|${r.label ?? ''}`).join('\n') }));
  }
  function applyAffectiveRows(rows) {
    setAffectiveRows(rows);
    setForm(current => ({ ...current, affectiveScaleText: rows.map(r => `${r.value ?? ''}|${r.label ?? ''}`).join('\n') }));
  }
  function applyCaRows(rows) {
    setCaRows(rows);
    setForm(current => ({ ...current, caComponentsText: rows.map(r => `${r.maxScore ?? ''}|${r.label ?? ''}|${r.key ?? ''}`).join('\n') }));
  }

  useEffect(() => {
    setPreviewTemplateKey(current => {
      if (current && templates.some(template => template.key === current)) return current;
      return form.templateKey || templates[0]?.key || '';
    });
  }, [form.templateKey, templates]);

  const [saveError, setSaveError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');

  const caComponentEntries = parseCaComponentLines(form.caComponentsText);
  const caComponentTotal = caComponentEntries.reduce((sum, entry) => sum + Number(entry.maxScore || 0), 0);
  const scoreTotal = toNumber(form.caMaxScore, 0) + toNumber(form.examMaxScore, 0);
  const sampleCaMax = Math.max(1, Number(form.caMaxScore) || 40);
  const sampleExamMax = Math.max(1, Number(form.examMaxScore) || 60);
  const sampleRecord = useMemo(() => buildSampleRecord({ form, gradeRows, caMax: sampleCaMax, examMax: sampleExamMax }), [form, gradeRows, sampleCaMax, sampleExamMax]);
  const [sampleQr, setSampleQr] = useState('');
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(`${typeof window !== 'undefined' ? window.location.origin : 'https://ndovera.com'}/result-verification/sample`, { margin: 1, width: 220, color: { dark: '#800000', light: '#ffffff' } })
      .then(url => { if (!cancelled) setSampleQr(url); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const previewTemplate = templates.find(template => template.key === previewTemplateKey)
    || templates.find(template => template.key === form.templateKey)
    || templates[0]
    || null;

  // Mirror the server-side save gate so the user sees exactly what is still blocking the save,
  // right where the Save button is — instead of a generic failure scrolled far up the page.
  const affectiveAreas = parseDomains(form.affectiveDomainsText);
  const validationIssues = [];
  if (!String(form.templateKey || '').trim()) validationIssues.push('Choose a result template.');
  if (gradeRows.filter(row => String(row.grade || '').trim()).length === 0) validationIssues.push('Add at least one grade to the grading scale.');
  if (ratingRows.filter(row => String(row.label || '').trim()).length === 0) validationIssues.push('Add at least one rating to the rating scale.');
  if (affectiveRows.filter(row => String(row.label || '').trim()).length === 0) validationIssues.push('Add at least one level to the affective scale.');
  if (affectiveAreas.length === 0) validationIssues.push('Add at least one affective area.');
  if (affectiveAreas.length > 8) validationIssues.push('Affective areas can be at most 8.');
  if (scoreTotal !== 100) validationIssues.push(`CA max + exam max must add up to 100 (currently ${scoreTotal}).`);
  if (caComponentEntries.length === 0) validationIssues.push('Add at least one CA component.');
  if (caComponentTotal !== toNumber(form.caMaxScore, 40)) validationIssues.push(`CA components must add up to the CA max score (${toNumber(form.caMaxScore, 40)}); they total ${caComponentTotal}.`);
  if (!String(form.affectiveWriteUp || '').trim()) validationIssues.push('Add the affective write-up guide.');

  async function handleSubmit(event) {
    event.preventDefault();
    setSaveError('');
    setSaveMessage('');
    const existingMetadata = settings?.metadata && typeof settings.metadata === 'object' ? settings.metadata : {};
    const existingBranding = existingMetadata?.branding && typeof existingMetadata.branding === 'object' ? existingMetadata.branding : {};
    try {
      await onSave({
        templateKey: form.templateKey,
        gradingScale: parseLines(form.gradingScaleText, 'grading'),
        ratingScale: parseLines(form.ratingScaleText, 'value'),
        affectiveScale: parseLines(form.affectiveScaleText, 'value'),
        affectiveDomains: parseDomains(form.affectiveDomainsText),
        metadata: {
          ...existingMetadata,
          affectiveWriteUp: form.affectiveWriteUp,
          ratingDomains: parseDomains(form.ratingDomainsText),
          caMaxScore: toNumber(form.caMaxScore, 40),
          examMaxScore: toNumber(form.examMaxScore, 60),
          examScoreEntry: form.examScoreEntry === 'raw' ? 'raw' : 'convert',
          examScoreDecimals: Number(form.examScoreDecimals),
          caComponents: parseCaComponentLines(form.caComponentsText),
          feeLockUnpaidResults: form.feeLockUnpaidResults === true,
          termTemplates: Object.fromEntries(Object.entries(form.termTemplates || {}).filter(([, key]) => key)),
          positionsOnResult: form.positionsOnResult !== false,
          commentBands: normalizeCommentBands(form.commentBands),
          page2Enabled: form.page2Enabled !== false,
          page2: form.page2Own && textToSections(form.page2Text).length
            ? { enabled: true, title: form.page2Title || 'Progress Report Sheet', mode: form.page2Mode === 'rating' ? 'rating' : 'checklist', scale: SCALES[form.page2Mode === 'rating' ? 'rating' : 'checklist'], sections: textToSections(form.page2Text) }
            : null,
          branding: {
            ...existingBranding,
            reportTitle: form.brandingReportTitle,
            primaryColor: form.brandingPrimaryColor,
            accentColor: form.brandingAccentColor,
            motto: form.brandingMotto,
            address: form.brandingAddress,
            sealUrl: form.brandingSealUrl,
          },
        },
      });
      setSaveMessage('Result settings saved. They will stay saved after a refresh.');
    } catch (error) {
      setSaveError(error?.message || 'Could not save result settings. Please fix the highlighted items and try again.');
    }
  }

  return (
    <section className={`${RESULT_SURFACE} p-6`}>
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <p className={`micro-label ${RESULT_LABEL}`}>Result Configuration</p>
          <h2 className={`text-xl command-title mt-2 ${RESULT_HEADING}`}>Template, grading, CA components, and affective setup</h2>
        </div>
        {!canManageSettings && <p className={`micro-label ${RESULT_LABEL}`}>View only</p>}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className={`micro-label ${RESULT_LABEL}`}>Result Template</span>
          <select
            value={form.templateKey}
            disabled={!canManageSettings || saving}
            onChange={event => {
              const nextKey = event.target.value;
              setForm(current => ({ ...current, templateKey: nextKey }));
              setPreviewTemplateKey(nextKey);
            }}
            className={`mt-2 ${RESULT_INPUT}`}
          >
            <option value="">Choose template</option>
            {templates.map(template => (
              <option key={template.key} value={template.key}>{template.name}</option>
            ))}
          </select>
        </label>

        {/* A report card per term: Ndovera's default for the section unless the school picks another. */}
        <section className={`${RESULT_INNER_SURFACE} space-y-3 p-4`} aria-label="Report card per term">
          <div>
            <p className={`micro-label ${RESULT_LABEL}`}>Report card per term</p>
            <p className={`mt-1 text-xs ${RESULT_BODY}`}>The 3rd-term cards add up the whole session: 1st, 2nd and 3rd term totals from the C.A. score sheet, averaged per subject.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {TERM_LABELS.map(([slot, label]) => {
              const fallbackKey = DEFAULT_TERM_TEMPLATES[section]?.[slot] || form.templateKey;
              const fallbackName = templates.find(template => template.key === fallbackKey)?.name || 'the template above';
              return (
                <label key={slot} className="block">
                  <span className={`text-xs font-bold ${RESULT_HEADING}`}>{label}</span>
                  <select value={form.termTemplates?.[slot] || ''} disabled={!canManageSettings || saving}
                    onChange={event => { const key = event.target.value; setForm(current => ({ ...current, termTemplates: { ...current.termTemplates, [slot]: key } })); if (key) setPreviewTemplateKey(key); }}
                    className={`mt-1 ${RESULT_INPUT}`}>
                    <option value="">Default: {fallbackName}</option>
                    {templates.map(template => <option key={template.key} value={template.key}>{template.name}</option>)}
                  </select>
                  <button type="button" className="mt-1 text-xs font-bold text-[#2447d8] underline" onClick={() => setPreviewTemplateKey(form.termTemplates?.[slot] || fallbackKey)}>Preview</button>
                </label>
              );
            })}
          </div>
          <label className="flex items-start gap-2 border-t border-[#c9a96e]/30 pt-3 text-sm font-semibold dark:border-white/10">
            <input type="checkbox" className="mt-1" checked={form.positionsOnResult !== false} disabled={!canManageSettings || saving}
              onChange={event => setForm(current => ({ ...current, positionsOnResult: event.target.checked }))} />
            <span>Print positions on results<span className={`block text-xs font-normal ${RESULT_BODY}`}>Off: positions are worked out for the class teacher and HoS/Owner (Rankings tab) but not shown to students and parents. Subject badges for the top three always show.</span></span>
          </label>
          {section !== 'secondary' ? (
            <div className="space-y-2 border-t border-[#c9a96e]/30 pt-3 dark:border-white/10">
              <label className="flex items-start gap-2 text-sm font-semibold">
                <input type="checkbox" className="mt-1" checked={form.page2Enabled !== false} disabled={!canManageSettings || saving}
                  onChange={event => setForm(current => ({ ...current, page2Enabled: event.target.checked }))} />
                <span>Use page 2 on results<span className={`block text-xs font-normal ${RESULT_BODY}`}>Off: results print on one page and teachers are not asked to fill in page 2. Anything already filled in is kept, and comes back if you turn it on again.</span></span>
              </label>
              {form.page2Enabled !== false ? (<>
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={form.page2Own} disabled={!canManageSettings || saving}
                  onChange={event => {
                    const own = event.target.checked;
                    setForm(current => {
                      if (!own || current.page2Text) return { ...current, page2Own: own };
                      const key = current.termTemplates?.first || DEFAULT_TERM_TEMPLATES[section]?.first || current.templateKey;
                      const starter = templates.find(template => template.key === key)?.layout?.page2;
                      return { ...current, page2Own: own, page2Title: starter?.title || 'Progress Report Sheet', page2Mode: starter?.mode || 'checklist', page2Text: page2ToText(starter) };
                    });
                  }} />
                Use our own page 2 (otherwise the template's page 2 is used)
              </label>
              {form.page2Own ? (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_12rem]">
                  <input className={RESULT_INPUT} aria-label="Page 2 title" value={form.page2Title} disabled={!canManageSettings || saving} onChange={event => setForm(current => ({ ...current, page2Title: event.target.value }))} placeholder="Page 2 title" />
                  <select className={RESULT_INPUT} aria-label="Page 2 marking" value={form.page2Mode || 'checklist'} disabled={!canManageSettings || saving} onChange={event => setForm(current => ({ ...current, page2Mode: event.target.value }))}>
                    <option value="checklist">Not yet / Progressing / Yes</option>
                    <option value="rating">Rating 5 to 1</option>
                  </select>
                  <textarea rows={10} className={`${RESULT_INPUT} font-mono text-xs md:col-span-2`} aria-label="Page 2 sections and items" value={form.page2Text} disabled={!canManageSettings || saving}
                    onChange={event => setForm(current => ({ ...current, page2Text: event.target.value }))} placeholder={'## Language Skills\nSpeaks clearly\nListens to stories\n\n## Gross Motor Skills\nHops on either foot'} />
                  <p className={`text-xs ${RESULT_BODY} md:col-span-2`}>Start each section with ## and its title; put one item per line under it. Teachers fill these in on the C.A. score sheet.</p>
                </div>
              ) : null}
              </>) : null}
            </div>
          ) : null}
        </section>

        {/* The head's comment assistant: which average counts as which band, and the pass mark. */}
        <section className={`${RESULT_INNER_SURFACE} space-y-3 p-4`} aria-label="Head's comment bands">
          <div>
            <p className={`micro-label ${RESULT_LABEL}`}>Head's comment bands</p>
            <p className={`mt-1 text-xs ${RESULT_BODY}`}>The head's comment helper suggests comments from each learner's average. Set the lowest average for each band and the pass mark for a subject. These only choose comments; they do not change grades.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {COMMENT_BAND_FIELDS.map(([key, label]) => (
              <label key={key} className="block">
                <span className={`text-xs font-bold ${RESULT_HEADING}`}>{label}</span>
                <input type="number" min="0" max="100" inputMode="numeric" className={`mt-1 ${RESULT_INPUT}`} disabled={!canManageSettings || saving}
                  value={form.commentBands?.[key] ?? ''}
                  onChange={event => { const value = event.target.value; setForm(current => ({ ...current, commentBands: { ...current.commentBands, [key]: value } })); }} />
              </label>
            ))}
          </div>
          <p className={`text-xs ${RESULT_BODY}`}>Below {form.commentBands?.below_average ?? 30}% is "urgent improvement needed".</p>
        </section>

        {templates.length > 0 && (
          <section className={`${RESULT_INNER_SURFACE} p-4 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className={`micro-label ${RESULT_LABEL}`}>Template Gallery</p>
                <p className={`text-xs mt-2 ${RESULT_BODY}`}>Preview or download a sample before you choose the final result template.</p>
              </div>
              {previewTemplate && (
                <button
                  type="button"
                  onClick={() => downloadTemplatePreview(previewTemplate, {
                    schoolName: form.brandingSchoolName,
                    reportTitle: form.brandingReportTitle,
                    primaryColor: form.brandingPrimaryColor,
                    accentColor: form.brandingAccentColor,
                  })}
                  className={RESULT_SECONDARY_BUTTON}
                >
                  Download Preview
                </button>
              )}
            </div>

            {previewTemplate && (
              <div className="rounded-3xl border border-[#c9a96e]/45 bg-[#fff8f0] p-5 dark:border-white/10 dark:bg-slate-800/40">
                <p className={`micro-label ${RESULT_LABEL}`}>Live Sample — {previewTemplate.name}</p>
                <p className={`mt-1 text-xs ${RESULT_BODY}`}>{previewTemplate.description} This is the report card exactly as students and parents will see it, with a sample student.</p>
                <div className="mt-4">
                  {previewTemplate.layout ? (
                    <ProgressReportCard
                      record={buildProgressSample(sampleRecord, previewTemplate, form)}
                      branding={{
                        schoolName: form.brandingSchoolName, reportTitle: form.brandingReportTitle || previewTemplate.name,
                        logoUrl: form.brandingLogoUrl, primaryColor: form.brandingPrimaryColor || '#800000', accentColor: form.brandingAccentColor || '#1a5c38',
                        motto: form.brandingMotto || '', address: form.brandingAddress || '', website: '', sealUrl: form.brandingSealUrl || '',
                      }}
                      scoreModel={{ caMaxScore: sampleCaMax, examMaxScore: sampleExamMax, totalMaxScore: sampleCaMax + sampleExamMax }}
                      qrDataUrl={sampleQr}
                      isPreview
                    />
                  ) : <ResultReportCard
                    record={sampleRecord}
                    branding={{
                      schoolName: form.brandingSchoolName, reportTitle: form.brandingReportTitle || previewTemplate.name || 'Official Result Record',
                      logoUrl: form.brandingLogoUrl, primaryColor: form.brandingPrimaryColor || '#800000', accentColor: form.brandingAccentColor || '#1a5c38',
                      motto: form.brandingMotto || '', address: form.brandingAddress || '', website: '', sealUrl: form.brandingSealUrl || '',
                    }}
                    scoreModel={{ caMaxScore: sampleCaMax, examMaxScore: sampleExamMax, totalMaxScore: sampleCaMax + sampleExamMax }}
                    qrDataUrl={sampleQr}
                    isPreview
                  />}
                </div>
                <div className="mt-4 grid grid-cols-1 lg:grid-cols-[1.1fr,0.9fr] gap-4">
                  <div className={`${RESULT_INNER_SURFACE} p-4`}>
                    <p className={`micro-label ${RESULT_LABEL}`}>Layout Strengths</p>
                    <div className="mt-3 space-y-2">
                      {(previewTemplate.preview?.strengths || []).map(item => (
                        <p key={`${previewTemplate.key}-preview-${item}`} className={`text-sm ${RESULT_BODY}`}>{item}</p>
                      ))}
                    </div>
                  </div>
                  <div className={`${RESULT_INNER_SURFACE} p-4`}>
                    <p className={`micro-label ${RESULT_LABEL}`}>Your grading &amp; CA (live)</p>
                    <div className="mt-3 space-y-1">
                      {gradeRows.filter(row => row.grade).length === 0 && (
                        <p className={`text-xs ${RESULT_BODY}`}>Add grades in the configuration below to see them here.</p>
                      )}
                      {gradeRows.filter(row => row.grade).slice(0, 6).map((row, index) => (
                        <div key={`grade-preview-${index}`} className={`flex justify-between text-sm ${RESULT_BODY}`}>
                          <span className="font-semibold">{row.grade} <span className="opacity-70">{row.remark}</span></span>
                          <span>{Number(row.minScore) > 0 ? `from ${row.minScore}%` : 'below the rest'}</span>
                        </div>
                      ))}
                      {caRows.filter(row => row.label).length > 0 && (
                        <div className={`mt-2 pt-2 border-t border-[#c9a96e]/30 dark:border-white/10 flex justify-between text-sm ${RESULT_HEADING}`}>
                          <span className="font-bold">CA total</span>
                          <span className="font-bold">{caComponentTotal} / {toNumber(form.caMaxScore, 40)}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Configuration — its own collapsible section, separate from the template. */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className={`micro-label ${RESULT_LABEL}`}>Configuration</p>
            <p className={`text-xs mt-1 ${RESULT_BODY}`}>Set the score split, grading scale, CA components, ratings and affective areas. The live sample above updates as you change them.</p>
          </div>
          <button type="button" onClick={() => setConfigOpen(open => !open)} className={RESULT_SECONDARY_BUTTON}>
            {configOpen ? 'Hide configuration' : 'Show configuration'}
          </button>
        </div>

        {configOpen && (
        <>
        <section className={`${RESULT_INNER_SURFACE} p-4 space-y-3`}>
          <div>
            <p className={`micro-label ${RESULT_LABEL}`}>Result Access</p>
            <p className={`text-xs mt-2 ${RESULT_BODY}`}>Choose whether unpaid or partly paid fee records should block parent and student result viewing.</p>
          </div>
          <label className={`flex items-start gap-3 rounded-2xl border border-[#c9a96e]/35 bg-white/60 p-4 text-sm ${RESULT_BODY} dark:border-white/10 dark:bg-slate-900/35`}>
            <input
              type="checkbox"
              disabled={!canManageSettings || saving}
              checked={form.feeLockUnpaidResults}
              onChange={event => setForm(current => ({ ...current, feeLockUnpaidResults: event.target.checked }))}
              className="mt-1 h-4 w-4"
            />
            <span>
              <span className={`block font-bold ${RESULT_HEADING}`}>Lock result access for unpaid fees</span>
              <span className="mt-1 block">Off by default. When enabled, parents and students with unpaid or partly paid current fees see the fee notice instead of published result records.</span>
            </span>
          </label>
        </section>

        <section className={`${RESULT_INNER_SURFACE} p-4 space-y-4`}>
          <div>
            <p className={`micro-label ${RESULT_LABEL}`}>Score Model</p>
            <p className={`text-xs mt-2 ${RESULT_BODY}`}>Configure how many marks belong to CA and exam. The grading scale still assumes a 100-point total.</p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>CA Max Score</span>
              <input
                type="number"
                min={1}
                max={99}
                disabled={!canManageSettings || saving}
                value={form.caMaxScore}
                onChange={event => setForm(current => ({ ...current, caMaxScore: event.target.value }))}
                className={`mt-2 ${RESULT_INPUT}`}
              />
            </label>

            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Exam Max Score</span>
              <input
                type="number"
                min={1}
                max={99}
                disabled={!canManageSettings || saving}
                value={form.examMaxScore}
                onChange={event => setForm(current => ({ ...current, examMaxScore: event.target.value }))}
                className={`mt-2 ${RESULT_INPUT}`}
              />
            </label>

            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Exam scores from Ndovera exams</span>
              <select
                disabled={!canManageSettings || saving}
                value={form.examScoreEntry}
                onChange={event => setForm(current => ({ ...current, examScoreEntry: event.target.value }))}
                className={`mt-2 ${RESULT_INPUT}`}
              >
                <option value="convert">Convert to the exam max score</option>
                <option value="raw">Enter as obtained</option>
              </select>
              <span className={`mt-1 block text-xs ${RESULT_BODY}`}>
                {form.examScoreEntry === 'raw'
                  ? `The objective + theory total goes in as it is, never above ${form.examMaxScore}.`
                  : `(Objective + theory) ÷ paper total × ${form.examMaxScore}. E.g. 59 + 30 = 89 of 100 → ${Math.round((89 / 100) * toNumber(form.examMaxScore, 60) * 10) / 10}.`}
              </span>
            </label>

            {form.examScoreEntry !== 'raw' && (
              <label className="block">
                <span className={`micro-label ${RESULT_LABEL}`}>Round converted scores to</span>
                <select
                  disabled={!canManageSettings || saving}
                  value={form.examScoreDecimals}
                  onChange={event => setForm(current => ({ ...current, examScoreDecimals: event.target.value }))}
                  className={`mt-2 ${RESULT_INPUT}`}
                >
                  <option value={0}>Whole numbers</option>
                  <option value={1}>1 decimal place</option>
                  <option value={2}>2 decimal places</option>
                </select>
              </label>
            )}

            <div className={`${RESULT_INNER_SURFACE} p-4`}>
              <p className={`micro-label ${RESULT_LABEL}`}>Score Check</p>
              <p className={`mt-2 text-sm font-semibold ${RESULT_HEADING}`}>Configured Total: {scoreTotal}</p>
              <p className={`mt-2 text-xs ${RESULT_BODY}`}>CA components currently add up to {caComponentTotal}. Save only when the CA total matches the CA max score and the full total equals 100.</p>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
          <RowEditor
            title="Grading Scale"
            help="Each grade: the lowest score that earns it, the grade name, and a short remark."
            rows={gradeRows}
            onChange={applyGradeRows}
            disabled={!canManageSettings || saving}
            addLabel="Add grade"
            emptyRow={{ minScore: '', grade: '', remark: '' }}
            columns={[
              { key: 'minScore', label: 'From score', type: 'number', placeholder: '70' },
              { key: 'grade', label: 'Grade', placeholder: 'A' },
              { key: 'remark', label: 'Remark', placeholder: 'Excellent' },
            ]}
          />
            <BelowBand rows={gradeRows} onChange={applyGradeRows} disabled={!canManageSettings || saving} />
          </div>

          <RowEditor
            title="Rating Scale"
            help="Each rating: a number and what it means."
            rows={ratingRows}
            onChange={applyRatingRows}
            disabled={!canManageSettings || saving}
            addLabel="Add rating"
            emptyRow={{ value: '', label: '' }}
            columns={[
              { key: 'value', label: 'Value', type: 'number', placeholder: '5' },
              { key: 'label', label: 'Means', placeholder: 'Excellent' },
            ]}
          />
        </div>

        <RowEditor
          title="CA Components"
          help={`Each CA piece: its name and how many marks it is worth. They must add up to the CA max score (currently ${toNumber(form.caMaxScore, 40)}); right now they total ${caComponentTotal}.`}
          rows={caRows}
          onChange={applyCaRows}
          disabled={!canManageSettings || saving}
          addLabel="Add CA component"
          emptyRow={{ label: '', maxScore: '' }}
          columns={[
            { key: 'label', label: 'Name', placeholder: 'Test 1' },
            { key: 'maxScore', label: 'Marks', type: 'number', placeholder: '20' },
          ]}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <RowEditor
            title="Affective Scale"
            help="Each level: a number and what it means (e.g. 5 = Excellent)."
            rows={affectiveRows}
            onChange={applyAffectiveRows}
            disabled={!canManageSettings || saving}
            addLabel="Add level"
            emptyRow={{ value: '', label: '' }}
            columns={[
              { key: 'value', label: 'Value', type: 'number', placeholder: '5' },
              { key: 'label', label: 'Means', placeholder: 'Excellent' },
            ]}
          />

          <div className="space-y-4">
            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Affective Areas</span>
              <input
                type="text"
                disabled={!canManageSettings || saving}
                value={form.affectiveDomainsText}
                onChange={event => setForm(current => ({ ...current, affectiveDomainsText: event.target.value }))}
                className={`mt-2 ${RESULT_INPUT}`}
              />
              <p className={`text-xs mt-2 ${RESULT_BODY}`}>Comma-separated, up to 8 areas.</p>
            </label>

            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Rating Areas</span>
              <input
                type="text"
                disabled={!canManageSettings || saving}
                value={form.ratingDomainsText}
                onChange={event => setForm(current => ({ ...current, ratingDomainsText: event.target.value }))}
                className={`mt-2 ${RESULT_INPUT}`}
              />
            </label>
          </div>
        </div>

        <label className="block">
          <span className={`micro-label ${RESULT_LABEL}`}>Affective Write-up Guide</span>
          <textarea
            rows={4}
            disabled={!canManageSettings || saving}
            value={form.affectiveWriteUp}
            onChange={event => setForm(current => ({ ...current, affectiveWriteUp: event.target.value }))}
            className={`mt-2 ${RESULT_INPUT}`}
          />
        </label>

        <section className={`${RESULT_INNER_SURFACE} p-4 space-y-4`}>
          <div>
            <p className={`micro-label ${RESULT_LABEL}`}>Document Branding</p>
            <p className={`text-xs mt-2 ${RESULT_BODY}`}>School name and logo now come from School Branding settings. Result settings only control the report title and color accents.</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`${RESULT_INNER_SURFACE} p-4 flex items-center gap-4`}>
              {form.brandingLogoUrl ? (
                <img
                  src={form.brandingLogoUrl}
                  alt={form.brandingSchoolName || 'School branding logo'}
                  className="h-16 w-16 rounded-2xl object-contain border border-white/10 bg-white/10 p-2"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-dashed border-white/10 text-xs text-slate-400">
                  No logo
                </div>
              )}
              <div>
                <p className={`micro-label ${RESULT_LABEL}`}>School Branding Source</p>
                <p className={`mt-2 text-sm font-semibold ${RESULT_HEADING}`}>{form.brandingSchoolName || 'School Branding settings'}</p>
                <p className={`mt-2 text-xs ${RESULT_BODY}`}>{form.brandingLogoUrl ? 'Logo is pulled from School Branding settings.' : 'Add a logo in School Branding settings to show it on result records.'}</p>
              </div>
            </div>

            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Report Title</span>
              <input
                type="text"
                disabled={!canManageSettings || saving}
                value={form.brandingReportTitle}
                onChange={event => setForm(current => ({ ...current, brandingReportTitle: event.target.value }))}
                className={`mt-2 ${RESULT_INPUT}`}
              />
            </label>
            {[
              ['brandingMotto', 'School motto (letterhead)', 'e.g. Knowledge and Character'],
              ['brandingAddress', 'Address and phone (letterhead)', 'e.g. 12 School Road, Owerri · 0803 000 0000'],
              ['brandingSealUrl', 'Seal or stamp image link (optional)', 'Leave empty to use the drawn seal with your school name'],
            ].map(([key, label, placeholder]) => (
              <label key={key} className="block">
                <span className={`micro-label ${RESULT_LABEL}`}>{label}</span>
                <input type="text" disabled={!canManageSettings || saving} value={form[key]} placeholder={placeholder}
                  onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} className={`mt-2 ${RESULT_INPUT}`} />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Primary Color</span>
              <div className={`mt-2 flex items-center gap-3 px-3 py-2 ${RESULT_INNER_SURFACE}`}>
                <input
                  type="color"
                  disabled={!canManageSettings || saving}
                  value={form.brandingPrimaryColor}
                  onChange={event => setForm(current => ({ ...current, brandingPrimaryColor: event.target.value }))}
                  className="h-10 w-12 rounded-lg bg-transparent"
                />
                <span className={`text-sm ${RESULT_BODY}`}>{form.brandingPrimaryColor}</span>
              </div>
            </label>

            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Accent Color</span>
              <div className={`mt-2 flex items-center gap-3 px-3 py-2 ${RESULT_INNER_SURFACE}`}>
                <input
                  type="color"
                  disabled={!canManageSettings || saving}
                  value={form.brandingAccentColor}
                  onChange={event => setForm(current => ({ ...current, brandingAccentColor: event.target.value }))}
                  className="h-10 w-12 rounded-lg bg-transparent"
                />
                <span className={`text-sm ${RESULT_BODY}`}>{form.brandingAccentColor}</span>
              </div>
            </label>
          </div>
        </section>
        </>
        )}

        {canManageSettings && (
          <div className="space-y-3">
            {/* The live checklist is the most actionable, so it takes priority; a server-only
                rejection shows next, and the success note only when everything is clear. */}
            {validationIssues.length > 0 ? (
              <div className="rounded-2xl border border-amber-300/45 bg-amber-100/70 px-4 py-3 text-sm text-[#800020] dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100">
                <p className="font-bold">Finish these before the settings can save:</p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {validationIssues.map(issue => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </div>
            ) : saveError ? (
              <div className="rounded-2xl border border-rose-300/40 bg-rose-100/70 px-4 py-3 text-sm font-semibold text-[#800020] dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-200">
                {saveError}
              </div>
            ) : saveMessage ? (
              <div className="rounded-2xl border border-emerald-300/40 bg-emerald-100/70 px-4 py-3 text-sm font-semibold text-[#1a5c38] dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                {saveMessage}
              </div>
            ) : null}
            <button
              type="submit"
              disabled={saving}
              className={RESULT_BUTTON}
            >
              {saving ? 'Saving settings...' : 'Save Result Settings'}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
