import React, { useEffect, useState } from 'react';
import { promptTermFeePayment } from '../../subscription/termFeePrompt';
import { bulkPublishResults, cancelResultsBulkJob, getResultsBulkJobs, retryResultsBulkJob } from '../../school/services/schoolApi';
import { askConfirm } from '../../../shared/components/AppDialog';

// Publishing approved results: the whole school (every approved class) or chosen classes, now
// or at a date and time the school picks. It runs in the background (it survives leaving the
// page); a scheduled publish can be cancelled, and a class whose approval is withdrawn by then is
// left out. Classes not approved (or not handed in) are never published.
const pad = n => String(n).padStart(2, '0');
const localInput = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
const when = iso => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function ResultsDistributeBanner({ session = '', term = '', approvedCount = 0, waitingCount = 0, approvedClasses = [] }) {
  const [jobs, setJobs] = useState([]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [scope, setScope] = useState('all');
  const [chosen, setChosen] = useState([]);
  const [timing, setTiming] = useState('now');
  const [at, setAt] = useState(() => localInput(new Date(Date.now() + 86400_000)));
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try { const d = await getResultsBulkJobs(); if (active) setJobs(d.jobs || []); return (d.jobs || []).some(j => j.status === 'pending' || j.status === 'processing'); } catch { return false; }
    }
    // A scheduled publish is checked every 30 seconds like any idle state (no faster polling).
    // Poll quickly only while a job is running; otherwise every 30 seconds (each poll reads the database).
    let t;
    const tick = async () => {
      const busy = await load();
      if (active) t = setTimeout(tick, busy ? 5000 : 30000);
    };
    tick();
    return () => { active = false; clearTimeout(t); };
  }, [reloadKey]);

  const count = scope === 'all' ? approvedCount : chosen.length;
  async function distribute() {
    const classes = `${count} class${count === 1 ? '' : 'es'}`;
    const scheduled = timing === 'later';
    const publishAt = scheduled ? new Date(at) : null;
    if (scheduled && (!publishAt || Number.isNaN(publishAt.getTime()) || publishAt.getTime() <= Date.now() + 60_000)) { setError('Choose a time in the future.'); return; }
    if (!await askConfirm(scheduled
      ? `Publish the approved results of ${classes} for ${term || 'this term'} on ${when(publishAt.toISOString())}? You can cancel it before then.`
      : `Publish the approved results of ${classes} for ${term || 'this term'} to students and parents now? It runs in the background.`)) return;
    setStarting(true); setError(''); setNotice('');
    try {
      const result = await bulkPublishResults({ session, term, ...(scope === 'chosen' ? { classIds: chosen } : {}), ...(scheduled ? { publishAt: publishAt.toISOString() } : {}) });
      setNotice(result?.message || ''); setChosen([]); setReloadKey(k => k + 1);
    }
    catch (e) { setError(e.message || 'Could not start distribution.'); promptTermFeePayment(e); }
    finally { setStarting(false); }
  }

  async function cancel(id) {
    if (!await askConfirm('Cancel this scheduled publish? Nothing will be published.')) return;
    try { await cancelResultsBulkJob(id); setReloadKey(k => k + 1); } catch (e) { setError(e.message || 'Could not cancel.'); }
  }

  async function retry(id) { try { await retryResultsBulkJob(id); } catch { /* ignore */ } }

  const recent = jobs.filter(j => {
    if (j.status === 'pending' || j.status === 'processing' || j.status === 'scheduled') return true;
    return Date.now() - new Date(j.createdAt || 0).getTime() < 1000 * 60 * 60 * 24;
  }).slice(0, 3);
  const names = ids => (ids || []).map(id => approvedClasses.find(c => c.classId === id)?.className).filter(Boolean);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c9a96e]/40 bg-[#b5e3f4] p-4 dark:border-white/10 dark:bg-slate-900/40">
        <div>
          <p className="text-sm font-black text-[#191970] dark:text-slate-100">Publish approved results{term ? ` · ${term}` : ''}</p>
          <p className="text-xs text-[#191970] dark:text-slate-300">{approvedCount} class{approvedCount === 1 ? '' : 'es'} approved and ready{waitingCount ? ` · ${waitingCount} handed in, waiting for your approval` : ''}. Only approved classes are published; it keeps going after you leave or go offline.</p>
        </div>
      </div>
      <div className="grid gap-3 rounded-2xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 sm:grid-cols-2 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" aria-label="Publish results">
        <fieldset>
          <legend className="text-xs font-bold text-slate-700 dark:text-slate-200">Which classes</legend>
          <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" name="publish-scope" checked={scope === 'all'} onChange={() => setScope('all')} /> Whole school (all {approvedCount} approved)</label>
          <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" name="publish-scope" checked={scope === 'chosen'} onChange={() => setScope('chosen')} disabled={!approvedClasses.length} /> Choose classes</label>
          {scope === 'chosen' ? (
            <div className="mt-2 grid max-h-48 grid-cols-2 gap-1 overflow-auto">
              {approvedClasses.map(c => (
                <label key={c.classId} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={chosen.includes(c.classId)} onChange={event => setChosen(current => (event.target.checked ? [...current, c.classId] : current.filter(id => id !== c.classId)))} />
                  {c.className}
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
        <fieldset>
          <legend className="text-xs font-bold text-slate-700 dark:text-slate-200">When</legend>
          <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" name="publish-timing" checked={timing === 'now'} onChange={() => setTiming('now')} /> Now</label>
          <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" name="publish-timing" checked={timing === 'later'} onChange={() => setTiming('later')} /> At a date and time</label>
          {timing === 'later' ? (
            <label className="mt-2 block text-xs font-bold text-slate-700 dark:text-slate-200">Publish on
              <input type="datetime-local" value={at} min={localInput(new Date())} onChange={event => setAt(event.target.value)} className="mt-1 block rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white" />
            </label>
          ) : null}
        </fieldset>
        <div className="sm:col-span-2">
          <button type="button" onClick={distribute} disabled={starting || !count} className="rounded-2xl bg-[#1a5c38] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#154a2e] disabled:opacity-60">
            {starting ? 'Starting…' : `${timing === 'later' ? 'Schedule' : 'Publish'} ${count} approved`}
          </button>
        </div>
      </div>
      {notice ? <p role="status" className="text-sm font-bold text-emerald-900 dark:text-emerald-200">{notice}</p> : null}
      {error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
      {recent.map(job => {
        const active = job.status === 'pending' || job.status === 'processing';
        if (job.status === 'scheduled') {
          const list = names(job.classIds);
          return (
            <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c9a96e]/40 bg-white p-4 dark:border-white/10 dark:bg-slate-900">
              <div>
                <p className="text-sm font-bold text-[#191970] dark:text-slate-100">Scheduled: {job.total} class{job.total === 1 ? '' : 'es'} publish {when(job.publishAt)}</p>
                {list.length ? <p className="text-xs text-slate-700 dark:text-slate-300">{list.join(', ')}</p> : null}
              </div>
              <button type="button" onClick={() => cancel(job.id)} className="shrink-0 rounded-xl border border-rose-700 px-3 py-1.5 text-xs font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200">Cancel</button>
            </div>
          );
        }
        const pct = job.total ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0;
        return (
          <div key={job.id} className="rounded-2xl border border-[#c9a96e]/40 bg-[#ade1f4] p-4 dark:border-white/10 dark:bg-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-bold text-[#191970] dark:text-slate-100">{active ? '⏳ Distributing results' : job.failed > 0 ? '⚠️ Distribution finished with some failures' : '✓ Results distributed'} — {job.message}</p>
              {!active && job.failed > 0 ? <button type="button" onClick={() => retry(job.id)} className="shrink-0 rounded-xl bg-[#800020] px-3 py-1.5 text-xs font-bold text-white">Retry {job.failed} classes</button> : null}
            </div>
            {active ? <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/50"><div className="h-full bg-[#1a5c38] transition-all duration-500" style={{ width: `${pct}%` }} /></div> : null}
            <p className="mt-1 text-xs text-[#4a5578] dark:text-slate-400">{job.processed}/{job.total} classes · {job.published} student results published · {job.failed} failed</p>
          </div>
        );
      })}
    </div>
  );
}
