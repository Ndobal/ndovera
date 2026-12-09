import React, { useCallback, useEffect, useState } from 'react';
import { getBanks, getPayAdmin, naira, resolveAccount, retryPayment, savePayAccount, savePayItem } from './schoolPayApi';
import { ALERT, BAD, CARD, CHIP, FIELD, GOOD, HEADING, LABEL, MUTED, NOTICE, PAGE, PRIMARY, SECONDARY, SUBHEADING, WARN } from './ui';

// The school's side of online payments: the account parents' payments go to (the Owner sets it,
// with their password), the price list parents can pay from, and every payment received.

function AccountSetup({ onSaved, changing }) {
  const [banks, setBanks] = useState([]);
  const [form, setForm] = useState({ bankCode: '', accountNumber: '', password: '' });
  const [accountName, setAccountName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { getBanks().then(data => setBanks(data.banks || [])).catch(err => setError(err.message)); }, []);
  const set = key => event => { setForm(current => ({ ...current, [key]: event.target.value })); if (key !== 'password') setAccountName(''); };

  async function check() {
    setError('');
    try { setAccountName((await resolveAccount(form)).accountName); } catch (err) { setError(err.message); }
  }
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { onSaved((await savePayAccount(form)).account); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form className="mt-3 space-y-3" onSubmit={save}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>Bank
          <select className={FIELD} value={form.bankCode} onChange={set('bankCode')} required>
            <option value="">Choose the bank</option>
            {banks.map(bank => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
          </select>
        </label>
        <label className={LABEL}>Account number
          <input className={FIELD} inputMode="numeric" maxLength={10} value={form.accountNumber} onChange={set('accountNumber')} required />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={SECONDARY} onClick={check} disabled={!form.bankCode || form.accountNumber.length !== 10}>Check the account name</button>
        {accountName ? <span className={GOOD}>{accountName}</span> : null}
      </div>
      <label className={LABEL}>Your password (the Owner’s)
        <input className={FIELD} type="password" autoComplete="current-password" value={form.password} onChange={set('password')} required />
      </label>
      {error ? <p role="alert" className={ALERT}>{error}</p> : null}
      <button type="submit" className={PRIMARY} disabled={busy}>{busy ? 'Setting up…' : changing ? 'Change the account' : 'Set up online payments'}</button>
      <p className={MUTED}>Flutterwave checks the account and pays parents’ online payments into it. Parents pay Flutterwave’s charge on top. Ndovera’s processing fee of 1% is taken from each payment, so the account receives 99% of it; the payment still counts in full on fees and wallets. The school’s contact email is told whenever this changes.</p>
    </form>
  );
}

function ItemForm({ item, onSaved, onCancel }) {
  const [form, setForm] = useState({ name: item?.name || '', amount: item ? String(item.amountKobo / 100) : '', active: item ? item.active : true });
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    setError('');
    try { onSaved((await savePayItem({ ...form, id: item?.id })).items); } catch (err) { setError(err.message); }
  }
  return (
    <form className="grid gap-2 sm:grid-cols-[1fr_10rem_auto_auto] sm:items-end" onSubmit={save}>
      <label className={LABEL}>Item<input className={FIELD} value={form.name} placeholder="School uniform" onChange={event => setForm({ ...form, name: event.target.value })} /></label>
      <label className={LABEL}>Price (₦)<input className={FIELD} inputMode="decimal" value={form.amount} onChange={event => setForm({ ...form, amount: event.target.value })} /></label>
      <label className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100"><input type="checkbox" checked={form.active} onChange={event => setForm({ ...form, active: event.target.checked })} /> On sale</label>
      <span className="flex gap-2"><button type="submit" className={PRIMARY}>Save</button>{onCancel ? <button type="button" className={SECONDARY} onClick={onCancel}>Cancel</button> : null}</span>
      {error ? <p role="alert" className={`${ALERT} sm:col-span-4`}>{error}</p> : null}
    </form>
  );
}

const STATUS = { paid: [GOOD, 'Paid'], pending: [CHIP, 'Not finished'], failed: [BAD, 'Failed'] };

export default function SchoolPayAdminPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [changing, setChanging] = useState(false);
  const [editing, setEditing] = useState('');
  const [purpose, setPurpose] = useState('');
  const load = useCallback(() => getPayAdmin().then(setData).catch(err => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);

  async function retry(payment) {
    try { await retryPayment(payment.id); setMessage('Recorded.'); load(); } catch (err) { setMessage(err.message); }
  }
  const payments = (data?.payments || []).filter(payment => !purpose || payment.purpose === purpose);
  const paidRows = payments.filter(payment => payment.status === 'paid');
  const received = paidRows.reduce((sum, payment) => sum + payment.amountKobo, 0);
  const ndoveraFee = paidRows.reduce((sum, payment) => sum + (payment.platformKobo || 0), 0);

  return (
    <div className={PAGE}>
      <header>
        <h1 className={HEADING}>Online payments</h1>
        <p className={MUTED}>Parents pay fees, admission fees, wallet top-ups and price-list items online, straight into the school’s account.</p>
      </header>
      {message ? <p role="status" className={NOTICE}>{message}</p> : null}
      {error ? <p role="alert" className={ALERT}>{error}</p> : null}
      {!data ? (error ? null : <p className={MUTED}>Loading…</p>) : (
        <>
          <section className={CARD}>
            <h2 className={SUBHEADING}>Payment account</h2>
            {data.account.ready ? (
              <p className="mt-1"><span className={GOOD}>Ready</span> <span className="font-bold">{data.account.bankName} ••••{data.account.last4}</span>{data.account.accountName ? ` · ${data.account.accountName}` : ''}
                <span className={`${MUTED} block`}>Set by {data.account.setBy} on {String(data.account.setAt).slice(0, 10)}.</span></p>
            ) : <p className="mt-1"><span className={WARN}>Not set up</span> <span className={MUTED}>Parents cannot pay online until the Owner sets the school’s account.</span></p>}
            {data.canChangeAccount ? (
              data.account.ready && !changing ? <button type="button" className={`${SECONDARY} mt-2`} onClick={() => setChanging(true)}>Change the account</button>
                : <AccountSetup changing={data.account.ready} onSaved={account => { setData({ ...data, account }); setChanging(false); setMessage('Online payments now go to this account.'); }} />
            ) : !data.account.ready ? <p className={MUTED}>Ask the school’s Owner to set it up here.</p> : null}
            <p className={`${MUTED} mt-2`}>Parents pay a charge of {data.fee.percent}% (at most ₦{Number(data.fee.capNaira).toLocaleString('en-NG')}) on top, so the school receives each amount in full.</p>
          </section>

          <section className={CARD}>
            <h2 className={SUBHEADING}>Price list</h2>
            <p className={MUTED}>Things parents can pay for online besides fees: uniforms, books, an excursion.</p>
            <ul className="mt-2 divide-y divide-slate-200 dark:divide-white/10">
              {data.items.map(item => (
                <li key={item.id} className="py-2">
                  {editing === item.id ? <ItemForm item={item} onCancel={() => setEditing('')} onSaved={items => { setData({ ...data, items }); setEditing(''); }} /> : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span><span className="font-bold">{item.name}</span> · {naira(item.amountKobo)} {item.active ? null : <span className={CHIP}>Off</span>}</span>
                      {data.canEditItems ? <button type="button" className={SECONDARY} onClick={() => setEditing(item.id)}>Edit</button> : null}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {data.canEditItems && editing !== 'new' ? <button type="button" className={`${SECONDARY} mt-2`} onClick={() => setEditing('new')}>Add an item</button> : null}
            {editing === 'new' ? <div className="mt-2"><ItemForm onCancel={() => setEditing('')} onSaved={items => { setData({ ...data, items }); setEditing(''); }} /></div> : null}
          </section>

          <section className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={SUBHEADING}>Received</h2>
              <label className={LABEL}>Show
                <select className={FIELD} value={purpose} onChange={event => setPurpose(event.target.value)}>
                  <option value="">Everything</option><option value="fees">School fees</option><option value="admission">Admission fees</option><option value="wallet">Wallet top-ups</option><option value="item">Price list</option>
                </select>
              </label>
            </div>
            <p className={MUTED}>{naira(received)} paid in the last {payments.length} payments shown (latest 100){ndoveraFee ? `; ${naira(received - ndoveraFee)} to the school’s account after Ndovera’s 1% (${naira(ndoveraFee)})` : ''}.</p>
            {!payments.length ? <p className={MUTED}>No online payments yet.</p> : (
              <ul className="mt-2 divide-y divide-slate-200 dark:divide-white/10">
                {payments.map(payment => {
                  const [tone, label] = STATUS[payment.status] || [CHIP, payment.status];
                  return (
                    <li key={payment.id} className="py-2 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span><span className="font-bold">{payment.label}</span>{payment.studentName ? ` · ${payment.studentName}` : ''} · {payment.payerName || 'Parent'}</span>
                        <span className="flex items-center gap-2"><span className="font-bold">{naira(payment.amountKobo)}</span>{payment.platformKobo ? <span className={MUTED}>({naira(payment.amountKobo - payment.platformKobo)} to the account)</span> : null}<span className={tone}>{label}</span></span>
                      </div>
                      <p className={MUTED}>{String(payment.paidAt || payment.createdAt).replace('T', ' ').slice(0, 16)} · ref {payment.id}{payment.note ? ` · ${payment.note}` : ''}</p>
                      {payment.status === 'paid' && !payment.applied ? (
                        <p className="mt-1 flex flex-wrap items-center gap-2"><span className={WARN}>Not recorded yet</span>{data.canEditItems ? <button type="button" className={SECONDARY} onClick={() => retry(payment)}>Record it now</button> : null}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
