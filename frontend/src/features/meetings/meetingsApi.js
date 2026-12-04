// Parent–teacher meetings (backend: meetings.ts, /api/meetings/*).
import { getApiUrl } from '../../config/apiBase';
import { buildSelectedRoleHeader, getStoredAuth } from '../auth/services/authApi';

async function request(path, { method = 'GET', body } = {}) {
  const token = getStoredAuth()?.token;
  const response = await fetch(getApiUrl(path), {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...buildSelectedRoleHeader() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.message || data.error || 'Request failed.');
  return data;
}

const id = value => encodeURIComponent(String(value || ''));

export const getMeetingsContext = () => request('/api/meetings/context');
export const offerTimes = body => request('/api/meetings/slots', { method: 'POST', body });
export const removeTime = slotId => request(`/api/meetings/slots/${id(slotId)}`, { method: 'DELETE' });
export const bookMeeting = body => request('/api/meetings', { method: 'POST', body });
export const respondToMeeting = (meetingId, body) => request(`/api/meetings/${id(meetingId)}/respond`, { method: 'POST', body });
export const recordMeeting = (meetingId, body) => request(`/api/meetings/${id(meetingId)}/record`, { method: 'POST', body });
export const tickFollowUp = (meetingId, index, done) => request(`/api/meetings/${id(meetingId)}/follow-ups/${Number(index)}`, { method: 'POST', body: { done } });
export const getMeetingsReport = from => request(`/api/meetings/report${from ? `?from=${encodeURIComponent(from)}` : ''}`);

export const MODE_LABELS = { in_person: 'At school', phone: 'Phone call', video: 'Video call' };

/** "Wed 10 Dec, 09:30" from "2026-12-10T09:30" (the school's local time). */
export function whenLabel(startsAt) {
  const parsed = new Date(`${startsAt}:00Z`);
  if (Number.isNaN(parsed.getTime())) return String(startsAt || '');
  return `${parsed.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${String(startsAt).slice(11, 16)}`;
}

/** The school's local time now (Lagos, UTC+1), "YYYY-MM-DDTHH:MM". */
export const localNow = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 16);
