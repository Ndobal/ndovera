// Procurement and assets (backend: procurement.ts, /api/procurement/*).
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

export const getPurchasing = () => request('/api/procurement/context');
export const listRequests = status => request(`/api/procurement/requests?status=${encodeURIComponent(status || 'submitted')}`);
export const raiseRequest = body => request('/api/procurement/requests', { method: 'POST', body });
export const decideRequest = (requestId, approve, note) => request(`/api/procurement/requests/${id(requestId)}/decide`, { method: 'POST', body: { approve, note } });
export const cancelRequest = requestId => request(`/api/procurement/requests/${id(requestId)}/cancel`, { method: 'POST', body: {} });
export const saveSupplier = body => request('/api/procurement/suppliers', { method: 'POST', body });
export const listOrders = status => request(`/api/procurement/orders${status ? `?status=${encodeURIComponent(status)}` : ''}`);
export const getOrder = orderId => request(`/api/procurement/orders/${id(orderId)}`);
export const createOrder = body => request('/api/procurement/orders', { method: 'POST', body });
export const receiveGoods = (orderId, body) => request(`/api/procurement/orders/${id(orderId)}/receive`, { method: 'POST', body });
export const recordInvoice = (orderId, body) => request(`/api/procurement/orders/${id(orderId)}/invoice`, { method: 'POST', body });
export const recordPayment = (orderId, body) => request(`/api/procurement/orders/${id(orderId)}/payments`, { method: 'POST', body });
export const cancelOrder = orderId => request(`/api/procurement/orders/${id(orderId)}/cancel`, { method: 'POST', body: {} });
export const listAssets = (status, q) => request(`/api/procurement/assets?status=${encodeURIComponent(status || '')}&q=${encodeURIComponent(q || '')}`);
export const getAsset = assetId => request(`/api/procurement/assets/${id(assetId)}`);
export const saveAsset = body => request('/api/procurement/assets', { method: 'POST', body });
export const addMaintenance = (assetId, body) => request(`/api/procurement/assets/${id(assetId)}/maintenance`, { method: 'POST', body });
export const disposeAsset = (assetId, note) => request(`/api/procurement/assets/${id(assetId)}/dispose`, { method: 'POST', body: { note } });

export const naira = value => `₦${Number(value || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
export const REQUEST_STATUS = { submitted: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected', ordered: 'Ordered', cancelled: 'Withdrawn' };
export const ORDER_STATUS = { issued: 'Waiting for goods', partly_received: 'Partly received', received: 'Received', cancelled: 'Cancelled' };
export const PAYMENT_STATUS = { not_invoiced: 'No invoice yet', unpaid: 'Unpaid', part_paid: 'Part paid', paid: 'Paid' };
