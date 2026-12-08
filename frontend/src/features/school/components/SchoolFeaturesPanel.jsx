import React, { useEffect, useMemo, useState } from 'react';
import { fetchSchoolModules, saveSchoolModules } from '../../../shared/hooks/useSchoolModules';

// Settings → Features: the Owner or Head of School choose the features the school uses. A school
// that only wants school fees turns the rest off, and turns features on as it grows. People,
// classes, sessions and settings are always on. Nothing is deleted when a feature is turned off.

const CARD = 'rounded-2xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
const SECONDARY = 'rounded-full border border-[#191970] px-4 py-2 text-sm font-bold text-[#191970] disabled:opacity-60 dark:border-indigo-300 dark:text-indigo-200';

export default function SchoolFeaturesPanel() {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetchSchoolModules().then(result => { setData(result); setDraft(Object.fromEntries((result?.modules || []).map(m => [m.key, m.on]))); }).catch(err => setError(err.message));
  }, []);

  const groups = useMemo(() => {
    const map = new Map();
    for (const module of data?.modules || []) map.set(module.group, [...(map.get(module.group) || []), module]);
    return [...map.entries()];
  }, [data]);
  const changed = (data?.modules || []).some(m => Boolean(draft[m.key]) !== m.on);
  const onCount = Object.values(draft).filter(Boolean).length;
  const setAll = value => setDraft(Object.fromEntries((data?.modules || []).map(m => [m.key, m.key === 'hostel' ? Boolean(draft.hostel) && value : value])));

  async function save() {
    setBusy(true); setMessage(''); setError('');
    try {
      const result = await saveSchoolModules(draft);
      setData(result);
      setMessage('Saved. Every sidebar in the school now shows only the features that are on. Nothing was deleted: turning a feature back on brings it back as it was.');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  if (error && !data) return <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p>;
  if (!data) return <p className="text-sm text-slate-700 dark:text-slate-200">Loading…</p>;
  return (
    <section className="space-y-4" aria-label="School features">
      <div className={CARD}>
        <p className="text-lg font-black text-[#191970] dark:text-white">Features this school uses</p>
        <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">
          Turn off what the school does not need — a school that only wants school fees can turn everything else off — and turn features on as the school grows.
          A feature that is off leaves everyone’s sidebar (staff, parents and students). People, classes, sessions and settings are always on. Nothing is deleted.
        </p>
        {data.editable ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={SECONDARY} disabled={busy} onClick={() => setAll(true)}>Turn everything on</button>
            <button type="button" className={SECONDARY} disabled={busy} onClick={() => setAll(false)}>Turn everything off</button>
          </div>
        ) : <p className="mt-2 text-sm font-bold text-slate-700 dark:text-slate-200">Only the Owner or Head of School change these.</p>}
      </div>
      {groups.map(([group, modules]) => (
        <fieldset key={group} className={CARD}>
          <legend className="px-1 text-sm font-black uppercase tracking-wide text-[#8a6a2f] dark:text-[#c9a96e]">{group}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {modules.map(module => (
              <label key={module.key} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-white/10">
                <input type="checkbox" className="mt-1" checked={Boolean(draft[module.key])} disabled={!data.editable || busy} onChange={event => setDraft(current => ({ ...current, [module.key]: event.target.checked }))} />
                <span>
                  <span className="block text-sm font-bold">{module.label}</span>
                  <span className="block text-xs text-slate-700 dark:text-slate-300">{module.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {data.editable ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={PRIMARY} disabled={busy || !changed} onClick={save}>{busy ? 'Saving…' : 'Save features'}</button>
          <span className="text-sm text-slate-700 dark:text-slate-200">{onCount} of {data.modules.length} on</span>
        </div>
      ) : null}
      {message ? <p role="status" className="rounded-xl bg-emerald-100 px-3 py-2 text-sm font-bold text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100">{message}</p> : null}
      {error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
    </section>
  );
}
