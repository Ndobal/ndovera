import { getApiUrl } from '../../../config/apiBase';
import { getStoredAuth } from '../../auth/services/authApi';

function buildHeaders(includeAuth = true) {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (includeAuth) {
    const auth = getStoredAuth();
    if (auth?.token) {
      headers.Authorization = `Bearer ${auth.token}`;
    }
  }

  return headers;
}

async function requestJson(path, options = {}) {
  const response = await fetch(getApiUrl(path), {
    method: options.method || 'GET',
    credentials: 'include',
    headers: buildHeaders(options.auth !== false),
    body: typeof options.body === 'undefined' ? undefined : JSON.stringify(options.body),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || data.message || 'Request failed.');
  }

  return data;
}

export function getTenantPricing(params = {}) {
  const query = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value !== null && typeof value !== 'undefined') {
      query.set(key, String(value));
    }
  });

  const suffix = query.toString() ? `?${query.toString()}` : '';
  return requestJson(`/api/tenants/pricing${suffix}`, { auth: false });
}

export function registerSchool(payload) {
  return requestJson('/api/tenants/register', {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

export function registerSchoolAndPay(payload, byBank = false) {
  return requestJson(`/api/tenants/register-and-pay${byBank ? '?payBy=bank' : ''}`, {
    method: 'POST',
    body: payload,
    auth: false,
  });
}

export function getMyTenant() {
  return requestJson('/api/tenants/me');
}

export function initiateTenantPayment(payload = {}) {
  return requestJson('/api/tenants/payments/initiate', {
    method: 'POST',
    body: payload,
  });
}

export function verifyTenantPayment(txRef) {
  return requestJson('/api/tenants/payments/verify', {
    method: 'POST',
    body: { txRef },
  });
}

export function verifyPublicTenantPayment(txRef) {
  return requestJson('/api/tenants/payments/verify-public', {
    method: 'POST',
    body: { txRef },
    auth: false,
  });
}

/** `refresh` recounts every school's people now (otherwise counts are at most half an hour old). */
export function getAmiTenants({ refresh = false } = {}) {
  return requestJson(`/api/ami/tenants${refresh ? '?refresh=1' : ''}`);
}

export function updateTenantPricing(payload) {
  return requestJson('/api/ami/tenant-pricing', {
    method: 'POST',
    body: payload,
  });
}

export function setTenantRate(tenantId, payload) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/rate`, {
    method: 'POST',
    body: payload,
  });
}

export function rolloutTenantRate(payload) {
  return requestJson('/api/ami/tenants/rate-rollout', {
    method: 'POST',
    body: payload,
  });
}

export function generateTermBills(payload = {}) {
  return requestJson('/api/ami/tenants/term-bills/generate', { method: 'POST', body: payload });
}

export function getAmiTermBills() {
  return requestJson('/api/ami/tenants/term-bills');
}

export function markTermBillPaid(billId, payload = {}) {
  return requestJson(`/api/ami/tenants/term-bills/${encodeURIComponent(billId)}/mark-paid`, { method: 'POST', body: payload });
}

export function getMyTermBills() {
  return requestJson('/api/tenants/term-bills');
}

export function upsertDiscountCode(payload) {
  return requestJson('/api/ami/discount-codes', {
    method: 'POST',
    body: payload,
  });
}

export function endDiscountCode(code) {
  return requestJson(`/api/ami/discount-codes/${encodeURIComponent(code)}/end`, {
    method: 'POST',
    body: {},
  });
}

export function approveTenant(tenantId, approvalNote = '') {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/approve`, {
    method: 'POST',
    body: { approvalNote },
  });
}

export function suspendTenant(tenantId) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/suspend`, {
    method: 'POST',
    body: {},
  });
}

/** Ami records that a school paid this term's fee (bank transfer, cash…), with or without a bill raised. */
export function markCurrentTermPaid(tenantId, payload = {}) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/current-term/mark-paid`, { method: 'POST', body: payload });
}

export function markTenantAsPaid(tenantId) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/mark-paid`, {
    method: 'POST',
    body: {},
  });
}

export function resetTenantOwnerPassword({ tenantId, email } = {}) {
  return requestJson('/api/ami/reset-owner-password', {
    method: 'POST',
    body: { tenantId, email },
  });
}

export function getTenantAwardCandidates(tenantId) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/award-candidates`);
}

export function getPlatformAnalytics() {
  return requestJson('/api/ami/platform-analytics');
}

export function getSchoolAccessGrants() {
  return requestJson('/api/ami/school-access');
}
export function requestSchoolAccess(tenantId, reason, hours) {
  return requestJson('/api/ami/school-access/request', { method: 'POST', body: { tenantId, reason, hours } });
}
/** The task is done: access to the school ends now. */
export function completeSchoolAccess(id) {
  return requestJson(`/api/ami/school-access/${encodeURIComponent(id)}/complete`, { method: 'POST' });
}
export function openSchoolAccess(id) {
  return requestJson(`/api/ami/school-access/${encodeURIComponent(id)}/open`, { method: 'POST' });
}
export function revokeSchoolAccessGrant(id) {
  return requestJson(`/api/ami/school-access/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
}

export function updateTenantDomain(tenantId, payload) {
	return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/domain`, {
		method: 'POST',
		body: payload,
	});
}

export function restoreTenant(tenantId) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/restore`, {
    method: 'POST',
    body: {},
  });
}

export function upsertTenantAward(tenantId, payload) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/awards`, {
    method: 'POST',
    body: payload,
  });
}

// Ndovera's invoices to schools. Ami prepares a draft, previews and sends it.
export function prepareSchoolInvoice(tenantId, payload) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/invoices`, { method: 'POST', body: payload });
}

export function previewSchoolInvoice(billId) {
  return requestJson(`/api/ami/tenants/term-bills/${encodeURIComponent(billId)}/invoice`);
}

export function sendSchoolInvoice(billId) {
  return requestJson(`/api/ami/tenants/term-bills/${encodeURIComponent(billId)}/send`, { method: 'POST', body: {} });
}

// Payments against an invoice (all or part). Ami records them; schools report transfers for Ami to confirm.
export function getInvoicePayments(billId) {
  return requestJson(`/api/ami/tenants/term-bills/${encodeURIComponent(billId)}/payments`);
}
export function recordInvoicePayment(billId, payload) {
  return requestJson(`/api/ami/tenants/term-bills/${encodeURIComponent(billId)}/payments`, { method: 'POST', body: payload });
}
/** Ami sets the date an unpaid invoice locks the school (any day after today). */
export function setInvoiceLockDate(billId, until) {
  return requestJson(`/api/ami/tenants/term-bills/${encodeURIComponent(billId)}/lock-date`, { method: 'POST', body: { until } });
}
export function getInvoicePaymentClaims() {
  return requestJson('/api/ami/invoice-payments/claims');
}
/** decision: 'confirm' ({ amount? }), 'reject' ({ reason }) or 'withdraw' ({ reason }). */
export function decideInvoicePayment(paymentId, decision, payload = {}) {
  return requestJson(`/api/ami/invoice-payments/${encodeURIComponent(paymentId)}/${decision}`, { method: 'POST', body: payload });
}
/** Invoices that prepare, send and update themselves: settings and each school's last check. */
export function getAutoInvoices() {
  return requestJson('/api/ami/auto-invoices');
}
export function saveAutoInvoices(payload) {
  return requestJson('/api/ami/auto-invoices', { method: 'PUT', body: payload });
}
export function runAutoInvoiceFor(tenantId) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/auto-invoice`, { method: 'POST', body: {} });
}
export function getPlatformBankAccount() {
  return requestJson('/api/ami/platform-bank-account');
}
export function savePlatformBankAccount(payload) {
  return requestJson('/api/ami/platform-bank-account', { method: 'PUT', body: payload });
}
/** The school reports a payment it made (it counts once Ami confirms it). */
export function reportInvoicePayment(token, payload) {
  return requestJson(`/api/public/invoices/${encodeURIComponent(token)}/payments`, { method: 'POST', body: payload, auth: false });
}

// Paying an invoice from its link (no sign-in: the link is the secret).
export function getPublicInvoice(token) {
  return requestJson(`/api/public/invoices/${encodeURIComponent(token)}`, { auth: false });
}

export function startInvoiceCheckout(token, byBank = false) {
  return requestJson(`/api/public/invoices/${encodeURIComponent(token)}/checkout${byBank ? '?payBy=bank' : ''}`, { method: 'POST', body: {}, auth: false });
}

export function confirmInvoicePayment(token, txRef) {
  return requestJson(`/api/public/invoices/${encodeURIComponent(token)}/confirm`, { method: 'POST', body: { txRef }, auth: false });
}

// Where Ndovera writes to a school (its sign-up email stays the owner's login).
export function setSchoolContactEmailAsAmi(tenantId, contactEmail) {
  return requestJson(`/api/ami/tenants/${encodeURIComponent(tenantId)}/contact-email`, { method: 'PUT', body: { contactEmail } });
}

export function getMySchoolContactEmail() {
  return requestJson('/api/tenants/contact-email');
}

export function setMySchoolContactEmail(contactEmail) {
  return requestJson('/api/tenants/contact-email', { method: 'PUT', body: { contactEmail } });
}

// ─── Ndovera finance (Ami runs it; shareholders read it) ─────────────────────
export function getPlatformFinance() {
  return requestJson('/api/platform/finance');
}

export function recordPlatformLedger(payload) {
  return requestJson('/api/ami/finance/ledger', { method: 'POST', body: payload });
}

export function voidPlatformLedger(id) {
  return requestJson(`/api/ami/finance/ledger/${encodeURIComponent(id)}/void`, { method: 'POST', body: {} });
}

/** Remind school owners: { tenantIds, channel: 'email' | 'whatsapp' }. WhatsApp returns links to open. */
export function sendPlatformReminders(payload) {
  return requestJson('/api/ami/finance/reminders', { method: 'POST', body: payload });
}

export function listShareholders() {
  return requestJson('/api/ami/shareholders');
}

export function addShareholder(payload) {
  return requestJson('/api/ami/shareholders', { method: 'POST', body: payload });
}

export function setShareholderActive(email, active) {
  return requestJson(`/api/ami/shareholders/${encodeURIComponent(email)}/status`, { method: 'POST', body: { active } });
}

/** A new temporary password for a shareholder (shown once); they change it on first sign-in. */
export function resetShareholderPassword(email) {
  return requestJson(`/api/ami/shareholders/${encodeURIComponent(email)}/reset-password`, { method: 'POST', body: {} });
}

// Profit and loss, and the monthly running costs it counts.
export function getProfitAndLoss(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
  return requestJson(`/api/platform/pnl${query.toString() ? `?${query}` : ''}`);
}

export function addRunningCost(payload) {
  return requestJson('/api/ami/finance/recurring', { method: 'POST', body: payload });
}

export function stopRunningCost(id, endMonth) {
  return requestJson(`/api/ami/finance/recurring/${encodeURIComponent(id)}/stop`, { method: 'POST', body: { endMonth } });
}

// Share register, profit sharing and shareholder payouts.
export function getPlatformShares() {
  return requestJson('/api/platform/shares');
}

/** { kind: 'issue' | 'transfer' | 'redeem', email, name, toEmail, toName, shares, capital, occurredOn, note } */
export function recordShareEvent(payload) {
  return requestJson('/api/ami/shares/events', { method: 'POST', body: payload });
}

export function voidShareEvent(id) {
  return requestJson(`/api/ami/shares/events/${encodeURIComponent(id)}/void`, { method: 'POST', body: {} });
}

export function saveSharePolicy(payload) {
  return requestJson('/api/ami/shares/policy', { method: 'POST', body: payload });
}

export function declareProfitShare(payload) {
  return requestJson('/api/ami/shares/dividends', { method: 'POST', body: payload });
}

export function voidProfitShare(id) {
  return requestJson(`/api/ami/shares/dividends/${encodeURIComponent(id)}/void`, { method: 'POST', body: {} });
}

export function payShareholderLine(id, payload) {
  return requestJson(`/api/ami/shares/dividend-lines/${encodeURIComponent(id)}/pay`, { method: 'POST', body: payload });
}

// Audit trail and executive report.
export function getAmiAuditLogs(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
  return requestJson(`/api/ami/audit-logs${query.toString() ? `?${query}` : ''}`);
}

export function getAmiReportSummary() {
  return requestJson('/api/ami/reports/summary');
}

// School outreach (Ami): weekly gathering of school emails, sending switch, sources, prospects.
export function getOutreach(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  return requestJson(`/api/ami/outreach${query ? `?${query}` : ''}`);
}
export const saveOutreachSettings = settings => requestJson('/api/ami/outreach/settings', { method: 'PUT', body: settings });
export const addOutreachSources = body => requestJson('/api/ami/outreach/sources', { method: 'POST', body });
export const removeOutreachSource = id => requestJson(`/api/ami/outreach/sources/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const addOutreachProspects = body => requestJson('/api/ami/outreach/prospects', { method: 'POST', body });
export const removeOutreachProspect = id => requestJson(`/api/ami/outreach/prospects/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const getOutreachVault = () => requestJson('/api/ami/outreach/vault');
/**
 * Send now, round by round: each request sends a few emails (the server's per-request limits),
 * and this keeps calling while some are left, reporting running totals. Stops on a mailbox
 * failure, on the daily cap, or when a round makes no progress.
 */
export async function sendOutreachNow(body, onProgress = () => {}) {
  const totals = { sent: 0, failed: 0, skipped: 0, errors: [], total: null, processed: 0 };
  for (let round = 0; round < 60; round += 1) {
    // eslint-disable-next-line no-await-in-loop
    const result = await requestJson('/api/ami/outreach/send-now', { method: 'POST', body });
    totals.sent += result.sent || 0;
    totals.failed += result.failed || 0;
    totals.skipped += result.skipped || 0;
    totals.errors = [...totals.errors, ...(result.errors || [])].slice(-50);
    totals.processed = totals.sent + totals.failed + totals.skipped;
    if (totals.total === null) totals.total = totals.processed + (result.remaining || 0);
    const finished = !result.remaining || result.stopped || !(result.sent || result.failed || result.skipped);
    onProgress({ type: finished ? 'complete' : 'progress', ...totals, total: Math.max(totals.total, totals.processed) });
    if (finished) return { ...totals, reason: result.reason || '', stopped: Boolean(result.stopped), remaining: result.remaining || 0 };
  }
  return { ...totals, reason: 'stopped after 60 rounds; press Send now again for the rest', remaining: 1 };
}
export const testOutreachEmail = body => requestJson('/api/ami/outreach/test', { method: 'POST', body });
export const retryFailedOutreach = () => requestJson('/api/ami/outreach/retry-failed', { method: 'POST', body: {} });
export const setProspectStatus = (id, status) => requestJson(`/api/ami/outreach/prospects/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status } });
export const gatherOutreachNow = () => requestJson('/api/ami/outreach/gather-now', { method: 'POST', body: {} });

// Backups to Ami's Google Drive (backend driveBackup.ts).
export const getBackups = () => requestJson('/api/ami/backups');
export const connectBackupDrive = () => requestJson('/api/ami/backups/connect', { method: 'POST', body: {} });
export const runBackupNow = (what = 'all') => requestJson('/api/ami/backups/run', { method: 'POST', body: { what } });
export const disconnectBackupDrive = () => requestJson('/api/ami/backups/disconnect', { method: 'POST', body: {} });
