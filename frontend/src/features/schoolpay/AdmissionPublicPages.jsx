import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  PAYMENT_LABELS, STATUS_LABELS, claimAdmissionPaid, confirmAdmissionPayment, getAdmissionForm, getMyApplication, naira, parentCharge, sendAdmissionForm, startAdmissionCheckout,
  uploadAdmissionDocument, acceptOffer, claimAcceptancePaid, findMyApplication, startAcceptanceCheckout,
} from './schoolPayApi';
import { acceptanceReceipt, admissionReceipt, printReceipt } from './receipt';
import { ALERT, CARD, CHIP, FIELD, GOOD, HEADING, LABEL, MUTED, NOTICE, PRIMARY, SECONDARY, SUBHEADING, WARN, today } from './ui';

// The parent's side of admissions, with no sign-in: the form behind the school's link (/apply/:code)
// and their own application page (/admission/:token), where they pay the admission fee (the form
// counts as sent once it is paid), print the receipt and send documents whenever they have them.

const SHELL = 'min-h-screen bg-slate-50 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100';
const BLANK = {
  studentName: '', dateOfBirth: '', gender: '', desiredClass: '', previousSchool: '', parentName: '', relationship: 'Mother', parentEmail: '', parentPhone: '', address: '',
  allergies: '', conditions: '', transportRequired: false, transportArea: '', hostelRequired: false, website: '',
};

export function AdmissionFormPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [values, setValues] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  useEffect(() => { getAdmissionForm(code).then(setForm).catch(err => setError(err.message)); }, [code]);
  const set = key => event => setValues(current => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));

  const [lostEmail, setLostEmail] = useState('');
  const [lostNote, setLostNote] = useState('');
  async function findLink(event) {
    event.preventDefault();
    try { setLostNote((await findMyApplication(code, lostEmail)).message); } catch (err) { setLostNote(err.message); }
  }
  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await sendAdmissionForm(code, values);
      if (result.token) navigate(`/admission/${result.token}?new=1`);
    } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <main className={SHELL}>
      <div className="mx-auto max-w-2xl space-y-4">
        {form ? (
          <header className="flex items-center gap-3">
            {form.school.logoUrl ? <img src={form.school.logoUrl} alt="" className="h-14 w-14 rounded-2xl object-cover" /> : null}
            <div>
              <h1 className={HEADING}>{form.school.name}</h1>
              <p className={MUTED}>Admission form</p>
            </div>
          </header>
        ) : null}
        {error ? <p role="alert" className={ALERT}>{error}</p> : null}
        {!form ? (error ? null : <p className={MUTED}>Loading…</p>) : !form.open ? <p className={CARD}>The school is not taking applications online at the moment. Please contact the school.</p> : (
          <form className={`${CARD} space-y-4`} onSubmit={send}>
            {form.intro ? <p className="whitespace-pre-line">{form.intro}</p> : null}
            {form.feeNaira > 0 ? <p><span className={WARN}>Admission fee {naira(form.feeNaira * 100)}</span> <span className={MUTED}>You pay it on the next page{form.payOnline ? ' — online or by bank transfer' : ''}. The form is sent to the school once the fee is paid.</span></p> : null}
            <p className={MUTED}>Documents (birth certificate, report card, photo…) can be sent later from your application page.</p>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className={SUBHEADING}>The child</legend>
              <label className={`${LABEL} sm:col-span-2`}>Full name<input className={FIELD} value={values.studentName} onChange={set('studentName')} required /></label>
              <label className={LABEL}>Date of birth<input className={FIELD} type="date" max={today()} value={values.dateOfBirth} onChange={set('dateOfBirth')} /></label>
              <label className={LABEL}>Gender<select className={FIELD} value={values.gender} onChange={set('gender')}><option value="">—</option><option>Female</option><option>Male</option></select></label>
              <label className={LABEL}>Class applying for
                {form.classes.length ? (
                  <select className={FIELD} value={values.desiredClass} onChange={set('desiredClass')} required><option value="">Choose</option>{form.classes.map(name => <option key={name}>{name}</option>)}</select>
                ) : <input className={FIELD} value={values.desiredClass} onChange={set('desiredClass')} required />}
              </label>
              <label className={LABEL}>Previous school (if any)<input className={FIELD} value={values.previousSchool} onChange={set('previousSchool')} /></label>
            </fieldset>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className={SUBHEADING}>Parent or guardian</legend>
              <label className={LABEL}>Full name<input className={FIELD} value={values.parentName} onChange={set('parentName')} required /></label>
              <label className={LABEL}>Relationship<select className={FIELD} value={values.relationship} onChange={set('relationship')}><option>Mother</option><option>Father</option><option>Guardian</option></select></label>
              <label className={LABEL}>Email<input className={FIELD} type="email" value={values.parentEmail} onChange={set('parentEmail')} /></label>
              <label className={LABEL}>Phone<input className={FIELD} inputMode="tel" value={values.parentPhone} onChange={set('parentPhone')} /></label>
              <label className={`${LABEL} sm:col-span-2`}>Home address<input className={FIELD} value={values.address} onChange={set('address')} /></label>
            </fieldset>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className={SUBHEADING}>Health and needs</legend>
              <label className={LABEL}>Allergies<input className={FIELD} value={values.allergies} onChange={set('allergies')} /></label>
              <label className={LABEL}>Health conditions<input className={FIELD} value={values.conditions} onChange={set('conditions')} /></label>
              <label className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-100"><input type="checkbox" checked={values.transportRequired} onChange={set('transportRequired')} /> Needs the school bus</label>
              {values.transportRequired ? <label className={LABEL}>Area<input className={FIELD} value={values.transportArea} onChange={set('transportArea')} /></label> : <span />}
              <label className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-100"><input type="checkbox" checked={values.hostelRequired} onChange={set('hostelRequired')} /> Wants boarding</label>
            </fieldset>
            {/* Robots fill every field; people never see this one. */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={values.website} onChange={set('website')} />
            <button type="submit" className={PRIMARY} disabled={busy}>{busy ? 'Saving…' : form.feeNaira > 0 ? 'Continue to payment' : 'Send the application'}</button>
          </form>
        )}
        {form ? (
          <form className={`${CARD} space-y-2`} onSubmit={findLink}>
            <h2 className={SUBHEADING}>Already applied?</h2>
            <p className={MUTED}>Your application page shows the school’s decision, payments and receipts. Lost its link? We will email it to you.</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className={LABEL}>Email on the form<input className={FIELD} type="email" value={lostEmail} onChange={event => setLostEmail(event.target.value)} required /></label>
              <button type="submit" className={SECONDARY}>Email me the link</button>
            </div>
            {lostNote ? <p role="status" className={MUTED}>{lostNote}</p> : null}
          </form>
        ) : null}
      </div>
    </main>
  );
}

export function AdmissionTrackPage() {
  const { token } = useParams();
  const [app, setApp] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [claim, setClaim] = useState({ payerName: '', reference: '', paidOn: today() });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => getMyApplication(token).then(result => setApp(result.application)).catch(err => setError(err.message)), [token]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('payment_ref') || params.get('tx_ref');
    if (params.get('new')) setMessage('Saved. Keep this page’s link (bookmark it): it shows how the application is going, and you can send documents here later.');
    if (!ref) { load(); return; }
    setMessage('Checking your payment…');
    confirmAdmissionPayment(token, ref)
      .then(result => { setApp(result.application); setMessage(result.paid ? 'Payment received and your form is sent to the school. Thank you. Your receipt is below.' : 'The payment has not gone through yet. If you were charged, it will be confirmed automatically.'); })
      .catch(err => { setMessage(err.message); load(); });
  }, [token, load]);

  const quote = useMemo(() => (app?.feeNaira ? parentCharge(Math.round(app.feeNaira * 100)) : null), [app]);
  const canPay = app && ['unpaid', 'rejected'].includes(app.paymentStatus);

  async function payOnline() {
    setBusy(true);
    try { window.location.assign((await startAdmissionCheckout(token)).link); } catch (err) { setError(err.message); setBusy(false); }
  }
  const [docLabel, setDocLabel] = useState('');
  const [docFile, setDocFile] = useState(null);
  async function sendDocument(event) {
    event.preventDefault();
    if (!docFile) return;
    setBusy(true);
    try {
      setApp((await uploadAdmissionDocument(token, docLabel || docFile.name, docFile)).application);
      setMessage(`${docLabel || docFile.name} sent to the school.`);
      setDocLabel(''); setDocFile(null); event.target.reset();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const [acceptClaim, setAcceptClaim] = useState({ payerName: '', reference: '', paidOn: today() });
  const offerQuote = useMemo(() => (app?.offer?.amountNaira ? parentCharge(Math.round(app.offer.amountNaira * 100)) : null), [app]);
  const offerOpen = app?.status === 'offered' && ['unpaid', 'rejected', 'none'].includes(app?.acceptance?.status);
  async function payAcceptance() {
    setBusy(true);
    try { window.location.assign((await startAcceptanceCheckout(token)).link); } catch (err) { setError(err.message); setBusy(false); }
  }
  async function sendAcceptClaim(event) {
    event.preventDefault();
    try { setApp((await claimAcceptancePaid(token, acceptClaim)).application); setMessage('Thank you. Your child is enrolled as soon as the school confirms the payment.'); } catch (err) { setError(err.message); }
  }
  async function accept() {
    setBusy(true);
    try { setApp((await acceptOffer(token)).application); setMessage('Offer accepted. Your child is enrolled — check your email for the sign-in details.'); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const missingDocs = (app?.requiredDocs || []).filter(name => !(app.documents || []).some(doc => doc.label === name));
  async function sendClaim(event) {
    event.preventDefault();
    try { setApp((await claimAdmissionPaid(token, claim)).application); setMessage('Thank you. The school will check the payment.'); } catch (err) { setError(err.message); }
  }

  return (
    <main className={SHELL}>
      <div className="mx-auto max-w-2xl space-y-4">
        {message ? <p role="status" className={NOTICE}>{message}</p> : null}
        {error ? <p role="alert" className={ALERT}>{error}</p> : null}
        {!app ? (error ? null : <p className={MUTED}>Loading…</p>) : (
          <>
            <header>
              <h1 className={HEADING}>{app.schoolName}</h1>
              <p className={MUTED}>Application for {app.studentName} · {app.desiredClass} · {app.submitted ? `sent ${String(app.submittedAt || app.createdAt).slice(0, 10)}` : `filled ${String(app.createdAt).slice(0, 10)}`}</p>
            </header>
            <section className={CARD}>
              <h2 className={SUBHEADING}>Where it is</h2>
              <p className="mt-1"><span className={app.status === 'enrolled' || app.status === 'approved' ? GOOD : CHIP}>{STATUS_LABELS[app.status] || app.status}</span></p>
              {app.feeNaira > 0 ? <p className="mt-2">Admission fee {naira(app.feeNaira * 100)}: <span className={app.paymentStatus === 'paid' ? GOOD : WARN}>{PAYMENT_LABELS[app.paymentStatus] === 'Says paid — check it' ? 'Waiting for the school to check it' : PAYMENT_LABELS[app.paymentStatus]}</span></p> : null}
              {app.paymentStatus === 'rejected' && app.payment.rejectNote ? <p className={MUTED}>{app.payment.rejectNote}</p> : null}
              {!app.submitted ? <p className="mt-2 font-bold text-amber-900 dark:text-amber-200">{app.paymentStatus === 'claimed' ? 'Your form is sent once the school confirms your payment.' : 'Your form is saved but not sent yet: pay the admission fee below to send it.'}</p> : null}
              {app.submitted && app.examMode !== 'off' && !app.examTaken && app.status !== 'enrolled' ? <p className="mt-2">The school will invite {app.studentName} for the entrance exam. The exam code is given at the school on the day.</p> : null}
              {app.status === 'enrolled' ? <p className="mt-2 font-bold text-emerald-900 dark:text-emerald-200">Enrolled{app.offer?.className ? ` in ${app.offer.className}` : ''}. The school has opened {app.studentName}’s account and linked it to yours — check your email for the sign-in details.</p> : null}
              {app.status === 'offered' && app.acceptance?.status === 'claimed' ? <p className="mt-2 font-bold text-amber-900 dark:text-amber-200">Thank you. {app.studentName} is enrolled as soon as the school confirms your acceptance payment.</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {app.paymentStatus === 'paid' ? <button type="button" className={SECONDARY} onClick={() => { try { printReceipt(admissionReceipt(app)); } catch (err) { setError(err.message); } }}>Admission fee receipt</button> : null}
                {app.acceptance?.status === 'paid' && app.acceptance.amount > 0 ? <button type="button" className={SECONDARY} onClick={() => { try { printReceipt(acceptanceReceipt(app)); } catch (err) { setError(err.message); } }}>Acceptance fee receipt</button> : null}
              </div>
            </section>
            {offerOpen ? (
              <section className={`${CARD} border-2 border-emerald-700 dark:border-emerald-400`}>
                <h2 className={SUBHEADING}>Offer of admission</h2>
                <p className="mt-1">{app.schoolName} offers {app.studentName} a place in <span className="font-bold">{app.offer.className}</span>.</p>
                {app.offer.feeLines?.length ? (
                  <table className="mt-2 w-full text-sm">
                    <caption className="text-left font-bold">School fees{app.offer.termName ? ` for ${app.offer.termName}` : ''}</caption>
                    <tbody>
                      {app.offer.feeLines.map(line => <tr key={line.name} className="border-b border-slate-200 dark:border-white/10"><td className="py-1">{line.name}</td><td className="py-1 text-right">{naira(line.amount * 100)}</td></tr>)}
                      <tr className="font-bold"><td className="py-1">Total</td><td className="py-1 text-right">{naira(app.offer.termFeeNaira * 100)}</td></tr>
                    </tbody>
                  </table>
                ) : null}
                {app.offer.message ? <p className="mt-1 whitespace-pre-line">{app.offer.message}</p> : null}
                {app.offer.respondBy ? <p className={MUTED}>Accept by {app.offer.respondBy}.</p> : null}
                {app.acceptance.status === 'rejected' && app.acceptance.rejectNote ? <p className="mt-1 font-bold text-rose-800 dark:text-rose-200">{app.acceptance.rejectNote}</p> : null}
                {!(app.offer.amountNaira > 0) ? (
                  <button type="button" className={`${PRIMARY} mt-3`} disabled={busy} onClick={accept}>Accept the offer</button>
                ) : (
                  <>
                    <p className="mt-2">To accept, pay the acceptance fee of <span className="font-bold">{naira(app.offer.amountNaira * 100)}</span>. It counts towards the term’s school fees, and {app.studentName}’s account opens as soon as it is paid.</p>
                    {app.payOnline && offerQuote ? (
                      <div className="mt-2 space-y-2">
                        <p className={MUTED}>Online: you pay {naira(offerQuote.grossKobo)} — the fee plus charges of {naira(offerQuote.chargeKobo)} (Flutterwave {naira(offerQuote.flutterwaveKobo)}, Ndovera 0.5% {naira(offerQuote.platformKobo)}). Enrolment is confirmed at once.</p>
                        <button type="button" className={PRIMARY} disabled={busy} onClick={payAcceptance}>{busy ? 'Opening Flutterwave…' : `Pay ${naira(offerQuote.grossKobo)} online`}</button>
                      </div>
                    ) : null}
                    {app.payBank && app.bank ? (
                      <form className="mt-4 space-y-2" onSubmit={sendAcceptClaim}>
                        <p>Or pay {naira(app.offer.amountNaira * 100)} into <span className="font-bold">{app.bank.bankName} · {app.bank.accountNumber} · {app.bank.accountName}</span>, then tell the school:</p>
                        <div className="grid gap-2 sm:grid-cols-3">
                          <label className={LABEL}>Name the payment was made in<input className={FIELD} value={acceptClaim.payerName} onChange={event => setAcceptClaim({ ...acceptClaim, payerName: event.target.value })} required /></label>
                          <label className={LABEL}>Reference (optional)<input className={FIELD} value={acceptClaim.reference} onChange={event => setAcceptClaim({ ...acceptClaim, reference: event.target.value })} /></label>
                          <label className={LABEL}>Date paid<input className={FIELD} type="date" value={acceptClaim.paidOn} onChange={event => setAcceptClaim({ ...acceptClaim, paidOn: event.target.value })} /></label>
                        </div>
                        <button type="submit" className={SECONDARY}>I have paid the acceptance fee</button>
                      </form>
                    ) : null}
                  </>
                )}
              </section>
            ) : null}
            {canPay ? (
              <section className={CARD}>
                <h2 className={SUBHEADING}>Pay the admission fee</h2>
                {app.payOnline && quote ? (
                  <div className="mt-2 space-y-2">
                    <p>Online (card, transfer or USSD): you pay {naira(quote.grossKobo)} — the fee of {naira(quote.amountKobo)} plus charges of {naira(quote.chargeKobo)} (Flutterwave {naira(quote.flutterwaveKobo)}, Ndovera 0.5% {naira(quote.platformKobo)}).</p>
                    <button type="button" className={PRIMARY} disabled={busy} onClick={payOnline}>{busy ? 'Opening Flutterwave…' : `Pay ${naira(quote.grossKobo)} online`}</button>
                  </div>
                ) : null}
                {app.payBank && app.bank ? (
                  <form className="mt-4 space-y-2" onSubmit={sendClaim}>
                    <p>Or pay {naira(app.feeNaira * 100)} into <span className="font-bold">{app.bank.bankName} · {app.bank.accountNumber} · {app.bank.accountName}</span>, then tell the school:</p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <label className={LABEL}>Paid in the name of<input className={FIELD} value={claim.payerName} onChange={event => setClaim({ ...claim, payerName: event.target.value })} required /></label>
                      <label className={LABEL}>Reference (optional)<input className={FIELD} value={claim.reference} onChange={event => setClaim({ ...claim, reference: event.target.value })} /></label>
                      <label className={LABEL}>Date paid<input className={FIELD} type="date" value={claim.paidOn} onChange={event => setClaim({ ...claim, paidOn: event.target.value })} /></label>
                    </div>
                    <button type="submit" className={SECONDARY}>I have paid</button>
                  </form>
                ) : null}
              </section>
            ) : null}
            {app.status !== 'enrolled' ? (
              <section className={CARD}>
                <h2 className={SUBHEADING}>Documents</h2>
                <p className={MUTED}>Send them whenever you have them — they never hold the application back. PDF or a photo, up to 5 MB each.</p>
                {missingDocs.length ? <p className="mt-2 text-sm">The school asks for: {missingDocs.map(name => <span key={name} className={`${WARN} mr-1`}>{name}</span>)}</p> : null}
                {app.documents?.length ? (
                  <ul className="mt-2 space-y-1 text-sm">{app.documents.map(doc => <li key={doc.id}><span className={GOOD}>Sent</span> {doc.label} · {String(doc.uploadedAt).slice(0, 10)}</li>)}</ul>
                ) : null}
                <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={sendDocument}>
                  <label className={LABEL}>Which document
                    {app.requiredDocs?.length ? (
                      <select className={FIELD} value={docLabel} onChange={event => setDocLabel(event.target.value)}><option value="">Other</option>{app.requiredDocs.map(name => <option key={name}>{name}</option>)}</select>
                    ) : <input className={FIELD} value={docLabel} placeholder="e.g. Birth certificate" onChange={event => setDocLabel(event.target.value)} />}
                  </label>
                  <label className={LABEL}>File<input className={FIELD} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={event => setDocFile(event.target.files?.[0] || null)} required /></label>
                  <button type="submit" className={SECONDARY} disabled={busy || !docFile}>Send</button>
                </form>
              </section>
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
