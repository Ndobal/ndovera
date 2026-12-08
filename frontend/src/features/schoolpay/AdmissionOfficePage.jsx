import React, { useCallback, useEffect, useState } from 'react';
import {
  EXAM_MODE_LABELS, PAYMENT_LABELS, STATUS_LABELS, decideAcceptance, decideApplicationPayment, enrolApplication, getAdmissionDesk, getOfferQuote, makeOffer, naira,
  newAdmissionLink, openApplicationDocument, recordAcceptanceOnFees, saveAdmissionSettings, setApplicationStatus, setExamScore,
} from './schoolPayApi';
import { askConfirm, askText } from '../../shared/components/AppDialog';
import { admissionReceipt, printReceipt } from './receipt';
import { ALERT, BAD, CARD, CHIP, DANGER, FIELD, GOOD, HEADING, LABEL, MUTED, NOTICE, PAGE, PRIMARY, SECONDARY, SUBHEADING, WARN } from './ui';

// The admission office: the link parents fill the admission form from, the admission fee (the form
// is sent once it is paid: by a transfer the school confirms, or online to the school's own
// account), the entrance exam (each sent form gets a code; scores typed by the school or marked by
// Ndovera), documents parents send later, the offer of a place with its acceptance fee (a share of the
// class's term fees), and enrolment once that is paid, which opens the child's and parent's accounts.

const PAY_TONE = { none: CHIP, unpaid: WARN, claimed: WARN, paid: GOOD, rejected: BAD };
const FILTERS = [['', 'All'], ['pending', 'New'], ['payment', 'Payments to check'], ['awaiting_payment', 'Waiting for the fee'], ['offered', 'Offered a place'], ['waitlisted', 'Waiting list'], ['enrolled', 'Enrolled'], ['rejected', 'Not admitted']];
const ACCEPT_LABELS = { none: 'No acceptance fee', unpaid: 'Acceptance fee not paid', claimed: 'Says acceptance fee paid — check it', paid: 'Acceptance fee paid', rejected: 'Acceptance payment not found' };
const toCheck = app => app.paymentStatus === 'claimed' || app.acceptance?.status === 'claimed';
const blankQuestion = () => ({ text: '', options: ['', '', '', ''], answer: 0 });

function QuestionEditor({ questions, onChange }) {
  const set = (index, patch) => onChange(questions.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  return (
    <div className="space-y-3">
      {questions.map((q, index) => (
        <fieldset key={index} className="space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-white/10">
          <legend className={LABEL}>Question {index + 1}</legend>
          <label className={LABEL}>Question<textarea className={FIELD} rows={2} value={q.text} onChange={event => set(index, { text: event.target.value })} /></label>
          <div className="grid gap-2 sm:grid-cols-2">
            {q.options.map((option, optionIndex) => (
              <label key={optionIndex} className={LABEL}>Option {String.fromCharCode(65 + optionIndex)}
                <input className={FIELD} value={option} onChange={event => set(index, { options: q.options.map((o, i) => (i === optionIndex ? event.target.value : o)) })} />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className={LABEL}>Right answer
              <select className={FIELD} value={q.answer} onChange={event => set(index, { answer: Number(event.target.value) })}>
                {q.options.map((_, optionIndex) => <option key={optionIndex} value={optionIndex}>{String.fromCharCode(65 + optionIndex)}</option>)}
              </select>
            </label>
            {q.options.length < 6 ? <button type="button" className={SECONDARY} onClick={() => set(index, { options: [...q.options, ''] })}>Add an option</button> : null}
            <button type="button" className={DANGER} onClick={() => onChange(questions.filter((_, i) => i !== index))}>Remove</button>
          </div>
        </fieldset>
      ))}
      <button type="button" className={SECONDARY} onClick={() => onChange([...questions, blankQuestion()])}>Add a question</button>
    </div>
  );
}

function Settings({ data, onSaved, flash }) {
  const s = data.settings;
  const [form, setForm] = useState({
    open: s.open, feeNaira: String(s.feeNaira || ''), payBank: s.payBank, payOnline: s.payOnline, intro: s.intro,
    bank: s.bank.accountNumber ? s.bank : (data.feeBank ? { ...data.feeBank, note: '' } : s.bank),
    requiredDocs: (s.requiredDocs || []).join(', '), examMode: s.examMode || 'off', acceptancePercent: String(s.acceptancePercent ?? 0),
    exam: { instructions: s.exam?.instructions || '', durationMinutes: String(s.exam?.durationMinutes || 30), maxScore: String(s.exam?.maxScore || 100), passMark: String(s.exam?.passMark || ''), questions: s.exam?.questions || [] },
  });
  const [busy, setBusy] = useState(false);
  const setBank = key => event => setForm({ ...form, bank: { ...form.bank, [key]: event.target.value } });
  const setExam = patch => setForm({ ...form, exam: { ...form.exam, ...patch } });
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    try {
      onSaved(await saveAdmissionSettings({
        ...form, feeNaira: Number(form.feeNaira || 0), acceptancePercent: Number(form.acceptancePercent || 0), requiredDocs: form.requiredDocs.split(',').map(d => d.trim()).filter(Boolean),
        exam: { ...form.exam, durationMinutes: Number(form.exam.durationMinutes), maxScore: Number(form.exam.maxScore), passMark: Number(form.exam.passMark || 0), questions: form.examMode === 'online' ? form.exam.questions : undefined },
      }));
      flash('Saved.');
    } catch (err) { flash(err.message); } finally { setBusy(false); }
  }
  return (
    <form className="mt-3 space-y-4" onSubmit={save}>
      <label className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100"><input type="checkbox" checked={form.open} onChange={event => setForm({ ...form, open: event.target.checked })} /> Taking applications through the link</label>
      <label className={LABEL}>A word to parents on the form (optional)<textarea className={FIELD} rows={2} value={form.intro} onChange={event => setForm({ ...form, intro: event.target.value })} /></label>
      <fieldset className="space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-white/10">
        <legend className={SUBHEADING}>Admission fee</legend>
        <label className={LABEL}>Fee in naira (0 for none). Parents pay it to send the form.<input className={FIELD} inputMode="decimal" value={form.feeNaira} onChange={event => setForm({ ...form, feeNaira: event.target.value })} /></label>
        {Number(form.feeNaira) > 0 ? (
          <>
            <fieldset className="space-y-1">
              <legend className={LABEL}>Parents pay it</legend>
              <label className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-100"><input type="checkbox" checked={form.payOnline} disabled={!s.onlineReady} onChange={event => setForm({ ...form, payOnline: event.target.checked })} /> Online, confirmed by Flutterwave at once {s.onlineReady ? `(${s.onlineAccount})` : '— the Owner sets up online payments first (Online Payments)'}</label>
              <label className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-100"><input type="checkbox" checked={form.payBank} onChange={event => setForm({ ...form, payBank: event.target.checked })} /> Into the school’s bank account (they say “I have paid”, you confirm)</label>
            </fieldset>
            {form.payBank ? (
              <div className="grid gap-2 sm:grid-cols-3">
                <label className={LABEL}>Bank<input className={FIELD} value={form.bank.bankName} onChange={setBank('bankName')} /></label>
                <label className={LABEL}>Account name<input className={FIELD} value={form.bank.accountName} onChange={setBank('accountName')} /></label>
                <label className={LABEL}>Account number<input className={FIELD} inputMode="numeric" value={form.bank.accountNumber} onChange={setBank('accountNumber')} /></label>
              </div>
            ) : null}
          </>
        ) : null}
      </fieldset>
      <label className={LABEL}>Acceptance fee when you offer a place: % of the class’s fees for the term (0 for none). It goes on the child’s fees, and paying it opens their account.
        <input className={FIELD} inputMode="decimal" value={form.acceptancePercent} onChange={event => setForm({ ...form, acceptancePercent: event.target.value })} />
      </label>
      <label className={LABEL}>Documents to ask for, separated by commas (parents can send them later)
        <input className={FIELD} value={form.requiredDocs} placeholder="Birth certificate, Last report card, Passport photo" onChange={event => setForm({ ...form, requiredDocs: event.target.value })} />
      </label>
      <fieldset className="space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-white/10">
        <legend className={SUBHEADING}>Entrance exam</legend>
        <label className={LABEL}>How it is written
          <select className={FIELD} value={form.examMode} onChange={event => setForm({ ...form, examMode: event.target.value })}>
            {Object.entries(EXAM_MODE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {form.examMode !== 'off' ? (
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={LABEL}>Marked out of<input className={FIELD} inputMode="numeric" value={form.exam.maxScore} onChange={event => setExam({ maxScore: event.target.value })} /></label>
            <label className={LABEL}>Pass mark (optional)<input className={FIELD} inputMode="numeric" value={form.exam.passMark} onChange={event => setExam({ passMark: event.target.value })} /></label>
            {form.examMode === 'online' ? <label className={LABEL}>Minutes<input className={FIELD} inputMode="numeric" value={form.exam.durationMinutes} onChange={event => setExam({ durationMinutes: event.target.value })} /></label> : null}
          </div>
        ) : null}
        {form.examMode === 'online' ? (
          <>
            <label className={LABEL}>Instructions for the child (optional)<textarea className={FIELD} rows={2} value={form.exam.instructions} onChange={event => setExam({ instructions: event.target.value })} /></label>
            <QuestionEditor questions={form.exam.questions} onChange={questions => setExam({ questions })} />
          </>
        ) : null}
      </fieldset>
      <button type="submit" className={PRIMARY} disabled={busy}>Save</button>
    </form>
  );
}

function OfferForm({ app, classes, onChanged, flash, onClose }) {
  const [classId, setClassId] = useState(app.offer?.classId || classes.find(k => k.label === app.desiredClass)?.id || '');
  const [quote, setQuote] = useState(null);
  // The fees offered, line by line as in the fee table: these become the child's fees at enrolment.
  const [lines, setLines] = useState([]);
  const [amount, setAmount] = useState('');
  const [amountTyped, setAmountTyped] = useState(false);
  const [respondBy, setRespondBy] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!classId) return undefined;
    let cancelled = false;
    getOfferQuote(classId).then(result => {
      if (cancelled) return;
      setQuote(result);
      setLines((result.items || []).map(item => ({ name: item.name, amount: String(item.amount), included: item.required })));
      setAmountTyped(false);
    }).catch(err => flash(err.message));
    return () => { cancelled = true; };
  }, [classId, flash]);
  const total = lines.filter(line => line.included).reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
  const percent = quote?.percent || 0;
  useEffect(() => { if (!amountTyped) setAmount(String(Math.ceil(total * percent / 100))); }, [total, percent, amountTyped]);
  const setLine = (index, patch) => setLines(current => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  async function send(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const feeLines = lines.filter(line => line.included && line.name.trim() && Number(line.amount) > 0).map(line => ({ name: line.name.trim(), amount: Number(line.amount) }));
      const result = await makeOffer(app.id, { classId, amountNaira: Number(amount || 0), percent, termId: quote?.termId || '', termName: quote?.termName || '', feeLines, respondBy, message });
      onChanged(result.application);
      flash(`Offer sent for ${app.studentName}.${result.emailed ? ' The parent has been emailed.' : ' The parent sees it on their application page.'}`);
      onClose();
    } catch (err) { flash(err.message); } finally { setBusy(false); }
  }
  return (
    <form className="space-y-3 rounded-2xl border border-[#c9a96e]/50 p-3" onSubmit={send}>
      <h3 className="font-black text-[#191970] dark:text-white">Offer a place</h3>
      <label className={LABEL}>Class
        <select className={FIELD} value={classId} onChange={event => setClassId(event.target.value)} required>
          <option value="">Choose the class</option>
          {classes.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
      </label>
      {quote ? (
        <fieldset className="space-y-2">
          <legend className={LABEL}>The child’s fees{quote.termName ? ` for ${quote.termName}` : ''} — billed exactly as set here when enrolment is confirmed</legend>
          {!lines.length ? <p className={MUTED}>No fees are set for this class{quote.termName ? ` for ${quote.termName}` : ''}. Add the lines below.</p> : null}
          {lines.map((line, index) => (
            <div key={index} className="grid grid-cols-[auto_1fr_9rem_auto] items-end gap-2">
              <input type="checkbox" aria-label={`Charge ${line.name || 'this line'}`} checked={line.included} onChange={event => setLine(index, { included: event.target.checked })} />
              <label className={LABEL}>Fee<input className={FIELD} value={line.name} onChange={event => setLine(index, { name: event.target.value })} /></label>
              <label className={LABEL}>₦<input className={FIELD} inputMode="decimal" value={line.amount} onChange={event => setLine(index, { amount: event.target.value })} /></label>
              <button type="button" className={DANGER} aria-label={`Remove ${line.name || 'line'}`} onClick={() => setLines(current => current.filter((_, i) => i !== index))}>×</button>
            </div>
          ))}
          <button type="button" className={SECONDARY} onClick={() => setLines(current => [...current, { name: '', amount: '', included: true }])}>Add a fee line</button>
          <p className="font-bold">Total fees: {naira(total * 100)}</p>
        </fieldset>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={LABEL}>Acceptance fee (₦){percent ? ` — ${percent}% of the fees` : ''}<input className={FIELD} inputMode="decimal" value={amount} onChange={event => { setAmount(event.target.value); setAmountTyped(true); }} /></label>
        <label className={LABEL}>Accept by (optional)<input className={FIELD} type="date" value={respondBy} onChange={event => setRespondBy(event.target.value)} /></label>
      </div>
      <label className={LABEL}>A word to the parent (optional)<textarea className={FIELD} rows={2} value={message} onChange={event => setMessage(event.target.value)} /></label>
      <div className="flex gap-2"><button type="submit" className={PRIMARY} disabled={busy || !classId}>{busy ? 'Sending…' : 'Send the offer'}</button><button type="button" className={SECONDARY} onClick={onClose}>Cancel</button></div>
    </form>
  );
}

function ExamScore({ app, settings, onChanged, flash }) {
  const [score, setScore] = useState(app.exam?.score ?? '');
  const max = app.exam?.max || settings.exam?.maxScore || 100;
  async function save(event) {
    event.preventDefault();
    try { onChanged((await setExamScore(app.id, { score: score === '' ? '' : Number(score), max })).application); flash('Score saved.'); } catch (err) { flash(err.message); }
  }
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={save}>
      <label className={LABEL}>Exam score (out of {max})<input className={FIELD} inputMode="decimal" value={score} onChange={event => setScore(event.target.value)} /></label>
      <button type="submit" className={SECONDARY}>Save the score</button>
    </form>
  );
}

function Application({ app, data, onChanged, flash }) {
  const { classes, canManage, canScore, settings } = data;
  const [open, setOpen] = useState(false);
  const [offering, setOffering] = useState(false);
  const [classId, setClassId] = useState(app.offer?.classId || classes.find(k => k.label === app.desiredClass)?.id || '');
  async function status(next) {
    const note = await askText('A note for the record (optional)', app.reviewNotes, { title: STATUS_LABELS[next] });
    if (note === null) return;
    try { onChanged((await setApplicationStatus(app.id, next, note)).application); } catch (err) { flash(err.message); }
  }
  async function payment(confirm) {
    const note = confirm ? '' : await askText('What should the parent know?', 'The school could not find this payment.', { title: 'Payment not found' });
    if (!confirm && note === null) return;
    try { onChanged((await decideApplicationPayment(app.id, confirm, note)).application); flash(confirm ? 'Payment confirmed: the form is sent and has its exam code.' : 'The parent will see the payment was not found.'); } catch (err) { flash(err.message); }
  }
  const enrolledNote = result => `${app.studentName} is enrolled. Student sign-in: ${result.studentEmail}.${result.parentEmail ? ` Linked to the parent’s account ${result.parentEmail}${result.parentIsNew ? ' (new)' : ''}.` : ''}${result.emailed ? ' The parent has been emailed the sign-in details.' : ' First password for new accounts: abcABC@123.'}${result.fees && !result.fees.recorded && result.fees.note ? ` The acceptance fee is not on the fees yet: ${result.fees.note}` : ''}`;
  async function enrol() {
    const unpaid = ['unpaid', 'claimed', 'rejected'].includes(app.paymentStatus);
    if (unpaid && !(await askConfirm(`The admission fee is not confirmed. Enrol ${app.studentName} anyway?`))) return;
    if (app.status === 'offered' && app.acceptance?.status !== 'paid' && app.offer?.amountNaira > 0 && !(await askConfirm(`The acceptance fee is not paid. Enrol ${app.studentName} now anyway (accounts open at once)?`))) return;
    try {
      const result = await enrolApplication(app.id, { classId, withoutFee: unpaid });
      onChanged(result.application);
      flash(enrolledNote(result));
    } catch (err) { flash(err.message); }
  }
  async function acceptance(confirm) {
    const note = confirm ? '' : await askText('What should the parent know?', 'The school could not find this payment.', { title: 'Payment not found' });
    if (!confirm && note === null) return;
    try {
      const result = await decideAcceptance(app.id, confirm, note);
      onChanged(result.application);
      flash(confirm ? enrolledNote(result) : 'The parent will see the payment was not found.');
    } catch (err) { flash(err.message); }
  }
  async function recordFees() {
    try { onChanged((await recordAcceptanceOnFees(app.id)).application); flash('The offered fees and the acceptance fee are now on the student’s account.'); } catch (err) { flash(err.message); }
  }
  const offer = app.offer || {};
  const accepted = app.acceptance || {};
  const exam = app.exam || {};
  const hasScore = exam.score !== undefined && exam.score !== null;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="text-left font-bold text-[#191970] underline dark:text-indigo-200" onClick={() => setOpen(!open)}>{app.studentName}</button>
        <span className="flex flex-wrap items-center gap-2">
          {app.examCode && settings.examMode !== 'off' ? <span className={`${CHIP} font-mono`}>Exam {app.examCode}</span> : null}
          {hasScore ? <span className={settings.exam?.passMark && exam.score < settings.exam.passMark ? BAD : GOOD}>{exam.score}/{exam.max}</span> : null}
          <span className={CHIP}>{STATUS_LABELS[app.status] || app.status}</span>
          {app.feeNaira > 0 ? <span className={PAY_TONE[app.paymentStatus] || CHIP}>{PAYMENT_LABELS[app.paymentStatus] || app.paymentStatus}</span> : null}
          {offer.offeredAt && accepted.status && accepted.status !== 'none' ? <span className={PAY_TONE[accepted.status] || CHIP}>{ACCEPT_LABELS[accepted.status] || accepted.status}</span> : null}
        </span>
      </div>
      <p className={MUTED}>{app.desiredClass} · {app.parentName} · {app.parentPhone || app.parentEmail} · {String(app.submittedAt || app.createdAt).slice(0, 10)}{app.documents?.length ? ` · ${app.documents.length} document${app.documents.length === 1 ? '' : 's'}` : ''}</p>
      {open ? (
        <div className="mt-2 space-y-2 rounded-2xl border border-slate-200 p-3 text-sm dark:border-white/10">
          <p>Born {app.student.dateOfBirth || '—'} · {app.student.gender || '—'} · from {app.academic.previousSchool || '—'}</p>
          <p>Parent: {app.parent.name} ({app.parent.relationship || 'parent'}) · {app.parent.email || '—'} · {app.parent.phone || '—'} · {app.parent.address || '—'}</p>
          {app.medical.allergies || app.medical.conditions ? <p><span className={WARN}>Health</span> {[app.medical.allergies, app.medical.conditions, app.medical.notes].filter(Boolean).join(' · ')}</p> : null}
          {app.transport.required ? <p><span className={CHIP}>Needs the school bus</span> {app.transport.area}</p> : null}
          {app.hostel.required ? <p><span className={CHIP}>Wants boarding</span> {app.hostel.notes}</p> : null}
          {app.payment?.method ? (
            <p>Fee: {naira(Math.round(Number(app.payment.amount || 0) * 100))} by {app.payment.method === 'online' ? 'Flutterwave' : `transfer from ${app.payment.payerName}`} on {app.payment.paidOn}{app.payment.reference ? ` · ref ${app.payment.reference}` : ''}
              {app.paymentStatus === 'paid' ? <> <button type="button" className={SECONDARY} onClick={() => { try { printReceipt(admissionReceipt({ ...app, schoolName: data.schoolName || 'School' })); } catch (err) { flash(err.message); } }}>Receipt</button></> : null}
            </p>
          ) : null}
          {app.examCode ? (
            <p>Entrance exam code: <span className="font-mono text-base font-black">{app.examCode}</span>
              {exam.submittedAt ? ` · written on Ndovera ${String(exam.submittedAt).slice(0, 16).replace('T', ' ')}: ${exam.right} of ${exam.questionCount} right${exam.late ? ' (handed in late)' : ''}` : ''}
              {hasScore ? ` · score ${exam.score}/${exam.max}${exam.source === 'typed' ? ` (typed by ${exam.enteredBy})` : ''}` : ''}
            </p>
          ) : <p className={MUTED}>No exam code yet: the form is sent (and gets its code) once the fee is paid.</p>}
          {canScore && app.examCode && settings.examMode !== 'off' && app.status !== 'enrolled' ? <ExamScore app={app} settings={settings} onChanged={onChanged} flash={flash} /> : null}
          {app.documents?.length ? (
            <div className="flex flex-wrap gap-2">{app.documents.map(doc => (
              <button key={doc.id} type="button" className={SECONDARY} onClick={() => openApplicationDocument(app.id, doc.id).catch(err => flash(err.message))}>{doc.label}</button>
            ))}</div>
          ) : settings.requiredDocs?.length ? <p className={MUTED}>No documents yet (the parent can send them later).</p> : null}
          {offer.offeredAt ? (
            <div className="rounded-2xl bg-slate-100 p-2 text-slate-900 dark:bg-slate-800 dark:text-slate-100">
              <p>Offered {offer.className} on {String(offer.offeredAt).slice(0, 10)} by {offer.offeredBy}{offer.amountNaira > 0 ? ` · acceptance fee ${naira(offer.amountNaira * 100)}` : ' · no acceptance fee'}{offer.respondBy ? ` · accept by ${offer.respondBy}` : ''}</p>
              {offer.feeLines?.length ? <p>Fees offered{offer.termName ? ` (${offer.termName})` : ''}: {offer.feeLines.map(line => `${line.name} ${naira(line.amount * 100)}`).join(' · ')} — total {naira(offer.termFeeNaira * 100)}{accepted.billed ? ' · billed' : ''}</p> : null}
              {accepted.method && accepted.method !== 'none' ? <p>Acceptance fee: {naira(Math.round(Number(accepted.amount || 0) * 100))} by {accepted.method === 'online' ? 'Flutterwave' : `transfer from ${accepted.payerName}`} on {accepted.paidOn}{accepted.reference ? ` · ref ${accepted.reference}` : ''}</p> : null}
              {accepted.feeNote && !accepted.billed ? <p><span className={WARN}>Fees not billed yet: {accepted.feeNote}</span></p> : null}
              {accepted.status === 'paid' && accepted.amount > 0 ? <p>{accepted.recordedOnFees ? <span className={GOOD}>On the student’s fees</span> : <span className={WARN}>Not on the fees yet{accepted.feeNote ? `: ${accepted.feeNote}` : ''}</span>}</p> : null}
            </div>
          ) : null}
          {canManage && app.status === 'enrolled' && ((accepted.status === 'paid' && accepted.amount > 0 && !accepted.recordedOnFees) || (offer.feeLines?.length && !accepted.billed)) ? <button type="button" className={PRIMARY} onClick={recordFees}>Put the offered fees and acceptance fee on the student’s account</button> : null}
          {app.reviewNotes ? <p>Notes: {app.reviewNotes}</p> : null}
          {canManage && app.status !== 'enrolled' ? (
            <div className="flex flex-wrap gap-2">
              {app.paymentStatus === 'claimed' ? <><button type="button" className={PRIMARY} onClick={() => payment(true)}>Payment received</button><button type="button" className={DANGER} onClick={() => payment(false)}>Not found</button></> : null}
              {accepted.status === 'claimed' ? <><button type="button" className={PRIMARY} onClick={() => acceptance(true)}>Acceptance fee received — enrol</button><button type="button" className={DANGER} onClick={() => acceptance(false)}>Not found</button></> : null}
              {app.status !== 'awaiting_payment' && accepted.status !== 'claimed' ? <button type="button" className={PRIMARY} onClick={() => setOffering(!offering)}>{offer.offeredAt ? 'Change the offer' : 'Offer a place'}</button> : null}
              {(app.status === 'awaiting_payment' ? ['rejected'] : ['reviewing', 'waitlisted', 'rejected']).filter(next => next !== app.status).map(next => <button key={next} type="button" className={next === 'rejected' ? DANGER : SECONDARY} onClick={() => status(next)}>{STATUS_LABELS[next]}</button>)}
            </div>
          ) : null}
          {offering ? <OfferForm app={app} classes={classes} onChanged={onChanged} flash={flash} onClose={() => setOffering(false)} /> : null}
          {canManage && ['approved', 'offered'].includes(app.status) ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className={LABEL}>Class
                <select className={FIELD} value={classId} onChange={event => setClassId(event.target.value)}>
                  <option value="">Choose the class</option>
                  {classes.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select>
              </label>
              <button type="button" className={app.status === 'offered' ? SECONDARY : PRIMARY} disabled={!classId} onClick={enrol}>{app.status === 'offered' ? 'Enrol now without waiting (opens the accounts)' : 'Enrol (opens the accounts)'}</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export default function AdmissionOfficePage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState(false);
  const load = useCallback(() => getAdmissionDesk().then(setData).catch(err => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  const replace = app => setData(current => ({ ...current, applications: current.applications.map(row => (row.id === app.id ? app : row)) }));
  const list = (data?.applications || []).filter(app => !filter || app.status === filter || (filter === 'payment' && toCheck(app)));
  async function copy(text, note) {
    try { await navigator.clipboard.writeText(text); setMessage(note); } catch { setMessage(text); }
  }
  async function newLink() {
    if (!(await askConfirm('Make a new link? The old link stops working at once.'))) return;
    try { const result = await newAdmissionLink(); setData({ ...data, settings: result.settings, link: result.link }); setMessage('New link made.'); } catch (err) { setMessage(err.message); }
  }
  async function toggleExam() {
    try { const result = await saveAdmissionSettings({ examOpen: !data.settings.examOpen }); setData({ ...data, settings: result.settings }); setMessage(result.settings.examOpen ? 'The exam is open: children can start it with their codes.' : 'The exam is closed.'); } catch (err) { setMessage(err.message); }
  }
  function printCodes() {
    const rows = data.applications.filter(app => app.examCode && !['rejected', 'enrolled'].includes(app.status));
    const win = window.open('', '_blank');
    if (!win) { setMessage('Allow pop-ups for Ndovera to print the codes.'); return; }
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Entrance exam codes</title><style>body{font-family:Arial,sans-serif;color:#000;background:#fff}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:8px;text-align:left}td.code{font-family:monospace;font-size:18px;font-weight:bold}</style></head><body><h2>Entrance exam codes</h2><p>${esc(data.examLink)}</p><table><thead><tr><th>Child</th><th>Class applying for</th><th>Code</th><th>Score</th></tr></thead><tbody>${rows.map(app => `<tr><td>${esc(app.studentName)}</td><td>${esc(app.desiredClass)}</td><td class="code">${esc(app.examCode)}</td><td></td></tr>`).join('')}</tbody></table></body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 300);
  }
  const s = data?.settings;

  return (
    <div className={PAGE}>
      <header>
        <h1 className={HEADING}>Admission office</h1>
        <p className={MUTED}>Share the form link with parents, set the admission fee, run the entrance exam and enrol children.</p>
      </header>
      {message ? <p role="status" className={NOTICE}>{message}</p> : null}
      {error ? <p role="alert" className={ALERT}>{error}</p> : null}
      {!data ? (error ? null : <p className={MUTED}>Loading…</p>) : (
        <>
          <section className={CARD}>
            <h2 className={SUBHEADING}>The form link</h2>
            <p className="mt-1 break-all font-bold">{data.link}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <p><span className={MUTED}>Applications</span><br /><span className={s.open ? GOOD : WARN}>{s.open ? 'Open' : 'Closed'}</span></p>
              <p><span className={MUTED}>Admission fee</span><br /><span className="text-lg font-black">{s.feeNaira > 0 ? naira(s.feeNaira * 100) : 'None'}</span>{s.feeNaira > 0 ? <span className={MUTED}> · {[s.payOnline ? 'online' : '', s.payBank ? 'bank transfer' : ''].filter(Boolean).join(' or ')}</span> : null}</p>
              <p><span className={MUTED}>Entrance exam</span><br /><span className="font-bold">{EXAM_MODE_LABELS[s.examMode] || 'No entrance exam'}</span></p>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={PRIMARY} onClick={() => copy(data.link, 'Link copied. Share it on WhatsApp, the website or a flyer.')}>Copy the link</button>
              {data.canManage ? <button type="button" className={SECONDARY} onClick={() => setEditing(!editing)}>{editing ? 'Close settings' : 'Fee, exam and settings'}</button> : null}
              {data.canManage ? <button type="button" className={DANGER} onClick={newLink}>New link</button> : null}
            </div>
            {editing ? <Settings data={data} flash={setMessage} onSaved={result => { setData({ ...data, settings: result.settings, link: result.link }); setEditing(false); }} /> : null}
          </section>
          {s.examMode !== 'off' && (data.canScore || data.canManage) ? (
            <section className={CARD}>
              <h2 className={SUBHEADING}>Entrance exam day</h2>
              <p className={MUTED}>Each sent form has its own code (below and on each application). Give each child their code at the school.{s.examMode === 'online' ? ` They open ${data.examLink} on a school computer or tablet and type it.` : ' Type each child’s score on their application after marking.'}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" className={SECONDARY} onClick={printCodes}>Print the list of codes</button>
                {s.examMode === 'online' ? (
                  <>
                    <span className={s.examOpen ? GOOD : WARN}>{s.examOpen ? 'Exam open' : 'Exam closed'}</span>
                    {data.canManage ? <button type="button" className={s.examOpen ? DANGER : PRIMARY} onClick={toggleExam}>{s.examOpen ? 'Close the exam' : 'Open the exam now'}</button> : null}
                    <button type="button" className={SECONDARY} onClick={() => copy(data.examLink, 'Exam page link copied.')}>Copy the exam page link</button>
                  </>
                ) : null}
              </div>
            </section>
          ) : null}
          <section className={CARD}>
            <div className="flex flex-wrap gap-2">
              {FILTERS.map(([key, label]) => {
                const count = key === 'payment' ? data.applications.filter(toCheck).length : 0;
                return <button key={key} type="button" aria-pressed={filter === key} className={filter === key ? PRIMARY : SECONDARY} onClick={() => setFilter(key)}>{label}{count ? ` (${count})` : ''}</button>;
              })}
            </div>
            {!list.length ? <p className={`${MUTED} mt-2`}>No applications here.</p> : (
              <ul className="mt-2 divide-y divide-slate-200 dark:divide-white/10">
                {list.map(app => <Application key={app.id} app={app} data={data} onChanged={replace} flash={setMessage} />)}
              </ul>
            )}
            <p className={`${MUTED} mt-2`}>The latest 100 applications. A form with a fee is sent to you once the fee is paid. Offer a place, and once the parent pays the acceptance fee the child is enrolled and the accounts open.</p>
          </section>
        </>
      )}
    </div>
  );
}
