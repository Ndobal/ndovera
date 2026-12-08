import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  ENTRY_LABELS, chargeWallet, claimWalletTopUp, decideWalletClaim, findWalletStudents, getMyWallets, getSchoolWallets, getStudentWallet, naira,
  refundWalletEntry, setWalletControls, startCheckout, topUpWallet,
} from './schoolPayApi';
import { askText } from '../../shared/components/AppDialog';
import { ALERT, BAD, CARD, CHIP, DANGER, FIELD, GOOD, HEADING, LABEL, MUTED, NOTICE, PAGE, PRIMARY, SECONDARY, SUBHEADING, WARN, today } from './ui';

// Student wallets: pocket money held by the school, spent at the canteen or a counter. Parents top
// up (online, or by transfer the bursar confirms), set a daily limit, freeze it and see every entry.
// The bursary confirms transfers, takes cash and refunds; the canteen charges.

function History({ entries, onRefund }) {
  if (!entries?.length) return <p className={MUTED}>Nothing yet.</p>;
  return (
    <ul className="mt-2 divide-y divide-slate-200 dark:divide-white/10">
      {entries.map(entry => (
        <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <span>
            <span className="font-bold">{ENTRY_LABELS[entry.kind] || entry.kind}</span>
            {entry.note ? ` · ${entry.note}` : ''}{entry.method && entry.kind === 'topup' ? ` · ${entry.method}` : ''} · {String(entry.createdAt).replace('T', ' ').slice(0, 16)}
            {entry.status === 'pending' ? <span className={`${WARN} ml-2`}>Waiting for the school</span> : null}
            {entry.status === 'rejected' ? <span className={`${BAD} ml-2`}>Not found</span> : null}
            {entry.status === 'refunded' ? <span className={`${CHIP} ml-2`}>Refunded</span> : null}
          </span>
          <span className="flex items-center gap-2">
            <span className={`font-bold ${entry.amountKobo < 0 ? 'text-rose-800 dark:text-rose-200' : 'text-emerald-800 dark:text-emerald-200'}`}>{entry.amountKobo < 0 ? '−' : '+'}{naira(Math.abs(entry.amountKobo))}</span>
            {onRefund && entry.kind === 'spend' && entry.status === 'done' ? <button type="button" className={SECONDARY} onClick={() => onRefund(entry)}>Refund</button> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Balance({ wallet }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-2xl font-black text-[#191970] dark:text-white">{naira(wallet.balanceKobo)}</span>
      {wallet.frozen ? <span className={BAD}>Frozen</span> : null}
      {wallet.dailyLimitKobo ? <span className={CHIP}>Daily limit {naira(wallet.dailyLimitKobo)} · {naira(wallet.leftTodayKobo ?? 0)} left today</span> : <span className={CHIP}>No daily limit</span>}
    </div>
  );
}

function ChildWallet({ child, data, onChanged, flash }) {
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('');
  const [claim, setClaim] = useState({ amount: '', payerName: '', reference: '', paidOn: today() });
  const [limit, setLimit] = useState(child.wallet.dailyLimitKobo ? String(child.wallet.dailyLimitKobo / 100) : '');
  const [busy, setBusy] = useState(false);
  async function payOnline(event) {
    event.preventDefault();
    setBusy(true);
    try { window.location.assign((await startCheckout({ purpose: 'wallet', studentId: child.id, amount })).link); } catch (err) { flash(err.message); setBusy(false); }
  }
  async function sendClaim(event) {
    event.preventDefault();
    try { await claimWalletTopUp(child.id, claim); flash('Sent. The money shows once the school confirms it.'); setMode(''); onChanged(); } catch (err) { flash(err.message); }
  }
  async function controls(body) {
    try { await setWalletControls(child.id, body); flash('Saved.'); onChanged(); } catch (err) { flash(err.message); }
  }
  return (
    <section className={CARD}>
      <h2 className={SUBHEADING}>{child.name}</h2>
      <Balance wallet={child.wallet} />
      <div className="mt-3 flex flex-wrap gap-2">
        {data.online ? <button type="button" className={mode === 'online' ? PRIMARY : SECONDARY} onClick={() => setMode(mode === 'online' ? '' : 'online')}>Top up online</button> : null}
        {data.canClaim && data.bank ? <button type="button" className={mode === 'bank' ? PRIMARY : SECONDARY} onClick={() => setMode(mode === 'bank' ? '' : 'bank')}>I paid by transfer</button> : null}
        {data.canControl ? <button type="button" className={mode === 'limit' ? PRIMARY : SECONDARY} onClick={() => setMode(mode === 'limit' ? '' : 'limit')}>Daily limit</button> : null}
        {data.canControl ? <button type="button" className={child.wallet.frozen ? SECONDARY : DANGER} onClick={() => controls({ frozen: !child.wallet.frozen })}>{child.wallet.frozen ? 'Unfreeze' : 'Freeze'}</button> : null}
      </div>
      {mode === 'online' ? (
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={payOnline}>
          <label className={LABEL}>Amount (₦)<input className={FIELD} inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} /></label>
          <button type="submit" className={PRIMARY} disabled={busy}>Continue</button>
          <p className={`${MUTED} w-full`}>You see the charges (Flutterwave and Ndovera’s 0.5%) before paying; the wallet gets the full amount.</p>
        </form>
      ) : null}
      {mode === 'bank' ? (
        <form className="mt-3 space-y-2" onSubmit={sendClaim}>
          <p className="font-bold">{data.bank.bankName} · {data.bank.accountNumber} · {data.bank.accountName}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className={LABEL}>Amount paid (₦)<input className={FIELD} inputMode="decimal" value={claim.amount} onChange={event => setClaim({ ...claim, amount: event.target.value })} /></label>
            <label className={LABEL}>Paid in the name of<input className={FIELD} value={claim.payerName} onChange={event => setClaim({ ...claim, payerName: event.target.value })} /></label>
            <label className={LABEL}>Reference (optional)<input className={FIELD} value={claim.reference} onChange={event => setClaim({ ...claim, reference: event.target.value })} /></label>
            <label className={LABEL}>Date paid<input className={FIELD} type="date" value={claim.paidOn} onChange={event => setClaim({ ...claim, paidOn: event.target.value })} /></label>
          </div>
          <button type="submit" className={PRIMARY}>Tell the school</button>
        </form>
      ) : null}
      {mode === 'limit' ? (
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); controls({ dailyLimit: limit || 0 }); setMode(''); }}>
          <label className={LABEL}>Most {child.name} can spend a day (₦, 0 for no limit)<input className={FIELD} inputMode="decimal" value={limit} onChange={event => setLimit(event.target.value)} /></label>
          <button type="submit" className={PRIMARY}>Save</button>
        </form>
      ) : null}
      <h3 className="mt-4 text-sm font-black text-slate-800 dark:text-slate-100">History</h3>
      <History entries={child.history} />
    </section>
  );
}

function FamilyWallets({ flash }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => getMyWallets().then(setData).catch(err => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  if (error) return <p role="alert" className={ALERT}>{error}</p>;
  if (!data) return <p className={MUTED}>Loading…</p>;
  if (!data.children.length) return <p className={MUTED}>No child is linked to your account yet.</p>;
  return data.children.map(child => <ChildWallet key={child.id} child={child} data={data} onChanged={load} flash={flash} />);
}

function StudentFinder({ onPick }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const timer = setTimeout(() => { findWalletStudents(q).then(data => setFound(data.students || [])).catch(() => setFound([])); }, 300);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <label className={LABEL}>Find a student
      <input className={FIELD} value={q} placeholder="Type a name" onChange={event => setQ(event.target.value)} />
      {found.length ? (
        <span className="mt-1 block max-h-40 overflow-auto rounded-xl border border-slate-200 dark:border-white/10">
          {found.map(student => (
            <button key={student.id} type="button" className="block w-full px-3 py-1.5 text-left text-sm text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800" onClick={() => { onPick(student); setQ(''); setFound([]); }}>{student.name}</button>
          ))}
        </span>
      ) : null}
    </label>
  );
}

function SchoolWallets({ flash }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState({ amount: '', note: '', method: 'cash' });
  const load = useCallback(() => getSchoolWallets().then(setData).catch(err => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  const pick = async student => { try { setOpen(await getStudentWallet(student.id)); setForm({ amount: '', note: '', method: 'cash' }); } catch (err) { flash(err.message); } };

  async function act(kind) {
    try {
      const result = kind === 'charge' ? await chargeWallet(open.student.id, form) : await topUpWallet(open.student.id, form);
      setOpen({ ...open, wallet: result.wallet, history: result.history });
      flash(kind === 'charge' ? `Charged ${open.student.name}.` : `Added to ${open.student.name}’s wallet.`);
      setForm({ amount: '', note: '', method: 'cash' });
      load();
    } catch (err) { flash(err.message); }
  }
  async function decide(claim, confirm) {
    const note = confirm ? '' : await askText('What should the parent know?', 'The school could not find this payment.', { title: 'Payment not found' });
    if (!confirm && note === null) return;
    try { const result = await decideWalletClaim(claim.id, confirm, note); setData({ ...data, claims: result.claims }); flash(confirm ? 'Confirmed: the money is in the wallet.' : 'The parent will see it was not found.'); load(); } catch (err) { flash(err.message); }
  }
  async function refund(entry) {
    const reason = await askText('Why is it refunded?', 'Charged by mistake', { title: 'Refund this charge' });
    if (reason === null) return;
    try { const result = await refundWalletEntry(entry.id, reason); setOpen({ ...open, wallet: result.wallet, history: result.history }); flash('Refunded.'); load(); } catch (err) { flash(err.message); }
  }

  if (error) return <p role="alert" className={ALERT}>{error}</p>;
  if (!data) return <p className={MUTED}>Loading…</p>;
  return (
    <>
      {data.manager && data.claims.length ? (
        <section className={CARD}>
          <h2 className={SUBHEADING}>Transfers to check ({data.claims.length})</h2>
          <ul className="mt-2 divide-y divide-slate-200 dark:divide-white/10">
            {data.claims.map(claim => (
              <li key={claim.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span><span className="font-bold">{naira(claim.amountKobo)}</span> for {data.wallets.find(w => w.studentId === claim.studentId)?.studentName || 'a student'} · paid by {claim.payerName} on {claim.paidOn}{claim.reference ? ` · ref ${claim.reference}` : ''}</span>
                <span className="flex gap-2"><button type="button" className={PRIMARY} onClick={() => decide(claim, true)}>Received</button><button type="button" className={DANGER} onClick={() => decide(claim, false)}>Not found</button></span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className={CARD}>
        <StudentFinder onPick={pick} />
        {open ? (
          <div className="mt-3 rounded-2xl border border-slate-200 p-3 dark:border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={SUBHEADING}>{open.student.name}</h2>
              <button type="button" className={SECONDARY} onClick={() => setOpen(null)}>Close</button>
            </div>
            <Balance wallet={open.wallet} />
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <label className={LABEL}>Amount (₦)<input className={FIELD} inputMode="decimal" value={form.amount} onChange={event => setForm({ ...form, amount: event.target.value })} /></label>
              <label className={LABEL}>For (a charge) or note<input className={FIELD} value={form.note} placeholder="Lunch" onChange={event => setForm({ ...form, note: event.target.value })} /></label>
              {data.manager ? (
                <label className={LABEL}>Money in by
                  <select className={FIELD} value={form.method} onChange={event => setForm({ ...form, method: event.target.value })}><option value="cash">Cash</option><option value="pos">Card (POS)</option><option value="transfer">Transfer</option></select>
                </label>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={PRIMARY} onClick={() => act('charge')}>Charge</button>
              {data.manager ? <button type="button" className={SECONDARY} onClick={() => act('topup')}>Add money</button> : null}
            </div>
            <History entries={open.history} onRefund={data.manager ? refund : null} />
          </div>
        ) : null}
      </section>
      <section className={CARD}>
        <h2 className={SUBHEADING}>Wallets</h2>
        <p className={MUTED}>The school holds {naira(data.heldKobo)} for {data.wallets.length} students{data.wallets.length >= 300 ? ' (largest 300 shown)' : ''}. This money belongs to the children until it is spent.</p>
        <ul className="mt-2 divide-y divide-slate-200 dark:divide-white/10">
          {data.wallets.map(wallet => (
            <li key={wallet.studentId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <button type="button" className="font-bold text-[#191970] underline dark:text-indigo-200" onClick={() => pick({ id: wallet.studentId, name: wallet.studentName })}>{wallet.studentName || 'Student'}</button>
              <span className="flex items-center gap-2">{wallet.frozen ? <span className={BAD}>Frozen</span> : null}<span className={wallet.balanceKobo > 0 ? GOOD : CHIP}>{naira(wallet.balanceKobo)}</span></span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function WalletPage() {
  const { role = '' } = useParams();
  const [message, setMessage] = useState('');
  const family = ['parent', 'student'].includes(role);
  return (
    <div className={PAGE}>
      <header>
        <h1 className={HEADING}>{family ? 'Wallet' : 'Student wallets'}</h1>
        <p className={MUTED}>{family ? 'Pocket money for the canteen and school store, kept by the school. Every naira in and out is listed.' : 'Pocket money the school holds for students: transfers to check, cash top-ups, charges and refunds.'}</p>
      </header>
      {message ? <p role="status" className={NOTICE}>{message}</p> : null}
      {family ? <FamilyWallets flash={setMessage} /> : <SchoolWallets flash={setMessage} />}
    </div>
  );
}
