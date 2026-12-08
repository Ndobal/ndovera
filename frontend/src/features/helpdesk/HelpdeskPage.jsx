import React, { useCallback, useEffect, useState } from 'react';
import {
  PRIORITY_LABELS, STATUS_LABELS, addTicketNote, confirmTicket, escalateTicket, findStaff, getHelpdeskContext, getTicket,
  getTicketReport, listTickets, raiseTicket, reopenTicket, updateTicket, when,
} from './helpdeskApi';
import { askText } from '../../shared/components/AppDialog';

// Help & Complaints: anyone raises a ticket and follows it; the department its category names
// replies, notes, assigns and resolves; the Head of School and Owner see everything and the report.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const FIELD = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white';
const LABEL = 'block text-xs font-bold text-slate-700 dark:text-slate-200';
const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
const SECONDARY = 'rounded-full border border-[#191970] px-4 py-2 text-sm font-bold text-[#191970] dark:border-indigo-300 dark:text-indigo-200';
const DANGER = 'rounded-full border border-rose-700 px-4 py-2 text-sm font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200';
const MUTED = 'text-sm text-slate-600 dark:text-slate-300';
const CHIP = 'rounded-full px-2.5 py-0.5 text-xs font-bold';
const STATUS_TONE = {
  open: 'bg-sky-100 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100',
  in_progress: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-900/50 dark:text-indigo-100',
  waiting: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100',
  resolved: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100',
  closed: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
};
const PRIORITY_TONE = {
  low: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
  normal: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
  high: 'bg-orange-100 text-orange-900 dark:bg-orange-900/50 dark:text-orange-100',
  urgent: 'bg-rose-100 text-rose-900 dark:bg-rose-900/50 dark:text-rose-100',
};
const ALERT = `${CHIP} bg-rose-100 text-rose-900 dark:bg-rose-900/50 dark:text-rose-100`;

function Chips({ ticket }) {
  return (
    <span className="flex flex-wrap gap-1">
      <span className={`${CHIP} ${STATUS_TONE[ticket.status] || STATUS_TONE.closed}`}>{STATUS_LABELS[ticket.status] || ticket.status}</span>
      <span className={`${CHIP} ${PRIORITY_TONE[ticket.priority] || PRIORITY_TONE.normal}`}>{PRIORITY_LABELS[ticket.priority] || ticket.priority}</span>
      {ticket.escalationLevel > 0 ? <span className={ALERT}>Escalated</span> : null}
      {ticket.responseOverdue ? <span className={ALERT}>Reply overdue</span> : ticket.resolveOverdue ? <span className={ALERT}>Overdue</span> : null}
    </span>
  );
}

function TicketRow({ ticket, showRequester, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(ticket.id)} className={`${CARD} w-full text-left hover:border-[#191970] dark:hover:border-indigo-300`} aria-label={`Open ticket ${ticket.ref}: ${ticket.subject}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-black">{ticket.subject}</p>
        <Chips ticket={ticket} />
      </div>
      <p className={MUTED}>
        <span className="font-mono">{ticket.ref}</span> · {ticket.categoryLabel} · {ticket.departmentLabel} · {when(ticket.createdAt)}
        {showRequester ? <> · from <b className="text-slate-900 dark:text-white">{ticket.requesterName}</b></> : null}
        {ticket.studentName ? ` · about ${ticket.studentName}` : ''}
        {ticket.assigneeName ? ` · with ${ticket.assigneeName}` : ''}
      </p>
    </button>
  );
}

function RaiseForm({ context, onDone, onCancel }) {
  const [form, setForm] = useState({ category: context.categories[0]?.value || 'other', priority: 'normal', subject: '', description: '', studentId: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  const category = context.categories.find(item => item.value === form.category);
  const department = context.departments.find(item => item.value === category?.department);
  const priorities = context.priorities.filter(value => context.staff || value !== 'urgent');
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { const { ticket } = await raiseTicket(form); onDone(ticket); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form className={`${CARD} space-y-3`} onSubmit={submit} aria-label="Raise a ticket">
      <p className="font-black">Raise a ticket</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>What is it about?
          <select className={FIELD} value={form.category} onChange={set('category')}>{context.categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
        </label>
        <label className={LABEL}>How urgent?
          <select className={FIELD} value={form.priority} onChange={set('priority')}>{priorities.map(value => <option key={value} value={value}>{PRIORITY_LABELS[value]}</option>)}</select>
        </label>
        {context.children.length ? (
          <label className={LABEL}>About which child? (optional)
            <select className={FIELD} value={form.studentId} onChange={set('studentId')}>
              <option value="">— Not about a child —</option>
              {context.children.map(child => <option key={child.id} value={child.id}>{child.name}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      {department ? <p className={MUTED}>It goes to <b className="text-slate-900 dark:text-white">{department.label}</b>. You will see every reply here.</p> : null}
      <label className={LABEL}>Title
        <input className={FIELD} value={form.subject} onChange={set('subject')} placeholder="e.g. My transfer is not showing" />
      </label>
      <label className={LABEL}>Tell us what happened
        <textarea className={FIELD} rows={5} value={form.description} onChange={set('description')} />
      </label>
      {error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={PRIMARY} disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
        <button type="button" className={SECONDARY} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function AssignPicker({ onPick }) {
  const [q, setQ] = useState('');
  const [people, setPeople] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setPeople([]); return undefined; }
    const timer = setTimeout(() => { findStaff(q.trim()).then(data => setPeople(data.people || [])).catch(() => setPeople([])); }, 300);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <div>
      <label className={LABEL}>Assign to a member of staff
        <input className={FIELD} value={q} onChange={event => setQ(event.target.value)} placeholder="Type a name" />
      </label>
      {people.length ? (
        <ul className="mt-1 max-h-40 overflow-auto rounded-xl border border-slate-200 dark:border-white/10">
          {people.map(person => (
            <li key={person.id}><button type="button" className="w-full px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800" onClick={() => { onPick(person); setQ(''); setPeople([]); }}>{person.name} · {person.role}</button></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function TicketDetail({ ticketId, context, onBack, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [resolution, setResolution] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => getTicket(ticketId).then(setData).catch(err => setError(err.message)), [ticketId]);
  useEffect(() => { load(); }, [load]);

  async function run(action) {
    setBusy(true); setError('');
    try { await action(); await load(); onChanged(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  if (!data) return <div className={CARD}>{error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : <p className={MUTED}>Loading…</p>}</div>;
  const { ticket, notes, canHandle, isRequester } = data;
  const active = ['open', 'in_progress', 'waiting'].includes(ticket.status);
  const canEscalate = active && ticket.escalationLevel < 2 && (canHandle || ticket.responseOverdue || ticket.resolveOverdue || ticket.reopenedCount > 0);

  return (
    <section className="space-y-3" aria-label={`Ticket ${ticket.ref}`}>
      <button type="button" className={SECONDARY} onClick={onBack}>← All tickets</button>
      <article className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-black">{ticket.subject}</h2>
          <Chips ticket={ticket} />
        </div>
        <p className={MUTED}><span className="font-mono">{ticket.ref}</span> · {ticket.categoryLabel} · {ticket.departmentLabel} · raised by {ticket.requesterName} {when(ticket.createdAt)}{ticket.studentName ? ` · about ${ticket.studentName}` : ''}</p>
        <p className={MUTED}>{ticket.firstRespondedAt ? `First reply ${when(ticket.firstRespondedAt)}` : `Reply due by ${when(ticket.firstResponseDue)}`} · {ticket.resolvedAt ? `resolved ${when(ticket.resolvedAt)}` : `resolution due by ${when(ticket.resolveDue)}`}{ticket.assigneeName ? ` · with ${ticket.assigneeName}` : ''}</p>
        <p className="mt-2 whitespace-pre-wrap text-sm">{ticket.description}</p>
        {ticket.resolution ? <p className="mt-2 rounded-xl bg-emerald-100 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100"><b>Resolution:</b> {ticket.resolution}</p> : null}
        {ticket.rating ? <p className="mt-2 text-sm"><b>Rating:</b> {ticket.rating}/5{ticket.ratingComment ? ` — ${ticket.ratingComment}` : ''}</p> : null}
      </article>

      <ol className="space-y-2" aria-label="Conversation">
        {notes.map(item => (
          <li key={item.id} className={item.kind === 'event'
            ? 'px-2 text-xs text-slate-600 dark:text-slate-300'
            : item.internal
              ? 'rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-50'
              : `rounded-2xl p-3 text-sm ${item.side === 'requester' ? 'bg-sky-50 text-slate-900 dark:bg-sky-950/40 dark:text-slate-100' : 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'}`}>
            <span className="font-bold">{item.authorName}</span>{item.internal ? ' · staff only' : ''} · {when(item.createdAt)}
            <p className="whitespace-pre-wrap">{item.body}</p>
          </li>
        ))}
      </ol>

      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-bold text-rose-900 dark:bg-rose-900/50 dark:text-rose-100">{error}</p> : null}

      {ticket.status !== 'closed' ? (
        <form className={`${CARD} space-y-2`} aria-label="Send a message" onSubmit={event => { event.preventDefault(); run(async () => { await addTicketNote(ticket.id, { body: reply, internal }); setReply(''); setInternal(false); }); }}>
          <label className={LABEL}>{canHandle && !isRequester ? 'Reply' : 'Add a message'}
            <textarea className={FIELD} rows={3} value={reply} onChange={event => setReply(event.target.value)} />
          </label>
          {canHandle ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={internal} onChange={event => setInternal(event.target.checked)} /> Staff-only note (the person who raised it does not see it)</label> : null}
          <button type="submit" className={PRIMARY} disabled={busy || !reply.trim()}>Send</button>
        </form>
      ) : null}

      {canHandle && active ? (
        <div className={`${CARD} space-y-3`} aria-label="Handle the ticket">
          <p className="font-black">Handle</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={LABEL}>Status
              <select className={FIELD} value={ticket.status} disabled={busy} onChange={event => run(() => updateTicket(ticket.id, { status: event.target.value }))}>
                {['open', 'in_progress', 'waiting'].map(value => <option key={value} value={value}>{STATUS_LABELS[value]}</option>)}
              </select>
            </label>
            <label className={LABEL}>Priority
              <select className={FIELD} value={ticket.priority} disabled={busy} onChange={event => run(() => updateTicket(ticket.id, { priority: event.target.value }))}>
                {context.priorities.map(value => <option key={value} value={value}>{PRIORITY_LABELS[value]}</option>)}
              </select>
            </label>
            <label className={LABEL}>Department
              <select className={FIELD} value={ticket.department} disabled={busy} onChange={event => run(() => updateTicket(ticket.id, { department: event.target.value }))}>
                {context.departments.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[14rem] flex-1"><AssignPicker onPick={person => run(() => updateTicket(ticket.id, { assigneeId: person.id }))} /></div>
            <button type="button" className={SECONDARY} disabled={busy} onClick={() => run(() => updateTicket(ticket.id, { assigneeId: context.me.id }))}>Take it myself</button>
            {ticket.assigneeId ? <button type="button" className={SECONDARY} disabled={busy} onClick={() => run(() => updateTicket(ticket.id, { assigneeId: '' }))}>Unassign</button> : null}
          </div>
          <form className="space-y-2" onSubmit={event => { event.preventDefault(); run(async () => { await updateTicket(ticket.id, { status: 'resolved', resolution }); setResolution(''); }); }}>
            <label className={LABEL}>How was it resolved? (the person sees this)
              <textarea className={FIELD} rows={2} value={resolution} onChange={event => setResolution(event.target.value)} />
            </label>
            <button type="submit" className={PRIMARY} disabled={busy || resolution.trim().length < 3}>Mark resolved</button>
          </form>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {canEscalate ? <button type="button" className={DANGER} disabled={busy} onClick={async () => { const reason = await askText('Why does it need the Head of School and Owner?', ''); if (reason) run(() => escalateTicket(ticket.id, reason)); }}>Escalate</button> : null}
        {isRequester && ['resolved', 'closed'].includes(ticket.status) ? <button type="button" className={SECONDARY} disabled={busy} onClick={async () => { const reason = await askText('What is still wrong?', ''); if (reason) run(() => reopenTicket(ticket.id, reason)); }}>Reopen</button> : null}
      </div>

      {isRequester && ticket.status === 'resolved' ? (
        <form className={`${CARD} space-y-2`} aria-label="Confirm and rate" onSubmit={event => { event.preventDefault(); run(() => confirmTicket(ticket.id, rating, comment)); }}>
          <p className="font-black">Is it sorted? Rate how it was handled</p>
          <div role="radiogroup" aria-label="Rating" className="flex gap-2">
            {[1, 2, 3, 4, 5].map(value => (
              <label key={value} className={`cursor-pointer rounded-full border px-3 py-1 text-sm font-bold ${rating === value ? 'border-[#191970] bg-[#191970] text-white dark:border-indigo-300 dark:bg-indigo-600' : 'border-slate-300 text-slate-900 dark:border-white/20 dark:text-slate-100'}`}>
                <input type="radio" name="rating" className="sr-only" value={value} checked={rating === value} onChange={() => setRating(value)} />{value}
              </label>
            ))}
          </div>
          <label className={LABEL}>Comment (optional)
            <input className={FIELD} value={comment} onChange={event => setComment(event.target.value)} />
          </label>
          <button type="submit" className={PRIMARY} disabled={busy || !rating}>Confirm and close</button>
        </form>
      ) : null}
    </section>
  );
}

function Report() {
  const today = new Date().toISOString().slice(0, 10);
  const [range, setRange] = useState({ from: new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10), to: today });
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => getTicketReport(range.from, range.to).then(data => setReport(data.report)).catch(err => setError(err.message)), [range]);
  useEffect(() => { load(); }, [load]);
  const tile = (label, value) => <div className="rounded-2xl bg-slate-100 p-3 text-slate-900 dark:bg-slate-800 dark:text-slate-100"><p className="text-xs font-bold">{label}</p><p className="text-xl font-black">{value ?? '—'}</p></div>;
  const list = (title, counts) => (
    <div><p className="text-sm font-black">{title}</p>
      <ul className="text-sm">{Object.entries(counts || {}).sort((a, b) => b[1] - a[1]).map(([key, n]) => <li key={key}>{key.replace(/_/g, ' ')}: <b>{n}</b></li>)}</ul>
    </div>
  );
  return (
    <section className={`${CARD} space-y-3`} aria-label="Report">
      <div className="flex flex-wrap items-end gap-2">
        <label className={LABEL}>From<input type="date" className={FIELD} value={range.from} onChange={event => setRange(current => ({ ...current, from: event.target.value }))} /></label>
        <label className={LABEL}>To<input type="date" className={FIELD} value={range.to} onChange={event => setRange(current => ({ ...current, to: event.target.value }))} /></label>
      </div>
      {error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
      {report ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {tile('Tickets raised', report.total)}
            {tile('Still open', report.open)}
            {tile('Overdue', report.overdue)}
            {tile('Escalated', report.escalated)}
            {tile('Replied on time', `${report.respondedOnTime}/${report.responded}`)}
            {tile('Resolved on time', `${report.resolvedOnTime}/${report.resolved}`)}
            {tile('Average hours to resolve', report.averageResolveHours)}
            {tile('Satisfaction (out of 5)', report.averageRating)}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">{list('By department', report.byDepartment)}{list('By category', report.byCategory)}{list('By status', report.byStatus)}</div>
          {report.capped ? <p className={MUTED}>Showing the latest 2,000 tickets in this range.</p> : null}
        </>
      ) : null}
    </section>
  );
}

export default function HelpdeskPage() {
  const [context, setContext] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('mine');
  const [status, setStatus] = useState('');
  const [tickets, setTickets] = useState(null);
  const [openId, setOpenId] = useState('');
  const [raising, setRaising] = useState(false);
  const [notice, setNotice] = useState('');

  const loadContext = useCallback(() => getHelpdeskContext().then(setContext).catch(err => setError(err.message)), []);
  useEffect(() => { loadContext(); }, [loadContext]);
  const loadList = useCallback(() => {
    if (tab === 'mine' || tab === 'report') { setTickets(null); return; }
    listTickets(tab, status).then(data => setTickets(data.tickets || [])).catch(err => setError(err.message));
  }, [tab, status]);
  useEffect(() => { loadList(); }, [loadList]);

  if (!context) return <div className="p-8">{error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : <p className={MUTED}>Loading…</p>}</div>;
  const tabs = [['mine', 'My tickets'], ...(context.myDepartments.length ? [['queue', 'Department queue']] : []), ...(context.handler ? [['assigned', 'Assigned to me']] : []), ...(context.leader ? [['all', 'Every open ticket'], ['escalated', 'Escalated'], ['report', 'Report']] : [])];
  const shown = tab === 'mine' ? context.mine : tickets;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-8">
      <header className={CARD}>
        <h1 className="text-2xl font-black text-[#191970] dark:text-white">Help &amp; Complaints</h1>
        <p className={MUTED}>Report a problem, make a request or raise a complaint. It goes to the right department, and you can follow every reply here. If nobody replies in time, you can escalate it to the Head of School and Owner.</p>
        {!raising && !openId ? <button type="button" className={`${PRIMARY} mt-3`} onClick={() => { setRaising(true); setNotice(''); }}>Raise a ticket</button> : null}
      </header>
      {notice ? <p role="status" className="rounded-2xl bg-emerald-100 px-4 py-2 text-sm font-bold text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100">{notice}</p> : null}
      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-bold text-rose-900 dark:bg-rose-900/50 dark:text-rose-100">{error}</p> : null}

      {raising ? <RaiseForm context={context} onCancel={() => setRaising(false)} onDone={ticket => { setRaising(false); setNotice(`Sent as ${ticket.ref}. ${ticket.departmentLabel} will reply here.`); loadContext(); }} /> : null}

      {openId ? (
        <TicketDetail ticketId={openId} context={context} onBack={() => { setOpenId(''); loadList(); }} onChanged={() => { loadContext(); }} />
      ) : (
        <>
          {tabs.length > 1 ? (
            <div className="flex flex-wrap gap-2" role="tablist">
              {tabs.map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                  className={`rounded-full px-4 py-2 text-sm font-bold ${tab === key ? 'bg-[#191970] text-white dark:bg-indigo-600' : 'border border-[#191970] text-[#191970] dark:border-indigo-300 dark:text-indigo-200'}`}>{label}</button>
              ))}
            </div>
          ) : null}
          {['queue', 'assigned', 'all', 'escalated'].includes(tab) ? (
            <label className={`${LABEL} max-w-xs`}>Show
              <select className={FIELD} value={status} onChange={event => setStatus(event.target.value)}>
                <option value="">Open tickets</option>
                <option value="waiting">Waiting for a reply</option>
                <option value="closed">Resolved and closed</option>
              </select>
            </label>
          ) : null}
          {tab === 'report' ? <Report /> : (
            <div className="space-y-2">
              {!shown ? <p className={MUTED}>Loading…</p> : !shown.length ? <p className={MUTED}>{tab === 'mine' ? 'You have not raised any tickets.' : 'No tickets here.'}</p> : null}
              {(shown || []).map(ticket => <TicketRow key={ticket.id} ticket={ticket} showRequester={tab !== 'mine'} onOpen={setOpenId} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
