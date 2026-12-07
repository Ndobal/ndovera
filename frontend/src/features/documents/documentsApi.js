// Official documents, verifiable online (backend: schoolDocuments.ts, /api/documents/*).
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

export const listDocuments = q => request(`/api/documents${q ? `?q=${encodeURIComponent(q)}` : ''}`);
export const getDocument = documentId => request(`/api/documents/${id(documentId)}`);
export const findPeople = (q, type) => request(`/api/documents/people?q=${encodeURIComponent(q)}&type=${type === 'staff' ? 'staff' : 'student'}`);
export const issueDocument = body => request('/api/documents', { method: 'POST', body });
export const revokeDocument = (documentId, reason) => request(`/api/documents/${id(documentId)}/revoke`, { method: 'POST', body: { reason } });
export const reissueDocument = (documentId, body) => request(`/api/documents/${id(documentId)}/reissue`, { method: 'POST', body });

/** The public check link for a code someone typed (case and dashes forgiven by the server). */
export const verifyLink = code => `https://ndovera.com/api/public/verify/${encodeURIComponent(String(code || '').trim())}`;
