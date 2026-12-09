import React, { useCallback, useEffect, useState } from 'react';
import { getAmiSchoolPay, pasteSubaccount } from './schoolPayApi';
import { ALERT, CARD, FIELD, GOOD, LABEL, MUTED, NOTICE, PRIMARY, SECONDARY, WARN } from './ui';

// Ami: each school's account for parents' online payments. A subaccount made in the Flutterwave
// dashboard is pasted here (RS_…); the school's contact email is told whenever it changes.

export default function AmiSchoolPayments() {
  const [schools, setSchools] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState('');
  const [form, setForm] = useState({ subaccountId: '', bankName: '', last4: '' });
  const load = useCallback(() => getAmiSchoolPay().then(data => setSchools(data.schools || [])).catch(err => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);

  async function save(event, school) {
    event.preventDefault();
    try { await pasteSubaccount(school.id, form); setMessage(`${school.name}: online payments now go to that subaccount.`); setEditing(''); load(); } catch (err) { setMessage(err.message); }
  }
  const shown = (schools || []).filter(school => !q || school.name.toLowerCase().includes(q.toLowerCase()));
  const ready = (schools || []).filter(school => school.account?.ready).length;

  return (
    <div className="space-y-4 text-slate-900 dark:text-slate-100">
      <p className={MUTED}>Each school’s Flutterwave subaccount receives its parents’ online payments (fees, admission, wallets, price list). The payer pays Flutterwave’s charge on top. Ndovera’s 1% comes out of the school’s share and stays in Ndovera’s main Flutterwave account; the school’s subaccount gets the rest. {schools ? `${ready} of ${schools.length} schools are set up.` : ''}</p>
      {message ? <p role="status" className={NOTICE}>{message}</p> : null}
      {error ? <p role="alert" className={ALERT}>{error}</p> : null}
      <label className={LABEL}>Find a school<input className={FIELD} value={q} onChange={event => setQ(event.target.value)} /></label>
      {!schools ? (error ? null : <p className={MUTED}>Loading…</p>) : (
        <ul className="space-y-2">
          {shown.map(school => (
            <li key={school.id} className={CARD}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">{school.name}</span>
                {school.account?.ready ? <span className={GOOD}>{school.account.bankName} ••••{school.account.last4} · {school.account.source === 'pasted' ? 'pasted' : 'made by the school'}</span> : <span className={WARN}>Not set up</span>}
              </div>
              {editing === school.id ? (
                <form className="mt-2 grid gap-2 sm:grid-cols-[1fr_10rem_6rem_auto] sm:items-end" onSubmit={event => save(event, school)}>
                  <label className={LABEL}>Subaccount ID<input className={FIELD} value={form.subaccountId} placeholder="RS_…" onChange={event => setForm({ ...form, subaccountId: event.target.value.trim() })} required /></label>
                  <label className={LABEL}>Bank<input className={FIELD} value={form.bankName} onChange={event => setForm({ ...form, bankName: event.target.value })} /></label>
                  <label className={LABEL}>Last 4<input className={FIELD} inputMode="numeric" maxLength={4} value={form.last4} onChange={event => setForm({ ...form, last4: event.target.value })} /></label>
                  <span className="flex gap-2"><button type="submit" className={PRIMARY}>Save</button><button type="button" className={SECONDARY} onClick={() => setEditing('')}>Cancel</button></span>
                </form>
              ) : <button type="button" className={`${SECONDARY} mt-2`} onClick={() => { setEditing(school.id); setForm({ subaccountId: '', bankName: '', last4: '' }); }}>{school.account?.ready ? 'Replace the subaccount' : 'Paste a subaccount'}</button>}
            </li>
          ))}
        </ul>
      )}
      <p className={MUTED}>Bank and last 4 digits fill in from Flutterwave when it knows the subaccount.</p>
    </div>
  );
}
