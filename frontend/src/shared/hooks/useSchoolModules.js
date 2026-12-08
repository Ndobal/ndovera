// The features this school uses (backend: schoolModules.ts). Read once per session and kept in
// sessionStorage; Settings → Features announces a change so every open sidebar updates.
import { useEffect, useState } from 'react';
import { getApiUrl } from '../../config/apiBase';
import { buildSelectedRoleHeader, getStoredAuth } from '../../features/auth/services/authApi';

const KEY = 'ndovera.schoolModules';
const EVENT = 'ndovera:school-modules';
const MAX_AGE_MS = 10 * 60_000;

function cached() {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return value && Date.now() - value.at < MAX_AGE_MS ? value.data : null;
  } catch { return null; }
}

/** Remember the school's features and tell every open sidebar. */
export function announceSchoolModules(data) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data })); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: data }));
}

export async function fetchSchoolModules() {
  const token = getStoredAuth()?.token;
  if (!token) return null;
  const response = await fetch(getApiUrl('/api/school/modules'), { headers: { Authorization: `Bearer ${token}`, ...buildSelectedRoleHeader() } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || data.message || 'Could not load the school’s features.');
  return data;
}

export async function saveSchoolModules(choices) {
  const token = getStoredAuth()?.token;
  const response = await fetch(getApiUrl('/api/school/modules'), { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...buildSelectedRoleHeader() }, body: JSON.stringify({ choices }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || data.message || 'Could not save the features.');
  announceSchoolModules(data);
  return data;
}

/** Sidebar pages (the part after /roles/<role>/) the school has turned off. */
export default function useSchoolModules(enabled = true) {
  const [data, setData] = useState(() => cached());
  useEffect(() => {
    if (!enabled) return undefined;
    const onChange = event => setData(event.detail);
    window.addEventListener(EVENT, onChange);
    if (!cached()) fetchSchoolModules().then(result => { if (result) announceSchoolModules(result); }).catch(() => {});
    return () => window.removeEventListener(EVENT, onChange);
  }, [enabled]);
  return data;
}

/** Is this sidebar path one of the turned-off pages? */
export function isPathOff(path, offPaths) {
  if (!offPaths?.length) return false;
  const match = String(path || '').toLowerCase().match(/^\/roles\/[^/]+\/([^?#]+)/);
  if (!match) return false;
  const rest = match[1].replace(/\/+$/, '');
  return offPaths.some(off => rest === off || rest.startsWith(`${off}/`));
}
