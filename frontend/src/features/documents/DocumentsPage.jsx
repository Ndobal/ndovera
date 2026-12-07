import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { findPeople, getDocument, issueDocument, listDocuments, reissueDocument, revokeDocument, verifyLink } from './documentsApi';
import { askText } from '../../shared/components/AppDialog';

// Official documents, verifiable online. The Owner, Head of School and ICT issue certificates,
// transcripts and letters; each carries a code and a QR link anyone can check. Students, staff and
// parents see their own (or their children's). The server decides which view.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const FIELD = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white';
const LABEL = 'block text-xs font-bold text-slate-700 dark:text-slate-200';
const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
const SECONDARY = 'rounded-full border border-[#191970] px-4 py-2 text-sm font-bold text-[#191970] dark:border-indigo-300 dark:text-indigo-200';
const DANGER = 'rounded-full border border-rose-700 px-4 py-2 text-sm font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200';
const MUTED = 'text-sm text-slate-600 dark:text-slate-300';
const STATUS = {
  valid: ['Valid', 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100'],
  replaced: ['Replaced', 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100'],
  revoked: ['Revoked', 'bg-rose-100 text-rose-900 dark:bg-rose-900/50 dark:text-rose-100'],
};
const HOLDER_TYPES = [['student', 'Student'], ['staff', 'Member of staff'], ['applicant', 'Applicant (no account yet)']];

function StatusChip({ status }) {
  const [label, tone] = STATUS[status] || STATUS.valid;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`}>{label}</span>;
}

const escapeHtml = value => String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/** Opens the document on white paper with its QR code and code, ready to print. */
export async function printDocument(doc, schoolName) {
  const win = window.open('', '_blank');
  if (!win) return false;
  const qr = await QRCode.toDataURL(doc.link, { margin: 1, width: 160 }).catch(() => '');
  const paragraphs = String(doc.body || '').split(/\n{2,}/).map(part => `<p>${escapeHtml(part).replace(/\n/g, '<br>')}</p>`).join('');
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(doc.title)} — ${escapeHtml(doc.holderName)}</title>
<style>body{font-family:Georgia,serif;color:#111;background:#fff;max-width:720px;margin:40px auto;padding:0 24px}h1{font-size:26px;text-align:center;margin:8px 0}
.school{text-align:center;font-size:18px;font-weight:bold;letter-spacing:.04em}.meta{text-align:center;color:#333}.body{margin-top:24px;line-height:1.6}
.foot{margin-top:40px;display:flex;gap:16px;align-items:center;border-top:1px solid #999;padding-top:12px;font-size:12px;color:#222}.code{font-family:monospace;font-size:15px;font-weight:bold}</style></head>
<body><div class="school">${escapeHtml(schoolName)}</div><h1>${escapeHtml(doc.title)}</h1>
<p class="meta">${escapeHtml(doc.kindLabel)} · issued to <b>${escapeHtml(doc.holderName)}</b>${doc.holderClass ? ` (${escapeHtml(doc.holderClass)})` : ''} · ${escapeHtml(doc.issuedOn)}</p>
<div class="body">${doc.summary ? `<p><b>${escapeHtml(doc.summary)}</b></p>` : ''}${paragraphs}</div>
<div class="foot">${qr ? `<img src="${qr}" width="110" height="110" alt="QR code to check this document">` : ''}<div>Check that this document is genuine: scan the code or open<br>${escapeHtml(doc.link)}<br>Document code <span class="code">${escapeHtml(doc.code)}</span><br>Issued by ${escapeHtml(doc.issuedBy)}</div></div>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
  win.document.close();
  return true;
}

function DocumentCard({ doc, issuer, onPrint, onRevoke, onReissue }) {
  return (
    <article className={CARD} aria-label={`${doc.title} for ${doc.holderName}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-black">{doc.title}</p>
        <StatusChip status={doc.status} />
      </div>
      <p className={MUTED}>
        {doc.kindLabel} · <b className="text-slate-900 dark:text-white">{doc.holderName}</b>{doc.holderClass ? ` (${doc.holderClass})` : ''} · issued {doc.issuedOn}
      </p>
      <p className={MUTED}>Code <span className="font-mono font-bold text-slate-900 dark:text-white">{doc.code}</span>{issuer ? ` · checked ${doc.verifyCount} time${doc.verifyCount === 1 ? '' : 's'}` : ''}</p>
      {doc.summary ? <p className="mt-1 text-sm">{doc.summary}</p> : null}
      {doc.status === 'revoked' && doc.statusReason ? <p className="mt-1 text-sm"><span className="font-bold">Revoked:</span> {doc.statusReason}</p> : null}
      {doc.status === 'replaced' ? <p className="mt-1 text-sm"><span className="font-bold">Replaced by</span> <span className="font-mono">{doc.replacedByCode}</span>{doc.statusReason ? ` — ${doc.statusReason}` : ''}</p> : null}
      {doc.replacesCode ? <p className="mt-1 text-sm">Replaces <span className="font-mono">{doc.replacesCode}</span></p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {doc.status === 'valid' ? <button type="button" className={PRIMARY} onClick={() => onPrint(doc)}>Print</button> : null}
        <a className={SECONDARY} href={doc.link} target="_blank" rel="noreferrer">Check online</a>
        {issuer && doc.status === 'valid' ? <button type="button" className={SECONDARY} onClick={() => onReissue(doc)}>Correct &amp; reissue</button> : null}
        {issuer && doc.status === 'valid' ? <button type="button" className={DANGER} onClick={() => onRevoke(doc)}>Revoke</button> : null}
      </div>
    </article>
  );
}

const BLANK = { kind: 'certificate', holderType: 'student', holderId: '', holderName: '', title: '', summary: '', body: '', issuedOn: '' };

function IssueForm({ kinds, initial, reissuing, onDone, onCancel }) {
  const [form, setForm] = useState(initial || BLANK);
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));

  useEffect(() => {
    if (reissuing || form.holderType === 'applicant' || search.trim().length < 2) { setPeople([]); return undefined; }
    const timer = setTimeout(() => { findPeople(search.trim(), form.holderType).then(data => setPeople(data.people || [])).catch(() => setPeople([])); }, 300);
    return () => clearTimeout(timer);
  }, [search, form.holderType, reissuing]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      if (reissuing) {
        const reason = await askText('Why is it being corrected? (recorded on the old copy)', '');
        if (!reason) { setBusy(false); return; }
        await reissueDocument(reissuing.id, { title: form.title, summary: form.summary, body: form.body, reason });
      } else {
        await issueDocument(form);
      }
      onDone(reissuing ? 'Reissued. The old copy now shows it was replaced.' : 'Issued. Print it, or share the check link.');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form className={`${CARD} space-y-3`} onSubmit={submit} aria-label={reissuing ? 'Correct and reissue' : 'Issue a document'}>
      <p className="font-black">{reissuing ? `Correct and reissue ${reissuing.code}` : 'Issue a document'}</p>
      {!reissuing ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>Kind of document
            <select className={FIELD} value={form.kind} onChange={set('kind')}>{kinds.map(kind => <option key={kind.value} value={kind.value}>{kind.label}</option>)}</select>
          </label>
          <label className={LABEL}>For
            <select className={FIELD} value={form.holderType} onChange={event => { setForm(current => ({ ...current, holderType: event.target.value, holderId: '', holderName: '' })); setSearch(''); }}>
              {HOLDER_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {form.holderType === 'applicant' ? (
            <label className={LABEL}>Applicant&rsquo;s full name
              <input className={FIELD} value={form.holderName} onChange={set('holderName')} />
            </label>
          ) : (
            <div>
              <label className={LABEL}>Find the {form.holderType === 'staff' ? 'member of staff' : 'student'}
                <input className={FIELD} value={search} onChange={event => { setSearch(event.target.value); setForm(current => ({ ...current, holderId: '', holderName: '' })); }} placeholder="Type at least 2 letters of the name" />
              </label>
              {form.holderId ? <p className="mt-1 text-sm font-bold text-emerald-800 dark:text-emerald-200">Chosen: {form.holderName}</p> : null}
              {!form.holderId && people.length ? (
                <ul className="mt-1 max-h-48 overflow-auto rounded-xl border border-slate-200 dark:border-white/10">
                  {people.map(person => (
                    <li key={person.id}>
                      <button type="button" className="w-full px-3 py-2 text-left text-sm text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800" onClick={() => { setForm(current => ({ ...current, holderId: person.id, holderName: person.name })); setPeople([]); setSearch(person.name); }}>
                        {person.name}{person.className ? ` · ${person.className}` : ''}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
          <label className={LABEL}>Date issued
            <input type="date" className={FIELD} value={form.issuedOn} onChange={set('issuedOn')} />
          </label>
        </div>
      ) : null}
      <label className={LABEL}>Title (leave empty for the kind&rsquo;s name)
        <input className={FIELD} value={form.title} onChange={set('title')} />
      </label>
      <label className={LABEL}>Summary (shown to whoever checks the code)
        <input className={FIELD} value={form.summary} onChange={set('summary')} placeholder="e.g. Completed Junior Secondary School, 2023–2026" />
      </label>
      <label className={LABEL}>Full text (printed; not shown on the public check)
        <textarea className={FIELD} rows={6} value={form.body} onChange={set('body')} />
      </label>
      {error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={PRIMARY} disabled={busy}>{busy ? 'Saving…' : reissuing ? 'Reissue' : 'Issue'}</button>
        <button type="button" className={SECONDARY} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default function DocumentsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [checkCode, setCheckCode] = useState('');
  const [editing, setEditing] = useState(null); // 'new' or the document being reissued

  const load = useCallback(q => listDocuments(q).then(setData).catch(err => setError(err.message)), []);
  useEffect(() => { load(''); }, [load]);

  const issuer = data?.view === 'issuer';
  const schoolName = data?.schoolName || '';

  async function onPrint(doc) {
    try {
      const full = doc.body === undefined ? (await getDocument(doc.id)).document : doc;
      if (!(await printDocument(full, schoolName))) setNotice('Allow pop-ups for this site to print.');
    } catch (err) { setError(err.message); }
  }
  async function onRevoke(doc) {
    const reason = await askText(`Why is ${doc.code} no longer valid? Anyone checking it will see it was revoked.`, '');
    if (!reason) return;
    try { await revokeDocument(doc.id, reason); setNotice('Revoked.'); load(query); } catch (err) { setError(err.message); }
  }
  async function onReissue(doc) {
    try { setEditing((await getDocument(doc.id)).document); } catch (err) { setError(err.message); }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-8">
      <header className={CARD}>
        <h1 className="text-2xl font-black text-[#191970] dark:text-white">Official documents</h1>
        <p className={MUTED}>
          {issuer
            ? 'Issue certificates, transcripts and letters. Each one carries a code and a QR link anyone can use to check it is genuine. Correct a mistake by reissuing; withdraw one by revoking it.'
            : 'Documents the school has issued to you or your children. Each one can be checked online by its code.'}
        </p>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); if (checkCode.trim()) window.open(verifyLink(checkCode), '_blank', 'noopener'); }}>
          <label className={`${LABEL} min-w-[14rem] flex-1`}>Check a document&rsquo;s code
            <input className={FIELD} value={checkCode} onChange={event => setCheckCode(event.target.value)} placeholder="NDV-XXXX-XXXX-XX" />
          </label>
          <button type="submit" className={SECONDARY}>Check</button>
        </form>
      </header>

      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-bold text-rose-900 dark:bg-rose-900/50 dark:text-rose-100">{error}</p> : null}
      {notice ? <p role="status" className="rounded-2xl bg-emerald-100 px-4 py-2 text-sm font-bold text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100">{notice}</p> : null}

      {issuer && editing ? (
        <IssueForm
          kinds={data.kinds || []}
          reissuing={editing === 'new' ? null : editing}
          initial={editing === 'new' ? null : { ...BLANK, title: editing.title, summary: editing.summary, body: editing.body }}
          onCancel={() => setEditing(null)}
          onDone={message => { setEditing(null); setNotice(message); setError(''); load(query); }}
        />
      ) : null}

      {issuer && !editing ? (
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" className={PRIMARY} onClick={() => { setEditing('new'); setNotice(''); }}>Issue a document</button>
          <form className="flex flex-1 flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); load(query); }}>
            <label className={`${LABEL} min-w-[12rem] flex-1`}>Search by name, title or code
              <input className={FIELD} value={query} onChange={event => setQuery(event.target.value)} />
            </label>
            <button type="submit" className={SECONDARY}>Search</button>
          </form>
        </div>
      ) : null}

      {!data && !error ? <p className={MUTED}>Loading…</p> : null}
      {data && !data.documents?.length ? <p className={MUTED}>{issuer ? 'No documents yet.' : 'The school has not issued you any documents yet.'}</p> : null}
      <div className="grid gap-3 md:grid-cols-2">
        {(data?.documents || []).map(doc => <DocumentCard key={doc.id} doc={doc} issuer={issuer} onPrint={onPrint} onRevoke={onRevoke} onReissue={onReissue} />)}
      </div>
    </div>
  );
}
