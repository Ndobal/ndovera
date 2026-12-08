// Paying the school online (backend: schoolPay.ts, /api/school-pay/*), student wallets
// (wallet.ts, /api/wallet/*) and the admission office (admissionsDesk.ts, /api/admissions-crm/*
// and the public /api/public/admission*).
import { getApiUrl } from '../../config/apiBase';
import { buildSelectedRoleHeader, getStoredAuth } from '../auth/services/authApi';

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const token = auth ? getStoredAuth()?.token : '';
  const response = await fetch(getApiUrl(path), {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(auth ? buildSelectedRoleHeader() : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    const error = new Error(data.message || data.error || 'Request failed.');
    error.status = response.status;
    throw error;
  }
  return data;
}
const id = value => encodeURIComponent(String(value || ''));
const post = (path, body = {}) => request(path, { method: 'POST', body });

/** ₦ from kobo. */
export const naira = kobo => `₦${(Number(kobo || 0) / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

/** Naira as typed → kobo (null when not a sensible amount). */
export function koboOf(value) {
  const number = Number(String(value ?? '').replace(/[₦,\s]/g, ''));
  if (String(value ?? '').trim() === '' || !Number.isFinite(number) || number <= 0) return null;
  return Math.round(number * 100);
}

/** What the payer pays so the school receives the amount in full: Ndovera's 0.5% and Flutterwave's charge on top (same sum as the server's). */
export function parentCharge(amountKobo, fee = {}) {
  const percent = Number(fee.percent ?? 1.505);
  const rate = Number.isFinite(percent) && percent >= 0 && percent < 20 ? percent / 100 : 0.01505;
  const capKobo = Math.round(Number(fee.capNaira ?? 2150) * 100);
  const own = Number(fee.ndoveraPercent ?? 0.5);
  const platformKobo = Math.ceil(amountKobo * (Number.isFinite(own) && own >= 0 && own < 10 ? own : 0.5) / 100);
  const base = amountKobo + platformKobo;
  let gross = Math.ceil(base / (1 - rate));
  if (gross - base > capKobo) gross = base + capKobo;
  gross = Math.ceil(gross / 100) * 100;
  return { amountKobo, platformKobo, flutterwaveKobo: gross - base, chargeKobo: gross - amountKobo, grossKobo: gross };
}

// Parents and students.
export const getPayOptions = () => request('/api/school-pay/options');
export const startCheckout = body => post('/api/school-pay/checkout', body);
export const confirmPayment = txRef => post('/api/school-pay/confirm', { txRef });

// The school.
export const getPayAdmin = (light = false) => request(`/api/school-pay/admin${light ? '?light=1' : ''}`);
export const getBanks = () => request('/api/school-pay/banks');
export const getPublicBanks = () => request('/api/public/school-pay/banks', { auth: false });
export const resolveAccount = body => post('/api/school-pay/resolve', body);
export const savePayAccount = body => post('/api/school-pay/account', body);
export const savePayItem = body => post('/api/school-pay/items', body);
export const retryPayment = paymentId => post(`/api/school-pay/payments/${id(paymentId)}/retry`);

// Ami.
export const getAmiSchoolPay = () => request('/api/ami/school-pay');
export const pasteSubaccount = (tenantId, body) => request(`/api/ami/school-pay/${id(tenantId)}`, { method: 'PUT', body });

// Wallets.
export const getMyWallets = () => request('/api/wallet/mine');
export const claimWalletTopUp = (studentId, body) => post(`/api/wallet/${id(studentId)}/claim`, body);
export const setWalletControls = (studentId, body) => post(`/api/wallet/${id(studentId)}/controls`, body);
export const getSchoolWallets = () => request('/api/wallet/school');
export const findWalletStudents = q => request(`/api/wallet/students?q=${encodeURIComponent(q || '')}`);
export const getStudentWallet = studentId => request(`/api/wallet/student/${id(studentId)}`);
export const topUpWallet = (studentId, body) => post(`/api/wallet/${id(studentId)}/topup`, body);
export const chargeWallet = (studentId, body) => post(`/api/wallet/${id(studentId)}/charge`, body);
export const decideWalletClaim = (claimId, confirm, note) => post(`/api/wallet/claims/${id(claimId)}`, { confirm, note });
export const refundWalletEntry = (entryId, reason) => post(`/api/wallet/entries/${id(entryId)}/refund`, { reason });

// The admission office.
export const getAdmissionDesk = (status = '') => request(`/api/admissions-crm/context${status ? `?status=${id(status)}` : ''}`);
export const saveAdmissionSettings = body => request('/api/admissions-crm/settings', { method: 'PUT', body });
export const newAdmissionLink = () => post('/api/admissions-crm/settings/new-link');
export const setApplicationStatus = (appId, status, note) => post(`/api/admissions-crm/applications/${id(appId)}/status`, { status, note });
export const decideApplicationPayment = (appId, confirm, note) => post(`/api/admissions-crm/applications/${id(appId)}/payment`, { confirm, note });
export const enrolApplication = (appId, body) => post(`/api/admissions-crm/applications/${id(appId)}/enrol`, body);
export const getOfferQuote = classId => request(`/api/admissions-crm/offer-quote?classId=${id(classId)}`);
export const makeOffer = (appId, body) => post(`/api/admissions-crm/applications/${id(appId)}/offer`, body);
export const decideAcceptance = (appId, confirm, note) => post(`/api/admissions-crm/applications/${id(appId)}/acceptance`, { confirm, note });
export const recordAcceptanceOnFees = appId => post(`/api/admissions-crm/applications/${id(appId)}/record-fees`);
export const setExamScore = (appId, body) => post(`/api/admissions-crm/applications/${id(appId)}/exam-score`, body);
/** A document the parent sent, opened in a new tab (fetched with the sign-in, as it is private). */
export async function openApplicationDocument(appId, docId) {
  const win = window.open('', '_blank');
  const token = getStoredAuth()?.token;
  const response = await fetch(getApiUrl(`/api/admissions-crm/applications/${id(appId)}/documents/${id(docId)}`), { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...buildSelectedRoleHeader() } });
  if (!response.ok) { if (win) win.close(); throw new Error('Could not open the document.'); }
  const url = URL.createObjectURL(await response.blob());
  if (win) win.location.href = url; else window.location.assign(url);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// The parent's side of admissions (no sign-in).
export const getAdmissionForm = code => request(`/api/public/admission-form/${id(code)}`, { auth: false });
export const sendAdmissionForm = (code, body) => request(`/api/public/admission-form/${id(code)}`, { method: 'POST', body, auth: false });
export const getMyApplication = token => request(`/api/public/admission/${id(token)}`, { auth: false });
export const claimAdmissionPaid = (token, body) => request(`/api/public/admission/${id(token)}/paid`, { method: 'POST', body, auth: false });
export const startAdmissionCheckout = token => request(`/api/public/admission/${id(token)}/checkout`, { method: 'POST', body: {}, auth: false });
export const confirmAdmissionPayment = (token, txRef) => request(`/api/public/admission/${id(token)}/confirm`, { method: 'POST', body: { txRef }, auth: false });
export const claimAcceptancePaid = (token, body) => request(`/api/public/admission/${id(token)}/acceptance/paid`, { method: 'POST', body, auth: false });
export const startAcceptanceCheckout = token => request(`/api/public/admission/${id(token)}/acceptance/checkout`, { method: 'POST', body: {}, auth: false });
export const acceptOffer = token => request(`/api/public/admission/${id(token)}/acceptance/accept`, { method: 'POST', body: {}, auth: false });
export const findMyApplication = (code, email) => request(`/api/public/admission-form/${id(code)}/find`, { method: 'POST', body: { email }, auth: false });
export async function uploadAdmissionDocument(token, label, file) {
  const form = new FormData();
  form.append('label', label);
  form.append('file', file);
  const response = await fetch(getApiUrl(`/api/public/admission/${id(token)}/documents`), { method: 'POST', body: form });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.message || 'Could not send the document.');
  return data;
}

// The entrance exam, written at the school with the child's code (no sign-in).
export const openEntranceExam = code => request('/api/public/entrance-exam/open', { method: 'POST', body: { code }, auth: false });
export const handInEntranceExam = (code, answers) => request('/api/public/entrance-exam/hand-in', { method: 'POST', body: { code, answers }, auth: false });

export const STATUS_LABELS = { awaiting_payment: 'Waiting for the fee', pending: 'New', reviewing: 'Reviewing', approved: 'Approved', offered: 'Offered a place', waitlisted: 'Waiting list', rejected: 'Not admitted', enrolled: 'Enrolled' };
export const PAYMENT_LABELS = { none: 'No fee', unpaid: 'Not paid', claimed: 'Says paid — check it', paid: 'Paid', rejected: 'Payment not found' };
export const EXAM_MODE_LABELS = { off: 'No entrance exam', manual: 'Written on paper — the school types the scores', online: 'Written on Ndovera at the school — marked at once' };
export const ENTRY_LABELS = { topup: 'Top-up', spend: 'Spent', refund: 'Refund', adjust: 'Adjustment' };
