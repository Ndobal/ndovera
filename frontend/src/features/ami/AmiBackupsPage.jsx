import React, { useCallback, useEffect, useState } from 'react';
import { ArrowPathIcon, CircleStackIcon, CloudArrowUpIcon, FolderIcon } from '@heroicons/react/24/outline';
import { connectBackupDrive, disconnectBackupDrive, getBackups, runBackupNow } from '../tenants/services/tenantApi';
import { askConfirm } from '../../shared/components/AppDialog';
import { AmiPage, Panel, Pill, PRIMARY, SECONDARY, StatCard, TD, TH } from './AmiUi';

// Ami → Backups: Ndovera copies itself into Ami's Google Drive every night (the whole database,
// and every uploaded file once), and on "Back up now". The work runs on the server's own
// schedule (driveBackup.ts); this page connects Drive, starts a backup and shows how it went.

export const bytes = value => {
  const size = Number(value || 0);
  if (size >= 1024 ** 3) return `${(size / 1024 ** 3).toFixed(1)} GB`;
  if (size >= 1024 ** 2) return `${(size / 1024 ** 2).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.round(size / 1024)} KB`;
  return `${size} B`;
};
const when = value => (value ? new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export default function AmiBackupsPage() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await getBackups());
      setError('');
    } catch (loadError) {
      setError(loadError?.message || 'Could not load the backups.');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // While a backup is under way, look again every 30 seconds (only on this page).
  const working = data && (data.database?.status === 'exporting' || data.files?.status === 'running' || data.requested?.database || data.requested?.files);
  useEffect(() => {
    if (!working) return undefined;
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [working, load]);

  async function connect() {
    setBusy('connect'); setError(''); setMessage('');
    try {
      const result = await connectBackupDrive();
      // Google's consent screen needs the whole window.
      window.location.href = result.authUrl;
    } catch (connectError) {
      setError(connectError?.message || 'Could not start the Google sign-in.');
      setBusy('');
    }
  }

  async function run(what) {
    if (what !== 'files' && !await askConfirm('Back up the database now? Ndovera pauses for the few seconds Cloudflare takes to copy the database, so pick a quiet moment.')) return;
    setBusy(what); setError(''); setMessage('');
    try {
      setData(current => ({ ...current, ...{ requested: { database: what !== 'files', files: what !== 'database' } } }));
      await runBackupNow(what);
      setMessage('Backup started: it begins within two minutes. This page updates by itself.');
      await load();
    } catch (runError) {
      setError(runError?.message || 'Could not start the backup.');
    } finally {
      setBusy('');
    }
  }

  async function disconnect() {
    if (!await askConfirm('Disconnect Google Drive? Backups stop. The copies already in your Drive stay there.')) return;
    setBusy('disconnect'); setError(''); setMessage('');
    try {
      await disconnectBackupDrive();
      setMessage('Google Drive disconnected. Backups have stopped.');
      await load();
    } catch (disconnectError) {
      setError(disconnectError?.message || 'Could not disconnect.');
    } finally {
      setBusy('');
    }
  }

  const db = data?.database || {};
  const files = data?.files || {};
  const storage = data?.storage;
  const nearlyFull = storage?.limit && Number(storage.usage) / Number(storage.limit) > 0.85;

  return (
    <AmiPage
      crumbs={['Backups']}
      title="Backups"
      subtitle="Ndovera copies itself into your Google Drive every night: the whole database (the newest 8 copies are kept) and every uploaded file."
      actions={data?.connected ? (
        <>
          <button type="button" className={PRIMARY} disabled={Boolean(busy) || Boolean(working)} onClick={() => run('all')}>
            <CloudArrowUpIcon className="h-4 w-4" aria-hidden="true" />{working ? 'Backing up…' : 'Back up now'}
          </button>
          <button type="button" className={SECONDARY} disabled={Boolean(busy)} onClick={load}>
            <ArrowPathIcon className="h-4 w-4" aria-hidden="true" />Refresh
          </button>
        </>
      ) : null}
    >
      {error ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800 dark:border-rose-400/30 dark:bg-rose-950 dark:text-rose-100">{error}</p> : null}
      {message ? <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-950 dark:text-emerald-100">{message}</p> : null}

      {!data ? <Panel><p className="text-sm text-slate-700 dark:text-slate-300">Loading backups…</p></Panel> : null}

      {data && !data.connected ? (
        <Panel title="Connect Google Drive">
          <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
            <p>Sign in with the Google account whose Drive should hold the backups. Ndovera makes a <strong>Ndovera Backups</strong> folder there and can see only what it puts in it, nothing else in your Drive.</p>
            <p>The backups hold every school's records (students, parents' phone numbers, results, fees). Use a Google account with 2-step verification turned on.</p>
            {!data.googleReady ? <p className="font-semibold text-rose-800 dark:text-rose-200">Google sign-in is not set up yet: add the Google OAuth client (DRIVE_CLIENT_ID and DRIVE_CLIENT_SECRET) as Worker secrets, with this redirect address: <code className="break-all">{data.redirectUri}</code></p> : null}
            {!data.exportReady ? <p className="font-semibold text-amber-900 dark:text-amber-200">The database copy also needs the D1_BACKUP_API_TOKEN secret (a Cloudflare API token with D1 Edit). Files can be copied without it.</p> : null}
            <button type="button" className={PRIMARY} disabled={Boolean(busy) || !data.googleReady} onClick={connect}>
              <FolderIcon className="h-4 w-4" aria-hidden="true" />{busy === 'connect' ? 'Opening Google…' : 'Connect Google Drive'}
            </button>
          </div>
        </Panel>
      ) : null}

      {data?.connected ? (
        <>
          {data.driveError ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800 dark:border-rose-400/30 dark:bg-rose-950 dark:text-rose-100">{data.driveError}</p> : null}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <StatCard icon={CircleStackIcon} label="Last database copy" value={db.last ? when(db.last.at) : 'None yet'} hint={db.last ? bytes(db.last.size) : 'Every night from 04:30 Lagos'} />
            <StatCard icon={FolderIcon} label="Files copied" value={Number(files.totalCopied || 0).toLocaleString()} hint={files.lastPassAt ? `Last pass ${when(files.lastPassAt)}` : 'New files every night'} tone="green" />
            <StatCard icon={CloudArrowUpIcon} label="Drive space used" value={storage ? bytes(storage.usage) : '—'} hint={storage?.limit ? `of ${bytes(storage.limit)}` : (storage ? 'No limit' : '')} tone={nearlyFull ? 'maroon' : 'navy'} />
          </div>
          {nearlyFull ? <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 dark:border-amber-400/30 dark:bg-amber-950 dark:text-amber-100">Your Google Drive is nearly full. When it is full, backups stop: free some space or buy more storage.</p> : null}

          <Panel title="Now">
            <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
              <li className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-[#0b1f3a] dark:text-white">Database:</span>
                {db.status === 'exporting' ? <Pill tone="warn">Being copied (started {when(db.startedAt)})</Pill>
                  : data.requested?.database ? <Pill tone="warn">Starts within two minutes</Pill>
                    : db.lastError ? <Pill tone="bad">Last try failed</Pill> : <Pill tone="good">Up to date</Pill>}
                {db.lastError ? <span className="text-rose-800 dark:text-rose-200">{db.lastError} ({when(db.lastErrorAt)})</span> : null}
              </li>
              <li className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-[#0b1f3a] dark:text-white">Files:</span>
                {files.status === 'running' ? <Pill tone="warn">Copying: {files.copiedThisPass} so far ({bytes(files.bytesThisPass)})</Pill>
                  : data.requested?.files ? <Pill tone="warn">Starts within two minutes</Pill> : <Pill tone="good">Up to date</Pill>}
                {files.failedThisPass ? <span className="text-rose-800 dark:text-rose-200">{files.failedThisPass} not copied. Last: {files.lastError}</span> : null}
                {!files.failedThisPass && files.lastError ? <span className="text-rose-800 dark:text-rose-200">{files.lastError} ({when(files.lastErrorAt)})</span> : null}
              </li>
              <li className="text-xs text-slate-600 dark:text-slate-400">Connected to {data.email || 'Google Drive'} since {when(data.connectedAt)}. The first files pass copies everything and can take a few nights; after that only new files are copied.</li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={SECONDARY} disabled={Boolean(busy) || Boolean(working)} onClick={() => run('database')}>Back up database only</button>
              <button type="button" className={SECONDARY} disabled={Boolean(busy) || Boolean(working)} onClick={() => run('files')}>Copy new files only</button>
              <button type="button" className={SECONDARY} disabled={Boolean(busy)} onClick={disconnect}>Disconnect Google Drive</button>
            </div>
          </Panel>

          <Panel title={`Database copies in Drive (newest ${data.keep} kept)`} bodyClassName="overflow-x-auto">
            {data.copies?.length ? (
              <table className="min-w-full text-sm text-slate-800 dark:text-slate-200">
                <thead className="bg-slate-50 dark:bg-white/5"><tr><th className={TH}>Copy</th><th className={TH}>Made</th><th className={TH}>Size</th><th className={TH}><span className="sr-only">Open</span></th></tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                  {data.copies.map(copy => (
                    <tr key={copy.id}>
                      <td className={`${TD} font-semibold`}>{copy.name}</td>
                      <td className={TD}>{when(copy.createdAt)}</td>
                      <td className={TD}>{bytes(copy.size)}</td>
                      <td className={TD}>{copy.link ? <a href={copy.link} target="_blank" rel="noreferrer" className="font-bold text-[#191970] underline dark:text-sky-300">Open in Drive</a> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="p-4 text-sm text-slate-700 dark:text-slate-300">No database copies yet. The first is made tonight from 04:30 Lagos, or press Back up now.</p>}
          </Panel>

          <Panel title="Restoring">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">
              <li>For a mistake in the last 7 days, Cloudflare's Time Travel can put the database back to any minute: <code>wrangler d1 time-travel restore ndovera-db --timestamp=…</code></li>
              <li>Otherwise download a copy from Drive (Ndovera Backups → Database) and load it into a new database: <code>wrangler d1 create ndovera-restore</code>, then <code>wrangler d1 execute ndovera-restore --remote --file=the-copy.sql</code>. Point the Worker at it once it is checked.</li>
              <li>Files are in Ndovera Backups → Files under their original names; upload any that are missing back to R2 with <code>wrangler r2 object put dovera-files/&lt;name&gt; --file=…</code>.</li>
            </ol>
          </Panel>
        </>
      ) : null}
    </AmiPage>
  );
}
