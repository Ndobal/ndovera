// Hostel and boarding (backend: hostel.ts, /api/hostel/*). Off until the school turns it on.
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

export const getHostel = () => request('/api/hostel/context');
export const findStudents = (q, staff = false) => request(`/api/hostel/students?q=${encodeURIComponent(q || '')}${staff ? '&staff=1' : ''}`);
export const saveHostel = body => request('/api/hostel/hostels', { method: 'POST', body });
export const saveRoom = body => request('/api/hostel/rooms', { method: 'POST', body });
export const allocateBed = body => request('/api/hostel/allocations', { method: 'POST', body });
export const endStay = (allocationId, body) => request(`/api/hostel/allocations/${id(allocationId)}/end`, { method: 'POST', body });
export const getRoll = (hostelId, date) => request(`/api/hostel/roll?hostelId=${id(hostelId)}${date ? `&date=${id(date)}` : ''}`);
export const takeRoll = body => request('/api/hostel/roll', { method: 'POST', body });
export const askExeat = body => request('/api/hostel/exeats', { method: 'POST', body });
export const moveExeat = (exeatId, step) => request(`/api/hostel/exeats/${id(exeatId)}/${id(step)}`, { method: 'POST', body: {} });
export const recordVisit = body => request('/api/hostel/visits', { method: 'POST', body });
export const visitLeft = visitId => request(`/api/hostel/visits/${id(visitId)}/left`, { method: 'POST', body: {} });
export const reportRepair = body => request('/api/hostel/repairs', { method: 'POST', body });
export const finishRepair = (repairId, note) => request(`/api/hostel/repairs/${id(repairId)}/done`, { method: 'POST', body: { note } });

/** Puts every current boarder on their hostel's fee item (Fees → optional items) for this term. */
export async function billBoarders() {
  const { items } = await request('/api/hostel/fee-takers');
  for (const entry of items || []) {
    await request('/api/school/finance/simple/optional-takers', { method: 'POST', body: { item: entry.item, studentIds: entry.studentIds } });
  }
  return items || [];
}

export const EXEAT_STATUS = { requested: 'Waiting for approval', approved: 'Approved', declined: 'Declined', out: 'Out of school', returned: 'Back in school', cancelled: 'Cancelled' };
export const today = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
