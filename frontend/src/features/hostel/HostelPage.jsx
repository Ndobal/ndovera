import React, { useCallback, useEffect, useState } from 'react';
import {
  EXEAT_STATUS, allocateBed, askExeat, billBoarders, endStay, findStudents, finishRepair, getHostel, getRoll, moveExeat, recordVisit,
  reportRepair, saveHostel, saveRoom, takeRoll, today, visitLeft,
} from './hostelApi';
import { askText } from '../../shared/components/AppDialog';

// Hostel and boarding: leaders set up hostels and rooms; supervisors give out beds (never one bed
// to two students), take the night and morning roll, handle exeats, visitors and repairs.
// Parents ask for exeats and see their own child's bed, exeats and visitors.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const FIELD = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white';
const LABEL = 'block text-xs font-bold text-slate-700 dark:text-slate-200';
const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
const SECONDARY = 'rounded-full border border-[#191970] px-3 py-1.5 text-sm font-bold text-[#191970] disabled:opacity-60 dark:border-indigo-300 dark:text-indigo-200';
const DANGER = 'rounded-full border border-rose-700 px-3 py-1.5 text-sm font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200';
const MUTED = 'text-sm text-slate-600 dark:text-slate-300';
const CHIP = 'rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-bold text-slate-800 dark:bg-slate-700 dark:text-slate-100';
const LATE = 'rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-900 dark:bg-rose-900/60 dark:text-rose-100';
const TABS = [['beds', 'Rooms & beds'], ['roll', 'Roll call'], ['exeats', 'Exeats'], ['visits', 'Visitors'], ['repairs', 'Repairs']];

function StudentPicker({ onPick, label = 'Student', staff = false, keep = true }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const timer = setTimeout(() => { findStudents(q, staff).then(data => setFound(data.students || [])).catch(() => setFound([])); }, 300);
    return () => clearTimeout(timer);
  }, [q, staff]);
  return (
    <label className={LABEL}>{label}
      <input className={FIELD} value={q} placeholder="Type a name" onChange={event => setQ(event.target.value)} />
      {found.length ? (
        <span className="mt-1 block max-h-40 overflow-auto rounded-xl border border-slate-200 dark:border-white/10">
          {found.map(student => (
            <button key={student.id} type="button" className="block w-full px-3 py-1.5 text-left text-sm text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
              onClick={() => { onPick(student); setQ(keep ? `${student.name}${student.className ? ` (${student.className})` : ''}` : ''); setFound([]); }}>
              {student.name}{student.className ? ` · ${student.className}` : ''}
            </button>
          ))}
        </span>
      ) : null}
    </label>
  );
}

function ExeatList({ exeats, canAct, onStep, mine = false }) {
  if (!exeats.length) return <p className={MUTED}>No exeats.</p>;
  return (
    <ul className="space-y-2">
      {exeats.map(exeat => (
        <li key={exeat.id} className="rounded-2xl border border-slate-200 p-3 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{exeat.studentName}</span>
            <span className={CHIP}>{EXEAT_STATUS[exeat.status] || exeat.status}</span>
            {exeat.late ? <span className={LATE}>Late back</span> : null}
          </div>
          <p className={MUTED}>{exeat.leavesOn} to {exeat.returnsBy} · {exeat.reason}{exeat.collectedBy ? ` · collected by ${exeat.collectedBy}` : ''}</p>
          <p className={MUTED}>Asked by {exeat.requestedBy}{exeat.decidedBy ? ` · decided by ${exeat.decidedBy}` : ''}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {canAct && exeat.status === 'requested' ? <><button type="button" className={SECONDARY} onClick={() => onStep(exeat, 'approve')}>Approve</button><button type="button" className={DANGER} onClick={() => onStep(exeat, 'decline')}>Decline</button></> : null}
            {canAct && exeat.status === 'approved' ? <button type="button" className={SECONDARY} onClick={() => onStep(exeat, 'out')}>Signed out</button> : null}
            {canAct && exeat.status === 'out' ? <button type="button" className={SECONDARY} onClick={() => onStep(exeat, 'back')}>Back in school</button> : null}
            {(canAct || mine) && ['requested', 'approved'].includes(exeat.status) ? <button type="button" className={DANGER} onClick={() => onStep(exeat, 'cancel')}>Cancel</button> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ExeatForm({ students, onDone }) {
  const [form, setForm] = useState({ studentId: students[0]?.id || '', reason: '', leavesOn: today(), returnsBy: today(), collectedBy: '' });
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { await askExeat({ ...form, studentId: students.length ? form.studentId : picked?.id }); onDone('Exeat recorded.'); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form className={`${CARD} grid gap-3 sm:grid-cols-2`} onSubmit={submit} aria-label="Ask for an exeat">
      <p className="font-black sm:col-span-2">Exeat (leave out of school)</p>
      {students.length ? (
        <label className={LABEL}>Child
          <select className={FIELD} value={form.studentId} onChange={set('studentId')}>{students.map(child => <option key={child.id} value={child.id}>{child.name}</option>)}</select>
        </label>
      ) : <StudentPicker onPick={setPicked} />}
      <label className={LABEL}>Reason<input className={FIELD} value={form.reason} onChange={set('reason')} required /></label>
      <label className={LABEL}>Leaves on<input type="date" className={FIELD} value={form.leavesOn} onChange={set('leavesOn')} required /></label>
      <label className={LABEL}>Back by<input type="date" className={FIELD} value={form.returnsBy} onChange={set('returnsBy')} required /></label>
      <label className={LABEL}>Collected by<input className={FIELD} value={form.collectedBy} onChange={set('collectedBy')} /></label>
      {error ? <p className="text-sm font-bold text-rose-800 dark:text-rose-200 sm:col-span-2">{error}</p> : null}
      <div className="sm:col-span-2"><button className={PRIMARY} disabled={busy}>Send</button></div>
    </form>
  );
}

function FamilyView({ data, reload, flash }) {
  const children = data.children || [];
  const step = async (exeat, which) => { try { await moveExeat(exeat.id, which); reload(); } catch (err) { flash(err.message); } };
  return (
    <div className="space-y-4">
      <section className={CARD}>
        <p className="font-black">Bed</p>
        {data.beds?.length ? data.beds.map(bed => (
          <p key={bed.id} className="mt-1 text-sm">{bed.studentName}: {bed.hostelName}, {bed.roomName}, bed {bed.bedNo} · {bed.boardingType === 'weekly' ? 'weekly' : 'full'} boarding since {bed.startDate}</p>
        )) : <p className={MUTED}>{data.view === 'parent' ? 'None of your children has a hostel bed.' : 'You do not have a hostel bed.'}</p>}
      </section>
      {data.view === 'parent' && data.beds?.length ? <ExeatForm students={children.filter(child => data.beds.some(bed => bed.studentId === child.id))} onDone={message => { flash(message); reload(); }} /> : null}
      <section className={CARD}><p className="mb-2 font-black">Exeats</p><ExeatList exeats={data.exeats || []} canAct={false} mine={data.view === 'parent'} onStep={step} /></section>
      <section className={CARD}>
        <p className="mb-2 font-black">Visitors</p>
        {data.visits?.length ? data.visits.map(visit => <p key={visit.id} className="text-sm">{visit.arrivedAt.slice(0, 16).replace('T', ' ')} · {visit.visitorName}{visit.relationship ? ` (${visit.relationship})` : ''} for {visit.studentName}</p>) : <p className={MUTED}>No visitors recorded.</p>}
      </section>
    </div>
  );
}

function HostelForm({ onDone }) {
  const [form, setForm] = useState({ name: '', gender: 'mixed', feeItem: '', supervisors: [] });
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setError('');
    try { await saveHostel({ name: form.name, gender: form.gender, feeItem: form.feeItem, supervisorIds: form.supervisors.map(s => s.id) }); onDone('Hostel saved.'); } catch (err) { setError(err.message); }
  }
  return (
    <form className={`${CARD} grid gap-3 sm:grid-cols-2`} onSubmit={submit} aria-label="New hostel">
      <p className="font-black sm:col-span-2">New hostel</p>
      <label className={LABEL}>Name<input className={FIELD} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} required /></label>
      <label className={LABEL}>For
        <select className={FIELD} value={form.gender} onChange={event => setForm({ ...form, gender: event.target.value })}><option value="mixed">Boys and girls</option><option value="boys">Boys</option><option value="girls">Girls</option></select>
      </label>
      <label className={LABEL}>Boarding fee item (as named in Fees)<input className={FIELD} value={form.feeItem} placeholder="Boarding fee" onChange={event => setForm({ ...form, feeItem: event.target.value })} /></label>
      <SupervisorPicker value={form.supervisors} onChange={supervisors => setForm({ ...form, supervisors })} />
      {error ? <p className="text-sm font-bold text-rose-800 dark:text-rose-200 sm:col-span-2">{error}</p> : null}
      <div className="sm:col-span-2"><button className={PRIMARY}>Save hostel</button></div>
    </form>
  );
}

function SupervisorPicker({ value, onChange }) {
  return (
    <div>
      <StudentPicker staff keep={false} label="Supervisors (housemaster, matron)" onPick={person => { if (!value.some(s => s.id === person.id)) onChange([...value, person]); }} />
      <span className="mt-1 flex flex-wrap gap-1">{value.map(s => (
        <button key={s.id} type="button" className={CHIP} onClick={() => onChange(value.filter(x => x.id !== s.id))} aria-label={`Remove ${s.name}`}>{s.name} ×</button>
      ))}</span>
    </div>
  );
}

function BedsTab({ data, reload, flash }) {
  const [roomFor, setRoomFor] = useState('');
  const [room, setRoom] = useState({ name: '', floor: '', beds: 4 });
  const [bedFor, setBedFor] = useState(null);
  const [student, setStudent] = useState(null);
  const [boardingType, setBoardingType] = useState('full');
  const runs = hostel => data.leader || data.myHostels.includes(hostel.id);
  async function addRoom(event) {
    event.preventDefault();
    try { await saveRoom({ hostelId: roomFor, ...room }); setRoomFor(''); setRoom({ name: '', floor: '', beds: 4 }); reload(); } catch (err) { flash(err.message); }
  }
  async function give() {
    try { await allocateBed({ roomId: bedFor.roomId, bedNo: bedFor.bedNo, studentId: student?.id, boardingType, startDate: today() }); setBedFor(null); setStudent(null); flash('Bed given. The parents were told.'); reload(); } catch (err) { flash(err.message); }
  }
  async function end(occupant) {
    const reason = await askText({ title: `End ${occupant.studentName}’s stay`, message: 'Why is the stay ending? (The bed is free from tomorrow.)', placeholder: 'Moving to day school' });
    if (reason === null || reason === undefined) return;
    try { await endStay(occupant.id, { endDate: today(), reason }); reload(); } catch (err) { flash(err.message); }
  }
  if (!data.hostels.length) return <p className={MUTED}>{data.leader ? 'Add the school’s first hostel below.' : 'No hostels yet. The Owner or Head of School sets them up.'}</p>;
  return (
    <div className="space-y-4">
      {data.hostels.map(hostel => (
        <section key={hostel.id} className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-lg font-black">{hostel.name}</p>
              <p className={MUTED}>{hostel.occupied} of {hostel.beds} beds taken · {hostel.free} free{hostel.supervisors.length ? ` · ${hostel.supervisors.map(s => s.name).join(', ')}` : ''}{hostel.feeItem ? ` · fee item: ${hostel.feeItem}` : ''}</p>
            </div>
            {data.leader ? <button type="button" className={SECONDARY} onClick={() => setRoomFor(roomFor === hostel.id ? '' : hostel.id)}>Add room</button> : null}
          </div>
          {roomFor === hostel.id ? (
            <form className="mt-3 grid gap-2 sm:grid-cols-4" onSubmit={addRoom} aria-label="New room">
              <label className={LABEL}>Room<input className={FIELD} value={room.name} onChange={event => setRoom({ ...room, name: event.target.value })} required /></label>
              <label className={LABEL}>Floor<input className={FIELD} value={room.floor} onChange={event => setRoom({ ...room, floor: event.target.value })} /></label>
              <label className={LABEL}>Beds<input type="number" min="1" max="60" className={FIELD} value={room.beds} onChange={event => setRoom({ ...room, beds: event.target.value })} /></label>
              <div className="self-end"><button className={PRIMARY}>Save room</button></div>
            </form>
          ) : null}
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {hostel.rooms.map(r => (
              <div key={r.id} className="rounded-2xl border border-slate-200 p-3 dark:border-white/10">
                <p className="font-bold">{r.name}{r.floor ? <span className={MUTED}> · {r.floor}</span> : null}</p>
                <ul className="mt-2 grid grid-cols-2 gap-2">
                  {Array.from({ length: r.beds }, (_, i) => i + 1).map(bedNo => {
                    const occupant = r.occupants.find(o => o.bedNo === bedNo);
                    return (
                      <li key={bedNo} className={`rounded-xl border p-2 text-xs ${occupant ? 'border-[#191970]/40 bg-indigo-50 text-slate-900 dark:border-indigo-300/40 dark:bg-indigo-950 dark:text-slate-100' : 'border-dashed border-slate-300 text-slate-700 dark:border-white/20 dark:text-slate-300'}`}>
                        <span className="font-bold">Bed {bedNo}</span>
                        {occupant ? (
                          <>
                            <span className="block">{occupant.studentName}{occupant.className ? ` · ${occupant.className}` : ''}</span>
                            {runs(hostel) ? <button type="button" className="mt-1 font-bold text-rose-800 underline dark:text-rose-200" onClick={() => end(occupant)}>End stay</button> : null}
                          </>
                        ) : runs(hostel) ? <button type="button" className="mt-1 block font-bold text-[#191970] underline dark:text-indigo-200" onClick={() => setBedFor({ roomId: r.id, bedNo, label: `${hostel.name}, ${r.name}, bed ${bedNo}` })}>Give bed</button> : <span className="block">Free</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ))}
      {bedFor ? (
        <section className={`${CARD} space-y-3`} aria-label="Give a bed">
          <p className="font-black">Give {bedFor.label}</p>
          <StudentPicker onPick={setStudent} />
          <label className={LABEL}>Boarding
            <select className={FIELD} value={boardingType} onChange={event => setBoardingType(event.target.value)}><option value="full">Full boarding</option><option value="weekly">Weekly boarding</option></select>
          </label>
          <div className="flex gap-2"><button type="button" className={PRIMARY} disabled={!student} onClick={give}>Give bed</button><button type="button" className={SECONDARY} onClick={() => setBedFor(null)}>Cancel</button></div>
        </section>
      ) : null}
    </div>
  );
}

function RollTab({ data, flash }) {
  const mine = data.hostels.filter(h => data.leader || data.myHostels.includes(h.id));
  const [hostelId, setHostelId] = useState(mine[0]?.id || '');
  const [session, setSession] = useState(new Date().getHours() < 12 ? 'morning' : 'night');
  const [roll, setRoll] = useState(null);
  const [absent, setAbsent] = useState([]);
  useEffect(() => {
    if (!hostelId) return;
    getRoll(hostelId).then(result => { setRoll(result); setAbsent(result.rolls.find(r => r.session === session)?.absentIds || []); }).catch(err => flash(err.message));
  }, [hostelId, session, flash]);
  if (!mine.length) return <p className={MUTED}>You do not supervise a hostel.</p>;
  async function save() {
    try { const result = await takeRoll({ hostelId, session, absentIds: absent }); flash(`Roll saved: ${result.roll.present} present${result.roll.absent.length ? `, absent: ${result.roll.absent.join(', ')}` : ''}.`); } catch (err) { flash(err.message); }
  }
  return (
    <section className={`${CARD} space-y-3`}>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={LABEL}>Hostel<select className={FIELD} value={hostelId} onChange={event => setHostelId(event.target.value)}>{mine.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
        <label className={LABEL}>Roll<select className={FIELD} value={session} onChange={event => setSession(event.target.value)}><option value="night">Night</option><option value="morning">Morning</option></select></label>
      </div>
      <p className={MUTED}>Everyone is present unless ticked absent. {roll?.rolls?.find(r => r.session === session) ? `Already taken today by ${roll.rolls.find(r => r.session === session).takenBy}; saving again replaces it.` : ''}</p>
      <ul className="grid gap-1 sm:grid-cols-2">
        {(roll?.boarders || []).map(b => (
          <li key={b.studentId}>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={absent.includes(b.studentId)} onChange={event => setAbsent(current => (event.target.checked ? [...current, b.studentId] : current.filter(x => x !== b.studentId)))} />
              {b.studentName} <span className={MUTED}>· bed {b.bedNo}</span>
            </label>
          </li>
        ))}
      </ul>
      {roll && !roll.boarders.length ? <p className={MUTED}>No boarders in this hostel tonight.</p> : null}
      <button type="button" className={PRIMARY} onClick={save} disabled={!roll?.boarders?.length}>Save roll</button>
    </section>
  );
}

function VisitsTab({ data, reload, flash }) {
  const [student, setStudent] = useState(null);
  const [form, setForm] = useState({ visitorName: '', relationship: '', phone: '' });
  async function submit(event) {
    event.preventDefault();
    try { await recordVisit({ studentId: student?.id, ...form }); setForm({ visitorName: '', relationship: '', phone: '' }); flash('Visitor signed in. The parents were told.'); reload(); } catch (err) { flash(err.message); }
  }
  return (
    <div className="space-y-4">
      <form className={`${CARD} grid gap-3 sm:grid-cols-2`} onSubmit={submit} aria-label="Sign a visitor in">
        <p className="font-black sm:col-span-2">Sign a visitor in</p>
        <StudentPicker onPick={setStudent} label="Visiting" />
        <label className={LABEL}>Visitor<input className={FIELD} value={form.visitorName} onChange={event => setForm({ ...form, visitorName: event.target.value })} required /></label>
        <label className={LABEL}>Relationship<input className={FIELD} value={form.relationship} onChange={event => setForm({ ...form, relationship: event.target.value })} /></label>
        <label className={LABEL}>Phone<input className={FIELD} value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} /></label>
        <div className="sm:col-span-2"><button className={PRIMARY} disabled={!student}>Sign in</button></div>
      </form>
      <section className={CARD}>
        <p className="mb-2 font-black">Recent visitors</p>
        {data.visits.length ? (
          <ul className="space-y-1">
            {data.visits.map(visit => (
              <li key={visit.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span>{visit.arrivedAt.slice(0, 16).replace('T', ' ')} · {visit.visitorName}{visit.relationship ? ` (${visit.relationship})` : ''} for {visit.studentName}</span>
                {visit.leftAt ? <span className={CHIP}>Left</span> : <button type="button" className={SECONDARY} onClick={() => visitLeft(visit.id).then(reload).catch(err => flash(err.message))}>Signed out</button>}
              </li>
            ))}
          </ul>
        ) : <p className={MUTED}>No visitors yet.</p>}
      </section>
    </div>
  );
}

function RepairsTab({ data, reload, flash }) {
  const mine = data.hostels.filter(h => data.leader || data.myHostels.includes(h.id));
  const [form, setForm] = useState({ hostelId: mine[0]?.id || '', roomId: '', issue: '' });
  const rooms = data.hostels.find(h => h.id === form.hostelId)?.rooms || [];
  const where = repair => { const h = data.hostels.find(x => x.id === repair.hostelId); return [h?.name, h?.rooms.find(r => r.id === repair.roomId)?.name].filter(Boolean).join(', '); };
  async function submit(event) {
    event.preventDefault();
    try { await reportRepair(form); setForm({ ...form, issue: '' }); reload(); } catch (err) { flash(err.message); }
  }
  async function done(repair) {
    const note = await askText({ title: 'Repair done', message: 'What was done? (optional)', placeholder: 'Latch replaced' });
    if (note === null || note === undefined) return;
    try { await finishRepair(repair.id, note); reload(); } catch (err) { flash(err.message); }
  }
  return (
    <div className="space-y-4">
      {mine.length ? (
        <form className={`${CARD} grid gap-3 sm:grid-cols-3`} onSubmit={submit} aria-label="Report a repair">
          <label className={LABEL}>Hostel<select className={FIELD} value={form.hostelId} onChange={event => setForm({ ...form, hostelId: event.target.value, roomId: '' })}>{mine.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
          <label className={LABEL}>Room<select className={FIELD} value={form.roomId} onChange={event => setForm({ ...form, roomId: event.target.value })}><option value="">Whole hostel</option>{rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label className={LABEL}>What needs fixing<input className={FIELD} value={form.issue} onChange={event => setForm({ ...form, issue: event.target.value })} required /></label>
          <div className="sm:col-span-3"><button className={PRIMARY}>Report</button></div>
        </form>
      ) : null}
      <section className={CARD}>
        <p className="mb-2 font-black">Open repairs</p>
        {data.repairs.length ? (
          <ul className="space-y-2">
            {data.repairs.map(repair => (
              <li key={repair.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span><span className="font-bold">{repair.issue}</span> <span className={MUTED}>· {where(repair)} · {repair.reportedBy}, {repair.createdAt.slice(0, 10)}</span></span>
                {data.leader || data.myHostels.includes(repair.hostelId) ? <button type="button" className={SECONDARY} onClick={() => done(repair)}>Done</button> : null}
              </li>
            ))}
          </ul>
        ) : <p className={MUTED}>Nothing waiting.</p>}
      </section>
    </div>
  );
}

export default function HostelPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('beds');
  const flash = useCallback(text => setMessage(text), []);
  const reload = useCallback(() => getHostel().then(result => { setData(result); setError(''); }).catch(err => setError(err.message)), []);
  useEffect(() => { reload(); }, [reload]);

  async function bill() {
    try {
      const items = await billBoarders();
      flash(items.length ? `Boarders put on ${items.map(item => `${item.item} (${item.studentIds.length})`).join(', ')} for this term. Check the amounts in Fees.` : 'No hostel has a boarding fee item yet.');
    } catch (err) { flash(err.message); }
  }
  const stepExeat = async (exeat, step) => { try { await moveExeat(exeat.id, step); reload(); } catch (err) { flash(err.message); } };

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 text-slate-900 dark:text-slate-100">
      <header>
        <h1 className="text-2xl font-black text-[#191970] dark:text-white">Hostel and boarding</h1>
        <p className={MUTED}>Beds, roll call, exeats, visitors and repairs.</p>
      </header>
      {message ? <p role="status" className="rounded-2xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">{message}</p> : null}
      {error ? <p role="alert" className="rounded-2xl bg-rose-50 p-3 text-sm font-bold text-rose-900 dark:bg-rose-950 dark:text-rose-100">{error}</p> : null}
      {!data ? (error ? null : <p className={MUTED}>Loading…</p>) : data.view !== 'staff' ? <FamilyView data={data} reload={reload} flash={flash} /> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" className={tab === key ? PRIMARY : SECONDARY} onClick={() => setTab(key)} aria-pressed={tab === key}>
                {label}{key === 'exeats' && data.exeats.some(e => e.status === 'requested') ? ` (${data.exeats.filter(e => e.status === 'requested').length})` : ''}
              </button>
            ))}
            {data.leader ? <button type="button" className={`${SECONDARY} ml-auto`} onClick={bill}>Bill boarders</button> : null}
          </div>
          {tab === 'beds' ? <BedsTab data={data} reload={reload} flash={flash} /> : null}
          {tab === 'beds' && data.leader ? <HostelForm onDone={text => { flash(text); reload(); }} /> : null}
          {tab === 'roll' ? <RollTab data={data} flash={flash} /> : null}
          {tab === 'exeats' ? (
            <div className="space-y-4">
              {data.leader || data.myHostels.length ? <ExeatForm students={[]} onDone={text => { flash(text); reload(); }} /> : null}
              <section className={CARD}><ExeatList exeats={data.exeats} canAct={data.leader || data.myHostels.length > 0} onStep={stepExeat} /></section>
            </div>
          ) : null}
          {tab === 'visits' ? <VisitsTab data={data} reload={reload} flash={flash} /> : null}
          {tab === 'repairs' ? <RepairsTab data={data} reload={reload} flash={flash} /> : null}
        </>
      )}
    </div>
  );
}
