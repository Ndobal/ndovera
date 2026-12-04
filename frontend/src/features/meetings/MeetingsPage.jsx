import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MODE_LABELS, bookMeeting, getMeetingsContext, getMeetingsReport, localNow, offerTimes, recordMeeting, removeTime, respondToMeeting, tickFollowUp, whenLabel } from './meetingsApi';

// Parent–teacher meetings: parents book their children's teachers; teachers offer times, answer
// requests and record what was agreed; the Owner and Head of School also see the whole school.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const FIELD = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white';
const LABEL = 'block text-xs font-bold text-slate-700 dark:text-slate-200';
const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
const SECONDARY = 'rounded-full border border-[#191970] px-4 py-2 text-sm font-bold text-[#191970] dark:border-indigo-300 dark:text-indigo-200';
const DANGER = 'rounded-full border border-rose-700 px-4 py-2 text-sm font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200';
const MUTED = 'text-sm text-slate-600 dark:text-slate-300';
const STATUS = {
  requested: ['Waiting for the teacher', 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100'],
  proposed: ['New time suggested', 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100'],
  confirmed: ['Confirmed', 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100'],
  held: ['Held', 'bg-sky-100 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100'],
  missed: ['Missed', 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100'],
  declined: ['Declined', 'bg-rose-100 text-rose-900 dark:bg-rose-900/50 dark:text-rose-100'],
  cancelled: ['Cancelled', 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100'],
};
const ATTENDANCE = { held: 'Held', missed_parent: 'The parent did not come', missed_teacher: 'The teacher could not make it' };

function StatusChip({ status }) {
  const [label, tone] = STATUS[status] || [status, STATUS.missed[1]];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`}>{label}</span>;
}

function FollowUps({ meeting, canTick, onTick }) {
  if (!meeting.followUps?.length) return null;
  return (
    <ul className="mt-2 space-y-1">
      {meeting.followUps.map((item, index) => (
        <li key={`${meeting.id}-${index}`} className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={item.done} disabled={!canTick(item)} onChange={event => onTick(meeting, index, event.target.checked)} aria-label={`Done: ${item.text}`} />
          <span className={item.done ? 'text-slate-600 line-through dark:text-slate-300' : ''}>
            {item.text} <span className="text-xs text-slate-600 dark:text-slate-300">({item.owner === 'parent' ? 'parent' : 'school'}{item.dueOn ? `, by ${item.dueOn}` : ''}{item.done && item.doneBy ? `, done by ${item.doneBy}` : ''})</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function MeetingCard({ meeting, side, children, onTick }) {
  const other = side === 'parent' ? meeting.teacherName : meeting.parentName;
  return (
    <article className={CARD} aria-label={`Meeting about ${meeting.studentName}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-black">{whenLabel(meeting.startsAt)} · {meeting.minutes} min</p>
        <StatusChip status={meeting.status} />
      </div>
      <p className={MUTED}>
        {side === 'parent' ? 'With' : 'Parent:'} <b className="text-slate-900 dark:text-white">{other}</b> · about <b className="text-slate-900 dark:text-white">{meeting.studentName}</b>{meeting.className ? ` (${meeting.className})` : ''}
        {side === 'leader' ? <> · teacher <b className="text-slate-900 dark:text-white">{meeting.teacherName}</b></> : null}
      </p>
      <p className={MUTED}>{MODE_LABELS[meeting.mode] || meeting.mode}{meeting.place ? ` · ${meeting.place}` : ''}</p>
      <p className="mt-1 text-sm"><span className="font-bold">Topic:</span> {meeting.topic}</p>
      {meeting.reason ? <p className="mt-1 text-sm"><span className="font-bold">Note:</span> {meeting.reason}</p> : null}
      {meeting.attendance ? <p className="mt-1 text-sm"><span className="font-bold">Attendance:</span> {ATTENDANCE[meeting.attendance] || meeting.attendance}</p> : null}
      {meeting.outcome ? <p className="mt-1 text-sm"><span className="font-bold">What was agreed:</span> {meeting.outcome}</p> : null}
      {meeting.privateNotes ? <p className="mt-1 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-800 dark:bg-slate-800 dark:text-slate-100"><span className="font-bold">Private notes (staff only):</span> {meeting.privateNotes}</p> : null}
      <FollowUps meeting={meeting} onTick={onTick} canTick={item => side !== 'parent' || item.owner === 'parent'} />
      {children ? <div className="mt-3 flex flex-wrap gap-2">{children}</div> : null}
    </article>
  );
}

function RecordForm({ meeting, onSave, onClose }) {
  const [form, setForm] = useState({ attendance: meeting.attendance || 'held', outcome: meeting.outcome || '', privateNotes: meeting.privateNotes || '', followUps: meeting.followUps?.length ? meeting.followUps : [] });
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  const setFollowUp = (index, key, value) => setForm(current => ({ ...current, followUps: current.followUps.map((item, i) => (i === index ? { ...item, [key]: value } : item)) }));
  return (
    <form className="mt-3 w-full space-y-2 rounded-2xl border border-slate-200 p-3 dark:border-white/10" onSubmit={event => { event.preventDefault(); onSave(form); }} aria-label="Record the meeting">
      <label className={LABEL}>How did it go?
        <select className={FIELD} value={form.attendance} onChange={set('attendance')}>{Object.entries(ATTENDANCE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      </label>
      <label className={LABEL}>What was agreed (the parent sees this)
        <textarea className={FIELD} rows={3} value={form.outcome} onChange={set('outcome')} />
      </label>
      <label className={LABEL}>Private notes (only you and the Owner / Head of School)
        <textarea className={FIELD} rows={2} value={form.privateNotes} onChange={set('privateNotes')} />
      </label>
      <p className={LABEL}>Follow-up actions</p>
      {form.followUps.map((item, index) => (
        <div key={index} className="grid gap-2 sm:grid-cols-[1fr_8rem_9rem_auto]">
          <input className={FIELD} aria-label="Action" value={item.text} onChange={event => setFollowUp(index, 'text', event.target.value)} placeholder="e.g. Send the reading list" />
          <select className={FIELD} aria-label="Who does it" value={item.owner} onChange={event => setFollowUp(index, 'owner', event.target.value)}><option value="school">School</option><option value="parent">Parent</option></select>
          <input className={FIELD} aria-label="By when" type="date" value={item.dueOn || ''} onChange={event => setFollowUp(index, 'dueOn', event.target.value)} />
          <button type="button" className={DANGER} onClick={() => setForm(current => ({ ...current, followUps: current.followUps.filter((_, i) => i !== index) }))}>Remove</button>
        </div>
      ))}
      {form.followUps.length < 10 ? <button type="button" className={SECONDARY} onClick={() => setForm(current => ({ ...current, followUps: [...current.followUps, { text: '', owner: 'school', dueOn: '', done: false }] }))}>+ Add an action</button> : null}
      <div className="flex gap-2"><button type="submit" className={PRIMARY}>Save</button><button type="button" className={SECONDARY} onClick={onClose}>Close</button></div>
    </form>
  );
}

function ParentView({ data, act }) {
  const children = data.children || [];
  const [childId, setChildId] = useState(children[0]?.id || '');
  const child = children.find(item => item.id === childId) || children[0];
  const [teacherId, setTeacherId] = useState('');
  const teacher = child?.teachers.find(item => item.id === teacherId);
  const [form, setForm] = useState({ topic: '', startsAt: '', mode: 'in_person', slotId: '' });
  const slots = (data.slots || []).filter(slot => slot.teacherId === teacher?.id);
  useEffect(() => { setTeacherId(''); }, [childId]);
  useEffect(() => { setForm(current => ({ ...current, slotId: '' })); }, [teacherId]);
  const waiting = (data.meetings || []).filter(meeting => meeting.waitingFor === 'parent');

  async function book(event) {
    event.preventDefault();
    const ok = await act(() => bookMeeting({ studentId: child.id, teacherId: teacher.id, topic: form.topic, ...(form.slotId ? { slotId: form.slotId } : { startsAt: form.startsAt, mode: form.mode }) }), form.slotId ? 'Booked. The teacher has been told.' : 'Request sent. You will be told when the teacher answers.');
    if (ok) setForm({ topic: '', startsAt: '', mode: 'in_person', slotId: '' });
  }

  if (!children.length) return <p className={CARD}>No children are linked to your account yet. Ask the school to link them.</p>;
  return (
    <>
      {waiting.length ? <p role="status" className="rounded-2xl bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-900">A teacher has suggested a new time. Accept it below, or cancel and ask for another.</p> : null}
      <form className={`${CARD} space-y-3`} onSubmit={book} aria-label="Book a meeting">
        <h2 className="text-lg font-black text-[#800000] dark:text-amber-200">Book a meeting</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>Child
            <select className={FIELD} value={child?.id || ''} onChange={event => setChildId(event.target.value)}>{children.map(item => <option key={item.id} value={item.id}>{item.name}{item.className ? ` (${item.className})` : ''}</option>)}</select>
          </label>
          <label className={LABEL}>Teacher
            <select className={FIELD} value={teacherId} onChange={event => setTeacherId(event.target.value)} required>
              <option value="">Choose…</option>
              {(child?.teachers || []).map(item => <option key={item.id} value={item.id}>{item.name} — {item.roles.join(', ')}</option>)}
            </select>
          </label>
        </div>
        {child && !child.teachers.length ? <p className={MUTED}>No teachers are set for {child.name}&apos;s class yet.</p> : null}
        {teacher ? (
          <>
            <fieldset>
              <legend className={LABEL}>Times {teacher.name} offers</legend>
              {slots.length ? (
                <div className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-label="Offered times">
                  {slots.map(slot => (
                    <button key={slot.id} type="button" role="radio" aria-checked={form.slotId === slot.id} onClick={() => setForm(current => ({ ...current, slotId: current.slotId === slot.id ? '' : slot.id }))}
                      className={`rounded-xl border px-3 py-1.5 text-sm font-bold ${form.slotId === slot.id ? 'border-[#191970] bg-[#191970] text-white dark:border-indigo-300 dark:bg-indigo-600' : 'border-slate-300 bg-white text-slate-800 dark:border-white/15 dark:bg-slate-950 dark:text-slate-100'}`}>
                      {whenLabel(slot.startsAt)} · {MODE_LABELS[slot.mode]}
                    </button>
                  ))}
                </div>
              ) : <p className={MUTED}>No times offered yet. Ask for a time below.</p>}
            </fieldset>
            {!form.slotId ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={LABEL}>Or ask for a time
                  <input className={FIELD} type="datetime-local" min={localNow()} value={form.startsAt} onChange={event => setForm(current => ({ ...current, startsAt: event.target.value }))} required />
                </label>
                <label className={LABEL}>How
                  <select className={FIELD} value={form.mode} onChange={event => setForm(current => ({ ...current, mode: event.target.value }))}>{Object.entries(MODE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
                </label>
              </div>
            ) : null}
            <label className={LABEL}>What would you like to talk about?
              <textarea className={FIELD} rows={2} maxLength={500} value={form.topic} onChange={event => setForm(current => ({ ...current, topic: event.target.value }))} required />
            </label>
            <button type="submit" className={PRIMARY}>{form.slotId ? 'Book this time' : 'Send request'}</button>
          </>
        ) : null}
      </form>
      <MeetingList title="Your meetings" meetings={data.meetings || []} side="parent" act={act} />
    </>
  );
}

function MeetingList({ title, meetings, side, act, empty = 'No meetings yet.' }) {
  const [recording, setRecording] = useState('');
  const now = localNow();
  const onTick = (meeting, index, done) => act(() => tickFollowUp(meeting.id, index, done));
  const cancel = meeting => {
    const reason = window.prompt('Why are you cancelling? (the other side sees this)') || '';
    if (meeting.status === 'confirmed' && !reason.trim()) return;
    act(() => respondToMeeting(meeting.id, { action: 'cancel', reason }), 'Cancelled.');
  };
  const propose = meeting => {
    const value = window.prompt('Suggest another time (YYYY-MM-DD HH:MM)', meeting.startsAt.replace('T', ' '));
    if (value) act(() => respondToMeeting(meeting.id, { action: 'propose', startsAt: value.trim().replace(' ', 'T') }), 'New time sent to the parent.');
  };
  const decline = meeting => {
    const reason = window.prompt('Why can you not meet? (the parent sees this)');
    if (reason !== null) act(() => respondToMeeting(meeting.id, { action: 'decline', reason }), 'Declined.');
  };
  return (
    <section className="space-y-3" aria-label={title}>
      <h2 className="text-lg font-black text-slate-900 dark:text-white">{title}</h2>
      {meetings.length ? meetings.map(meeting => {
        const open = ['requested', 'proposed', 'confirmed'].includes(meeting.status);
        const started = meeting.startsAt <= now;
        const teacherSide = side !== 'parent';
        return (
          <MeetingCard key={meeting.id} meeting={meeting} side={side} onTick={onTick}>
            {side === 'parent' && meeting.waitingFor === 'parent' && !started ? <button type="button" className={PRIMARY} onClick={() => act(() => respondToMeeting(meeting.id, { action: 'accept' }), 'Confirmed.')}>Accept the new time</button> : null}
            {teacherSide && meeting.waitingFor === 'teacher' && !started ? <button type="button" className={PRIMARY} onClick={() => act(() => respondToMeeting(meeting.id, { action: 'accept' }), 'Confirmed. The parent has been told.')}>Accept</button> : null}
            {teacherSide && open && !started ? <button type="button" className={SECONDARY} onClick={() => propose(meeting)}>Suggest another time</button> : null}
            {teacherSide && meeting.status === 'requested' ? <button type="button" className={DANGER} onClick={() => decline(meeting)}>Decline</button> : null}
            {open && !started && !(teacherSide && meeting.status === 'requested') ? <button type="button" className={DANGER} onClick={() => cancel(meeting)}>Cancel</button> : null}
            {teacherSide && started && ['confirmed', 'held', 'missed'].includes(meeting.status) && recording !== meeting.id ? <button type="button" className={PRIMARY} onClick={() => setRecording(meeting.id)}>{meeting.status === 'confirmed' ? 'Record the meeting' : 'Edit the record'}</button> : null}
            {recording === meeting.id ? <RecordForm meeting={meeting} onClose={() => setRecording('')} onSave={async form => { if (await act(() => recordMeeting(meeting.id, { ...form, followUps: form.followUps.filter(item => String(item.text || '').trim()) }), 'Saved.')) setRecording(''); }} /> : null}
          </MeetingCard>
        );
      }) : <p className={`${CARD} ${MUTED}`}>{empty}</p>}
    </section>
  );
}

function OfferTimes({ slots, act }) {
  const [form, setForm] = useState({ date: '', from: '09:00', to: '12:00', minutes: '15', mode: 'in_person', place: '' });
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  return (
    <section className={`${CARD} space-y-3`} aria-label="Times you offer">
      <h2 className="text-lg font-black text-[#800000] dark:text-amber-200">Times you offer</h2>
      <p className={MUTED}>Parents of the students you teach can book these times. A booked time is confirmed at once.</p>
      <form className="grid gap-3 sm:grid-cols-3" onSubmit={async event => { event.preventDefault(); await act(() => offerTimes({ ...form, minutes: Number(form.minutes) }), result => `Added ${result.added} time${result.added === 1 ? '' : 's'}.`); }}>
        <label className={LABEL}>Date<input className={FIELD} type="date" min={localNow().slice(0, 10)} value={form.date} onChange={set('date')} required /></label>
        <label className={LABEL}>From<input className={FIELD} type="time" value={form.from} onChange={set('from')} required /></label>
        <label className={LABEL}>To<input className={FIELD} type="time" value={form.to} onChange={set('to')} required /></label>
        <label className={LABEL}>Each meeting (minutes)<select className={FIELD} value={form.minutes} onChange={set('minutes')}>{['10', '15', '20', '30', '45', '60'].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <label className={LABEL}>How<select className={FIELD} value={form.mode} onChange={set('mode')}>{Object.entries(MODE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className={LABEL}>Where / link (optional)<input className={FIELD} value={form.place} onChange={set('place')} placeholder="e.g. Staff room, or a video link" /></label>
        <div className="sm:col-span-3"><button type="submit" className={PRIMARY}>Offer these times</button></div>
      </form>
      {slots.length ? (
        <ul className="flex flex-wrap gap-2">
          {slots.map(slot => (
            <li key={slot.id} className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm ${slot.status === 'booked' ? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-900/40 dark:text-emerald-100' : 'border-slate-300 bg-white text-slate-800 dark:border-white/15 dark:bg-slate-950 dark:text-slate-100'}`}>
              {whenLabel(slot.startsAt)} · {slot.minutes} min{slot.status === 'booked' ? ' · booked' : ''}
              {slot.status === 'open' ? <button type="button" className="font-bold text-rose-800 underline dark:text-rose-200" onClick={() => act(() => removeTime(slot.id), 'Removed.')} aria-label={`Remove ${whenLabel(slot.startsAt)}`}>Remove</button> : null}
            </li>
          ))}
        </ul>
      ) : <p className={MUTED}>You have not offered any times yet.</p>}
    </section>
  );
}

function SchoolReport() {
  const [report, setReport] = useState(null);
  useEffect(() => { getMeetingsReport().then(data => setReport(data.report)).catch(() => setReport(null)); }, []);
  if (!report) return null;
  return (
    <section className={CARD} aria-label="Meetings report">
      <h2 className="text-lg font-black text-slate-900 dark:text-white">The last 90 days</h2>
      <p className={MUTED}>{report.total} meeting{report.total === 1 ? '' : 's'} · {report.byStatus.held || 0} held · {report.byStatus.missed || 0} missed · {(report.byStatus.requested || 0) + (report.byStatus.proposed || 0)} waiting · {report.openActions} follow-up action{report.openActions === 1 ? '' : 's'} still open</p>
      {report.teachers.length ? (
        <table className="mt-2 w-full text-left text-sm">
          <thead><tr className="text-xs uppercase text-slate-600 dark:text-slate-300"><th className="py-1">Teacher</th><th>Meetings</th><th>Held</th><th>Missed</th><th>Waiting</th></tr></thead>
          <tbody>{report.teachers.map(row => <tr key={row.teacherId} className="border-t border-slate-200 dark:border-white/10"><td className="py-1 font-bold">{row.teacherName}</td><td>{row.total}</td><td>{row.held}</td><td>{row.missed}</td><td>{row.waiting}</td></tr>)}</tbody>
        </table>
      ) : null}
    </section>
  );
}

export default function MeetingsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('mine');
  const load = useCallback(() => getMeetingsContext().then(setData).catch(err => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);

  /** Run a change, show what happened, reload. Returns true when it worked. */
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

  const side = data?.side;
  const meetings = useMemo(() => data?.meetings || [], [data]);
  const waitingForMe = meetings.filter(meeting => meeting.waitingFor === 'teacher');
  const rest = meetings.filter(meeting => meeting.waitingFor !== 'teacher');

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 md:p-8">
      <header className="overflow-hidden rounded-3xl border-2 border-[#c9a96e] bg-[#191970] p-4 text-white">
        <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#c9a96e]">Parent–teacher meetings</p>
        <h1 className="text-2xl font-black">🤝 {side === 'parent' ? 'Meet your child\'s teachers' : 'Meetings with parents'}</h1>
      </header>
      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-semibold text-rose-900">{error}</p> : null}
      {notice ? <p role="status" className="rounded-2xl bg-emerald-100 px-4 py-2 text-sm font-semibold text-emerald-900">{notice}</p> : null}
      {!data && !error ? <p className={MUTED}>Loading…</p> : null}
      {side === 'parent' ? <ParentView data={data} act={act} /> : null}
      {side === 'teacher' || side === 'leader' ? (
        <>
          {side === 'leader' ? (
            <div className="flex gap-2" role="tablist">
              {[['mine', 'My meetings'], ['school', 'Whole school']].map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={tab === key ? PRIMARY : SECONDARY}>{label}</button>
              ))}
            </div>
          ) : null}
          {tab === 'school' && side === 'leader' ? (
            <>
              <SchoolReport />
              <MeetingList title="All meetings" meetings={data.school || []} side="leader" act={act} empty="No meetings booked in the school yet." />
            </>
          ) : (
            <>
              <OfferTimes slots={data.slots || []} act={act} />
              {waitingForMe.length ? <MeetingList title={`Waiting for your answer (${waitingForMe.length})`} meetings={waitingForMe} side="teacher" act={act} /> : null}
              <MeetingList title="Your meetings" meetings={rest} side="teacher" act={act} empty="No parent has booked you yet." />
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
