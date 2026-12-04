import React, { useCallback, useEffect, useState } from 'react';
import { getClasses, uploadEventMedia } from '../school/services/schoolApi';
import { CATEGORY_LABELS, addCost, addPeople, createEvent, dayLabel, findPeople, getEvent, getEventsReport, listEvents, markAttendance, naira, register, removeCost, savePlan, withdraw } from './eventsApi';

// School events from planning to the report. The people running events (Owner, Head of School,
// ICT) create them, open registration, add people, mark who came, keep the money and show the
// event on the website; everyone else sees the events meant for them and registers.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const FIELD = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white';
const LABEL = 'block text-xs font-bold text-slate-700 dark:text-slate-200';
const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
const SECONDARY = 'rounded-full border border-[#191970] px-4 py-2 text-sm font-bold text-[#191970] dark:border-indigo-300 dark:text-indigo-200';
const DANGER = 'rounded-full border border-rose-700 px-3 py-1 text-xs font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200';
const MUTED = 'text-sm text-slate-600 dark:text-slate-300';
const HEADING = 'text-lg font-black text-[#800000] dark:text-amber-200';

function EventHeading({ event }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-black">{event.title}</h3>
        <span className="flex gap-1">
          <span className="rounded-full bg-[#191970]/10 px-2.5 py-0.5 text-xs font-bold text-[#191970] dark:bg-white/10 dark:text-slate-100">{CATEGORY_LABELS[event.plan?.category] || 'Other'}</span>
          {event.status === 'cancelled' ? <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-900">Cancelled</span> : null}
        </span>
      </div>
      <p className={MUTED}>{dayLabel(event.startDate)}{event.endDate && event.endDate !== event.startDate ? ` – ${dayLabel(event.endDate)}` : ''}{event.startTime ? ` · ${event.startTime}${event.endTime ? `–${event.endTime}` : ''}` : ''}{event.location ? ` · ${event.location}` : ''}</p>
      {event.description ? <p className="mt-1 text-sm">{event.description}</p> : null}
    </>
  );
}

/** Parents, students and staff: the events meant for them, and registering. */
function ViewerEvents({ data, act }) {
  const children = data.children || [];
  const [childFor, setChildFor] = useState({});
  const upcoming = (data.events || []).filter(event => (event.endDate || event.startDate) >= data.today).reverse();
  if (!upcoming.length) return <p className={`${CARD} ${MUTED}`}>No events coming up for you.</p>;
  return upcoming.map(event => {
    const open = event.plan?.registration === 'open' && !(event.plan.closesOn && data.today > event.plan.closesOn);
    const left = event.plan?.capacity != null ? Math.max(0, event.plan.capacity - (event.plan.registered || 0)) : null;
    const chosen = childFor[event.id] || children.find(child => !event.mine.some(item => item.forStudentId === child.id))?.id || '';
    return (
      <article key={event.id} className={CARD} aria-label={event.title}>
        <EventHeading event={event} />
        {event.mine.length ? (
          <ul className="mt-2 space-y-1">
            {event.mine.map(item => (
              <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">Registered{item.forStudentName ? `: ${item.forStudentName}` : ''}</span>
                {open ? <button type="button" className={DANGER} onClick={() => act(() => withdraw(event.id, { studentId: item.forStudentId }), 'Withdrawn.')}>Withdraw</button> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {open ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            {children.length ? (
              <label className={LABEL}>Child
                <select className={FIELD} value={chosen} onChange={e => setChildFor(current => ({ ...current, [event.id]: e.target.value }))}>
                  {children.map(child => <option key={child.id} value={child.id}>{child.name}{child.className ? ` (${child.className})` : ''}</option>)}
                </select>
              </label>
            ) : null}
            {children.length || !event.mine.length ? (
              <button type="button" className={PRIMARY} disabled={left === 0} onClick={() => act(() => register(event.id, children.length ? chosen : undefined), 'Registered.')}>
                {left === 0 ? 'Full' : children.length ? 'Register my child' : 'Register'}
              </button>
            ) : null}
            <span className={MUTED}>{left != null ? `${left} place${left === 1 ? '' : 's'} left` : ''}{event.plan.closesOn ? ` · closes ${dayLabel(event.plan.closesOn)}` : ''}</span>
          </div>
        ) : null}
      </article>
    );
  });
}

function NewEvent({ classes, act, onDone }) {
  const [form, setForm] = useState({ title: '', startDate: '', endDate: '', startTime: '', endTime: '', location: '', description: '', roles: [], classIds: [], reminderMinutes: '1440' });
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  const toggle = (key, value) => setForm(current => ({ ...current, [key]: current[key].includes(value) ? current[key].filter(item => item !== value) : [...current[key], value] }));
  async function save(event) {
    event.preventDefault();
    const ok = await act(() => createEvent({ title: form.title, startDate: form.startDate, endDate: form.endDate || form.startDate, startTime: form.startTime, endTime: form.endTime, location: form.location, description: form.description, reminderMinutes: form.reminderMinutes === '' ? null : Number(form.reminderMinutes), audience: { roles: form.roles, classIds: form.classIds } }), 'Event added to the school calendar. Plan it below.');
    if (ok) onDone();
  }
  return (
    <form className={`${CARD} space-y-3`} onSubmit={save} aria-label="New event">
      <h2 className={HEADING}>New event</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={`${LABEL} sm:col-span-2`}>Title<input className={FIELD} value={form.title} onChange={set('title')} required maxLength={120} placeholder="e.g. Inter-house sports" /></label>
        <label className={LABEL}>Date<input className={FIELD} type="date" value={form.startDate} onChange={set('startDate')} required /></label>
        <label className={LABEL}>Ends (if more than a day)<input className={FIELD} type="date" value={form.endDate} min={form.startDate} onChange={set('endDate')} /></label>
        <label className={LABEL}>Starts at<input className={FIELD} type="time" value={form.startTime} onChange={set('startTime')} /></label>
        <label className={LABEL}>Ends at<input className={FIELD} type="time" value={form.endTime} onChange={set('endTime')} /></label>
        <label className={LABEL}>Venue<input className={FIELD} value={form.location} onChange={set('location')} maxLength={160} /></label>
        <label className={LABEL}>Reminder
          <select className={FIELD} value={form.reminderMinutes} onChange={set('reminderMinutes')}>
            <option value="">None</option><option value="60">1 hour before</option><option value="1440">1 day before</option><option value="10080">1 week before</option>
          </select>
        </label>
        <label className={`${LABEL} sm:col-span-2`}>Description<textarea className={FIELD} rows={2} value={form.description} onChange={set('description')} maxLength={2000} /></label>
      </div>
      <fieldset>
        <legend className={LABEL}>Who it is for (nothing ticked = everyone)</legend>
        <div className="mt-1 flex flex-wrap gap-3 text-sm">
          {[['staff', 'Staff'], ['parent', 'Parents'], ['student', 'Students']].map(([key, label]) => (
            <label key={key} className="flex items-center gap-1"><input type="checkbox" checked={form.roles.includes(key)} onChange={() => toggle('roles', key)} />{label}</label>
          ))}
        </div>
        {classes.length ? (
          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            {classes.map(item => (
              <label key={item.id} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 dark:border-white/10"><input type="checkbox" checked={form.classIds.includes(item.id)} onChange={() => toggle('classIds', item.id)} />{item.name}</label>
            ))}
          </div>
        ) : null}
      </fieldset>
      <button type="submit" className={PRIMARY}>Add the event</button>
    </form>
  );
}

function EventPlanner({ eventId, classes, act, onClose }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [plan, setPlanForm] = useState(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [classId, setClassId] = useState('');
  const [cost, setCost] = useState({ kind: 'spend', label: '', amount: '', paidOn: '' });
  const load = useCallback(() => getEvent(eventId).then(data => { setDetail(data); setPlanForm({ ...data.plan, capacity: data.plan.capacity ?? '' }); }).catch(err => setError(err.message)), [eventId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const timer = setTimeout(() => findPeople(q.trim()).then(data => setFound(data.people || [])).catch(() => setFound([])), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const run = async (fn, message) => { if (await act(fn, message)) await load(); };
  if (error) return <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-semibold text-rose-900">{error}</p>;
  if (!detail || !plan) return <p className={MUTED}>Loading…</p>;
  const { event, people, costs, money, attendance, media } = detail;
  const setPlan = key => e => setPlanForm(current => ({ ...current, [key]: e.target.value }));

  return (
    <section className={`${CARD} space-y-5`} aria-label={`Plan: ${event.title}`}>
      <div className="flex items-start justify-between gap-2"><div className="min-w-0 flex-1"><EventHeading event={{ ...event, plan }} /></div><button type="button" className={SECONDARY} onClick={onClose}>Close</button></div>

      <form className="grid gap-3 sm:grid-cols-4" aria-label="Plan" onSubmit={e => { e.preventDefault(); run(() => savePlan(event.id, { category: plan.category, registration: plan.registration, capacity: plan.capacity === '' ? null : Number(plan.capacity), closesOn: plan.closesOn, reportNotes: plan.reportNotes }), 'Plan saved.'); }}>
        <label className={LABEL}>Category<select className={FIELD} value={plan.category} onChange={setPlan('category')}>{Object.entries(CATEGORY_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className={LABEL}>Registration<select className={FIELD} value={plan.registration} onChange={setPlan('registration')}><option value="none">Closed (the school adds people)</option><option value="open">Open (people register)</option></select></label>
        <label className={LABEL}>Places (empty = no limit)<input className={FIELD} inputMode="numeric" value={plan.capacity} onChange={setPlan('capacity')} /></label>
        <label className={LABEL}>Registration closes<input className={FIELD} type="date" value={plan.closesOn || ''} onChange={setPlan('closesOn')} /></label>
        <label className={`${LABEL} sm:col-span-4`}>Report notes (how it went, lessons for next time)<textarea className={FIELD} rows={2} value={plan.reportNotes} onChange={setPlan('reportNotes')} /></label>
        <div className="sm:col-span-4"><button type="submit" className={PRIMARY}>Save the plan</button></div>
      </form>

      <div>
        <h3 className={HEADING}>People ({attendance.registered}{plan.capacity !== '' ? ` of ${plan.capacity}` : ''})</h3>
        <p className={MUTED}>{attendance.came} came · {attendance.absent} did not · {attendance.unmarked} not marked</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className={LABEL}>Add a student or member of staff<input className={FIELD} value={q} onChange={e => setQ(e.target.value)} placeholder="Type a name" /></label>
          <label className={LABEL}>Or a whole class
            <span className="flex gap-2"><select className={FIELD} value={classId} onChange={e => setClassId(e.target.value)}><option value="">Choose…</option>{classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
              <button type="button" className={SECONDARY} disabled={!classId} onClick={() => run(() => addPeople(event.id, { classId }), result => `Added ${result.added}.`)}>Add class</button></span>
          </label>
        </div>
        {found.length ? (
          <ul className="mt-1 flex flex-wrap gap-2">{found.map(person => <li key={person.id}><button type="button" className={SECONDARY} onClick={() => { setQ(''); run(() => addPeople(event.id, { personIds: [person.id] }), `${person.name} added.`); }}>+ {person.name} ({person.role})</button></li>)}</ul>
        ) : null}
        {people.length ? (
          <table className="mt-3 w-full text-left text-sm">
            <thead><tr className="text-xs uppercase text-slate-600 dark:text-slate-300"><th className="py-1">Name</th><th>Came?</th><th /></tr></thead>
            <tbody>
              {people.map(person => (
                <tr key={person.id} className="border-t border-slate-200 dark:border-white/10">
                  <td className="py-1"><b>{person.forStudentName || person.personName}</b> <span className="text-xs text-slate-600 dark:text-slate-300">{person.forStudentName ? `registered by ${person.personName}` : person.personRole}</span></td>
                  <td>
                    <select aria-label={`Came: ${person.forStudentName || person.personName}`} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white" value={person.attended == null ? '' : person.attended ? 'yes' : 'no'}
                      onChange={e => run(() => markAttendance(event.id, [{ id: person.id, attended: e.target.value === '' ? null : e.target.value === 'yes' }]))}>
                      <option value="">Not marked</option><option value="yes">Came</option><option value="no">Did not come</option>
                    </select>
                  </td>
                  <td className="text-right"><button type="button" className={DANGER} onClick={() => run(() => withdraw(event.id, { rowId: person.id }), 'Removed.')}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className={MUTED}>Nobody yet.</p>}
        {people.some(person => person.attended == null) ? <button type="button" className={`${SECONDARY} mt-2`} onClick={() => run(() => markAttendance(event.id, people.filter(person => person.attended == null).map(person => ({ id: person.id, attended: true }))), 'Everyone not marked is marked as came.')}>Mark everyone not marked as came</button> : null}
      </div>

      <div>
        <h3 className={HEADING}>Money</h3>
        <p className={MUTED}>Budget {naira(money.budgetKobo)} · spent {naira(money.spentKobo)} · left {naira(money.leftKobo)} · received {naira(money.receivedKobo)}</p>
        <form className="mt-2 grid gap-2 sm:grid-cols-5" aria-label="Add a money line" onSubmit={async e => { e.preventDefault(); if (await act(() => addCost(event.id, cost), 'Saved.')) { setCost(current => ({ ...current, label: '', amount: '' })); load(); } }}>
          <label className={LABEL}>Kind<select className={FIELD} value={cost.kind} onChange={e => setCost(current => ({ ...current, kind: e.target.value }))}><option value="budget">Budget</option><option value="spend">Money spent</option><option value="income">Money received</option></select></label>
          <label className={`${LABEL} sm:col-span-2`}>What for<input className={FIELD} value={cost.label} onChange={e => setCost(current => ({ ...current, label: e.target.value }))} required /></label>
          <label className={LABEL}>Amount (₦)<input className={FIELD} inputMode="decimal" value={cost.amount} onChange={e => setCost(current => ({ ...current, amount: e.target.value }))} required /></label>
          <label className={LABEL}>Date<input className={FIELD} type="date" value={cost.paidOn} onChange={e => setCost(current => ({ ...current, paidOn: e.target.value }))} /></label>
          <div className="sm:col-span-5"><button type="submit" className={PRIMARY}>Add line</button></div>
        </form>
        {costs.length ? (
          <ul className="mt-2 divide-y divide-slate-200 text-sm dark:divide-white/10">
            {costs.map(line => <li key={line.id} className="flex items-center justify-between gap-2 py-1"><span>{line.kind === 'budget' ? 'Budget' : line.kind === 'spend' ? 'Spent' : 'Received'}: {line.label}{line.paidOn ? ` (${line.paidOn})` : ''}</span><span className="flex items-center gap-2 font-bold">{naira(line.amountKobo)}<button type="button" className={DANGER} onClick={() => run(() => removeCost(event.id, line.id), 'Removed.')}>Remove</button></span></li>)}
          </ul>
        ) : null}
      </div>

      <div>
        <h3 className={HEADING}>School website</h3>
        <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={plan.onWebsite} onChange={e => run(() => savePlan(event.id, { onWebsite: e.target.checked }), e.target.checked ? 'Shown on the school website.' : 'Taken off the website.')} />Show this event (and its photos) on the school website</label>
        {plan.onWebsite ? (
          <div className="mt-2">
            <div className="flex flex-wrap gap-2">{media.map(url => <span key={url} className="relative"><img src={url} alt="" className="h-20 w-28 rounded-lg object-cover" /><button type="button" className="absolute right-1 top-1 rounded-full bg-white px-1.5 text-xs font-bold text-rose-800" aria-label="Remove photo" onClick={() => run(() => savePlan(event.id, { mediaUrls: media.filter(item => item !== url) }), 'Photo removed.')}>×</button></span>)}</div>
            <label className={`${LABEL} mt-2`}>Add photos
              <input type="file" accept="image/*" className="mt-1 block text-sm text-slate-900 dark:text-slate-100" onChange={async e => {
                const file = e.target.files?.[0];
                if (!file) return;
                await run(async () => { const uploaded = await uploadEventMedia(file); return savePlan(event.id, { mediaUrls: [...media, uploaded.url] }); }, 'Photo added.');
                e.target.value = '';
              }} />
            </label>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function EventsReport() {
  const [report, setReport] = useState(null);
  useEffect(() => { getEventsReport().then(setReport).catch(() => setReport(null)); }, []);
  if (!report) return <p className={MUTED}>Loading…</p>;
  return (
    <section className={CARD} aria-label="Events report">
      <h2 className={HEADING}>Events, {dayLabel(report.from)} – {dayLabel(report.to)}</h2>
      <p className={MUTED}>{report.totals.events} events · {report.totals.registered} registered · {report.totals.came} came · budget {naira(report.totals.budgetKobo)} · spent {naira(report.totals.spentKobo)} · received {naira(report.totals.receivedKobo)}</p>
      {report.events.length ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="text-xs uppercase text-slate-600 dark:text-slate-300"><th className="py-1">Event</th><th>Date</th><th>Registered</th><th>Came</th><th>Budget</th><th>Spent</th><th>Received</th></tr></thead>
            <tbody>{report.events.map(row => <tr key={row.id} className="border-t border-slate-200 dark:border-white/10"><td className="py-1 font-bold">{row.title}{row.status === 'cancelled' ? ' (cancelled)' : ''}</td><td>{row.startDate}</td><td>{row.registered}</td><td>{row.came}</td><td>{naira(row.budgetKobo)}</td><td>{naira(row.spentKobo)}</td><td>{naira(row.receivedKobo)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

export default function SchoolEventsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('events');
  const [openId, setOpenId] = useState('');
  const [adding, setAdding] = useState(false);
  const [classes, setClasses] = useState([]);
  const load = useCallback(() => listEvents().then(setData).catch(err => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (data?.canManage) getClasses().then(result => setClasses((result?.classes || result?.data || []).map(item => ({ id: String(item.id), name: String(item.name || '') })))).catch(() => setClasses([])); }, [data?.canManage]);

  /** Run a change, show what happened, reload the list. Returns true when it worked. */
  const act = useCallback(async (run, success) => {
    setError('');
    setNotice('');
    try {
      const result = await run();
      if (success) setNotice(typeof success === 'function' ? success(result) : success);
      await load();
      return true;
    } catch (err) { setError(err.message); return false; }
  }, [load]);

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8">
      <header className="overflow-hidden rounded-3xl border-2 border-[#c9a96e] bg-[#191970] p-4 text-white">
        <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#c9a96e]">School events</p>
        <h1 className="text-2xl font-black">🎉 {data?.canManage ? 'Plan and run school events' : 'Events at school'}</h1>
      </header>
      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-semibold text-rose-900">{error}</p> : null}
      {notice ? <p role="status" className="rounded-2xl bg-emerald-100 px-4 py-2 text-sm font-semibold text-emerald-900">{notice}</p> : null}
      {!data && !error ? <p className={MUTED}>Loading…</p> : null}
      {data && !data.canManage ? <ViewerEvents data={data} act={act} /> : null}
      {data?.canManage ? (
        <>
          <div className="flex flex-wrap gap-2" role="tablist">
            {[['events', 'Events'], ['report', 'Report']].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? PRIMARY : SECONDARY} onClick={() => setTab(key)}>{label}</button>)}
            {tab === 'events' && !adding ? <button type="button" className={SECONDARY} onClick={() => setAdding(true)}>+ New event</button> : null}
          </div>
          {tab === 'report' ? <EventsReport /> : (
            <>
              {adding ? <NewEvent classes={classes} act={act} onDone={() => setAdding(false)} /> : null}
              {openId ? <EventPlanner key={openId} eventId={openId} classes={classes} act={act} onClose={() => setOpenId('')} /> : null}
              {(data.events || []).length ? (data.events || []).map(event => (
                <article key={event.id} className={CARD} aria-label={event.title}>
                  <EventHeading event={event} />
                  <p className={MUTED}>{event.plan?.registration === 'open' ? 'Registration open' : 'Registration closed'} · {event.plan?.registered || 0} registered{event.plan?.capacity != null ? ` of ${event.plan.capacity}` : ''}{event.plan?.onWebsite ? ' · on the website' : ''}</p>
                  {event.status !== 'cancelled' ? <button type="button" className={`${PRIMARY} mt-2`} onClick={() => { setOpenId(event.id); window.scrollTo?.({ top: 0, behavior: 'smooth' }); }}>Plan and run</button> : null}
                </article>
              )) : <p className={`${CARD} ${MUTED}`}>No events yet. Add one with “New event”.</p>}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
