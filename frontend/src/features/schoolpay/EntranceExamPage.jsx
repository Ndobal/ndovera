import React, { useEffect, useRef, useState } from 'react';
import { handInEntranceExam, openEntranceExam } from './schoolPayApi';
import { ALERT, CARD, FIELD, HEADING, LABEL, MUTED, NOTICE, PRIMARY, SUBHEADING } from './ui';

// The entrance exam, written at the school (/entrance-exam): the child types the code the school
// gives them, answers the multiple-choice questions before the clock runs out and hands in. It is
// marked at once on the server; the child is not shown the mark. Answers are kept on this device
// as they are chosen, so a refresh loses nothing.

const SHELL = 'min-h-screen bg-slate-50 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100';
const saved = code => { try { return JSON.parse(localStorage.getItem(`ndv.entranceExam.${code}`) || '{}'); } catch { return {}; } };

function clock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export default function EntranceExamPage() {
  const [code, setCode] = useState('');
  const [exam, setExam] = useState(null);
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const handedIn = useRef(false);

  async function open(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const clean = code.trim().toUpperCase();
      const result = await openEntranceExam(clean);
      setCode(clean);
      setAnswers(saved(clean));
      setExam(result);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  function choose(questionId, option) {
    setAnswers(current => {
      const next = { ...current, [questionId]: option };
      try { localStorage.setItem(`ndv.entranceExam.${code}`, JSON.stringify(next)); } catch { /* full storage: answers stay in memory */ }
      return next;
    });
  }

  async function handIn(auto = false) {
    if (handedIn.current) return;
    if (!auto && exam.questions.some(q => answers[q.id] === undefined) && !window.confirm('Some questions are not answered. Hand in anyway?')) return;
    handedIn.current = true;
    setBusy(true);
    try {
      const result = await handInEntranceExam(code, answers);
      try { localStorage.removeItem(`ndv.entranceExam.${code}`); } catch { /* nothing to clear */ }
      setDone(result.message);
    } catch (err) { handedIn.current = false; setError(`${err.message} Your answers are kept on this device — press Hand in again.`); } finally { setBusy(false); }
  }

  const endsAt = exam ? Date.parse(exam.endsAt) : 0;
  useEffect(() => {
    if (!exam || done) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [exam, done]);
  useEffect(() => {
    if (exam && !done && endsAt && now >= endsAt) handIn(true);
  });

  const answered = exam ? exam.questions.filter(q => answers[q.id] !== undefined).length : 0;

  return (
    <main className={SHELL}>
      <div className="mx-auto max-w-3xl space-y-4">
        <h1 className={HEADING}>{exam ? `${exam.schoolName} — entrance exam` : 'Entrance exam'}</h1>
        {error ? <p role="alert" className={ALERT}>{error}</p> : null}
        {done ? <p role="status" className={NOTICE}>{done}</p> : !exam ? (
          <form className={`${CARD} space-y-3`} onSubmit={open}>
            <p className={MUTED}>Type the exam code the teacher gave you.</p>
            <label className={LABEL}>Exam code<input className={`${FIELD} font-mono text-lg uppercase tracking-widest`} value={code} maxLength={9} autoComplete="off" onChange={event => setCode(event.target.value)} required /></label>
            <button type="submit" className={PRIMARY} disabled={busy}>{busy ? 'Opening…' : 'Start the exam'}</button>
          </form>
        ) : (
          <>
            <section className={`${CARD} sticky top-2 z-10 flex flex-wrap items-center justify-between gap-2`}>
              <span className="font-bold">{exam.studentName} · {exam.desiredClass}</span>
              <span className="font-bold">{answered} of {exam.questions.length} answered</span>
              <span role="timer" className="rounded-full bg-[#191970] px-3 py-1 font-mono font-bold text-white dark:bg-indigo-600">{clock(endsAt - now)} left</span>
            </section>
            {exam.instructions ? <p className={`${CARD} whitespace-pre-line`}>{exam.instructions}</p> : null}
            <ol className="space-y-3">
              {exam.questions.map((question, index) => (
                <li key={question.id} className={CARD}>
                  <fieldset>
                    <legend className={SUBHEADING}>{index + 1}. <span className="whitespace-pre-line">{question.text}</span></legend>
                    <div className="mt-2 space-y-1">
                      {question.options.map((option, optionIndex) => (
                        <label key={optionIndex} className="flex items-center gap-2 rounded-xl px-2 py-1 text-sm text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800">
                          <input type="radio" name={question.id} checked={answers[question.id] === optionIndex} onChange={() => choose(question.id, optionIndex)} />
                          <span>{String.fromCharCode(65 + optionIndex)}. {option}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </li>
              ))}
            </ol>
            <button type="button" className={PRIMARY} disabled={busy} onClick={() => handIn(false)}>{busy ? 'Handing in…' : 'Hand in'}</button>
          </>
        )}
      </div>
    </main>
  );
}
