// Gentle prompts for families: a parent's real email, a child's date of birth. Never blocking.
import { getApiUrl } from '../../config/apiBase';
import { buildSelectedRoleHeader, getStoredAuth } from '../auth/services/authApi';

async function post(path, body) {
  const token = getStoredAuth()?.token;
  const response = await fetch(getApiUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...buildSelectedRoleHeader() },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.message || data.error || 'Could not save.');
  return data;
}

export const isPlaceholderEmail = email => /@ndovera\.local$/i.test(String(email || '').trim());
export const saveMyEmail = email => post('/api/account/email', { email });
export const saveBirthday = (studentId, dateOfBirth) => post('/api/results/birthday', { studentId, dateOfBirth });

/** Keep the signed-in user's stored copy in step after they give their email. */
export function rememberMyEmail(email) {
  try {
    const user = JSON.parse(window.localStorage.getItem('authUser') || 'null');
    if (user) window.localStorage.setItem('authUser', JSON.stringify({ ...user, email }));
  } catch { /* storage unavailable */ }
}
