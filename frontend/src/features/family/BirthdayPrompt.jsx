import React, { useState } from 'react';
import { saveBirthday } from './familyPrompts';

// Opening a child's result asks for their date of birth when the school has none, so ages work
// themselves out from then on. It never hides the result: "Not now" closes it until next time.
export default function BirthdayPrompt({ students = [], activeStudentId = '', self = false }) {
  const student = students.find(s => s.id === activeStudentId) || students[0];
  const [closed, setClosed] = useState({});
  const [saved, setSaved] = useState({});
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!student || !student.needsBirthday || closed[student.id] || saved[student.id] === 'gone') return null;
  const first = String(student.name || '').split(' ')[0] || 'your child';
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { await saveBirthday(student.id, date); setSaved(current => ({ ...current, [student.id]: 'yes' })); setDate(''); setTimeout(() => setSaved(current => ({ ...current, [student.id]: 'gone' })), 2500); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} aria-label="Date of birth" className="rounded-3xl border border-[#c9a96e]/50 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100">
      {saved[student.id] === 'yes' ? <p role="status" className="text-sm font-bold text-emerald-900 dark:text-emerald-200">Thank you. Saved.</p> : (
        <>
          <p className="font-black">{self ? 'What is your date of birth?' : `What is ${first}’s date of birth?`}</p>
          <p className="text-sm text-slate-700 dark:text-slate-300">The school does not have it yet. Results will show {self ? 'your' : 'the child’s'} age from now on.</p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">Date of birth
              <input type="date" required value={date} max={new Date().toISOString().slice(0, 10)} onChange={event => setDate(event.target.value)}
                className="mt-1 block rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white" />
            </label>
            <button disabled={busy} className="rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600">Save</button>
            <button type="button" onClick={() => setClosed(current => ({ ...current, [student.id]: true }))} className="rounded-full border border-[#191970] px-4 py-2 text-sm font-bold text-[#191970] dark:border-indigo-300 dark:text-indigo-200">Not now</button>
          </div>
          {error ? <p role="alert" className="mt-2 text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
        </>
      )}
    </form>
  );
}
