// The school library: books, loans, returns and the report (backend: schoolLibrary.ts).
import { getApiUrl } from '../../config/apiBase';
import { getStoredAuth } from '../auth/services/authApi';

/** Roles that run the library desk (the same list the server checks). */
export const LIBRARY_MANAGERS = ['librarian', 'owner', 'hos', 'admin', 'ict'];

async function req(path, { method = 'GET', body } = {}) {
  const token = getStoredAuth()?.token;
  const res = await fetch(getApiUrl(path), {
    method,
    credentials: 'include',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw Object.assign(new Error(data.error || data.message || `Request failed (${res.status})`), { status: res.status });
  return data;
}

const query = params => new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== '' && value !== null)).toString();

export const listBooks = ({ q = '', offset = 0, archived = false } = {}) => req(`/api/school-library/books?${query({ q, offset, archived: archived ? '1' : '' })}`);
export const saveBook = book => req('/api/school-library/books', { method: 'POST', body: book });
export const archiveBook = (id, archived = true) => req(`/api/school-library/books/${encodeURIComponent(id)}/archive`, { method: 'POST', body: { archived } });
export const findBorrowers = q => req(`/api/school-library/borrowers?${query({ q })}`);
export const lendBook = ({ bookId, borrowerId, days, dueOn }) => req('/api/school-library/loans', { method: 'POST', body: { bookId, borrowerId, days, dueOn } });
export const returnLoan = (id, { condition = 'good', charge = '', note = '' } = {}) => req(`/api/school-library/loans/${encodeURIComponent(id)}/return`, { method: 'POST', body: { condition, charge, note } });
export const markChargePaid = (id, paid = true) => req(`/api/school-library/loans/${encodeURIComponent(id)}/charge-paid`, { method: 'POST', body: { paid } });
export const listLoans = (status = 'out') => req(`/api/school-library/loans?${query({ status })}`);
export const libraryReport = () => req('/api/school-library/report');
export const myLoans = () => req('/api/school-library/mine');
