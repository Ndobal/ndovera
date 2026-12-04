import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getApiUrl } from '../../../config/apiBase';
import { getStoredAuth } from '../../auth/services/authApi';

// A member of staff's signature, printed on the documents they sign (results: the class teacher
// and the head). Without `userId` it is your own; with it, the Owner, HoS or ICT set a member of
// staff's. A clear photo of the signature on white paper, cropped close, works best.

async function call(path, { method = 'GET', form } = {}) {
  const token = getStoredAuth()?.token;
  const res = await fetch(getApiUrl(path), { method, credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.error || data.message || `Request failed (${res.status})`);
  return data;
}

export default function SignatureCard({ userId = '', personName = '' }) {
  const [url, setUrl] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  const load = useCallback(() => call(`/api/staff/signature${query}`).then(data => setUrl(data.url || '')).catch(error => setMessage(error.message)), [query]);
  useEffect(() => { load(); }, [load]);

  async function upload(file) {
    if (!file) return;
    setBusy(true); setMessage('');
    try {
      const form = new FormData();
      form.append('file', file);
      if (userId) form.append('userId', userId);
      const data = await call('/api/staff/signature', { method: 'POST', form });
      setUrl(data.url);
      setMessage('Saved. Results published from now on carry this signature.');
    } catch (error) { setMessage(error.message); } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }
  async function remove() {
    setBusy(true); setMessage('');
    try { await call(`/api/staff/signature${query}`, { method: 'DELETE' }); setUrl(''); setMessage('Removed. Results already published keep the signature they were issued with.'); } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }

  return (
    <section className="rounded-2xl border border-[#c9a96e]/40 bg-white/80 p-4 text-[#191970] dark:border-white/10 dark:bg-slate-900 dark:text-slate-100" aria-label="Signature">
      <p className="text-sm font-black">{userId ? `Signature${personName ? ` of ${personName}` : ''}` : 'My signature'}</p>
      <p className="mt-1 text-xs">Printed on the documents {userId ? 'they sign' : 'you sign'}: results (the class teacher and the head). Sign on white paper, take a clear photo, and crop it close (PNG, JPG or WebP, under 300 KB).</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="flex h-16 w-48 items-center justify-center rounded-xl border border-dashed border-[#94a3b8] bg-white">
          {url ? <img src={url} alt="Signature on file" className="max-h-14 max-w-[11rem] object-contain" /> : <span className="text-xs text-[#475569]">No signature yet</span>}
        </div>
        <label className={`cursor-pointer rounded-xl bg-[#191970] px-3 py-2 text-xs font-bold text-white ${busy ? 'opacity-60' : ''}`}>
          {url ? 'Replace' : 'Upload signature'}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={event => upload(event.target.files?.[0])} />
        </label>
        {url ? <button type="button" disabled={busy} onClick={remove} className="text-xs font-bold underline">Remove</button> : null}
      </div>
      {message ? <p role="status" className="mt-2 text-xs font-semibold">{message}</p> : null}
    </section>
  );
}
