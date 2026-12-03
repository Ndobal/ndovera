import React, { useCallback, useEffect, useState } from 'react';
import { archiveBook, findBorrowers, lendBook, libraryReport, listBooks, listLoans, markChargePaid, returnLoan, saveBook } from './libraryService';
import { askConfirm, askText } from '../../shared/components/AppDialog';

// The library desk (librarian, Owner, HoS, admin, ICT): the books, lending to the school's own
// students and staff, books out and overdue, returns (good, damaged or lost with a charge),
// unpaid charges, and the report.

const naira = cents => `₦${(Number(cents || 0) / 100).toLocaleString('en-NG')}`;
const CARD = 'rounded-2xl border border-[#c9a96e]/40 bg-white/80 p-4 text-[#191970] dark:border-white/10 dark:bg-slate-900/50 dark:text-slate-100';
const FIELD = 'w-full rounded-xl border border-[#c9a96e]/50 bg-white px-3 py-2 text-sm text-[#191970] dark:border-white/15 dark:bg-slate-900 dark:text-slate-100';
const LABEL = 'block text-xs font-bold text-[#800020] dark:text-slate-200';
const PRIMARY = 'rounded-xl bg-[#1a5c38] px-3 py-2 text-xs font-bold text-white disabled:opacity-60';
const SECONDARY = 'rounded-xl bg-[#191970] px-3 py-2 text-xs font-bold text-white disabled:opacity-60';
const TABS = [['books', 'Books'], ['out', 'Out & overdue'], ['charges', 'Charges'], ['report', 'Report']];
const EMPTY_BOOK = { title: '', author: '', isbn: '', category: '', subject: '', classLevel: '', copies: 1, shelf: '' };

function BookForm({ initial, onSaved, onCancel }) {
  const [form, setForm] = useState({ ...EMPTY_BOOK, ...(initial || {}) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { const result = await saveBook(form); onSaved(result.book); if (!initial) setForm(EMPTY_BOOK); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className={`${CARD} grid gap-2 sm:grid-cols-4`} aria-label={initial ? 'Change a book' : 'Add a book'}>
      <p className="text-sm font-black sm:col-span-4">{initial ? `Change "${initial.title}"` : 'Add a book (the same ISBN again adds copies)'}</p>
      <label className={`${LABEL} sm:col-span-2`}>Title<input required className={FIELD} value={form.title} onChange={set('title')} /></label>
      <label className={LABEL}>Author<input className={FIELD} value={form.author} onChange={set('author')} /></label>
      <label className={LABEL}>ISBN<input className={FIELD} value={form.isbn} onChange={set('isbn')} /></label>
      <label className={LABEL}>Category<input className={FIELD} value={form.category} onChange={set('category')} placeholder="e.g. Literature" /></label>
      <label className={LABEL}>Subject<input className={FIELD} value={form.subject} onChange={set('subject')} /></label>
      <label className={LABEL}>Class<input className={FIELD} value={form.classLevel} onChange={set('classLevel')} placeholder="e.g. JSS 1" /></label>
      <label className={LABEL}>Copies<input type="number" min="0" className={FIELD} value={form.copies} onChange={set('copies')} /></label>
      <label className={LABEL}>Shelf<input className={FIELD} value={form.shelf} onChange={set('shelf')} /></label>
      <div className="flex items-end gap-2 sm:col-span-3">
        <button type="submit" disabled={busy} className={PRIMARY}>{busy ? 'Saving…' : initial ? 'Save' : 'Add book'}</button>
        {onCancel ? <button type="button" className={SECONDARY} onClick={onCancel}>Cancel</button> : null}
        {error ? <span role="alert" className="text-xs font-semibold text-[#800000] dark:text-rose-300">{error}</span> : null}
      </div>
    </form>
  );
}

/** Lend one book: find the student or member of staff by name, choose the days. */
function LendForm({ book, onLent, onCancel }) {
  const [q, setQ] = useState('');
  const [people, setPeople] = useState([]);
  const [days, setDays] = useState(14);
  const [error, setError] = useState('');
  useEffect(() => {
    if (q.trim().length < 2) { setPeople([]); return undefined; }
    const timer = setTimeout(() => findBorrowers(q).then(result => setPeople(result.people || [])).catch(err => setError(err.message)), 300);
    return () => clearTimeout(timer);
  }, [q]);
  async function lend(person) {
    setError('');
    try { await lendBook({ bookId: book.id, borrowerId: person.id, days: Number(days) }); onLent(`"${book.title}" lent to ${person.name} for ${days} days.`); } catch (err) { setError(err.message); }
  }
  return (
    <div className={`${CARD} mt-2`}>
      <p className="text-sm font-black">Lend "{book.title}" ({book.available} of {book.copies} on the shelf)</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <label className={`${LABEL} sm:col-span-2`}>Student or staff name<input className={FIELD} value={q} onChange={event => setQ(event.target.value)} placeholder="Type at least two letters" /></label>
        <label className={LABEL}>Days<input type="number" min="1" max="120" className={FIELD} value={days} onChange={event => setDays(event.target.value)} /></label>
      </div>
      <ul className="mt-2 space-y-1">
        {people.map(person => (
          <li key={person.id} className="flex items-center justify-between gap-2 text-sm">
            <span>{person.name} <span className="text-xs">({person.role})</span></span>
            <button type="button" className={PRIMARY} onClick={() => lend(person)}>Lend</button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" className={SECONDARY} onClick={onCancel}>Close</button>
        {error ? <span role="alert" className="text-xs font-semibold text-[#800000] dark:text-rose-300">{error}</span> : null}
      </div>
    </div>
  );
}

function BooksTab({ onMessage }) {
  const [q, setQ] = useState('');
  const [data, setData] = useState({ books: [], nextOffset: null });
  const [editing, setEditing] = useState(null);
  const [lending, setLending] = useState(null);
  const load = useCallback(() => listBooks({ q }).then(setData).catch(err => onMessage(err.message)), [q, onMessage]);
  useEffect(() => { const timer = setTimeout(load, 250); return () => clearTimeout(timer); }, [load]);
  async function archive(book) {
    if (!(await askConfirm(`Take "${book.title}" off the shelves? Its history is kept.`))) return;
    try { await archiveBook(book.id); load(); } catch (err) { onMessage(err.message); }
  }
  return (
    <div className="space-y-3">
      <BookForm onSaved={book => { onMessage(`"${book.title}" saved: ${book.copies} cop${book.copies === 1 ? 'y' : 'ies'}.`); load(); }} />
      <input aria-label="Search the books" className={FIELD} value={q} onChange={event => setQ(event.target.value)} placeholder="Search by title, author, ISBN, category or subject" />
      <ul className="space-y-2">
        {data.books.map(book => (
          <li key={book.id} className={CARD}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-[200px] flex-1"><b>{book.title}</b>{book.author ? ` · ${book.author}` : ''}<span className="block text-xs">{[book.category, book.subject, book.classLevel, book.isbn && `ISBN ${book.isbn}`, book.shelf && `shelf ${book.shelf}`].filter(Boolean).join(' · ')}</span></span>
              <span className={`text-xs font-bold ${book.available ? 'text-[#1a5c38] dark:text-emerald-300' : 'text-[#800000] dark:text-rose-300'}`}>{book.available} of {book.copies} on the shelf</span>
              <button type="button" className={PRIMARY} disabled={!book.available} onClick={() => setLending(lending === book.id ? null : book.id)}>Lend</button>
              <button type="button" className={SECONDARY} onClick={() => setEditing(editing === book.id ? null : book.id)}>Change</button>
              <button type="button" className="text-xs font-bold underline" onClick={() => archive(book)}>Archive</button>
            </div>
            {editing === book.id ? <div className="mt-2"><BookForm initial={book} onSaved={() => { setEditing(null); load(); }} onCancel={() => setEditing(null)} /></div> : null}
            {lending === book.id ? <LendForm book={book} onLent={text => { setLending(null); onMessage(text); load(); }} onCancel={() => setLending(null)} /> : null}
          </li>
        ))}
        {!data.books.length ? <li className="text-sm">{q ? 'No book matches.' : 'No books yet. Add the first one above.'}</li> : null}
      </ul>
      {data.nextOffset !== null ? <p className="text-xs">Showing the first 100. Search to find others.</p> : null}
    </div>
  );
}

function LoansTab({ status, onMessage }) {
  const [loans, setLoans] = useState([]);
  const load = useCallback(() => listLoans(status).then(result => setLoans(result.loans || [])).catch(err => onMessage(err.message)), [status, onMessage]);
  useEffect(() => { load(); }, [load]);
  async function close(loan, condition) {
    let charge = '';
    if (condition !== 'good') {
      charge = await askText(`${condition === 'lost' ? 'Lost' : 'Damaged'}: "${loan.bookTitle}" (${loan.borrowerName}). Charge in naira (leave empty for none):`, '');
      if (charge === null) return;
    }
    try { await returnLoan(loan.id, { condition, charge }); onMessage(condition === 'good' ? `"${loan.bookTitle}" is back.` : `Recorded as ${condition}.`); load(); } catch (err) { onMessage(err.message); }
  }
  async function paid(loan) {
    try { await markChargePaid(loan.id, true); onMessage(`${loan.borrowerName}'s charge of ${naira(loan.chargeCents)} marked paid.`); load(); } catch (err) { onMessage(err.message); }
  }
  return (
    <ul className="space-y-2">
      {loans.map(loan => (
        <li key={loan.id} className={`${CARD} flex flex-wrap items-center gap-2`}>
          <span className="min-w-[220px] flex-1"><b>{loan.bookTitle}</b> · {loan.borrowerName} <span className="text-xs">({loan.borrowerRole})</span>
            <span className="block text-xs">Borrowed {loan.borrowedOn} · due {loan.dueOn}{loan.overdueDays ? ` · ${loan.overdueDays} day${loan.overdueDays === 1 ? '' : 's'} overdue` : ''}{loan.chargeCents ? ` · charge ${naira(loan.chargeCents)}` : ''}{loan.note ? ` · ${loan.note}` : ''}</span></span>
          {loan.overdueDays ? <span className="rounded-full bg-[#fdecee] px-2 py-0.5 text-xs font-bold text-[#800000]">Overdue</span> : null}
          {status === 'charges' ? <button type="button" className={PRIMARY} onClick={() => paid(loan)}>Mark paid</button> : (
            <>
              <button type="button" className={PRIMARY} onClick={() => close(loan, 'good')}>Returned</button>
              <button type="button" className={SECONDARY} onClick={() => close(loan, 'damaged')}>Damaged</button>
              <button type="button" className="rounded-xl bg-[#800020] px-3 py-2 text-xs font-bold text-white" onClick={() => close(loan, 'lost')}>Lost</button>
            </>
          )}
        </li>
      ))}
      {!loans.length ? <li className="text-sm">{status === 'charges' ? 'No unpaid charges.' : 'No books out.'}</li> : null}
    </ul>
  );
}

function ReportTab({ onMessage }) {
  const [report, setReport] = useState(null);
  useEffect(() => { libraryReport().then(result => setReport(result.report)).catch(err => onMessage(err.message)); }, [onMessage]);
  if (!report) return <p className="text-sm">Loading…</p>;
  const tiles = [['Titles', report.titles], ['Copies', report.copies], ['Out now', report.outNow], ['Overdue', report.overdue], ['Loans this year', report.loansThisYear], ['Lost this year', report.lostThisYear], ['Damaged this year', report.damagedThisYear], ['Charges unpaid', naira(report.chargesUnpaidCents)]];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([label, value]) => <div key={label} className={`${CARD} text-center`}><p className="text-xl font-black">{value}</p><p className="text-xs font-semibold">{label}</p></div>)}
      </div>
      <div className={CARD}>
        <p className="text-sm font-black">Most borrowed this year</p>
        <ol className="mt-1 list-decimal pl-5 text-sm">{report.popular.map(book => <li key={book.bookId}>{book.title} · {book.loans} loan{book.loans === 1 ? '' : 's'}</li>)}</ol>
        {!report.popular.length ? <p className="text-sm">No loans yet this year.</p> : null}
      </div>
    </div>
  );
}

export default function AdminLibrary() {
  const [tab, setTab] = useState('books');
  const [message, setMessage] = useState('');
  const onMessage = useCallback(text => setMessage(text), []);
  return (
    <section className="space-y-4" aria-label="Library desk">
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setMessage(''); }}
            className={`rounded-xl px-4 py-2 text-sm font-bold ${tab === key ? 'bg-[#191970] text-white' : 'border border-[#191970]/40 bg-white text-[#191970] dark:border-white/20 dark:bg-slate-900 dark:text-slate-100'}`}>{label}</button>
        ))}
      </div>
      {message ? <p role="status" className="rounded-xl bg-[#fff8ef] px-3 py-2 text-sm font-semibold text-[#191970]">{message}</p> : null}
      {tab === 'books' ? <BooksTab onMessage={onMessage} /> : null}
      {tab === 'out' ? <LoansTab status="out" onMessage={onMessage} /> : null}
      {tab === 'charges' ? <LoansTab status="charges" onMessage={onMessage} /> : null}
      {tab === 'report' ? <ReportTab onMessage={onMessage} /> : null}
    </section>
  );
}
