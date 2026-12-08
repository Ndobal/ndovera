import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmPayment, getPayOptions, koboOf, naira, parentCharge, startCheckout } from './schoolPayApi';
import { onlinePaymentReceipt, printReceipt } from './receipt';
import { ALERT, CARD, CHIP, FIELD, GOOD, HEADING, LABEL, MUTED, NOTICE, PAGE, PRIMARY, SECONDARY, SUBHEADING, WARN } from './ui';

// Pay the school online: school fees, a wallet top-up or anything on the school's price list.
// The money goes to the school's own account; the parent pays Flutterwave's charge on top, and
// sees it before paying. Back from Flutterwave, the payment is confirmed here.

const PURPOSES = [['fees', 'School fees'], ['item', 'From the price list'], ['wallet', 'Wallet top-up']];

export default function PaySchoolPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [studentId, setStudentId] = useState('');
  const [purpose, setPurpose] = useState('fees');
  const [amount, setAmount] = useState('');
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => getPayOptions().then(result => {
    setData(result);
    setStudentId(current => current || result.students?.[0]?.id || '');
    setItemId(current => current || result.items?.[0]?.id || '');
  }).catch(err => setError(err.message)), []);

  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('payment_ref') || new URLSearchParams(window.location.search).get('tx_ref');
    if (!ref) { load(); return; }
    setMessage('Checking your payment…');
    confirmPayment(ref)
      .then(result => setMessage(result.paid ? `Payment received: ${naira(result.payment.amountKobo)} for ${result.payment.label}${result.payment.studentName ? ` (${result.payment.studentName})` : ''}. ${result.payment.applied ? 'It has been recorded.' : 'The school will record it shortly.'}` : 'The payment has not gone through yet. If you were charged, it will be confirmed automatically.'))
      .catch(err => setMessage(err.message))
      .finally(load);
  }, [load]);

  const student = data?.students?.find(row => row.id === studentId);
  const item = data?.items?.find(row => row.id === itemId);
  const amountKobo = purpose === 'item' ? (item ? item.amountKobo * Math.max(1, Number(quantity) || 1) : null) : koboOf(amount);
  const quote = useMemo(() => (amountKobo && amountKobo >= 10000 ? parentCharge(amountKobo, data?.fee) : null), [amountKobo, data?.fee]);
  const purposes = PURPOSES.filter(([key]) => (key !== 'wallet' || data?.walletOn) && (key !== 'item' || data?.items?.length));

  async function pay(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await startCheckout({ purpose, studentId, amount, itemId, quantity });
      window.location.assign(result.link);
    } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <div className={PAGE}>
      <header>
        <h1 className={HEADING}>Pay the school</h1>
        <p className={MUTED}>School fees, items the school sells and wallet top-ups. The money goes straight to the school’s account.</p>
      </header>
      {message ? <p role="status" className={NOTICE}>{message}</p> : null}
      {error ? <p role="alert" className={ALERT}>{error}</p> : null}
      {!data ? (error ? null : <p className={MUTED}>Loading…</p>) : !data.students?.length ? <p className={MUTED}>No child is linked to your account yet. Ask the school.</p> : (
        <>
          {!data.online ? (
            <section className={CARD}>
              <h2 className={SUBHEADING}>Online payment is not set up yet</h2>
              <p className={MUTED}>The school has not set up online payments. You can pay into its bank account and tell the school (Fees → I have paid).</p>
              {data.bank ? <p className="mt-2 font-bold">{data.bank.bankName} · {data.bank.accountNumber} · {data.bank.accountName}</p> : null}
            </section>
          ) : (
            <form className={`${CARD} space-y-3`} onSubmit={pay}>
              {data.students.length > 1 ? (
                <label className={LABEL}>Child
                  <select className={FIELD} value={studentId} onChange={event => setStudentId(event.target.value)}>
                    {data.students.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
                  </select>
                </label>
              ) : <p className="font-bold">{student?.name}</p>}
              {student ? (
                <div className="flex flex-wrap gap-2">
                  <span className={student.feesOwedKobo > 0 ? WARN : GOOD}>{student.feesOwedKobo > 0 ? `Fees owed: ${naira(student.feesOwedKobo)}` : 'No fees owed'}</span>
                  {student.wallet ? <span className={CHIP}>Wallet: {naira(student.wallet.balanceKobo)}</span> : null}
                </div>
              ) : null}
              <fieldset>
                <legend className={LABEL}>What for</legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  {purposes.map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={purpose === key} className={purpose === key ? PRIMARY : SECONDARY} onClick={() => setPurpose(key)}>{label}</button>
                  ))}
                </div>
              </fieldset>
              {purpose === 'item' ? (
                <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
                  <label className={LABEL}>Item
                    <select className={FIELD} value={itemId} onChange={event => setItemId(event.target.value)}>
                      {data.items.map(row => <option key={row.id} value={row.id}>{row.name} — {naira(row.amountKobo)}</option>)}
                    </select>
                  </label>
                  <label className={LABEL}>How many
                    <input className={FIELD} type="number" min="1" max="20" value={quantity} onChange={event => setQuantity(event.target.value)} />
                  </label>
                </div>
              ) : (
                <label className={LABEL}>Amount (₦)
                  <input className={FIELD} inputMode="decimal" value={amount} placeholder={purpose === 'fees' && student?.feesOwedKobo ? String(student.feesOwedKobo / 100) : '5000'} onChange={event => setAmount(event.target.value)} />
                  {purpose === 'fees' && student?.feesOwedKobo > 0 ? (
                    <button type="button" className="mt-1 text-xs font-bold text-[#191970] underline dark:text-indigo-200" onClick={() => setAmount(String(student.feesOwedKobo / 100))}>Pay all {naira(student.feesOwedKobo)}</button>
                  ) : null}
                </label>
              )}
              {quote ? (
                <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-2xl bg-slate-100 p-3 text-sm text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                  <dt>The school receives</dt><dd className="text-right font-bold">{naira(quote.amountKobo)}</dd>
                  <dt>Payment charge (Flutterwave)</dt><dd className="text-right font-bold">{naira(quote.flutterwaveKobo)}</dd>
                  <dt>Ndovera processing fee (0.5%)</dt><dd className="text-right font-bold">{naira(quote.platformKobo)}</dd>
                  <dt className="font-black">You pay</dt><dd className="text-right font-black">{naira(quote.grossKobo)}</dd>
                </dl>
              ) : <p className={MUTED}>The smallest online payment is ₦100.</p>}
              <button type="submit" className={PRIMARY} disabled={busy || !quote}>{busy ? 'Opening Flutterwave…' : quote ? `Pay ${naira(quote.grossKobo)}` : 'Pay'}</button>
              <p className={MUTED}>Card, bank transfer or USSD on Flutterwave’s page. A receipt is ready below once the payment goes through.</p>
            </form>
          )}
          <section className={CARD}>
            <h2 className={SUBHEADING}>Paid online</h2>
            <p className={MUTED}>Your last 30 payments. Press Receipt to print it or save it as a PDF. School fee receipts are also under Fees → Receipts.</p>
            {!data.payments?.length ? <p className={MUTED}>Nothing yet.</p> : (
              <ul className="mt-2 divide-y divide-slate-200 dark:divide-white/10">
                {data.payments.map(payment => (
                  <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span><span className="font-bold">{payment.label}</span>{payment.studentName ? ` · ${payment.studentName}` : ''} · {String(payment.paidAt || payment.createdAt).slice(0, 10)}</span>
                    <span className="flex items-center gap-2"><span className="font-bold">{naira(payment.amountKobo)}</span><span className={payment.applied ? GOOD : WARN}>{payment.applied ? 'Recorded' : 'Being recorded'}</span>
                      <button type="button" className={SECONDARY} onClick={() => { try { printReceipt(onlinePaymentReceipt(payment, data.schoolName || 'School')); } catch (err) { setError(err.message); } }}>Receipt</button></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
