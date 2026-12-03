import React, { useEffect, useState } from 'react';
import { listBooks, myLoans } from './libraryService';

// For students, staff and parents: the school's books (to find one and ask at the desk) and the
// books on loan — your own, or your children's when you are a parent.

const naira = cents => `₦${(Number(cents || 0) / 100).toLocaleString('en-NG')}`;
const CARD = 'rounded-2xl border border-[#c9a96e]/40 bg-white/80 p-4 text-[#191970] dark:border-white/10 dark:bg-slate-900/50 dark:text-slate-100';
const FIELD = 'w-full rounded-xl border border-[#c9a96e]/50 bg-white px-3 py-2 text-sm text-[#191970] dark:border-white/15 dark:bg-slate-900 dark:text-slate-100';

export default function StudentLibrary({ user = {} }) {
  const isParent = String(user.role || '').toLowerCase() === 'parent';
  const [loans, setLoans] = useState(null);
  const [q, setQ] = useState('');
  const [books, setBooks] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { myLoans().then(result => setLoans(result.loans || [])).catch(err => { setLoans([]); setError(err.message); }); }, []);
  useEffect(() => {
    const timer = setTimeout(() => listBooks({ q }).then(result => setBooks(result.books || [])).catch(err => setError(err.message)), 250);
    return () => clearTimeout(timer);
  }, [q]);
  const out = (loans || []).filter(loan => loan.status === 'out');
  const charges = (loans || []).filter(loan => loan.chargeCents && !loan.chargePaid);
  return (
    <section className="space-y-4" aria-label="School library">
      {error ? <p role="alert" className="text-sm font-semibold text-[#800000] dark:text-rose-300">{error}</p> : null}
      <div className={CARD}>
        <p className="text-sm font-black">{isParent ? "Your children's library books" : 'Your library books'}</p>
        {loans === null ? <p className="text-sm">Loading…</p> : null}
        {loans && !out.length ? <p className="mt-1 text-sm">{isParent ? 'No books out on loan.' : 'You have no books out.'}</p> : null}
        <ul className="mt-2 space-y-1 text-sm">
          {out.map(loan => (
            <li key={loan.id}>
              <b>{loan.bookTitle}</b>{isParent ? ` · ${loan.borrowerName}` : ''} · due {loan.dueOn}
              {loan.overdueDays ? <span className="ml-2 rounded-full bg-[#fdecee] px-2 py-0.5 text-xs font-bold text-[#800000]">{loan.overdueDays} day{loan.overdueDays === 1 ? '' : 's'} overdue</span> : null}
            </li>
          ))}
        </ul>
        {charges.length ? <p className="mt-2 text-sm font-semibold text-[#800000] dark:text-rose-300">Library charges to pay: {charges.map(loan => `${naira(loan.chargeCents)} (${loan.bookTitle}, ${loan.status})`).join('; ')}</p> : null}
      </div>
      <div className={CARD}>
        <p className="text-sm font-black">The school's books</p>
        <input aria-label="Search the books" className={`${FIELD} mt-2`} value={q} onChange={event => setQ(event.target.value)} placeholder="Search by title, author, subject…" />
        <ul className="mt-2 space-y-1 text-sm">
          {books.map(book => (
            <li key={book.id} className="flex flex-wrap justify-between gap-2">
              <span><b>{book.title}</b>{book.author ? ` · ${book.author}` : ''}</span>
              <span className={`text-xs font-bold ${book.available ? 'text-[#1a5c38] dark:text-emerald-300' : 'text-[#800000] dark:text-rose-300'}`}>{book.available ? `${book.available} on the shelf` : 'All out'}</span>
            </li>
          ))}
          {!books.length ? <li>{q ? 'No book matches.' : 'The library has not added its books yet.'}</li> : null}
        </ul>
        <p className="mt-2 text-xs">To borrow a book, ask at the library desk.</p>
      </div>
    </section>
  );
}
