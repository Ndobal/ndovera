import React, { useEffect, useState, useCallback, useRef } from 'react';
import { localMoney } from '../../../shared/pricing/localPrice';
import { Link } from 'react-router-dom';
import {
  getPeople, addPerson, deactivatePerson, setPersonRoles, changePersonEmail, getSchoolEmailFor, getContactChanges, buyContactChanges, confirmContactChanges, getPastStudents, restorePerson,
  getClasses, getChildNameChange, getParents, getUserProfile, updateUserProfile, linkParentStudent, getMyTenant,
  resetPassword, uploadBulkPeople, importPeopleClasses, checkPeopleEmails, getImportTerm, createAcademicSession, activateAcademicSession, getBulkPeopleJobs, retryBulkPeopleJob, stepBulkPeopleJob, deletePastStudents, removePastStudents, getPastParents,
  getQuestionBankAccess, setQuestionBankAccess,
} from '../../../features/school/services/schoolApi';
import StudentProfilePage from '../../../features/students/components/StudentProfilePage';
import LinkStudentsPanel from '../../../features/school/components/LinkStudentsPanel';
import FamilyTablePanel from '../../../features/school/components/FamilyTablePanel';
import { askChoice, askConfirm } from '../../../shared/components/AppDialog';
import { getAccount, naira, writeOffStudentFees } from '../../../features/finance/simple/simpleFeesApi';
import { TERM_NAMES, classKey, importSessionPlan, parseCsv, roleList, sheetClassNames, sheetHasFees, suggestedTerm } from './peopleCsv';
import SignatureCard from '../../../features/school/components/SignatureCard';

const FILTER_TO_ROLE = { Teachers: 'teacher', Admin: 'admin', Students: 'student', Parents: 'parent' };

const ROLES = ['admin', 'teacher', 'hos', 'accountant', 'bursar', 'student', 'parent', 'caregiver', 'librarian', 'classteacher', 'hod', 'hodassistant', 'principal', 'viceprincipal', 'headteacher', 'nurseryhead', 'storekeeper', 'tuckshopmanager', 'transport', 'hostel', 'cafeteria', 'clinic', 'ict', 'examofficer', 'sportsmaster', 'chiefsecurityofficer', 'securityofficer', 'sanitation', 'growthpartner'];
const FILTERS = ['All', 'Teachers', 'Admin', 'Students', 'Parents'];

// Colour-coded role badges — each role gets a distinct colour
const ROLE_COLORS = {
  owner:         { bg: '#800000', text: '#b5e3f4' },  // maroon
  hos:           { bg: '#191970', text: '#b5e3f4' },  // midnight blue
  principal:     { bg: '#191970', text: '#b5e3f4' },  // midnight blue
  hod:           { bg: '#2d5a8e', text: '#dbeafe' },  // steel blue
  teacher:       { bg: '#1a5c38', text: '#b5e3f4' },  // night green
  classteacher:  { bg: '#2d6a4f', text: '#d1fae5' },  // forest green
  accountant:    { bg: '#b45309', text: '#fef3c7' },  // amber
  bursar:        { bg: '#92400e', text: '#fef3c7' },  // brown
  student:       { bg: '#1e40af', text: '#dbeafe' },  // blue
  parent:        { bg: '#6d28d9', text: '#ede9fe' },  // purple
  caregiver:     { bg: '#7c3aed', text: '#f3e8ff' },  // violet
  librarian:     { bg: '#0e7490', text: '#cffafe' },  // cyan
  growthpartner: { bg: '#be185d', text: '#fce7f3' },  // pink
};

function getRoleBadgeStyle(role) {
  return ROLE_COLORS[role?.toLowerCase()] || { bg: '#800020', text: '#b5e3f4' };
}

function buildAvatarSrc(user) {
  const seed = encodeURIComponent(user?.name || user?.email || user?.displayId || 'Ndovera');
  return user?.avatarUrl || user?.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${seed}`;
}


const CONTACT_WARNING = 'Please check this carefully. Your school can change emails and phone numbers only 3 times a month for free. More changes cost extra.';

/** How many changes are left, and the button to buy more. */
function ContactChangesNote() {
  const [status, setStatus] = useState(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const load = () => getContactChanges().then(setStatus).catch(() => null);
    const txRef = new URLSearchParams(window.location.search).get('contact_tx');
    (txRef ? confirmContactChanges(txRef).catch(() => null) : Promise.resolve()).then(load);
  }, []);
  if (!status) return null;
  const buy = () => buyContactChanges().then(result => { if (result.checkoutUrl) window.location.href = result.checkoutUrl; }).catch(err => setMessage(err.message));
  const left = status.freeLeft + status.extra;
  return (
    <div className="mt-2 rounded-xl border border-amber-500 bg-amber-50 p-2 text-xs font-semibold text-amber-950">
      <p>Changes left this month: {left} ({status.freeLeft} free{status.extra ? `, ${status.extra} bought` : ''}).</p>
      {!left ? <button type="button" onClick={buy} className="mt-1 rounded-lg bg-[#191970] px-3 py-1.5 font-bold text-white">Buy {status.packSize} more for {localMoney(status.packNaira, status.pricing)}</button> : null}
      {message ? <p role="alert">{message}</p> : null}
    </div>
  );
}

/** Owner and Head of School correct a student's or parent's sign-in address here. */
function EmailEditor({ profile, onChanged }) {
  const [email, setEmail] = useState(profile.email || '');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const isStudent = profile.role === 'student';
  const [parentChange, setParentChange] = useState(null);
  useEffect(() => {
    if (!isStudent || !profile.id) return;
    getChildNameChange(profile.id).then(result => setParentChange(result.change)).catch(() => null);
  }, [isStudent, profile.id]);
  const run = async body => {
    setBusy(true); setMessage('');
    try {
      const result = await changePersonEmail(profile.id, body);
      setEmail(result.email);
      setMessage(result.unchanged ? 'That is already the address.' : `Changed to ${result.email}. They sign in with this from now on.`);
      onChanged();
    } catch (err) { setMessage(err.message); } finally { setBusy(false); }
  };
  return (
    <div>
      <label className="text-xs font-semibold uppercase text-[#800020]">Email
        <input type="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 bg-[#ade1f4] text-[#191970] px-3 py-2 text-sm outline-none" />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !email.trim()} onClick={() => run({ email })} className="rounded-xl bg-[#191970] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">Change email</button>
        {isStudent ? <button type="button" disabled={busy} onClick={() => run({ useSchoolEmail: true })} className="rounded-xl bg-[#1a5c38] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">Use school email</button> : null}
      </div>
      {message ? <p role="status" className="mt-1 text-xs font-semibold text-[#191970]">{message}</p> : null}
      {parentChange ? <p className="mt-1 text-xs font-semibold text-[#191970]">A parent corrected this name from "{parentChange.oldName}" to "{parentChange.newName}". The email stays as it is unless you change it here.</p> : null}
      <p className="mt-1 text-xs font-semibold text-[#191970]">{CONTACT_WARNING}</p>
      <ContactChangesNote />
    </div>
  );
}

function UserProfileModal({ userId, onClose, isAdmin, currentUserId }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [viewFullProfile, setViewFullProfile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  // second parent linking
  const [showLinkParent, setShowLinkParent] = useState(false);
  const [allParents, setAllParents] = useState([]);
  const [linkSearch, setLinkSearch] = useState('');
  const [linkParentId, setLinkParentId] = useState('');
  const [linking, setLinking] = useState(false);
  const [linkMsg, setLinkMsg] = useState('');
  const [classes, setClasses] = useState([]);

  const load = useCallback(() => {
    if (!userId) return;
    setLoading(true);
    setError('');
    getUserProfile(userId)
      .then(data => {
        const u = data?.user || null;
        setProfile(u);
        setEditForm({
          name: u?.name || '',
          phone: u?.phone || '',
          classId: u?.classId || '',
          dateOfBirth: u?.dateOfBirth || '',
          avatar: u?.avatarUrl || u?.avatar || '',
        });
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, [userId]);

  useEffect(() => {
    load();
    getParents().then(d => setAllParents(d?.parents || [])).catch(() => {});
    getClasses().then(d => setClasses(d?.classes || [])).catch(() => {});
  }, [load]);

  async function handleSave() {
    setSaving(true); setSaveMsg('');
    try {
      await updateUserProfile(userId, {
        name: editForm.name,
        phone: editForm.phone,
        classId: editForm.classId || undefined,
        dateOfBirth: editForm.dateOfBirth || undefined,
        avatar: editForm.avatar || undefined,
      });
      setSaveMsg('Saved!');
      setEditing(false);
      load();
      // A student's new name may mean a new address: always asked, never done silently.
      if (canChangeEmail && profile.role === 'student' && editForm.name !== profile.name) {
        const { email } = await getSchoolEmailFor(userId);
        if (email !== profile.email && await askConfirm(`The name has changed. Change the email from ${profile.email} to ${email} as well?`)) {
          await changePersonEmail(userId, { email });
          load();
        }
      }
    } catch (err) { setSaveMsg(err.message); }
    finally { setSaving(false); }
  }

  async function handleLinkParent() {
    if (!String(linkParentId || '').trim()) return;
    setLinking(true); setLinkMsg('');
    try {
      await linkParentStudent({ parentId: String(linkParentId || '').trim(), studentId: String(userId || '').trim() });
      setLinkMsg('Parent linked!');
      setShowLinkParent(false);
      load();
    } catch (err) { setLinkMsg(err.message); }
    finally { setLinking(false); }
  }

  const filteredForLink = allParents.filter(p =>
    !linkSearch
    || p.name?.toLowerCase().includes(linkSearch.toLowerCase())
    || p.email?.toLowerCase().includes(linkSearch.toLowerCase())
    || p.phone?.toLowerCase().includes(linkSearch.toLowerCase())
    || p.displayId?.toLowerCase().includes(linkSearch.toLowerCase())
    || String(p.id || '').toLowerCase().includes(linkSearch.toLowerCase())
  );

  const canEdit = isAdmin || currentUserId === userId;
  const viewerRole = String(localStorage.getItem('selectedRole') || '').toLowerCase();
  const canChangeEmail = isAdmin && ['owner', 'hos'].includes(viewerRole) && ['student', 'parent'].includes(profile?.role);
  const linkedParentsCount = profile?.linkedParents?.length || 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-3xl p-6 bg-[#b5e3f4] dark:bg-slate-900 border border-[#c9a96e]/40 dark:border-white/10 shadow-xl overflow-y-auto max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-[#800000] dark:text-slate-100">User Profile</h2>
          <div className="flex gap-2 items-center">
            {canEdit && !editing && (
              <button onClick={() => setEditing(true)} className="bg-[#1a5c38] text-[#b5e3f4] font-bold text-xs px-3 py-1.5 rounded-xl">Edit</button>
            )}
            {profile?.role === 'student' && (
              <button onClick={() => setViewFullProfile(true)} className="bg-[#800020] text-[#b5e3f4] font-bold text-xs px-3 py-1.5 rounded-xl">View</button>
            )}
            {profile?.id && !['student', 'parent'].includes(profile?.role) && (
              <Link to={`/roles/${window.location.pathname.split('/')[2] || 'owner'}/staff/${encodeURIComponent(profile.id)}`} className="bg-[#800020] text-[#b5e3f4] font-bold text-xs px-3 py-1.5 rounded-xl">Open staff file</Link>
            )}
            <button onClick={onClose} className="text-[#800020] dark:text-slate-400 text-xl font-bold hover:text-red-600">✕</button>
          </div>
        </div>
        {profile?.id && !['student', 'parent', 'caregiver'].includes(String(profile?.role || '').toLowerCase()) && !editing ? (
          <div className="mb-4"><SignatureCard userId={profile.id} personName={profile.name} /></div>
        ) : null}

        {viewFullProfile && profile?.id ? (
          <StudentProfilePage
            studentId={profile.id}
            studentName={profile.name || 'Student'}
            onClose={() => setViewFullProfile(false)}
          />
        ) : null}

        {loading && <p className="text-[#800020] dark:text-slate-400 text-sm">Loading...</p>}
        {error && <p className="text-red-600 text-sm">{error}</p>}

        {profile && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <img src={buildAvatarSrc(profile)} alt={profile.name || 'User avatar'} className="h-20 w-20 rounded-3xl object-cover border border-[#c9a96e]/40 bg-white" />
              <div>
                <p className="text-lg font-bold text-[#800000]">{profile.name || 'Unnamed user'}</p>
                <p className="text-sm uppercase tracking-wide text-[#800020]">{profile.role || 'user'}</p>
              </div>
            </div>

            {profile.displayId && (
              <div className="inline-block px-3 py-1 rounded-full bg-[#800000] text-[#b5e3f4] text-xs font-bold tracking-widest">
                {profile.displayId}
              </div>
            )}

            {editing ? (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold uppercase text-[#800020]">Name</label>
                  <input
                    value={editForm.name}
                    onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 bg-[#ade1f4] text-[#191970] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase text-[#800020]">Phone</label>
                  <input
                    value={editForm.phone}
                    onChange={e => setEditForm(f => ({ ...f, phone: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 bg-[#ade1f4] text-[#191970] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38]"
                  />
                  {canChangeEmail ? <p className="mt-1 text-xs font-semibold text-[#191970]">{CONTACT_WARNING}</p> : null}
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase text-[#800020]">Date of Birth</label>
                  <input
                    type="date"
                    value={editForm.dateOfBirth}
                    onChange={e => setEditForm(f => ({ ...f, dateOfBirth: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 bg-[#ade1f4] text-[#191970] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase text-[#800020]">Avatar URL</label>
                  <input
                    value={editForm.avatar}
                    onChange={e => setEditForm(f => ({ ...f, avatar: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 bg-[#ade1f4] text-[#191970] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38]"
                  />
                </div>
                {canChangeEmail ? <EmailEditor profile={profile} onChanged={load} /> : <div>
                  <label className="text-xs font-semibold uppercase text-[#800020]">Email (cannot change)</label>
                  <input value={profile.email} disabled className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 bg-[#e8c878]/60 text-[#191970]/60 px-3 py-2 text-sm cursor-not-allowed" />
                </div>}
                {isAdmin && profile.role === 'student' && (
                  <div>
                    <label className="text-xs font-semibold uppercase text-[#800020]">Class</label>
                    <select
                      value={editForm.classId}
                      onChange={e => setEditForm(f => ({ ...f, classId: e.target.value }))}
                      className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 bg-[#ade1f4] text-[#191970] px-3 py-2 text-sm outline-none"
                    >
                      <option value="">— Select Class —</option>
                      {classes.map(cl => <option key={cl.id} value={cl.id}>{cl.name}{cl.arm ? ` ${cl.arm}` : ''}</option>)}
                    </select>
                  </div>
                )}
                {saveMsg && <p className={`text-sm ${saveMsg === 'Saved!' ? 'text-emerald-600' : 'text-red-600'}`}>{saveMsg}</p>}
                <div className="flex gap-2 pt-1">
                  <button onClick={() => setEditing(false)} className="flex-1 border border-[#c9a96e]/40 text-[#800020] px-4 py-2 rounded-2xl text-sm font-semibold">Cancel</button>
                  <button onClick={handleSave} disabled={saving} className="flex-1 bg-[#1a5c38] text-[#b5e3f4] font-bold px-4 py-2 rounded-2xl text-sm disabled:opacity-60">
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {[
                  ['User ID', profile.displayId],
                  ['Name', profile.name],
                  ['Email', profile.email],
                  ['Phone', profile.phone],
                  ['Date of Birth', profile.dateOfBirth ? new Date(`${profile.dateOfBirth}T00:00:00Z`).toLocaleDateString() : '—'],
                  ['Status', profile.status || 'active'],
                  ['Created', profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : '—'],
                ].map(([label, value]) => (
                  <div key={label}>
                    <p className="text-xs font-semibold uppercase text-[#800020] dark:text-slate-400">{label}</p>
                    <p className="text-sm text-[#191970] dark:text-slate-200 capitalize">{value || '—'}</p>
                  </div>
                ))}
                <div>
                  <p className="text-xs font-semibold uppercase text-[#800020] dark:text-slate-400">Role</p>
                  {profile.role ? (
                    <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-xs font-bold capitalize"
                      style={{ backgroundColor: getRoleBadgeStyle(profile.role).bg, color: getRoleBadgeStyle(profile.role).text }}>
                      {profile.role}
                    </span>
                  ) : <p className="text-sm text-[#191970]">—</p>}
                </div>
              </div>
            )}

            {!editing && (
              <>
                <div>
                  <p className="text-xs font-semibold uppercase text-[#800020] dark:text-slate-400 mb-2">School Record</p>
                  <div className="rounded-2xl bg-[#ade1f4] dark:bg-slate-800 px-4 py-3 text-sm text-[#191970] dark:text-slate-200">
                    {profile.currentClass
                      ? `Current class: ${profile.currentClass.name}${profile.currentClass.arm ? ` ${profile.currentClass.arm}` : ''}`
                      : 'No class record assigned yet.'}
                  </div>
                </div>

                {profile.role === 'student' && (
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs font-semibold uppercase text-[#800020] dark:text-slate-400">
                        Linked Parents ({linkedParentsCount}/2)
                      </p>
                      {linkedParentsCount < 2 && (
                        <button
                          onClick={() => setShowLinkParent(v => !v)}
                          className="bg-[#1a5c38] text-[#b5e3f4] font-bold text-xs px-3 py-1 rounded-xl"
                        >
                          + Link Parent
                        </button>
                      )}
                    </div>

                    {profile.linkedParents?.length > 0 && (
                      <div className="space-y-1 mb-2">
                        {profile.linkedParents.map(p => (
                          <div key={p.id} className="text-sm text-[#191970] dark:text-slate-200 bg-[#ade1f4] dark:bg-slate-800 rounded-xl px-3 py-1.5 flex justify-between">
                            <span>{p.name}</span>
                            <span className="text-[#800020] text-xs">{p.email || p.phone || ''}{p.displayId ? ` · ${p.displayId}` : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {showLinkParent && (
                      <div className="rounded-2xl bg-[#ade1f4] dark:bg-slate-800 px-4 py-3 space-y-2">
                        <input
                          type="text"
                          placeholder="Search parent by name/email/phone…"
                          value={linkSearch}
                          onChange={e => setLinkSearch(e.target.value)}
                          className="w-full rounded-xl border border-[#c9a96e]/40 bg-[#b5e3f4] text-[#191970] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38]"
                        />
                        <select
                          value={linkParentId}
                          onChange={e => setLinkParentId(e.target.value)}
                          className="w-full rounded-xl border border-[#c9a96e]/40 bg-[#b5e3f4] text-[#191970] px-3 py-2 text-sm outline-none"
                        >
                          <option value="">— Select Parent —</option>
                          {filteredForLink.map(p => (
                            <option key={p.id} value={p.id}>{p.name}{p.email ? ` (${p.email})` : ''}{p.displayId ? ` · ${p.displayId}` : ''}</option>
                          ))}
                        </select>
                        {linkMsg && <p className={`text-xs ${linkMsg.includes('!') ? 'text-emerald-600' : 'text-red-600'}`}>{linkMsg}</p>}
                        <button
                          onClick={handleLinkParent}
                          disabled={linking || !linkParentId}
                          className="w-full bg-[#1a5c38] text-[#b5e3f4] font-bold py-2 rounded-xl text-sm disabled:opacity-60"
                        >
                          {linking ? 'Linking…' : 'Link Parent'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {profile.role === 'parent' && profile.linkedChildren?.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase text-[#800020] dark:text-slate-400 mb-2">Children</p>
                    <div className="space-y-1">
                      {profile.linkedChildren.map(c => (
                        <div key={c.id} className="text-sm text-[#191970] dark:text-slate-200 bg-[#ade1f4] dark:bg-slate-800 rounded-xl px-3 py-1.5">
                          {c.name}{c.displayId ? <span className="text-[#800020] font-mono text-xs ml-1">{c.displayId}</span> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {profile.recentAttendance?.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase text-[#800020] dark:text-slate-400 mb-2">Recent Attendance (last 5)</p>
                    <div className="space-y-1">
                      {profile.recentAttendance.slice(0, 5).map((a, i) => (
                        <div key={i} className="text-xs text-[#191970] dark:text-slate-200 flex justify-between bg-[#ade1f4] dark:bg-slate-800 rounded-xl px-3 py-1">
                          <span>{a.date}</span>
                          <span className={a.status === 'present' ? 'text-emerald-600' : 'text-red-500'}>{a.status}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {profile.activity?.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase text-[#800020] dark:text-slate-400 mb-2">Recent Activity</p>
                    <div className="space-y-1">
                      {profile.activity.slice(0, 5).map(item => (
                        <div key={item.id || `${item.action}-${item.ts}`} className="rounded-xl bg-[#ade1f4] dark:bg-slate-800 px-3 py-2">
                          <p className="text-sm font-semibold text-[#800000] dark:text-slate-100">{item.action || 'Record'}</p>
                          <p className="text-xs text-[#191970] dark:text-slate-300">{item.ts ? new Date(item.ts).toLocaleString() : '—'}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AddPersonModal({ onClose, onAdd }) {
  const [form, setForm] = useState({
    name: '', email: '', role: 'teacher', password: '',
    parentOption: 'new',
    existingParentId: '',
    parentName: '', parentEmail: '', parentPhone: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [classes, setClasses] = useState([]);
  const [parents, setParents] = useState([]);
  const [parentSearch, setParentSearch] = useState('');
  const [classId, setClassId] = useState('');

  useEffect(() => {
    getClasses().then(d => setClasses(d?.classes || [])).catch(() => {});
    getParents().then(d => setParents(d?.parents || [])).catch(() => {});
  }, []);

  const filteredParents = parents.filter(p =>
    !parentSearch
    || p.name?.toLowerCase().includes(parentSearch.toLowerCase())
    || p.email?.toLowerCase().includes(parentSearch.toLowerCase())
    || p.phone?.toLowerCase().includes(parentSearch.toLowerCase())
    || p.displayId?.toLowerCase().includes(parentSearch.toLowerCase())
    || String(p.id || '').toLowerCase().includes(parentSearch.toLowerCase())
  );

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (form.role === 'student' && classes.length === 0) {
        throw new Error('Create a class in Settings before adding a student.');
      }
      if (form.role === 'student' && !classId) {
        throw new Error('Select a class for the student before creating the account.');
      }
      const payload = { name: form.name, email: form.email || undefined, role: form.role, password: form.password || undefined };
      if (form.role === 'student') {
        payload.classId = classId || undefined;
        if (form.parentOption === 'existing' && form.existingParentId) {
          payload.parentData = { existingParentId: form.existingParentId };
        } else if (form.parentOption === 'new' && (form.parentName || form.parentEmail || form.parentPhone)) {
          payload.parentData = {
            name: form.parentName || undefined,
            email: form.parentEmail || undefined,
            phone: form.parentPhone || undefined,
          };
        }
      }
      await onAdd(payload);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="w-full max-w-md rounded-3xl p-6 bg-[#b5e3f4] dark:bg-slate-900 border border-[#c9a96e]/40 dark:border-white/10 shadow-xl max-h-[90vh] overflow-y-auto">
        <h2 className="text-lg font-bold text-[#800000] dark:text-slate-100 mb-4">Add Person</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          {[['Name', 'name', 'text'], ['Email', 'email', 'email'], ['Password', 'password', 'password']].map(([label, key, type]) => (
            <div key={key}>
              <label className="text-xs text-[#800020] dark:text-slate-400 font-semibold uppercase">{label}{key === 'password' && ' (optional)'}{key === 'email' && form.role === 'student' && ' (optional: made from the name)'}</label>
              {key === 'email' ? <p className="mt-0.5 text-xs font-semibold text-[#191970] dark:text-slate-200">{CONTACT_WARNING}</p> : null}
              <input
                type={type}
                value={form[key]}
                onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                required={key !== 'password' && !(key === 'email' && form.role === 'student')}
                className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 dark:border-white/10 bg-[#ade1f4] dark:bg-slate-800 text-[#191970] dark:text-slate-100 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38]"
              />
              {key === 'password' && (
                <p className="mt-1 text-[11px] text-[#800020] dark:text-slate-400">
                  Leave blank to use the default password <span className="font-bold">abcABC@123</span>. The user must change it on first sign in.
                </p>
              )}
            </div>
          ))}

          <div>
            <label className="text-xs text-[#800020] dark:text-slate-400 font-semibold uppercase">Role</label>
            <select
              value={form.role}
              onChange={e => setForm(f => ({ ...f, role: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 dark:border-white/10 bg-[#ade1f4] dark:bg-slate-800 text-[#191970] dark:text-slate-100 px-3 py-2 text-sm outline-none"
            >
              {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          {form.role === 'student' && (
            <>
              <div>
                <label className="text-xs text-[#800020] dark:text-slate-400 font-semibold uppercase">Class</label>
                {classes.length === 0 ? (
                  <div className="mt-1 rounded-xl border border-yellow-300 bg-yellow-50 dark:bg-yellow-900/20 px-3 py-2 text-xs text-yellow-700 dark:text-yellow-300">
                    No classes found. <Link to="/roles/owner/settings" className="underline font-semibold">Create classes in Settings → Classes first.</Link>
                  </div>
                ) : (
                  <select
                    value={classId}
                    onChange={e => setClassId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 dark:border-white/10 bg-[#ade1f4] dark:bg-slate-800 text-[#191970] dark:text-slate-100 px-3 py-2 text-sm outline-none"
                  >
                    <option value="">— Select Class —</option>
                    {classes.map(cl => <option key={cl.id} value={cl.id}>{cl.name}{cl.arm ? ` ${cl.arm}` : ''}</option>)}
                  </select>
                )}
              </div>

              <div>
                <label className="text-xs text-[#800020] dark:text-slate-400 font-semibold uppercase mb-1 block">Parent</label>
                <div className="flex gap-2 mb-2">
                  <button
                    type="button"
                    onClick={() => setForm(f => ({ ...f, parentOption: 'existing' }))}
                    className={`flex-1 text-xs py-1.5 rounded-xl font-semibold border transition-colors ${form.parentOption === 'existing' ? 'bg-[#800020] text-[#b5e3f4] border-[#800020]' : 'bg-[#ade1f4] text-[#800020] border-[#c9a96e]/40'}`}
                  >
                    Link Existing
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm(f => ({ ...f, parentOption: 'new' }))}
                    className={`flex-1 text-xs py-1.5 rounded-xl font-semibold border transition-colors ${form.parentOption === 'new' ? 'bg-[#800020] text-[#b5e3f4] border-[#800020]' : 'bg-[#ade1f4] text-[#800020] border-[#c9a96e]/40'}`}
                  >
                    Add New Parent
                  </button>
                </div>

                {form.parentOption === 'existing' && (
                  <div>
                    <input
                      type="text"
                      placeholder="Search by name or email..."
                      value={parentSearch}
                      onChange={e => setParentSearch(e.target.value)}
                      className="w-full rounded-xl border border-[#c9a96e]/40 dark:border-white/10 bg-[#ade1f4] dark:bg-slate-800 text-[#191970] dark:text-slate-100 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38] mb-1"
                    />
                    <select
                      value={String(form.existingParentId || '')}
                      onChange={e => setForm(f => ({ ...f, existingParentId: String(e.target.value || '') }))}
                      className="w-full rounded-xl border border-[#c9a96e]/40 dark:border-white/10 bg-[#ade1f4] dark:bg-slate-800 text-[#191970] dark:text-slate-100 px-3 py-2 text-sm outline-none"
                    >
                      <option value="">— Select Parent —</option>
                      {filteredParents.map(p => (
                        <option key={String(p.id || p.email || p.name)} value={String(p.id || '')}>{p.name} {p.email ? `(${p.email})` : ''}{p.phone ? ` · ${p.phone}` : ''}{p.displayId ? ` · ${p.displayId}` : ''}</option>
                      ))}
                    </select>
                  </div>
                )}

                {form.parentOption === 'new' && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#191970] dark:text-slate-200">{CONTACT_WARNING}</p>
                    {[['Parent Phone', 'parentPhone', 'tel'], ['Parent Name', 'parentName', 'text'], ['Parent Email', 'parentEmail', 'email']].map(([label, key, type]) => (
                      <div key={key}>
                        <label className="text-xs text-[#800020] dark:text-slate-400 font-semibold uppercase">{label} (optional)</label>
                        <input
                          type={type}
                          value={form[key]}
                          onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-[#c9a96e]/40 dark:border-white/10 bg-[#ade1f4] dark:bg-slate-800 text-[#191970] dark:text-slate-100 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {error && <p className="text-red-600 text-sm">{error}</p>}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="flex-1 border border-[#c9a96e]/40 dark:border-white/10 text-[#800020] dark:text-slate-400 px-4 py-2 rounded-2xl text-sm font-semibold">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 bg-[#1a5c38] hover:bg-[#154a2e] text-[#b5e3f4] font-bold px-4 py-2 rounded-2xl text-sm transition-colors disabled:opacity-60">
              {saving ? 'Saving...' : 'Add Person'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const DEFAULT_PASSWORD = 'abcABC@123';

// ─── Import templates: one for students, one for staff ──────────────────────
const STUDENT_HEADERS = ['name', 'email', 'className', 'parentName', 'parentPhone', 'parentEmail', 'fee', 'discount', 'previousBalance', 'amountPaid', 'password'];
const STAFF_HEADERS = ['name', 'email', 'roles', 'subjects', 'classTeacherOf', 'password'];
// Every role but student (and owner, which is never imported), so a school only deletes what a person is not.
const STAFF_ROLES = ROLES.filter(role => role !== 'student');
const TEMPLATES = {
  students: {
    file: 'ndovera_students_template.csv',
    headers: STUDENT_HEADERS,
    rows: [
      ['Jane Smith', '', 'JSS 1A', 'Mary Smith', '08012345678', 'mary.smith@mail.com', '150000', '10000', '25000', '50000', ''],
      ['Tunde Bello', 'tunde.bello@school.com', 'Primary 3', 'Kunle Bello', '08098765432', '', '95000', '', '', '', ''],
    ],
  },
  staff: {
    file: 'ndovera_staff_template.csv',
    headers: STAFF_HEADERS,
    rows: [
      ['John Doe', 'john.doe@school.com', STAFF_ROLES.join('; '), 'Mathematics: JSS 1A, JSS 1B; Basic Science: JSS 2A', 'JSS 1A', ''],
      ['Grace Okafor', 'grace.okafor@school.com', STAFF_ROLES.join('; '), 'English Language: Primary 3', 'Primary 3', ''],
    ],
  },
};
const csvCell = value => (/[",\n;]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value));

function downloadTemplate(kind) {
  const template = TEMPLATES[kind];
  const rows = [template.headers.join(','), ...template.rows.map(r => r.map(csvCell).join(','))];
  const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = template.file;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** A staff sheet has a roles column and no student classes; anything else is read as students. */
const isStaffSheet = rows => rows.some(row => row.roles || row.subjects || row.classTeacherOf) && !rows.some(row => row.className);

export function BulkImportModal({ onClose, onDone }) {
  const fileRef = useRef(null);
  const [rows, setRows] = useState([]);
  const [parseError, setParseError] = useState('');
  const [importing, setImporting] = useState('');
  const [results, setResults] = useState(null);
  const staff = isStaffSheet(rows);
  const headers = staff ? STAFF_HEADERS : STUDENT_HEADERS;
  // Fees go into the running term. With none, the session is opened (or made and opened) first.
  const [termInfo, setTermInfo] = useState(null);
  const [termForm, setTermForm] = useState(() => suggestedTerm());
  const [openTerm, setOpenTerm] = useState(true);
  const needsTerm = !staff && sheetHasFees(rows);
  useEffect(() => {
    if (!needsTerm) { setTermInfo(null); return undefined; }
    let live = true;
    getImportTerm().then(data => { if (live) setTermInfo(data || null); }).catch(() => { if (live) setTermInfo({ failed: true }); });
    return () => { live = false; };
  }, [needsTerm]);
  const waitingSession = termInfo && !termInfo.term && !termInfo.activeSession ? (termInfo.waiting || [])[0] : null;
  const mustCreate = Boolean(termInfo && !termInfo.failed && !termInfo.term && !termInfo.activeSession && !waitingSession);

  // Emails that already have an account are shown before anything is sent.
  async function markExisting(parsed) {
    const emails = [...new Set(parsed.map(row => String(row.email || '').trim().toLowerCase()).filter(Boolean))];
    if (!emails.length) return parsed;
    const found = new Map();
    for (let i = 0; i < emails.length; i += 300) {
      const data = await checkPeopleEmails(emails.slice(i, i + 300)).catch(() => ({ found: [] }));
      (data.found || []).forEach(item => found.set(item.email, item.here));
    }
    return parsed.map(row => {
      const here = found.get(String(row.email || '').trim().toLowerCase());
      if (here === undefined) return row;
      return here
        ? { ...row, problems: [...row.problems, 'user already exists — not added again (a missing class or parent is still added)'] }
        : { ...row, problems: [...row.problems, 'email already in use by another account — left out'], skip: true };
    });
  }

  function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      try {
        const parsed = parseCsv(ev.target.result);
        if (!parsed.length) { setParseError('No valid rows found. Check the file format.'); setRows([]); return; }
        setParseError('');
        setResults(null);
        setRows(parsed);
        setRows(await markExisting(parsed));
      } catch {
        setParseError('Could not parse file.');
      }
    };
    reader.readAsText(file);
  }

  // Classes the sheet names that the school does not have: made automatically when the school
  // has none, otherwise only if the school says yes. "jss 1a" is the school's "JSS 1A".
  async function prepareClasses(sendable) {
    const wanted = sheetClassNames(sendable);
    if (!wanted.length) return '';
    const existing = (await getClasses().catch(() => ({ classes: [] })))?.classes || [];
    const have = new Set(existing.flatMap(klass => [classKey(klass.name), classKey(`${klass.name || ''}${klass.arm || ''}`)]));
    const missing = wanted.filter(name => !have.has(classKey(name)));
    if (!missing.length) return '';
    if (existing.length && !await askConfirm(`These classes in the sheet are not in the school yet:\n\n${missing.join(', ')}\n\nCreate them? Choose Cancel to import without them — rows in those classes are then reported.`, { title: 'New classes', okLabel: `Create ${missing.length} class${missing.length === 1 ? '' : 'es'}` })) return '';
    for (let i = 0; i < missing.length; i += 20) {
      setImporting(`Creating classes… ${Math.min(i + 20, missing.length)} of ${missing.length}`);
      await importPeopleClasses(missing.slice(i, i + 20));
    }
    return ` ${missing.length} new class${missing.length === 1 ? ' was' : 'es were'} created.`;
  }

  async function handleImport() {
    if (!rows.length) return;
    setImporting('Checking classes…');
    try {
      // Repeated rows are left out here; the rest go up with only the template's columns.
      const sendable = rows.filter(row => !row.skip).map(({ line, problems, skip, ...row }) => (row.roles ? { ...row, roles: roleList(row.roles) } : row));
      let opened = '';
      if (needsTerm && openTerm && waitingSession) {
        setImporting(`Opening ${waitingSession.name}…`);
        await activateAcademicSession(waitingSession.id);
        opened = ` ${waitingSession.name} was opened, so the fees go into its term.`;
      } else if (needsTerm && openTerm && mustCreate) {
        const plan = importSessionPlan(termForm);
        if (plan.error) { setParseError(plan.error); return; }
        setImporting('Creating the session and term…');
        const created = await createAcademicSession(plan.body);
        const sessionId = created?.session?.id;
        if (!sessionId) throw new Error('The session could not be created. Set it up in Academic Sessions, then upload again.');
        setImporting('Opening the term…');
        await activateAcademicSession(sessionId);
        opened = ` ${plan.body.name} ${plan.body.terms[0].name} was created and opened, so the fees go into it.`;
      }
      const madeClasses = await prepareClasses(sendable);
      setImporting('Uploading…');
      const data = await uploadBulkPeople(sendable);
      window.dispatchEvent(new Event('ndovera:bulk-jobs'));
      setResults({ background: true, total: data.total || sendable.length, message: `${data.message || 'People are being added in the background.'}${opened}${madeClasses}` });
      onDone();
    } catch (err) {
      setParseError(err.message);
    } finally {
      setImporting('');
    }
  }

  const ready = rows.filter(r => !r.skip).length;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-full max-w-2xl rounded-3xl p-6 bg-[#b5e3f4] dark:bg-slate-900 border border-[#c9a96e]/40 dark:border-white/10 shadow-xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-[#800000] dark:text-slate-100">Bulk Import Users</h2>
          <button onClick={onClose} aria-label="Close" className="text-[#800020] dark:text-slate-400 text-xl font-bold hover:text-red-600">✕</button>
        </div>

        <div className="space-y-4">
          {/* Two templates: students and staff */}
          <div className="rounded-2xl bg-[#ade1f4] dark:bg-slate-800 p-4 space-y-3">
            <p className="text-xs font-bold text-[#800000] dark:text-slate-100 uppercase">Step 1: Download a template</p>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="min-w-0 flex-1 text-xs text-[#191970] dark:text-slate-300"><strong>Students:</strong> name, email (optional — a school email is made), class, the parent's name, phone and email, this term's <strong>fee</strong>, any <strong>discount</strong> off it, the <strong>previous balance</strong> still owed from last term and the <strong>amount already paid</strong> (the balance is worked out: fee − discount + previous balance − paid). Classes the school does not have are created; students are put in them and their parents linked.</p>
              <button type="button" onClick={() => downloadTemplate('students')} className="shrink-0 bg-[#191970] hover:bg-[#111450] text-[#b5e3f4] font-bold text-xs px-4 py-2 rounded-xl transition-colors">📥 Students template</button>
            </div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="min-w-0 flex-1 text-xs text-[#191970] dark:text-slate-300"><strong>Staff:</strong> every role is filled in — delete the roles a person does not have (the first left is their main role). Subjects as <em>Mathematics: JSS 1A, JSS 1B; English: JSS 2A</em> — each subject is added to each class and given to them. <em>classTeacherOf</em> makes them that class's class teacher.</p>
              <button type="button" onClick={() => downloadTemplate('staff')} className="shrink-0 bg-[#191970] hover:bg-[#111450] text-[#b5e3f4] font-bold text-xs px-4 py-2 rounded-xl transition-colors">📥 Staff template</button>
            </div>
            <p className="text-xs text-[#191970] dark:text-slate-300">Each person needs a different name. An email that already has an account is shown as <strong>user already exists</strong> or <strong>email already in use</strong>. {CONTACT_WARNING}</p>
          </div>

          {/* File upload */}
          <div>
            <p className="text-xs font-bold text-[#800020] dark:text-slate-400 uppercase mb-1">Step 2: Upload the filled template (CSV)</p>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFile}
              aria-label="Upload CSV"
              className="block w-full text-sm text-[#191970] dark:text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-[#800020] file:text-[#b5e3f4] file:font-bold file:text-xs cursor-pointer"
            />
            {parseError && <p className="mt-1 text-red-700 dark:text-rose-300 text-xs">{parseError}</p>}
          </div>

          {/* Preview */}
          {rows.length > 0 && !results && (
            <div>
              <p className="text-xs font-bold text-[#800020] dark:text-slate-300 uppercase mb-2">{staff ? 'Staff' : 'Students'}: {ready} row{ready !== 1 ? 's' : ''} ready to import{rows.some(r => r.skip) ? ` · ${rows.filter(r => r.skip).length} row(s) left out` : ''}</p>
              <div className="overflow-x-auto rounded-xl border border-[#c9a96e]/40">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#ade1f4] dark:bg-slate-800">
                      {headers.map(h => <th key={h} className="px-3 py-1.5 text-left text-[#800020] dark:text-slate-200 font-bold uppercase">{h}</th>)}
                      <th className="px-3 py-1.5 text-left text-[#800020] dark:text-slate-200 font-bold uppercase">Check</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...rows.filter(r => r.problems.length), ...rows.filter(r => !r.problems.length)].slice(0, 15).map(r => (
                      <tr key={r.line} className={`border-t border-[#c9a96e]/20 ${r.skip ? 'opacity-60' : ''}`}>
                        {headers.map(h => <td key={h} className="px-3 py-1.5 text-[#191970] dark:text-slate-300 truncate max-w-[120px]">{r[h] || '—'}</td>)}
                        <td className="px-3 py-1.5 text-[#800000] dark:text-rose-300">{r.problems.length ? `Row ${r.line}: ${r.problems.join('; ')}` : '✓'}</td>
                      </tr>
                    ))}
                    {rows.length > 15 && (
                      <tr><td colSpan={headers.length + 1} className="px-3 py-1.5 text-[#800020] dark:text-slate-300 text-center italic">…and {rows.length - 15} more</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Term for the fees */}
          {needsTerm && !results && termInfo && (
            <div className="rounded-2xl bg-[#ade1f4] dark:bg-slate-800 p-4 space-y-2">
              <p className="text-xs font-bold text-[#800000] dark:text-slate-100 uppercase">Step 3: The term for the fees</p>
              {termInfo.failed && <p className="text-xs text-[#191970] dark:text-slate-300">Could not check the running term. Fees go into it if one is open; if not, upload the sheet again after opening one — nobody is added twice.</p>}
              {termInfo.term && <p className="text-xs text-[#191970] dark:text-slate-300">✓ Fees, discounts, previous balances and payments go into <strong>{termInfo.term.name}, {termInfo.term.sessionName}</strong>.</p>}
              {termInfo.activeSession && !termInfo.term && <p className="text-xs text-[#800000] dark:text-rose-300">{termInfo.activeSession.name} is running but no term in it is open. Open a term in Academic Sessions first, or the fees are left out (upload the sheet again afterwards — nobody is added twice).</p>}
              {waitingSession && (
                <label className="flex items-start gap-2 text-xs text-[#191970] dark:text-slate-300">
                  <input type="checkbox" checked={openTerm} onChange={e => setOpenTerm(e.target.checked)} className="mt-0.5" />
                  <span><strong>{waitingSession.name}</strong> is set up but not opened. Open it now, before the upload, so the fees go into its current term.</span>
                </label>
              )}
              {mustCreate && (
                <>
                  <label className="flex items-start gap-2 text-xs text-[#191970] dark:text-slate-300">
                    <input type="checkbox" checked={openTerm} onChange={e => setOpenTerm(e.target.checked)} className="mt-0.5" />
                    <span>The school has no session yet. Create this session and term and open it before the upload, so the fees go in at once. (Add the other terms in Academic Sessions later.)</span>
                  </label>
                  {openTerm && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <label className="text-xs font-semibold text-[#191970] dark:text-slate-200">Session
                        <input value={termForm.sessionName} onChange={e => setTermForm(form => ({ ...form, sessionName: e.target.value }))} placeholder="2026/2027" className="mt-1 w-full rounded-lg border border-[#c9a96e]/40 bg-white px-2 py-1.5 text-[#191970] dark:border-white/20 dark:bg-slate-900 dark:text-slate-100" />
                      </label>
                      <label className="text-xs font-semibold text-[#191970] dark:text-slate-200">Term
                        <select value={termForm.sequence} onChange={e => setTermForm(form => ({ ...form, sequence: Number(e.target.value) }))} className="mt-1 w-full rounded-lg border border-[#c9a96e]/40 bg-white px-2 py-1.5 text-[#191970] dark:border-white/20 dark:bg-slate-900 dark:text-slate-100">
                          {TERM_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
                        </select>
                      </label>
                      <label className="text-xs font-semibold text-[#191970] dark:text-slate-200">Term starts
                        <input type="date" value={termForm.startDate} onChange={e => setTermForm(form => ({ ...form, startDate: e.target.value }))} className="mt-1 w-full rounded-lg border border-[#c9a96e]/40 bg-white px-2 py-1.5 text-[#191970] dark:border-white/20 dark:bg-slate-900 dark:text-slate-100" />
                      </label>
                      <label className="text-xs font-semibold text-[#191970] dark:text-slate-200">Term ends
                        <input type="date" value={termForm.endDate} onChange={e => setTermForm(form => ({ ...form, endDate: e.target.value }))} className="mt-1 w-full rounded-lg border border-[#c9a96e]/40 bg-white px-2 py-1.5 text-[#191970] dark:border-white/20 dark:bg-slate-900 dark:text-slate-100" />
                      </label>
                    </div>
                  )}
                </>
              )}
              {(waitingSession || mustCreate) && !openTerm && <p className="text-xs text-[#800000] dark:text-rose-300">Without a running term the students are added but their fees are left out. Upload the sheet again once a term is open — nobody is added twice.</p>}
            </div>
          )}

          {/* Results */}
          {results && (
            <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 p-4">
              <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300">✓ {results.total} rows uploaded</p>
              <p className="mt-1 text-xs text-[#191970] dark:text-slate-300">{results.message} You can close this and leave the page — a progress banner on the People page will show when it's done, and any failed rows can be retried.</p>
            </div>
          )}

          {importing && <p role="status" className="text-xs font-semibold text-[#191970] dark:text-slate-200">{importing}</p>}
          <div className="flex gap-3 pt-1">
            <button onClick={onClose} className="flex-1 border border-[#c9a96e]/40 text-[#800020] dark:text-slate-200 px-4 py-2 rounded-2xl text-sm font-semibold">{results ? 'Close' : 'Cancel'}</button>
            {!results && (
              <button
                onClick={handleImport}
                disabled={Boolean(importing) || !ready}
                className="flex-1 bg-[#1a5c38] hover:bg-[#154a2e] text-[#b5e3f4] font-bold px-4 py-2 rounded-2xl text-sm transition-colors disabled:opacity-60"
              >
                {importing ? 'Importing…' : `Import ${ready} row${ready !== 1 ? 's' : ''}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ShareModal({ person, subdomain, onClose }) {
  const [copied, setCopied] = useState(false);
  const loginLink = subdomain ? `https://${subdomain}.ndovera.com/login` : 'https://ndovera.com/login';
  const hasDefaultPw = person.mustChangePassword;
  const pwText = hasDefaultPw ? DEFAULT_PASSWORD : '(user changed password)';

  const message = `School Login Details\n\nLogin link: ${loginLink}\nName: ${person.name || ''}\nEmail: ${person.email || ''}\nPassword: ${pwText}\n\nPlease sign in and change your password.`;

  function copyAll() {
    navigator.clipboard.writeText(message).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  }

  function whatsapp() {
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-full max-w-sm rounded-3xl p-6 bg-[#b5e3f4] border border-[#c9a96e]/40 shadow-xl" onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-bold text-[#800000] mb-4">Share Login Details</h2>
        <div className="space-y-2 text-sm text-[#191970] mb-4">
          <div><span className="text-[#800020] font-semibold text-xs uppercase">Login Link</span><p className="font-mono text-xs mt-0.5 break-all">{loginLink}</p></div>
          <div><span className="text-[#800020] font-semibold text-xs uppercase">Name</span><p>{person.name || '—'}</p></div>
          <div><span className="text-[#800020] font-semibold text-xs uppercase">Email</span><p>{person.email || '—'}</p></div>
          <div>
            <span className="text-[#800020] font-semibold text-xs uppercase">Password</span>
            <p className={`font-mono ${hasDefaultPw ? '' : 'text-[#800020] italic'}`}>{pwText}</p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <button onClick={copyAll} className="w-full bg-[#1a5c38] text-[#b5e3f4] font-bold py-2 rounded-2xl text-sm transition-colors hover:bg-[#154a2e]">
            {copied ? '✓ Copied!' : '📋 Copy All'}
          </button>
          <button onClick={whatsapp} className="w-full bg-[#25D366] text-white font-bold py-2 rounded-2xl text-sm transition-colors hover:bg-[#1ebe5d]">
            💬 Send via WhatsApp
          </button>
          <button onClick={onClose} className="w-full border border-[#c9a96e]/40 text-[#800020] font-semibold py-2 rounded-2xl text-sm">Close</button>
        </div>
      </div>
    </div>
  );
}

/**
 * A person's roles: remove one, swap it for another, or keep the rest when they hold
 * several. Saving with no role left is not possible: the editor asks for a role first.
 * Owner is shown but cannot be removed here (only an ownership transfer changes it).
 */
export function RolesEditor({ person, roles: startRoles, onSave, onCancel }) {
  const [roles, setRoles] = useState(startRoles);
  const [adding, setAdding] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const available = ROLES.filter(role => !roles.includes(role));
  const changed = roles.length !== startRoles.length || roles.some(role => !startRoles.includes(role));

  function addRole(role) {
    if (!role || roles.includes(role)) return;
    setRoles(current => [...current, role]);
    setAdding('');
    setError('');
  }

  async function save() {
    if (!roles.length) { setError('Choose a role to assign before saving.'); return; }
    setSaving(true);
    setError('');
    try {
      await onSave(roles);
    } catch (err) {
      setError(err.message || 'Could not save the roles.');
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-[#c9a96e]/50 bg-white p-3 text-xs text-[#191970]">
      <p className="font-bold uppercase text-[#800020]">Roles for {person.name || person.email}</p>
      {roles.length ? (
        <div className="flex flex-wrap gap-1">
          {roles.map((role, index) => (
            <span key={role} className="inline-flex items-center gap-1 rounded-full bg-[#ade1f4] px-2 py-0.5 font-semibold capitalize text-[#191970]">
              {role}{index === 0 ? <span className="font-normal text-[#800020]">(main)</span> : null}
              {role !== 'owner' ? (
                <button type="button" onClick={() => setRoles(current => current.filter(item => item !== role))} aria-label={`Remove ${role} role`} className="ml-0.5 font-bold text-[#800020]">✕</button>
              ) : null}
            </span>
          ))}
        </div>
      ) : (
        <p role="alert" className="rounded-lg border border-amber-400 bg-amber-50 px-2 py-1.5 font-semibold text-amber-900">
          No role is left. Choose a role to assign to {person.name || 'this person'}.
        </p>
      )}
      <select
        aria-label={roles.length ? 'Add another role' : 'Choose a role to assign'}
        value={adding}
        onChange={event => addRole(event.target.value)}
        className={`w-full rounded-lg border bg-[#ade1f4] px-2 py-1 text-xs text-[#191970] ${roles.length ? 'border-[#c9a96e]/40' : 'border-amber-500'}`}
      >
        <option value="">{roles.length ? 'Add another role…' : 'Choose a role to assign…'}</option>
        {available.map(role => <option key={role} value={role}>{role}</option>)}
      </select>
      {error ? <p role="alert" className="font-semibold text-red-700">{error}</p> : null}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={saving || !changed || !roles.length} className="rounded-lg bg-[#1a5c38] px-3 py-1 font-bold text-white disabled:opacity-60">{saving ? 'Saving…' : 'Save roles'}</button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-[#800020]/40 px-3 py-1 font-semibold text-[#800020]">Cancel</button>
      </div>
    </div>
  );
}

function PersonCard({ person: p, isAdmin, isOwner, subdomain, onViewProfile, onDeactivate, onResetPassword, onSaveRoles }) {
  const [editingRoles, setEditingRoles] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [copiedPw, setCopiedPw] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetMsg, setResetMsg] = useState('');
  const [questionBankAllowed, setQuestionBankAllowed] = useState(true);
  const [loadingQuestionBankAccess, setLoadingQuestionBankAccess] = useState(false);
  const personRoles = Array.isArray(p.roles) && p.roles.length > 0 ? p.roles : [p.role].filter(Boolean);
  const roleBadge = getRoleBadgeStyle(p.role);
  const isTeacher = personRoles.some(role => ['teacher', 'classteacher'].includes(String(role || '').toLowerCase()));

  useEffect(() => {
    if (!isOwner || !isTeacher || !p.id) return;
    let active = true;
    setLoadingQuestionBankAccess(true);
    getQuestionBankAccess(p.id)
      .then(data => { if (active) setQuestionBankAllowed(data?.access?.allowed !== false); })
      .catch(() => {})
      .finally(() => { if (active) setLoadingQuestionBankAccess(false); });
    return () => { active = false; };
  }, [isOwner, isTeacher, p.id]);

  async function toggleQuestionBankAccess() {
    setLoadingQuestionBankAccess(true);
    try {
      const data = await setQuestionBankAccess({ teacherId: p.id, allowed: !questionBankAllowed });
      setQuestionBankAllowed(data?.access?.allowed !== false);
    } finally {
      setLoadingQuestionBankAccess(false);
    }
  }

  function copyPassword() {
    navigator.clipboard.writeText(DEFAULT_PASSWORD).then(() => { setCopiedPw(true); setTimeout(() => setCopiedPw(false), 2000); });
  }

  async function handleReset() {
    if (!await askConfirm(`Reset password for ${p.name || p.email}?\n\nTheir password will be set to the default and they will be required to change it on next sign in.`)) return;
    setResetting(true); setResetMsg('');
    try {
      await onResetPassword(p);
      setResetMsg('✓ Reset!');
      setTimeout(() => setResetMsg(''), 3000);
    } catch (err) {
      setResetMsg('✗ Failed');
      setTimeout(() => setResetMsg(''), 3000);
    } finally {
      setResetting(false);
    }
  }

  return (
    <>
      {showShare && <ShareModal person={p} subdomain={subdomain} onClose={() => setShowShare(false)} />}
      <div className="rounded-2xl p-4 bg-[#b5e3f4] border border-[#c9a96e]/40 shadow-sm flex flex-col gap-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            {p.displayId && (
              <span className="inline-block font-mono text-xs text-[#800000] bg-[#ade1f4] px-2 py-0.5 rounded-full self-start">{p.displayId}</span>
            )}
            <button onClick={onViewProfile} className="text-left font-bold text-[#800000] hover:underline text-base leading-tight">
              {p.name || '—'}
            </button>
          </div>
          {personRoles.length ? (
            <span className="shrink-0 text-xs font-bold px-2 py-0.5 rounded-full capitalize"
              style={{ backgroundColor: roleBadge.bg, color: roleBadge.text }}>
              {p.role || personRoles[0]}
            </span>
          ) : (
            <span className="shrink-0 rounded-full border border-amber-500 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900">No role</span>
          )}
        </div>
        {personRoles.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {personRoles.map(roleKey => (
              <span key={roleKey} className="rounded-full bg-[#ade1f4] px-2 py-0.5 text-[11px] font-semibold capitalize text-[#800020]">
                {roleKey}
              </span>
            ))}
          </div>
        )}

        {/* Body info */}
        <div className="space-y-1 text-sm text-[#191970]">
          {p.email && <p><span className="text-[#800020] text-xs font-semibold uppercase">Email </span>{p.email}</p>}
          {p.phone && <p><span className="text-[#800020] text-xs font-semibold uppercase">Phone </span>{p.phone}</p>}
          {personRoles.includes('student') && p.currentClass && (
            <p><span className="text-[#800020] text-xs font-semibold uppercase">Class </span>
              {p.currentClass.name}{p.currentClass.arm ? ` ${p.currentClass.arm}` : ''}
            </p>
          )}
          <div>
            <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold mt-1 ${p.status === 'inactive' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
              {p.status || 'active'}
            </span>
          </div>
        </div>

        {/* Password section — always visible so admin can share credentials */}
        <div className="rounded-xl bg-[#ade1f4] px-3 py-2 text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#800020] font-semibold uppercase">Default Password</span>
            <button onClick={copyPassword} className="text-[#1a5c38] font-bold hover:underline">
              {copiedPw ? '✓ Copied' : '📋 Copy'}
            </button>
          </div>
          <p className="font-mono text-[#191970] tracking-wide">{DEFAULT_PASSWORD}</p>
          {p.mustChangePassword
            ? <p className="text-[#800020] italic">⚠ User must change password on first sign in</p>
            : <p className="text-[#1a5c38] font-semibold">✓ Password already updated by user</p>
          }
          {resetMsg && <p className={`font-semibold ${resetMsg.startsWith('✓') ? 'text-[#1a5c38]' : 'text-red-600'}`}>{resetMsg}</p>}
        </div>

        {/* Roles: no role at all asks for one */}
        {isAdmin && !personRoles.length && !editingRoles && (
          <button type="button" onClick={() => setEditingRoles(true)} className="rounded-xl border border-amber-500 bg-amber-50 px-3 py-2 text-left text-xs font-semibold text-amber-900">
            ⚠ {p.name || 'This person'} has no role. Assign a role so they can use Ndovera.
          </button>
        )}
        {isAdmin && editingRoles && (
          <RolesEditor
            person={p}
            roles={personRoles}
            onCancel={() => setEditingRoles(false)}
            onSave={async roles => { await onSaveRoles(p, roles); setEditingRoles(false); }}
          />
        )}

        {/* Actions */}
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setShowShare(true)} className="flex-1 bg-[#1a5c38] hover:bg-[#154a2e] text-[#b5e3f4] font-bold text-xs py-1.5 px-3 rounded-xl transition-colors">
            📤 Share
          </button>
          {isAdmin && (
            <button
              onClick={handleReset}
              disabled={resetting}
              title="Reset to default password — user must change on next sign in"
              className="bg-[#800020] hover:bg-[#5c0018] text-[#b5e3f4] text-xs px-3 py-1.5 rounded-xl font-bold transition-colors disabled:opacity-60"
            >
              {resetting ? '…' : '🔑 Reset'}
            </button>
          )}
          {isAdmin && !editingRoles && (
            <button onClick={() => setEditingRoles(true)} className="bg-[#1a5c38] hover:bg-[#154a2e] text-[#b5e3f4] text-xs px-3 py-1.5 rounded-xl font-bold transition-colors">Roles</button>
          )}
          {isOwner && isTeacher && (
            <button
              onClick={toggleQuestionBankAccess}
              disabled={loadingQuestionBankAccess}
              title="Allow or block this teacher from reusing question-bank questions"
              className={`text-xs px-3 py-1.5 rounded-xl font-bold transition-colors disabled:opacity-60 ${questionBankAllowed ? 'bg-[#191970] text-[#b5e3f4] hover:bg-[#111450]' : 'bg-[#800020] text-[#b5e3f4] hover:bg-[#5c0018]'}`}
            >
              {loadingQuestionBankAccess ? '…' : questionBankAllowed ? 'Bank: Allowed' : 'Bank: Blocked'}
            </button>
          )}
          {isAdmin && (
            <button onClick={onDeactivate} className="border border-red-300 text-red-600 text-xs px-3 py-1.5 rounded-xl font-semibold hover:bg-red-50 transition-colors">Off</button>
          )}
        </div>
      </div>
    </>
  );
}

const PAST_STATUS_LABEL = { inactive: 'Turned off', alumni: 'Alumni', graduated: 'Graduated', withdrawn: 'Withdrawn', transferred: 'Transferred', archived: 'Archived' };

// Students turned off or gone from the school. Restoring one lets them sign in
// again and puts them back on the register, class lists and fee lists.
function PastStudentsPanel({ onRestored }) {
  const [students, setStudents] = useState(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  // past: turned off; removed: hidden from every list, records kept; parents: turned off with no child left.
  const [view, setView] = useState('past');
  const load = useCallback(() => {
    setError('');
    setStudents(null);
    const request = view === 'parents'
      ? getPastParents().then(data => (data?.parents || []).map(parent => ({ ...parent, status: parent.automatic ? 'no child left' : 'turned off', records: [] })))
      : getPastStudents(view === 'removed' ? 'removed' : '').then(data => data?.students || []);
    request.then(setStudents).catch(err => setError(err?.message || 'Could not load this list.'));
  }, [view]);
  useEffect(() => { load(); }, [load]);

  /** Remove: off every list (classes, fees, score sheets, Past Students); results, payments and work kept. */
  async function hide(list) {
    if (!await askConfirm(`Remove ${list.length === 1 ? list[0].name : `${list.length} students`}?\n\nThey leave every list: classes, fees, score sheets and Past Students. Their results, payments and work are kept, and you can restore them from Removed.`)) return;
    setBusy(list.length === 1 ? list[0].id : 'all'); setNotice(''); setError('');
    try {
      const result = await removePastStudents(list.map(student => student.id));
      const kept = new Set((result.kept || []).map(item => item.id));
      setStudents(current => (current || []).filter(item => kept.has(item.id) || !list.some(student => student.id === item.id)));
      const parents = (result.parentsTurnedOff || []).length;
      setNotice(`${result.removed} student${result.removed === 1 ? '' : 's'} removed.${parents ? ` ${parents} parent${parents === 1 ? '' : 's'} with no child left at the school turned off.` : ''}${(result.kept || []).length ? ` Not removed: ${result.kept.map(item => `${item.name} (${item.reason})`).join('; ')}.` : ''}`);
    } catch (err) { setError(err?.message || 'Could not remove.'); } finally { setBusy(''); }
  }

  async function restore(student) {
    if (!await askConfirm(view === 'parents'
      ? `Turn ${student.name} back on? They can sign in again, and stay on even with no child at the school.`
      : `Restore ${student.name}? They will be able to sign in again and will reappear on class and fee lists.`)) return;
    setBusy(student.id); setNotice(''); setError('');
    try {
      await restorePerson(student.id);
      setNotice(`${student.name} has been restored.`);
      setStudents(current => (current || []).filter(item => item.id !== student.id));
      onRestored?.();
    } catch (err) { setError(err?.message || 'Could not restore this student.'); } finally { setBusy(''); }
  }

  /** Delete for good: only students with nothing on record (the server checks again and keeps anyone with records). */
  async function remove(list) {
    const names = list.map(student => student.name);
    if (!await askConfirm(`Delete ${list.length === 1 ? names[0] : `${list.length} students`} for good?\n\nOnly students with no assignments, practice, results, exams, club work, payments or chats are deleted. Their account is removed and cannot be restored.`)) return;
    setBusy(list.length === 1 ? list[0].id : 'all'); setNotice(''); setError('');
    try {
      const result = await deletePastStudents(list.map(student => student.id));
      const gone = new Set(list.map(student => student.id).filter(id => !(result.kept || []).some(item => item.id === id)));
      setStudents(current => (current || []).filter(item => !gone.has(item.id)));
      setNotice(`${result.deleted} student${result.deleted === 1 ? '' : 's'} deleted.${(result.kept || []).length ? ` Kept: ${result.kept.map(item => `${item.name} (${item.reason})`).join('; ')}.` : ''}`);
    } catch (err) { setError(err?.message || 'Could not delete.'); } finally { setBusy(''); }
  }

  const needle = query.trim().toLowerCase();
  const shown = (students || []).filter(student => !needle || [student.name, student.email, student.displayId, student.className].some(value => String(value || '').toLowerCase().includes(needle)));
  const deletable = view === 'past' ? shown.filter(student => student.deletable) : [];
  const removable = view === 'past' ? shown.filter(student => !student.deletable) : [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Which list">
        {[['past', 'Past students'], ['removed', 'Removed'], ['parents', 'Parents turned off']].map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => { setView(key); setNotice(''); }}
            className={`rounded-full px-4 py-1.5 text-sm font-bold ${view === key ? 'bg-[#191970] text-white' : 'border border-[#c9a96e]/50 bg-white text-[#191970] dark:bg-slate-800 dark:text-slate-200'}`}>{label}</button>
        ))}
      </div>
      <p className="text-xs text-[#800020] dark:text-slate-400">
        {view === 'past' ? 'Turned-off students are not on class lists, fees or score sheets. Remove them to clear this list too; their records stay.'
          : view === 'removed' ? 'Removed students appear nowhere. Their results, payments and work are kept. Restore brings a student back.'
            : 'Parents are turned off when none of their children is still at the school, and come back on their own if a child is restored. A parent you turn back on stays on.'}
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input type="text" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search past students…" aria-label="Search past students"
          className="flex-1 rounded-2xl border border-[#c9a96e]/40 bg-[#b5e3f4] px-4 py-2.5 text-sm text-[#191970] outline-none placeholder:text-[#800020]/50 focus:ring-2 focus:ring-[#1a5c38] dark:bg-slate-900/30 dark:text-slate-100" />
        {students && <p className="text-sm font-semibold text-[#800020] dark:text-slate-300">{students.length} {view === 'parents' ? `parent${students.length === 1 ? '' : 's'}` : `student${students.length === 1 ? '' : 's'}`}</p>}
        {removable.length > 0 && (
          <button type="button" disabled={Boolean(busy)} onClick={() => hide(removable)} className="rounded-xl border border-[#191970]/30 bg-white px-3 py-2 text-xs font-bold text-[#191970] hover:bg-slate-50 disabled:opacity-50">
            {busy === 'all' ? 'Removing…' : `Remove all ${removable.length} shown`}
          </button>
        )}
        {deletable.length > 0 && (
          <button type="button" disabled={Boolean(busy)} onClick={() => remove(deletable)} className="rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
            {busy === 'all' ? 'Deleting…' : `Delete all ${deletable.length} with no records`}
          </button>
        )}
      </div>
      {notice && <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-[#1a5c38]">{notice}</p>}
      {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">{error}</p>}
      <div className="rounded-3xl border border-[#c9a96e]/40 bg-[#b5e3f4] p-6 dark:border-white/10 dark:bg-slate-900/30">
        {!students ? <p className="text-[#800020] dark:text-slate-400">Loading…</p> : !shown.length ? (
          <p className="text-[#800020] dark:text-slate-400">{needle ? `Nothing matches "${query}".` : view === 'removed' ? 'No removed students.' : view === 'parents' ? 'No parents are turned off.' : 'No past students. Students you turn off appear here.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm text-[#191970] dark:text-slate-200">
              <thead><tr className="text-left text-xs font-bold uppercase text-[#800020]"><th className="w-10 p-2 text-right">S/N</th><th className="p-2">Student</th><th className="p-2">Last class</th><th className="p-2">Status</th><th className="p-2">Left</th><th className="p-2">On record</th><th className="p-2"><span className="sr-only">Restore or delete</span></th></tr></thead>
              <tbody>
                {shown.map((student, index) => (
                  <tr key={student.id} className="border-t border-[#c9a96e]/30">
                    <td className="p-2 text-right tabular-nums">{index + 1}</td>
                    <td className="p-2"><span className="font-semibold">{student.name}</span>{student.displayId ? <span className="block text-xs opacity-70">{student.displayId}</span> : null}</td>
                    <td className="p-2">{student.className || '—'}</td>
                    <td className="p-2"><span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-bold text-slate-700">{view === 'removed' ? 'Removed' : PAST_STATUS_LABEL[student.status] || student.status}</span></td>
                    <td className="p-2">{student.leftAt ? new Date(student.leftAt).toLocaleDateString() : '—'}{student.leftBy ? <span className="block text-xs opacity-70">by {student.leftBy}</span> : null}</td>
                    <td className="p-2 text-xs">{student.records?.length ? student.records.join(', ') : <span className="opacity-70">Nothing — probably added by mistake</span>}</td>
                    <td className="p-2 text-right whitespace-nowrap">
                      <button type="button" disabled={Boolean(busy)} onClick={() => restore(student)} className="rounded-xl bg-[#1a5c38] px-3 py-1.5 text-xs font-bold text-[#b5e3f4] hover:bg-[#154a2e] disabled:opacity-50">{busy === student.id ? 'Working…' : 'Restore'}</button>
                      {view === 'past' && student.deletable ? <button type="button" disabled={Boolean(busy)} onClick={() => remove([student])} className="ml-2 rounded-xl border border-rose-300 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Delete</button> : null}
                      {view === 'past' && !student.deletable ? <button type="button" disabled={Boolean(busy)} onClick={() => hide([student])} className="ml-2 rounded-xl border border-[#191970]/30 px-3 py-1.5 text-xs font-bold text-[#191970] hover:bg-slate-50 disabled:opacity-50 dark:text-slate-200">Remove</button> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// Persistent banner for background bulk-import jobs: polls status, shows progress
// (survives leaving/returning to the page), and offers retry for failed rows.
// A finished import's message can be closed; it stays closed on this device (people added are kept).
const CLOSED_IMPORTS_KEY = 'ndovera:closed-imports';
function closedImports() {
  try { return new Set(JSON.parse(localStorage.getItem(CLOSED_IMPORTS_KEY) || '[]')); } catch { return new Set(); }
}

function BulkJobBanner() {
  const [jobs, setJobs] = useState([]);
  const [closed, setClosed] = useState(closedImports);
  function closeJob(id) {
    setClosed(previous => {
      const next = new Set(previous);
      next.add(id);
      try { localStorage.setItem(CLOSED_IMPORTS_KEY, JSON.stringify([...next].slice(-50))); } catch { /* private mode */ }
      return next;
    });
  }

  useEffect(() => {
    let active = true;
    async function load() {
      try { const d = await getBulkPeopleJobs(); if (active) setJobs(d.jobs || []); return (d.jobs || []).find(j => j.status === 'pending' || j.status === 'processing') || null; } catch { return null; }
    }
    // While an import runs, this page adds one person per request (each request may only send
    // 50 database queries on Ndovera's plan). Nothing runs when no import is going.
    let t;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        let current = await load();
        // Step until the import is done; each answer carries the job, so the list is read once.
        while (current && active) {
          const stepped = await stepBulkPeopleJob(current.id).catch(() => null);
          if (!stepped?.job) { t = setTimeout(tick, 5000); return; }
          setJobs(list => list.map(j => (j.id === stepped.job.id ? stepped.job : j)));
          current = stepped.job.status === 'pending' || stepped.job.status === 'processing' ? stepped.job : null;
        }
      } finally { running = false; }
    };
    tick();
    const restart = () => { clearTimeout(t); tick(); };
    window.addEventListener('ndovera:bulk-jobs', restart);
    return () => { active = false; clearTimeout(t); window.removeEventListener('ndovera:bulk-jobs', restart); };
  }, []);

  const recent = jobs.filter(j => {
    if (j.status === 'pending' || j.status === 'processing') return true;
    if (closed.has(j.id)) return false;
    const age = Date.now() - new Date(j.createdAt || 0).getTime();
    return age < 1000 * 60 * 60 * 24; // keep finished jobs visible for 24h
  }).slice(0, 2);

  if (!recent.length) return null;

  async function retry(id) {
    try { await retryBulkPeopleJob(id); window.dispatchEvent(new Event('ndovera:bulk-jobs')); } catch { /* ignore */ }
  }

  return (
    <div className="space-y-2">
      {recent.map(job => {
        const active = job.status === 'pending' || job.status === 'processing';
        const pct = job.total ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0;
        return (
          <div key={job.id} className="rounded-2xl border border-[#c9a96e]/40 bg-[#ade1f4] dark:bg-slate-800 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-bold text-[#191970] dark:text-slate-100">
                {active ? '⏳ Bulk import in progress' : job.failed > 0 ? '⚠️ Bulk import finished with some failures' : '✓ Bulk import complete'} — {job.message}
              </p>
              {!active ? (
                <span className="flex shrink-0 gap-2">
                  {job.failed > 0 ? (
                    <button type="button" onClick={() => retry(job.id)} className="rounded-xl bg-[#800020] px-3 py-1.5 text-xs font-bold text-white">Retry {job.failed} failed</button>
                  ) : null}
                  <button type="button" onClick={() => closeJob(job.id)} aria-label="Close this import message" className="rounded-xl border border-[#191970]/40 bg-white px-3 py-1.5 text-xs font-bold text-[#191970] dark:border-white/20 dark:bg-slate-900 dark:text-white">✕ Close</button>
                </span>
              ) : null}
            </div>
            {active ? (
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/50">
                <div className="h-full bg-[#1a5c38] transition-all duration-500" style={{ width: `${pct}%` }} />
              </div>
            ) : null}
            <p className="mt-1 text-xs text-[#4a5578] dark:text-slate-400">{job.processed}/{job.total} processed · {job.created} added · {job.skipped} skipped · {job.linked} parents linked · {job.failed} failed</p>
            {!active && (job.errors || []).length ? (
              <details className="mt-2 text-xs text-[#191970] dark:text-slate-200">
                <summary className="cursor-pointer font-bold">Rows that need attention ({job.errors.length})</summary>
                <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">
                  {job.errors.map((entry, index) => <li key={index}>Row {Number(entry.row) + 2}{entry.email ? ` (${entry.email})` : ''}: {entry.error}</li>)}
                </ul>
              </details>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export default function OwnerPeople() {
  const [people, setPeople] = useState([]);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  // What is searched: the box, once typing pauses (each key does not send a request).
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const latestRequest = useRef(0);
  const [error, setError] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showBulk, setShowBulk] = useState(false);
  const [profileUserId, setProfileUserId] = useState(null);
  const [subdomain, setSubdomain] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 24, total: 0, hasMore: false });

  // get current user info for edit-own-profile logic
  const currentUser = (() => { try { return JSON.parse(localStorage.getItem('authUser') || '{}'); } catch { return {}; } })();
  const currentUserId = currentUser?.id || '';
  const currentRoles = Array.isArray(currentUser?.roles) && currentUser.roles.length > 0 ? currentUser.roles : [currentUser?.role].filter(Boolean);
  const isAdmin = currentRoles.some(role => ['owner', 'hos'].includes(String(role || '').toLowerCase()));
  const isOwner = currentRoles.some(role => String(role || '').toLowerCase() === 'owner');
  // Linking is available to the roles the backend accepts for it.
  const canLinkPeople = currentRoles.some(role => ['owner', 'hos', 'ict'].includes(String(role || '').toLowerCase()));
  const [tab, setTab] = useState('directory');

  const load = useCallback((nextPage = 1, nextSearch = '', nextFilter = 'All') => {
    // Answers can arrive out of order; only the newest request may change the list,
    // so an older, slower search never replaces the one typed last.
    const requestId = ++latestRequest.current;
    setLoading(true);
    setError(null);
    const roleParam = FILTER_TO_ROLE[nextFilter] || '';
    getPeople({ page: nextPage, limit: 24, search: nextSearch.trim(), ...(roleParam ? { role: roleParam } : {}) })
      .then(data => {
        if (requestId !== latestRequest.current) return;
        setPeople(data?.people || []);
        setPagination(data?.pagination || { page: nextPage, limit: 24, total: 0, hasMore: false });
      })
      .catch(err => { if (requestId === latestRequest.current) setError(err?.message || 'Could not load people.'); })
      .finally(() => { if (requestId === latestRequest.current) setLoading(false); });
  }, []); // stable — all params passed explicitly

  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    load(page, searchTerm, filter);
  }, [load, page, searchTerm, filter]);

  useEffect(() => {
    getMyTenant()
      .then(data => {
        const s = data?.tenants?.[0]?.subdomain || data?.subdomain || '';
        setSubdomain(s);
      })
      .catch(() => {});
  }, []);

  async function handleAdd(form) {
    await addPerson(form);
    setPage(1);
    load(1, searchTerm, filter);
  }

  async function handleResetPassword(person) {
    await resetPassword({ targetId: person.id, newPassword: DEFAULT_PASSWORD });
    load(page, searchTerm, filter);
  }

  async function handleDeactivate(person) {
    const isStudent = String(person.primaryRole || person.role || '').toLowerCase() === 'student';
    // A student who still owes fees: the school decides now whether it is written off or left owing.
    const owed = isStudent ? await getAccount(person.id).then(result => Number(result?.statement?.balance || 0)).catch(() => 0) : 0;
    if (owed > 0) {
      const choice = await askChoice(`${person.name} still owes ${naira(owed)}. They will move to Past Students, where you can restore them. What should happen to what they owe?`, [
        { value: 'keep', label: 'Leave it owing', hint: 'It stays on their account and in the owing list (marked "left"), and can still be paid.' },
        { value: 'write_off', label: 'Write it off', hint: 'Cleared from their account. Each charge is recorded as written off, and their payments stay on record.' },
      ], { title: `Turn off ${person.name}`, okLabel: 'Turn off' });
      if (!choice) return;
      if (choice === 'write_off') await writeOffStudentFees(person.id, `${person.name} left the school: outstanding fees written off`);
    } else if (!await askConfirm(`Deactivate ${person.name}?${isStudent ? ' They will move to Past Students, where you can restore them.' : ''}`)) return;
    await deactivatePerson(person.id);
    load(page, searchTerm, filter);
  }

  async function handleSaveRoles(person, roles) {
    const before = Array.isArray(person.roles) && person.roles.length > 0 ? person.roles : [person.role].filter(Boolean);
    const removed = before.filter(role => !roles.includes(role));
    if (removed.length && !await askConfirm(`Remove ${removed.join(', ')} from ${person.name || person.email}? They lose what ${removed.length === 1 ? 'that role gives' : 'those roles give'} straight away${roles.length ? ` and keep ${roles.join(', ')}` : ''}.`)) return;
    await setPersonRoles(person.id, roles);
    load(page, searchTerm, filter);
  }

  // Filtering and search happen server-side; people is already the correct page
  const filtered = people;

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6">
      {showAdd && <AddPersonModal onClose={() => setShowAdd(false)} onAdd={handleAdd} />}
      {showBulk && <BulkImportModal onClose={() => setShowBulk(false)} onDone={load} />}
      {profileUserId && (
        <UserProfileModal
          userId={profileUserId}
          onClose={() => { setProfileUserId(null); load(page, searchTerm, filter); }}
          isAdmin={isAdmin}
          currentUserId={currentUserId}
        />
      )}

      <div className="rounded-3xl p-6 bg-[#b5e3f4] dark:bg-slate-900/30 border border-[#c9a96e]/40 dark:border-white/10 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#800000] dark:text-slate-100">People</h1>
          <p className="text-[#191970] dark:text-slate-300 mt-1 text-sm">Manage students, parents, and school staff with live profile records.</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={() => setShowBulk(true)} title="Bulk import via CSV" className="h-12 px-4 flex items-center gap-1.5 bg-[#191970] hover:bg-[#111450] text-[#b5e3f4] font-bold rounded-2xl text-sm transition-colors">📥 Import</button>
          <button onClick={() => setShowAdd(true)} aria-label="Add person" className="h-12 w-12 flex items-center justify-center bg-[#1a5c38] hover:bg-[#154a2e] text-[#b5e3f4] font-bold rounded-2xl text-2xl leading-none transition-colors">+</button>
        </div>
      </div>

      <BulkJobBanner />

      {canLinkPeople ? (
        <div className="flex flex-wrap gap-2">
          {[{ key: 'directory', label: 'Directory' }, { key: 'families', label: 'Family Table' }, { key: 'link', label: 'Link Students' }, { key: 'past', label: 'Past Students' }].map(item => (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className={`px-5 py-2.5 rounded-2xl text-sm font-bold border transition-colors ${
                tab === item.key
                  ? 'bg-[#191970] text-[#b5e3f4] border-[#191970]'
                  : 'bg-[#b5e3f4] text-[#800020] border-[#c9a96e]/40 dark:bg-slate-900/30 dark:text-slate-300 dark:border-white/10 hover:bg-[#efd4a0]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {tab === 'families' && canLinkPeople ? <FamilyTablePanel /> : tab === 'link' && canLinkPeople ? <LinkStudentsPanel /> : tab === 'past' && canLinkPeople ? <PastStudentsPanel onRestored={() => load(page, searchTerm, filter)} /> : (
      <>
      {/* Search + filter row */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search by name, email, phone, user ID…"
          className="flex-1 rounded-2xl border border-[#c9a96e]/40 bg-[#b5e3f4] dark:bg-slate-900/30 text-[#191970] dark:text-slate-100 px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#1a5c38] placeholder:text-[#800020]/50"
        />
        <div className="flex gap-2 flex-wrap">
          {FILTERS.map(f => (
            <button key={f} onClick={() => { setFilter(f); setPage(1); }} className={`px-4 py-2 rounded-2xl text-sm font-semibold border transition-colors ${filter === f ? 'bg-[#800020] text-[#b5e3f4] border-[#800020]' : 'bg-[#b5e3f4] text-[#800020] border-[#c9a96e]/40 dark:bg-slate-900/30 dark:text-slate-400 dark:border-white/10 hover:bg-[#efd4a0]'}`}>{f}</button>
          ))}
        </div>
      </div>

      <div className="rounded-3xl p-6 bg-[#b5e3f4] dark:bg-slate-900/30 border border-[#c9a96e]/40 dark:border-white/10">
        {/* The current list stays while a new search loads, so the page does not flash. */}
        {loading && filtered.length === 0 ? (
          <p className="text-[#800020] dark:text-slate-400">Loading...</p>
        ) : error ? (
          <p className="text-[#800000] dark:text-slate-100">{error}</p>
        ) : filtered.length === 0 ? (
          <p className="text-[#800020] dark:text-slate-400">
            {searchTerm.trim() ? `No results for "${searchTerm}".` : 'No people found. Click + to add students, parents, or staff.'}
          </p>
        ) : (
          <>
            <p className="text-xs text-[#800020] dark:text-slate-400 mb-4 font-semibold uppercase">{filtered.length} result{filtered.length !== 1 ? 's' : ''} on this page • {pagination.total} total</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map(p => (
                <PersonCard
                  key={p.id}
                  person={p}
                  isAdmin={isAdmin}
                  isOwner={isOwner}
                  subdomain={subdomain}
                  onViewProfile={() => setProfileUserId(p.id)}
                  onDeactivate={() => handleDeactivate(p)}
                  onResetPassword={handleResetPassword}
                  onSaveRoles={handleSaveRoles}
                />
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <button onClick={() => setPage(current => Math.max(1, current - 1))} disabled={page === 1 || loading} className="rounded-2xl border border-[#c9a96e]/40 px-4 py-2 text-sm font-semibold text-[#800020] disabled:opacity-50">
                Previous
              </button>
              <p className="text-xs font-semibold uppercase text-[#800020]">Page {pagination.page || page}</p>
              <button onClick={() => setPage(current => current + 1)} disabled={!pagination.hasMore || loading} className="rounded-2xl bg-[#1a5c38] px-4 py-2 text-sm font-bold text-[#b5e3f4] disabled:opacity-50">
                Next
              </button>
            </div>
          </>
        )}
      </div>
      </>
      )}
    </div>
  );
}
