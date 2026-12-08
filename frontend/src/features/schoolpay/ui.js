// Shared look for the payment, wallet and admission pages: every text colour paired with its
// background in light and dark mode (contrast.test.jsx checks them).
export const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
export const FIELD = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white';
export const LABEL = 'block text-xs font-bold text-slate-700 dark:text-slate-200';
export const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
export const SECONDARY = 'rounded-full border border-[#191970] px-3 py-1.5 text-sm font-bold text-[#191970] disabled:opacity-60 dark:border-indigo-300 dark:text-indigo-200';
export const DANGER = 'rounded-full border border-rose-700 px-3 py-1.5 text-sm font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200';
export const MUTED = 'text-sm text-slate-600 dark:text-slate-300';
export const CHIP = 'rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-bold text-slate-800 dark:bg-slate-700 dark:text-slate-100';
export const GOOD = 'rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100';
export const WARN = 'rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-100';
export const BAD = 'rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-900 dark:bg-rose-900/60 dark:text-rose-100';
export const NOTICE = 'rounded-2xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100';
export const ALERT = 'rounded-2xl bg-rose-50 p-3 text-sm font-bold text-rose-900 dark:bg-rose-950 dark:text-rose-100';
export const HEADING = 'text-2xl font-black text-[#191970] dark:text-white';
export const SUBHEADING = 'text-lg font-black text-[#191970] dark:text-white';
export const PAGE = 'mx-auto max-w-5xl space-y-4 p-4 text-slate-900 dark:text-slate-100';
export const today = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
