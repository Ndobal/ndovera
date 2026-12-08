// Complaints, requests and support tickets (backend: supportTickets.ts, /api/tickets/*).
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

export const getHelpdeskContext = () => request('/api/tickets/context');
export const listTickets = (scope, status = '') => request(`/api/tickets?scope=${encodeURIComponent(scope)}${status ? `&status=${encodeURIComponent(status)}` : ''}`);
export const getTicket = ticketId => request(`/api/tickets/${id(ticketId)}`);
export const raiseTicket = body => request('/api/tickets', { method: 'POST', body });
export const addTicketNote = (ticketId, body) => request(`/api/tickets/${id(ticketId)}/notes`, { method: 'POST', body });
export const updateTicket = (ticketId, body) => request(`/api/tickets/${id(ticketId)}/update`, { method: 'POST', body });
export const escalateTicket = (ticketId, reason) => request(`/api/tickets/${id(ticketId)}/escalate`, { method: 'POST', body: { reason } });
export const confirmTicket = (ticketId, rating, comment) => request(`/api/tickets/${id(ticketId)}/confirm`, { method: 'POST', body: { rating, comment } });
export const reopenTicket = (ticketId, reason) => request(`/api/tickets/${id(ticketId)}/reopen`, { method: 'POST', body: { reason } });
export const findStaff = q => request(`/api/tickets/staff?q=${encodeURIComponent(q)}`);
export const getTicketReport = (from, to) => request(`/api/tickets/report?from=${encodeURIComponent(from || '')}&to=${encodeURIComponent(to || '')}`);

export const STATUS_LABELS = { open: 'Open', in_progress: 'Being worked on', waiting: 'Waiting for a reply', resolved: 'Resolved', closed: 'Closed' };
export const PRIORITY_LABELS = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

/** "7 Dec, 14:05" in Lagos time. */
export function when(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
}
