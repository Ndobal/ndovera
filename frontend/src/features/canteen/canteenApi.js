// The canteen and school store (backend: canteen.ts, /api/canteen/*).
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
const query = params => new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();

export const getCanteen = () => request('/api/canteen');
export const saveProduct = body => request('/api/canteen/products', { method: 'POST', body });
export const receiveStock = body => request('/api/canteen/stock', { method: 'POST', body });
export const listBatches = () => request('/api/canteen/batches');
export const writeOff = body => request('/api/canteen/write-off', { method: 'POST', body });
export const findBuyers = q => request(`/api/canteen/buyers?${query({ q })}`);
export const recordSale = body => request('/api/canteen/sales', { method: 'POST', body });
export const voidSale = (saleId, reason) => request(`/api/canteen/sales/${id(saleId)}/void`, { method: 'POST', body: { reason } });
export const getReport = (from, to) => request(`/api/canteen/report?${query({ from, to })}`);
export const getAccounts = () => request('/api/canteen/accounts');
export const recordPayment = (studentId, body) => request(`/api/canteen/accounts/${id(studentId)}/payments`, { method: 'POST', body });
export const setAllowance = (studentId, weeklyLimit) => request(`/api/canteen/allowance/${id(studentId)}`, { method: 'PUT', body: { weeklyLimit } });

export const METHOD_LABELS = { cash: 'Cash', transfer: 'Transfer', pos: 'Card (POS)', allowance: 'Allowance', wallet: 'Wallet' };
export const naira = kobo => `₦${(Number(kobo || 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
/** The school's local date (Lagos). */
export const lagosToday = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
