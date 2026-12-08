import React, { useState } from 'react';
import { isPlaceholderEmail, rememberMyEmail, saveMyEmail } from './familyPrompts';

// A parent who signed up without an email is asked for one at each sign-in until they (or the
// school) add it. Closing it is fine: it asks again next time.
const DISMISS_KEY = 'ndv.parentEmailPromptClosed';

export default function ParentEmailPrompt({ user }) {
  const role = String(user?.activeRole || user?.role || '').toLowerCase();
  const [closed, setClosed] = useState(() => { try { return window.sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  if (role !== 'parent' || !isPlaceholderEmail(user?.email) || closed) return null;
  const close = () => { try { window.sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ } setClosed(true); };
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { const result = await saveMyEmail(email); rememberMyEmail(result.email); setDone(true); setTimeout(close, 2500); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <div className="px-4 pt-4 sm:px-6 lg:px-8">
      <form onSubmit={submit} aria-label="Add your email" className="rounded-3xl border border-[#c9a96e]/50 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100">
        {done ? <p role="status" className="text-sm font-bold text-emerald-900 dark:text-emerald-200">Thank you. Your email is saved; you can sign in with it or your phone.</p> : (
          <>
            <p className="font-black">Add your email address</p>
            <p className="text-sm text-slate-700 dark:text-slate-300">The school has no email for you yet. Add one to get results, receipts and notices by email. You can still sign in with your phone.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <label className="sr-only" htmlFor="parent-email-prompt">Your email</label>
              <input id="parent-email-prompt" type="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com"
                className="min-w-[14rem] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white" />
              <button disabled={busy} className="rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600">Save email</button>
              <button type="button" onClick={close} className="rounded-full border border-[#191970] px-4 py-2 text-sm font-bold text-[#191970] dark:border-indigo-300 dark:text-indigo-200">Not now</button>
            </div>
            {error ? <p role="alert" className="mt-2 text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
          </>
        )}
      </form>
    </div>
  );
}
