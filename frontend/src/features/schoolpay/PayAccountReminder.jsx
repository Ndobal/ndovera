import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPayAdmin } from './schoolPayApi';

// The Owner's reminder until parents can pay the school online. Asking for it also makes the
// school's account from the bank details given at registration, once the school is active.
// Shown once per sign-in session; closing it is fine.

const CLOSED_KEY = 'ndv.payAccountReminderClosed';

export default function PayAccountReminder() {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (sessionStorage.getItem(CLOSED_KEY)) return undefined;
    let cancelled = false;
    getPayAdmin(true).then(data => { if (!cancelled && data.canChangeAccount) setState(data); }).catch(() => null);
    return () => { cancelled = true; };
  }, []);
  if (!state) return null;
  const close = () => { sessionStorage.setItem(CLOSED_KEY, '1'); setState(null); };
  const madeNow = state.account.ready && state.account.source === 'created' && String(state.account.setBy || '').includes('(at registration)') && Date.now() - Date.parse(state.account.setAt) < 120_000;
  if (state.account.ready && !madeNow) return null;
  return (
    <div role="status" className="fixed bottom-4 right-4 z-40 max-w-sm rounded-3xl border border-[#c9a96e]/50 bg-white p-4 text-sm text-slate-900 shadow-xl dark:border-white/10 dark:bg-slate-900 dark:text-slate-100">
      {madeNow ? (
        <p><span className="font-black text-emerald-800 dark:text-emerald-200">Online payments are ready.</span> Parents’ payments go to {state.account.bankName} ••••{state.account.last4}{state.account.accountName ? ` (${state.account.accountName})` : ''}.</p>
      ) : state.pending?.error ? (
        <p><span className="font-black text-rose-800 dark:text-rose-200">Online payments are not set up.</span> Flutterwave could not use the account given at registration ({state.pending.bankName} ••••{state.pending.last4}): {state.pending.error}</p>
      ) : (
        <p><span className="font-black text-[#191970] dark:text-white">Let parents pay online.</span> Set the school’s bank account once and parents pay fees, admission fees and more straight into it. They pay the small charge.</p>
      )}
      <div className="mt-3 flex gap-2">
        <Link to="/roles/owner/school-pay" onClick={close} className="rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white dark:bg-indigo-600">{madeNow ? 'See it' : 'Set it up'}</Link>
        <button type="button" onClick={close} className="rounded-full border border-[#191970] px-3 py-1.5 text-sm font-bold text-[#191970] dark:border-indigo-300 dark:text-indigo-200">Later</button>
      </div>
    </div>
  );
}
