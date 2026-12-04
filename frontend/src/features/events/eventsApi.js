// School events, planning to report (backend: eventPlans.ts, /api/events/*). An event is a
// school calendar entry; creating one uses the calendar's own endpoint.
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

export const listEvents = () => request('/api/events');
export const getEvent = eventId => request(`/api/events/${id(eventId)}`);
export const createEvent = body => request('/api/school/calendar', { method: 'POST', body: { ...body, type: 'event' } });
export const savePlan = (eventId, body) => request(`/api/events/${id(eventId)}/plan`, { method: 'PUT', body });
export const register = (eventId, studentId) => request(`/api/events/${id(eventId)}/register`, { method: 'POST', body: studentId ? { studentId } : {} });
export const withdraw = (eventId, body = {}) => request(`/api/events/${id(eventId)}/withdraw`, { method: 'POST', body });
export const findPeople = q => request(`/api/events-people?q=${encodeURIComponent(q)}`);
export const addPeople = (eventId, body) => request(`/api/events/${id(eventId)}/people`, { method: 'POST', body });
export const markAttendance = (eventId, entries) => request(`/api/events/${id(eventId)}/attendance`, { method: 'POST', body: { entries } });
export const addCost = (eventId, body) => request(`/api/events/${id(eventId)}/costs`, { method: 'POST', body });
export const removeCost = (eventId, costId) => request(`/api/events/${id(eventId)}/costs/${id(costId)}`, { method: 'DELETE' });
export const getEventsReport = () => request('/api/events-report');

export const CATEGORY_LABELS = {
  academic: 'Academic', sports: 'Sports', cultural: 'Cultural', graduation: 'Graduation', excursion: 'Excursion', open_day: 'Open day',
  competition: 'Competition', meeting: 'Meeting', religious: 'Religious', other: 'Other',
};
export const naira = kobo => `₦${(Number(kobo || 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
export function dayLabel(date) {
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? String(date || '') : parsed.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
