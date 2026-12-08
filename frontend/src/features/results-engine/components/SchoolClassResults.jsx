import React, { useCallback, useEffect, useState } from 'react';
import { getClasses, getResultOverview } from '../../school/services/schoolApi';
import ResultAdminConsole from './ResultAdminConsole';
import TeacherCAScoreSheet from './TeacherCAScoreSheet';

// Academics for the Head of School and Owner: every class, and each class's CA
// score sheet — the one record of CA, exam scores and the profile (behaviour,
// affective) entries that results are prepared from. Teachers enter scores on the
// same sheet from their own dashboard; this page lets leadership open any class to
// view, enter or supervise, following the result cycle (entry → submitted → published).
// The results analytics and settings stay below, unchanged.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-[#b5e3f4] p-5 dark:border-white/10 dark:bg-slate-900/40';
// Each class card shows where its results are at a glance: white = no scores, orange = scores
// being entered, blue = submitted for approval, green = approved (or published).
const STATUS = {
  none: ['No scores yet', 'bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-100', 'border-slate-200 bg-white dark:border-white/10 dark:bg-slate-900'],
  draft: ['Entering scores', 'bg-orange-200 text-orange-950 dark:bg-orange-800 dark:text-orange-50', 'border-orange-300 bg-orange-100 dark:border-orange-700 dark:bg-orange-950'],
  submitted: ['Submitted — awaiting approval', 'bg-blue-200 text-blue-950 dark:bg-blue-800 dark:text-blue-50', 'border-blue-300 bg-blue-100 dark:border-blue-700 dark:bg-blue-950'],
  approved: ['Approved — waiting to be published', 'bg-emerald-200 text-emerald-950 dark:bg-emerald-800 dark:text-emerald-50', 'border-emerald-300 bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950'],
  published: ['Published', 'bg-emerald-200 text-emerald-950 dark:bg-emerald-800 dark:text-emerald-50', 'border-emerald-300 bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950'],
};
const stageOf = batch => {
  if (!batch?.status) return 'none';
  if (batch.status === 'submitted' && batch.approvedAt) return 'approved';
  return STATUS[batch.status] ? batch.status : 'none';
};

const readClassId = () => {
  try { return new URLSearchParams(window.location.search).get('classId') || ''; } catch { return ''; }
};
const TABS = [
  ['sheets', 'C.A. Score Sheet'],
  ['control', 'Result Control'],
  ['administration', 'Administration'],
  ['upload', 'Result Upload'],
  ['analysis', 'Result Analysis'],
];
const readTab = () => {
  try { const tab = new URLSearchParams(window.location.search).get('tab') || 'sheets'; return TABS.some(([key]) => key === tab) ? tab : 'sheets'; } catch { return 'sheets'; }
};

export default function SchoolClassResults({ analyticsMode = 'hos', roleTitle = 'Head of School Dashboard' }) {
  const [classes, setClasses] = useState(null);
  const [batches, setBatches] = useState([]);
  const [classId, setClassId] = useState(readClassId);
  const [tab, setTab] = useState(readTab);
  const [error, setError] = useState('');

  useEffect(() => {
    getClasses().then(data => setClasses(data?.classes || data || [])).catch(err => { setClasses([]); setError(err.message); });
    getResultOverview().then(data => setBatches(data?.batches || [])).catch(() => setBatches([]));
  }, []);

  // The open class is kept in the address (…/academics?classId=…), so refresh and Back work.
  const open = useCallback(next => {
    setClassId(next);
    try {
      const url = new URL(window.location.href);
      if (next) url.searchParams.set('classId', next); else url.searchParams.delete('classId');
      window.history.pushState({}, '', url.toString());
    } catch { /* address bar update is optional */ }
  }, []);
  // The open tab is kept in the address too (…/academics?tab=analysis).
  const openTab = useCallback(next => {
    setTab(next);
    setClassId('');
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('classId');
      if (next && next !== 'sheets') url.searchParams.set('tab', next); else url.searchParams.delete('tab');
      window.history.pushState({}, '', url.toString());
    } catch { /* address bar update is optional */ }
  }, []);
  useEffect(() => {
    const onPop = () => { setClassId(readClassId()); setTab(readTab()); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const nameOf = item => [item?.name, item?.arm].filter(Boolean).join(' ') || item?.className || 'Class';
  // The latest batch per class (newest session/term first, as the server lists them).
  const latest = new Map();
  for (const batch of batches) if (batch?.classId && !latest.has(batch.classId)) latest.set(batch.classId, batch);

  const tabBar = (
    <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-8">
      <div className="flex gap-1 overflow-x-auto rounded-2xl border border-[#c9a96e]/40 bg-white/80 p-1 dark:border-white/10 dark:bg-slate-900/60" role="tablist" aria-label="Academics">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => openTab(key)}
            className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-bold transition ${tab === key ? 'bg-[#191970] text-white shadow' : 'text-[#191970] hover:bg-[#191970]/5 dark:text-slate-200'}`}>{label}</button>
        ))}
      </div>
    </div>
  );

  if (tab !== 'sheets') {
    return (
      <div className="space-y-4 pb-8">
        {tabBar}
        <div className="mx-auto max-w-7xl px-4 sm:px-8">
          <ResultAdminConsole key={tab} view={tab} analyticsMode={analyticsMode} roleTitle={roleTitle} />
        </div>
      </div>
    );
  }

  if (classId) {
    const current = (classes || []).find(item => String(item.id) === String(classId));
    return (
      <div className="space-y-3">
        {tabBar}
        <div className="mx-auto max-w-7xl px-4 sm:px-8">
          <button type="button" onClick={() => open('')} className="rounded-xl border border-[#c9a96e]/50 bg-white px-4 py-2 text-sm font-bold text-[#800020]">← All classes</button>
        </div>
        <TeacherCAScoreSheet key={classId} dashboardLabel={`${roleTitle} · ${current ? nameOf(current) : 'Class'}`} fixedClassId={classId} fixedClassName={current ? nameOf(current) : ''} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {tabBar}
      <div className="mx-auto max-w-7xl space-y-4 px-4 sm:px-8">
        <section className={CARD} aria-label="Classes">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#800020] dark:text-[#c9a96e]">Academics</p>
          <h1 className="text-2xl font-black text-[#800000] dark:text-white">Class score sheets</h1>
          <p className="mt-1 text-sm text-[#191970] dark:text-slate-300">Open a class to see its CA score sheet — CA, exam scores and the behaviour and affective records results are prepared from. Teachers enter their subjects' scores on the same sheet; exam scores from Ndovera exams arrive here when teachers post them.</p>
          <ul className="mt-2 flex flex-wrap gap-2 text-xs font-bold" aria-label="Colour key">
            {[['none', 'No scores'], ['draft', 'Entering scores'], ['submitted', 'Submitted for approval'], ['approved', 'Approved']].map(([key, text]) => (
              <li key={key} className={`rounded-full border px-2.5 py-0.5 text-slate-900 dark:text-slate-100 ${STATUS[key][2]}`}>{text}</li>
            ))}
          </ul>
          {error && <p role="alert" className="mt-2 text-sm font-semibold text-rose-700">{error}</p>}
          {!classes ? <p role="status" className="mt-3 text-sm">Loading classes…</p> : !classes.length ? <p className="mt-3 text-sm">No classes yet.</p> : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {classes.map(item => {
                const batch = latest.get(String(item.id));
                const [label, tone, card] = STATUS[stageOf(batch)];
                return (
                  <button key={item.id} type="button" onClick={() => open(String(item.id))} className={`rounded-2xl border p-4 text-left text-[#191970] shadow-sm hover:ring-2 hover:ring-[#800020]/30 dark:text-slate-100 ${card}`}>
                    <span className="block text-lg font-black text-[#800000] dark:text-white">{nameOf(item)}</span>
                    {item.classTeacherName ? <span className="block text-xs">Class teacher: {item.classTeacherName}</span> : null}
                    <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${tone}`}>{label}</span>
                    {batch?.termName ? <span className="ml-1 text-[11px]">{batch.sessionName} · {batch.termName}</span> : null}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
