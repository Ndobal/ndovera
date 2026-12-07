import React, { useCallback, useEffect, useState } from 'react';
import { decideInvoicePayment, getAutoInvoices, getInvoicePaymentClaims, getInvoicePayments, getPlatformBankAccount, recordInvoicePayment, saveAutoInvoices, savePlatformBankAccount, setInvoiceLockDate } from '../services/tenantApi';
import { askText } from '../../../shared/components/AppDialog';

// Ami's side of paying Ndovera's invoices: the bank account schools pay into, payments schools
// say they made (to confirm or reject), and each invoice's payments (to record one, all or part).

const naira = cents => `₦${(Number(cents || 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const FIELD = 'w-full rounded-xl border border-[#c9a96e]/50 bg-white px-3 py-2 text-sm text-[#191970] dark:border-white/15 dark:bg-slate-900 dark:text-slate-100';
const LABEL = 'block text-xs font-bold text-[#800020] dark:text-slate-200';
const PRIMARY = 'rounded-xl bg-[#1a5c38] px-3 py-2 text-xs font-bold text-white disabled:opacity-60';
const SECONDARY = 'rounded-xl bg-[#191970] px-3 py-2 text-xs font-bold text-white disabled:opacity-60';
const METHODS = [['bank_transfer', 'Bank transfer'], ['cash', 'Cash'], ['pos', 'POS'], ['cheque', 'Cheque'], ['flutterwave', 'Flutterwave (online)'], ['other', 'Other']];
/** A Nigerian number written 0803… → 234803… for WhatsApp; '' when it is not a phone number. */
export function whatsappNumber(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = `234${digits.slice(1)}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
}
const methodName = key => (METHODS.find(([value]) => value === key) || [key, key])[1];
const longDay = value => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const tomorrow = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);

/**
 * After a part payment, what happens to the date the school locks if still unpaid: a month on
 * (the usual), kept as it is, or a date Ami picks. Returns the `extend` value the API takes.
 */
export function LockAfterPayment({ value, date, onChange, onDate, idPrefix = 'lock' }) {
  return (
    <fieldset className="text-xs text-[#191970] dark:text-slate-100">
      <legend className="font-bold text-[#800020] dark:text-slate-200">If it is a part payment, the lock date…</legend>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        {[['month', 'moves one month on'], ['none', 'stays as it is'], ['date', 'moves to a date I choose']].map(([key, label]) => (
          <label key={key} className="flex items-center gap-1"><input type="radio" name={`${idPrefix}-extend`} checked={value === key} onChange={() => onChange(key)} /> {label}</label>
        ))}
        {value === 'date' ? <input type="date" aria-label="New lock date" min={tomorrow()} className={`${FIELD} w-40`} value={date} onChange={event => onDate(event.target.value)} /> : null}
      </div>
    </fieldset>
  );
}
const extendOf = (value, date) => (value === 'date' ? date : value);
const lockNote = lockUntil => (lockUntil ? ` The school now locks on ${longDay(lockUntil)} if the rest is still unpaid.` : '');

/** Ndovera's bank account, shown on every invoice and its pay page. */
export function BankAccountCard() {
  const [form, setForm] = useState({ bankName: '', accountName: '', accountNumber: '', note: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { getPlatformBankAccount().then(result => { if (result.account) setForm({ note: '', ...result.account }); }).catch(() => null); }, []);
  async function save(event) {
    event.preventDefault();
    setBusy(true); setMessage('');
    try { await savePlatformBankAccount(form); setMessage('Saved. Invoices and pay links now show this account.'); } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  return (
    <form onSubmit={save} className="rounded-2xl border border-[#c9a96e]/40 bg-white/70 p-4 dark:border-white/10 dark:bg-slate-900/40" aria-label="Ndovera bank account">
      <p className="text-sm font-black text-[#191970] dark:text-white">Ndovera's bank account (shown on invoices)</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <label className={LABEL}>Bank<input className={FIELD} value={form.bankName} onChange={set('bankName')} /></label>
        <label className={LABEL}>Account number<input className={FIELD} inputMode="numeric" value={form.accountNumber} onChange={set('accountNumber')} /></label>
        <label className={LABEL}>Account name<input className={FIELD} value={form.accountName} onChange={set('accountName')} /></label>
        <label className={`${LABEL} sm:col-span-3`}>Note for schools (optional)<input className={FIELD} value={form.note} onChange={set('note')} placeholder="e.g. Send the transfer slip to accounts@ndovera.com" /></label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className={PRIMARY}>{busy ? 'Saving…' : 'Save account'}</button>
        {message ? <span role="status" className="text-xs font-semibold text-[#191970] dark:text-slate-200">{message}</span> : null}
      </div>
    </form>
  );
}

/** Payments schools say they made, waiting for Ami. Confirm (with the amount actually received) or reject with a reason. */
export function PaymentClaims({ schoolName = () => 'School', onChanged = () => {} }) {
  const [claims, setClaims] = useState([]);
  const [amounts, setAmounts] = useState({});
  const [message, setMessage] = useState('');
  const [extend, setExtend] = useState('month');
  const [extendDate, setExtendDate] = useState('');
  const load = useCallback(() => Promise.resolve().then(() => getInvoicePaymentClaims()).then(result => setClaims(result?.claims || [])).catch(error => setMessage(error.message)), []);
  useEffect(() => { load(); }, [load]);
  // Opened from the dashboard link: bring the list into view once it has loaded.
  useEffect(() => {
    if (claims.length && typeof window !== 'undefined' && window.location.hash === '#payments-to-confirm') document.getElementById('payments-to-confirm')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [claims.length]);
  async function decide(claim, confirm) {
    setMessage('');
    try {
      if (confirm && extend === 'date' && !extendDate) { setMessage('Choose the new lock date first.'); return; }
      const payload = confirm ? { ...(amounts[claim.id] ? { amount: amounts[claim.id] } : {}), extend: extendOf(extend, extendDate) } : { reason: await askText('Why is this payment not confirmed? The school sees this.', '') };
      if (!confirm && !payload.reason) return;
      const result = await decideInvoicePayment(claim.id, confirm ? 'confirm' : 'reject', payload);
      setMessage(confirm ? (result.fullyPaid ? 'Confirmed. The invoice is now paid in full and the receipt is on its way.' : `Confirmed. Paid so far ${naira(result.paidCents)}.${lockNote(result.lockUntil)}`) : 'Rejected; the school sees the reason on its pay page.');
      load();
      onChanged();
    } catch (error) { setMessage(error.message); }
  }
  if (!claims.length && !message) return null;
  return (
    <div id="payments-to-confirm" className="scroll-mt-24 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-[#191970] dark:border-amber-300/60 dark:bg-amber-950/40 dark:text-amber-50" aria-label="Payments to confirm">
      <p className="text-sm font-black">Payments schools say they made — confirm once the money is in the account ({claims.length})</p>
      <ul className="mt-2 space-y-2">
        {claims.map(claim => (
          <li key={claim.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 text-sm text-[#191970] dark:bg-slate-900 dark:text-slate-100">
            <span className="flex-1 min-w-[220px]"><b>{schoolName(claim.tenantId)}</b> · {naira(claim.amountCents)} · {methodName(claim.method)} on {claim.paidOn} · paid as "{claim.payerName}"{claim.reference ? ` · ref ${claim.reference}` : ''}</span>
            <input aria-label="Amount received" className={`${FIELD} w-32`} placeholder="Amount received" inputMode="decimal" value={amounts[claim.id] || ''} onChange={event => setAmounts(current => ({ ...current, [claim.id]: event.target.value }))} />
            <button type="button" className={PRIMARY} onClick={() => decide(claim, true)}>Confirm</button>
            <button type="button" className="rounded-xl bg-[#800020] px-3 py-2 text-xs font-bold text-white" onClick={() => decide(claim, false)}>Reject</button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs">Leave "Amount received" empty to confirm the amount the school entered.</p>
      <div className="mt-2"><LockAfterPayment idPrefix="claims" value={extend} date={extendDate} onChange={setExtend} onDate={setExtendDate} /></div>
      {message ? <p role="status" className="mt-2 text-xs font-semibold">{message}</p> : null}
    </div>
  );
}

/** One invoice's payments: record a payment (all or part) and see or withdraw what is recorded. */
export function BillPayments({ bill, onChanged = () => {} }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ amount: '', method: 'bank_transfer', reference: '', paidOn: new Date().toISOString().slice(0, 10), note: '' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [extend, setExtend] = useState('month');
  const [extendDate, setExtendDate] = useState('');
  const [lockDate, setLockDate] = useState('');
  const load = useCallback(() => getInvoicePayments(bill.id).then(setData).catch(error => setMessage(error.message)), [bill.id]);
  useEffect(() => { load(); }, [load]);
  const balance = data ? data.bill.amountCents - data.bill.paidCents : bill.amountCents - Number(bill.paidCents || 0);
  async function record(event) {
    event.preventDefault();
    setBusy(true); setMessage('');
    try {
      if (extend === 'date' && !extendDate) throw new Error('Choose the new lock date first.');
      const result = await recordInvoicePayment(bill.id, { ...form, extend: extendOf(extend, extendDate) });
      setMessage(result.fullyPaid ? 'Recorded. The invoice is paid in full; the receipt is emailed to the school.' : `Recorded. Balance ${naira(bill.amountCents - result.paidCents)}.${lockNote(result.lockUntil)}`);
      setForm(current => ({ ...current, amount: '', reference: '', note: '' }));
      load();
      onChanged();
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function withdraw(payment) {
    const reason = await askText(`Withdraw the ${naira(payment.amountCents)} payment? It stays on record as withdrawn. Why?`, '');
    if (!reason) return;
    try { await decideInvoicePayment(payment.id, 'withdraw', { reason }); load(); onChanged(); } catch (error) { setMessage(error.message); }
  }
  async function moveLock(event) {
    event.preventDefault();
    if (!lockDate) return;
    setBusy(true); setMessage('');
    try {
      const result = await setInvoiceLockDate(bill.id, lockDate);
      setMessage(`Lock date set: the school locks on ${longDay(result.lockUntil)} if still unpaid.`);
      setLockDate('');
      load();
      onChanged();
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  const open = balance > 0 && bill.status !== 'draft' && bill.status !== 'paid';
  return (
    <div className="mt-3 rounded-2xl border border-[#c9a96e]/40 bg-white/80 p-3 text-[#191970] dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-100">
      <p className="text-xs font-bold">Total {naira(bill.amountCents)} · paid {naira(bill.amountCents - balance)} · balance {naira(balance)}</p>
      {open && data?.bill?.lockUntil ? (
        <form onSubmit={moveLock} className="mt-2 flex flex-wrap items-center gap-2 text-xs" aria-label="Lock date">
          <span>Locks on <b>{longDay(data.bill.lockUntil)}</b> if still unpaid.</span>
          <input type="date" aria-label="Change the lock date" min={tomorrow()} className={`${FIELD} w-40`} value={lockDate} onChange={event => setLockDate(event.target.value)} />
          <button type="submit" disabled={busy || !lockDate} className={SECONDARY}>Set lock date</button>
        </form>
      ) : null}
      <p className="mt-1 text-[11px]">Each confirmed payment's receipt is emailed to the school automatically. Send it by WhatsApp or SMS with the buttons{data?.school?.phone ? ` (to ${data.school.phone})` : ' (no school phone on file: you choose the number)'}.</p>
      {(data?.payments || []).length ? (
        <ul className="mt-2 space-y-1 text-xs">
          {data.payments.map(payment => (
            <li key={payment.id} className="flex flex-wrap items-center gap-2">
              <span className="flex-1">{payment.paidOn} · {naira(payment.amountCents)} · {methodName(payment.method)}{payment.reference ? ` · ${payment.reference}` : ''} · {payment.status === 'confirmed' ? `confirmed by ${payment.decidedBy || payment.recordedBy}` : payment.status === 'claimed' ? 'waiting for you to confirm (above)' : `not counted${payment.rejectReason ? `: ${payment.rejectReason}` : ''}`}</span>
              {payment.status === 'confirmed' && payment.receiptText ? (
                <>
                  <span className="text-[11px]">{payment.receiptNo ? `Receipt ${payment.receiptNo}` : 'Receipt'}{payment.receiptSentAt ? ' · emailed' : ' · email pending'}</span>
                  <a className="font-bold text-[#1a5c38] underline dark:text-emerald-300" target="_blank" rel="noopener noreferrer"
                    href={`https://wa.me/${whatsappNumber(data?.school?.phone)}?text=${encodeURIComponent(payment.receiptText)}`}>WhatsApp</a>
                  <a className="font-bold text-[#191970] underline dark:text-indigo-200" href={`sms:${data?.school?.phone || ''}?&body=${encodeURIComponent(payment.receiptText)}`}>SMS</a>
                </>
              ) : null}
              {payment.status === 'confirmed' ? <button type="button" className="font-bold underline" onClick={() => withdraw(payment)}>Withdraw</button> : null}
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-xs">No payments recorded yet.</p>}
      {balance > 0 && bill.status !== 'draft' ? (
        <form onSubmit={record} className="mt-3 grid gap-2 sm:grid-cols-5" aria-label="Record a payment">
          <label className={LABEL}>Amount (₦)<input required className={FIELD} inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder={(balance / 100).toLocaleString('en-NG')} /></label>
          <label className={LABEL}>Mode<select className={FIELD} value={form.method} onChange={set('method')}>{METHODS.filter(([key]) => key !== 'flutterwave').map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className={LABEL}>Date paid<input type="date" className={FIELD} value={form.paidOn} onChange={set('paidOn')} /></label>
          <label className={LABEL}>Reference<input className={FIELD} value={form.reference} onChange={set('reference')} /></label>
          <div className="flex items-end"><button type="submit" disabled={busy} className={`${SECONDARY} w-full`}>{busy ? 'Saving…' : 'Record payment'}</button></div>
          <div className="sm:col-span-5"><LockAfterPayment idPrefix={`bill-${bill.id}`} value={extend} date={extendDate} onChange={setExtend} onDate={setExtendDate} /></div>
        </form>
      ) : null}
      {bill.status === 'draft' ? <p className="mt-2 text-xs">Send the invoice before recording payments.</p> : null}
      {message ? <p role="status" className="mt-2 text-xs font-semibold">{message}</p> : null}
    </div>
  );
}

const AUTO_RESULT = {
  sent: 'Invoice sent', raised: 'Invoice raised for new students', reopened: 'Reopened for new students', unchanged: 'Up to date', skipped: 'Not ready', failed: 'Failed', checking: 'Checking',
};

/** Invoices that prepare, send and update themselves: the switch, the rule after payment, and each school's last check. */
export function AutoInvoiceCard({ schoolName = () => 'School' }) {
  const [data, setData] = useState(null);
  const [message, setMessage] = useState('');
  const load = useCallback(() => getAutoInvoices().then(result => setData({ ...result, settings: { enabled: false, extraAfterPaid: 10, ...(result?.settings || {}) }, recent: result?.recent || [] })).catch(error => setMessage(error.message)), []);
  useEffect(() => { load(); }, [load]);
  async function save(next) {
    setMessage('');
    try { await saveAutoInvoices(next); load(); setMessage('Saved.'); } catch (error) { setMessage(error.message); }
  }
  if (!data) return message ? <p className="text-xs text-[#800000] dark:text-rose-300">{message}</p> : null;
  return (
    <div className="rounded-2xl border border-[#c9a96e]/40 bg-white/70 p-4 text-[#191970] dark:border-white/10 dark:bg-slate-900/40 dark:text-slate-100" aria-label="Automatic invoices">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-black">Automatic invoices: {data.settings.enabled ? 'on' : 'off'}</p>
        <button type="button" className={data.settings.enabled ? SECONDARY : PRIMARY} onClick={() => save({ enabled: !data.settings.enabled })}>{data.settings.enabled ? 'Turn off' : 'Turn on'}</button>
      </div>
      <p className="mt-1 text-xs">Each morning (7–11 am) every school with a current term, students and a price is checked once. Its term invoice is prepared and emailed; until it is paid, new students raise it and the school gets the update; once paid, more than
        {' '}<input aria-label="New students that reopen a paid invoice" type="number" min="1" className="mx-1 w-14 rounded border border-[#c9a96e]/60 bg-white px-1 text-[#191970] dark:bg-slate-900 dark:text-slate-100" defaultValue={data.settings.extraAfterPaid} onBlur={event => Number(event.target.value) !== data.settings.extraAfterPaid && save({ extraAfterPaid: Number(event.target.value) })} />
        new students reopen it for the balance. Students leaving never lower an invoice.</p>
      {(data.recent || []).length ? (
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
          {data.recent.slice(0, 30).map(row => (
            <li key={row.tenantId}>{row.checkedOn} · <b>{schoolName(row.tenantId)}</b> · {AUTO_RESULT[row.result?.action] || row.result?.action || '—'}{row.result?.reason ? ` (${row.result.reason})` : ''}{row.result?.added ? ` · ${row.result.added} new students` : ''}{row.result?.to ? ` · to ${row.result.to}` : ''}</li>
          ))}
        </ul>
      ) : <p className="mt-2 text-xs">No school checked yet.</p>}
      {message ? <p role="status" className="mt-1 text-xs font-semibold">{message}</p> : null}
    </div>
  );
}

