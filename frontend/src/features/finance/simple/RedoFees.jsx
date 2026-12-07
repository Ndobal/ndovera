import React, { useEffect, useState } from 'react';
import { getFeeRedo, listFeeRedos, naira, runFeeRedo, startFeeRedo } from './simpleFeesApi';

// Redo a term's fees: when the wrong fees went to the whole school or some classes, every billed
// student's fee lines are rebuilt from the fees as they are now. Parents see one clean invoice;
// the old lines, the payments moved across and every discount kept or dropped stay on record.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-5 text-[#191970] dark:border-white/10 dark:bg-slate-900/40 dark:text-slate-100';
const BTN = 'rounded-2xl px-4 py-2 text-sm font-bold disabled:opacity-50';
const PRIMARY = `${BTN} bg-[#1a5c38] text-white hover:bg-[#154a2e]`;
const SECONDARY = `${BTN} border border-[#c9a96e]/50 bg-white text-[#800020] dark:bg-slate-800 dark:text-[#c9a96e]`;

export default function RedoFees({ term, classes, onDone }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(() => new Set());
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState({ text: '', tone: 'ok' });
  const [redos, setRedos] = useState([]);
  const [detail, setDetail] = useState(null);

  async function refresh() {
    try { setRedos((await listFeeRedos(term.id)).redos || []); } catch { setRedos([]); }
  }
  useEffect(() => { refresh(); }, [term.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function carryOn(redo) {
    setBusy(true); setProgress(redo); setMessage({ text: '', tone: 'ok' });
    try {
      const finished = await runFeeRedo(redo, term.id, setProgress);
      setMessage({ text: `Done. ${finished.total} student account(s) now show the right fees as one clean invoice. The old lines are kept in the record.`, tone: 'ok' });
      setOpen(false); setReason(''); setChosen(new Set());
      onDone?.();
    } catch (error) {
      setMessage({ text: `${error.message} Nothing was half-changed: press "Carry on" to finish the rest.`, tone: 'error' });
    } finally { setBusy(false); setProgress(null); refresh(); }
  }

  async function start() {
    setBusy(true); setMessage({ text: '', tone: 'ok' });
    try {
      const { redo } = await startFeeRedo({ termId: term.id, classIds: [...chosen], reason });
      await carryOn(redo);
    } catch (error) {
      setMessage({ text: error.message, tone: 'error' });
      setBusy(false);
    }
  }

  async function show(redo) {
    try { setDetail(await getFeeRedo(redo.id, term.id)); } catch (error) { setMessage({ text: error.message, tone: 'error' }); }
  }

  const running = redos.find(redo => redo.status === 'running');
  const toggle = classId => setChosen(previous => { const next = new Set(previous); if (next.has(classId)) next.delete(classId); else next.add(classId); return next; });

  return (
    <section className={`${CARD} space-y-3`} aria-label="Redo fees">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 text-lg font-black text-[#800000] dark:text-[#c9a96e]">Redo fees</h3>
        {!open && !running && <button type="button" className={SECONDARY} onClick={() => setOpen(true)}>Wrong fees sent? Redo them</button>}
      </div>
      <p className="text-sm">
        First correct the fees in the table above and publish. Then redo: each student&apos;s {term.name} fee lines are rebuilt at the corrected fees, so parents see one clean invoice.
        Payments already made, discounts and scholarships are carried across; corrections made for the wrong fees are dropped. Nothing is deleted: the old lines stay in the record.
      </p>
      {running && !busy && (
        <p className="rounded-xl bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-950">
          A redo stopped part-way ({running.done} of {running.total} students done).{' '}
          <button type="button" className="underline" onClick={() => carryOn(running)}>Carry on</button>
        </p>
      )}
      {open && (
        <div className="space-y-3 rounded-2xl border border-[#c9a96e]/40 p-3">
          <p className="text-sm font-bold">Which classes? <span className="font-normal">(none ticked: the whole school)</span></p>
          <div className="flex flex-wrap gap-2">
            {classes.map(klass => (
              <label key={klass.id} className="flex items-center gap-1 rounded-xl border border-[#c9a96e]/40 px-2 py-1 text-sm">
                <input type="checkbox" checked={chosen.has(klass.id)} onChange={() => toggle(klass.id)} /> {klass.name}
              </label>
            ))}
          </div>
          <label className="block text-sm font-bold">
            Why are the fees being redone?
            <input className="mt-1 w-full rounded-xl border border-[#c9a96e]/45 bg-white px-3 py-2 text-sm font-normal text-[#191970]" value={reason} maxLength={300} placeholder="For example: wrong tuition sent to JSS 1" onChange={event => setReason(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} disabled={busy || reason.trim().length < 3} onClick={start}>
              {busy ? 'Redoing…' : `Redo ${chosen.size ? `${chosen.size} class${chosen.size === 1 ? '' : 'es'}` : 'the whole school'}`}
            </button>
            <button type="button" className={SECONDARY} disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
      {progress && <p role="status" className="text-sm font-semibold">Redoing fees… {progress.done} of {progress.total} students</p>}
      {message.text && <p role={message.tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-3 py-2 text-sm font-semibold ${message.tone === 'error' ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-900'}`}>{message.text}</p>}
      {redos.length > 0 && (
        <div>
          <p className="text-sm font-bold">Redos this term</p>
          <ul className="mt-1 space-y-1 text-sm">
            {redos.map(redo => (
              <li key={redo.id} className="flex flex-wrap items-center gap-2">
                <span>{new Date(redo.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {redo.createdBy || 'Someone'} · “{redo.reason}” · {redo.done}/{redo.total} students{redo.status === 'running' ? ' (not finished)' : ''}</span>
                <button type="button" className="text-xs font-bold text-[#800020] underline dark:text-[#c9a96e]" onClick={() => show(redo)}>What changed</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {detail && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#191970]/60 p-3" role="dialog" aria-modal="true" aria-label="What the redo changed">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 text-[#191970] shadow-2xl">
            <h2 className="text-lg font-black text-[#800000]">“{detail.redo.reason}”</h2>
            <table className="mt-3 w-full text-left text-sm">
              <thead><tr><th className="p-1">Student</th><th className="p-1">Class</th><th className="p-1 text-right">Before</th><th className="p-1 text-right">After</th><th className="p-1">Note</th></tr></thead>
              <tbody>
                {detail.students.map(student => (
                  <tr key={student.studentId} className="border-t border-slate-200 align-top">
                    <td className="p-1">{student.studentName || student.studentId}</td>
                    <td className="p-1">{student.className}</td>
                    <td className="p-1 text-right">{student.done ? naira(student.oldTotal) : '—'}</td>
                    <td className="p-1 text-right">{student.done ? naira(student.newTotal) : 'waiting'}</td>
                    <td className="p-1 text-xs">{student.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex justify-end"><button type="button" className={SECONDARY} onClick={() => setDetail(null)}>Close</button></div>
          </div>
        </div>
      )}
    </section>
  );
}
