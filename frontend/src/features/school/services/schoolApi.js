import { getApiUrl } from '../../../config/apiBase';
import { shrinkForUpload } from '../../../shared/images/shrinkImage';
import { getStoredAuth, clearStoredAuth, getSignedOutRedirectPath, rememberTenantSiteUrl, syncRefreshedToken, buildSelectedRoleHeader } from '../../auth/services/authApi';
import { storeTenantPwaInfo } from '../../../shared/hooks/useTenantPwaManifest';
import { enqueue, isRetryable, registerSender } from '../../../shared/offline/outbox';

const API_RESPONSE_CACHE_PREFIX = 'ndovera:api-cache:';
const API_RESPONSE_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function buildHeaders() {
  const auth = getStoredAuth();
  return {
    'Content-Type': 'application/json',
    ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
    ...buildSelectedRoleHeader(),
  };
}

function handleUnauthorized() {
  clearStoredAuth();
  window.location.replace(getSignedOutRedirectPath());
}

// Silently refresh the stored token if the server issued a new one (sliding expiry)
function applyRefreshedToken(res) {
  syncRefreshedToken(res);
}

function readErrorMessage(data) {
  if (!data || typeof data !== 'object') return 'Request failed.';
  if (typeof data.error === 'string' && data.error.trim()) return data.error;
  if (data.error && typeof data.error === 'object' && typeof data.error.message === 'string' && data.error.message.trim()) {
    return data.error.message;
  }
  if (typeof data.message === 'string' && data.message.trim()) return data.message;
  return 'Request failed.';
}

function buildResponseCacheKey(path, auth) {
  const userId = String(auth?.user?.id || auth?.user?.email || 'guest').trim().toLowerCase() || 'guest';
  const tenantId = String(auth?.user?.tenantId || auth?.user?.schoolId || '').trim().toLowerCase();
  const selectedRole = String(window.localStorage.getItem('selectedRole') || auth?.user?.role || '').trim().toLowerCase();
  return `${API_RESPONSE_CACHE_PREFIX}${userId}:${tenantId}:${selectedRole}:${path}`;
}

function readCachedResponse(cacheKey) {
  try {
    const raw = window.localStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedResponse(cacheKey, data) {
  try {
    window.localStorage.setItem(cacheKey, JSON.stringify({ cachedAt: Date.now(), data }));
  } catch {}
}

function withCacheMeta(payload, meta) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { data: payload, _meta: meta };
  }
  return { ...payload, _meta: meta };
}

async function req(path, opts = {}) {
  const method = String(opts.method || 'GET').toUpperCase();
  const auth = getStoredAuth();
  const cacheKey = method === 'GET' && opts.skipOfflineCache !== true ? buildResponseCacheKey(path, auth) : '';

  try {
    const res = await fetch(getApiUrl(path), {
      method,
      credentials: 'include',
      headers: buildHeaders(),
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });

    if (res.status === 401) {
      handleUnauthorized();
      return {};
    }

    applyRefreshedToken(res);
    const data = await res.json().catch(() => ({}));

    // Ami suspended this school: sign out; signing in again explains why.
    if (res.status === 403 && data?.code === 'SCHOOL_SUSPENDED') {
      handleUnauthorized();
      return {};
    }

    if (!res.ok) {
      if (cacheKey && res.status >= 500) {
        const cached = readCachedResponse(cacheKey);
        if (cached?.data) {
          return withCacheMeta(cached.data, {
            source: 'cache',
            cachedAt: cached.cachedAt || 0,
            stale: Date.now() - Number(cached.cachedAt || 0) > API_RESPONSE_CACHE_MAX_AGE_MS,
            reason: readErrorMessage(data),
          });
        }
      }

      // The body travels with the error so callers can show details (e.g. timetable clashes).
      const failure = new Error(readErrorMessage(data));
      failure.data = data;
      failure.status = res.status;
      throw failure;
    }

    if (cacheKey) {
      writeCachedResponse(cacheKey, data);
    }

    return data;
  } catch (error) {
    if (cacheKey) {
      const cached = readCachedResponse(cacheKey);
      if (cached?.data) {
        return withCacheMeta(cached.data, {
          source: 'cache',
          cachedAt: cached.cachedAt || 0,
          stale: Date.now() - Number(cached.cachedAt || 0) > API_RESPONSE_CACHE_MAX_AGE_MS,
          reason: error.message,
        });
      }
    }

    throw error;
  }
}

export const getMe = () => req('/api/users/me');
export const getMyTenant = async () => {
  const data = await req('/api/tenants/me');
  // Cache tenant branding for PWA manifest and logout redirect
  const t = data?.tenants?.[0] || data;
  if (t?.subdomain || t?.schoolName || t?.name || t?.branding?.logoUrl || t?.logoUrl) {
    const subdomain = t.subdomain || '';
    const websiteUrl = t.websiteUrl || (t.websiteDomain ? `https://${t.websiteDomain}` : (subdomain ? `https://${subdomain}.ndovera.com` : ''));
    const schoolName = t.schoolName || t.name || t.branding?.schoolName || '';
    const logoUrl = t.branding?.logoUrl || t.logoUrl || '';
    storeTenantPwaInfo({ schoolName, logoUrl, subdomain });
    window.localStorage.setItem('tenantSubdomain', subdomain);
    if (websiteUrl) {
      rememberTenantSiteUrl(websiteUrl, { persistSignedOutRedirect: false });
    }
  }
  return data;
};
export const getAuditLog = () => req('/api/audit');
export const getAttendance = () => req('/api/attendance');
export const resetPassword = (payload) => req('/api/admin/reset-password', { method: 'POST', body: payload });
export const getApprovals = () => req('/api/approvals');
export const getPeople = (params = {}) => req(`/api/people${buildQuery(params)}`);
/** Every class change for students: moved, placed, blocked, restored — who and when. */
export const getClassHistory = (params = {}) => req(`/api/school/class-history${buildQuery(params)}`);
export const runClassMonitor = () => req('/api/school/class-monitor/run', { method: 'POST' });
export const getExams = () => req('/api/exams');
export const getOwnerSchools = () => req('/api/owner/schools');
export const addPerson = (data) => req('/api/people', { method: 'POST', body: data });
export const bulkImportPeople = (rows) => req('/api/people/bulk', { method: 'POST', body: { rows } });
export const uploadBulkPeople = (rows) => req('/api/people/bulk-upload', { method: 'POST', body: { rows } });
/** Make the classes a people sheet names that the school does not have yet (20 at most a call). */
export const importPeopleClasses = (names) => req('/api/people/import-classes', { method: 'POST', body: { names } });
/** Which of these emails already have an account: { found: [{ email, here }] } (here = this school). 300 at most a call. */
/** The term a student sheet's fees go into: { term } when one is running, else { activeSession, waiting } sessions to open. */
export const getImportTerm = () => req('/api/people/import-term', { skipOfflineCache: true });
export const checkPeopleEmails = (emails) => req('/api/people/check-emails', { method: 'POST', body: { emails } });
export const getBulkPeopleJobs = () => req('/api/people/bulk-jobs');
export const retryBulkPeopleJob = (id) => req(`/api/people/bulk-jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' });
export const stepBulkPeopleJob = (id) => req(`/api/people/bulk-jobs/${encodeURIComponent(id)}/step`, { method: 'POST' });
export const bulkTagOldStudentCodes = (rows) => req('/api/students/old-codes/bulk', { method: 'POST', body: { rows } });
export const getStudentOldCodes = () => req('/api/students/old-codes', { skipOfflineCache: true });
export const addStudentOldCode = (studentId, code) => req('/api/students/old-codes', { method: 'POST', body: { studentId, code } });
export const removeStudentOldCode = (codeId) => req(`/api/students/old-codes/${encodeURIComponent(codeId)}`, { method: 'DELETE' });
export const getChildNameChange = (userId) => req(`/api/people/${encodeURIComponent(userId)}/name-change`, { skipOfflineCache: true });
export const changeChildName = (userId, name) => req(`/api/people/${encodeURIComponent(userId)}`, { method: 'PUT', body: { name } });
export const deactivatePerson = (userId) => req(`/api/people/${userId}`, { method: 'DELETE' });
export const getPastStudents = (view = '') => req(`/api/people/past-students${view ? `?view=${encodeURIComponent(view)}` : ''}`, { skipOfflineCache: true });
/** Remove turned-off students who have records: they leave every list (classes, fees, score sheets), records kept. */
export const removePastStudents = (ids) => req('/api/people/past-students/remove', { method: 'POST', body: { ids } });
/** Parents turned off, most because none of their children is still at the school. */
export const getPastParents = () => req('/api/people/past-parents', { skipOfflineCache: true });
export const restorePerson = (userId) => req(`/api/people/${encodeURIComponent(userId)}/restore`, { method: 'POST' });
/** Delete turned-off students for good — only those with nothing on record; the rest are kept and reported. */
export const deletePastStudents = (ids) => req('/api/people/past-students/delete', { method: 'POST', body: { ids } });
export const updatePersonRole = (userId, role) => req(`/api/people/${userId}/role`, { method: 'PUT', body: { role } });
/** Set a person's whole list of roles (revoke, swap, keep the rest); at least one role. */
export const setPersonRoles = (userId, roles, primaryRole) => req(`/api/people/${userId}/roles`, { method: 'PUT', body: { roles, primaryRole } });
export const getClasses = () => req('/api/school/classes');
export const addClass = (data) => req('/api/school/classes', { method: 'POST', body: data });
export const bulkUpdateClasses = (classes) => req('/api/school/classes', { method: 'PUT', body: { classes } });
export const getClassLevels = () => req('/api/school/class-levels');
export const saveClassLevels = (levels) => req('/api/school/class-levels', { method: 'PUT', body: { levels } });
export const deleteClass = (classId) => req(`/api/school/classes/${classId}`, { method: 'DELETE' });
export const getSubjects = () => req('/api/school/subjects');
export const addSubject = (data) => req('/api/school/subjects', { method: 'POST', body: data });
export const bulkAddSubjectsBySection = (sectionName, subjects, teacherId) => req(`/api/school/sections/${encodeURIComponent(sectionName)}/subjects/bulk`, { method: 'POST', body: { subjects, teacherId } });
export const bulkAssignSubjects = (data) => req('/api/school/subjects/assignments/bulk', { method: 'POST', body: data });
export const getSession = () => req('/api/school/session');
export const saveSession = (data) => req('/api/school/session', { method: 'POST', body: data });
export const getBranding = () => req('/api/school/branding');
export const saveBranding = (data) => req('/api/school/branding', { method: 'POST', body: data });

async function uploadFile(path, file, extraFields = {}) {
  const auth = getStoredAuth();
  const formData = new FormData();
  formData.append('file', await shrinkForUpload(file, path));
  for (const [k, v] of Object.entries(extraFields)) formData.append(k, v);
  const res = await fetch(getApiUrl(path), {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
      ...buildSelectedRoleHeader(),
    },
    body: formData,
  });
  if (res.status === 401) { handleUnauthorized(); return {}; }
  applyRefreshedToken(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || 'Upload failed.');
  return data;
}

async function uploadFiles(path, files = [], extraFields = {}) {
  const auth = getStoredAuth();
  const formData = new FormData();
  (await Promise.all(files.map(file => shrinkForUpload(file, path)))).forEach(file => formData.append('files', file));
  Object.entries(extraFields || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    formData.append(key, String(value));
  });

  const res = await fetch(getApiUrl(path), {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
      ...buildSelectedRoleHeader(),
    },
    body: formData,
  });
  if (res.status === 401) { handleUnauthorized(); return {}; }
  applyRefreshedToken(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || 'Upload failed.');
  return data;
}

function buildQuery(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    query.set(key, String(value));
  });
  const serialized = query.toString();
  return serialized ? `?${serialized}` : '';
}

export const uploadLogo = (file) => uploadFile('/api/school/logo', file);
export const uploadProfileAvatar = (userId, file) => uploadFile(`/api/people/${encodeURIComponent(userId)}/avatar-upload`, file);
export const getWebsiteSections = () => req('/api/school/website/sections');
export const saveWebsiteSection = (data) => req('/api/school/website/sections', { method: 'POST', body: data });
export const uploadSectionImage = (file, sectionKey) => uploadFile('/api/school/website/sections/upload', file, { sectionKey });
export const getEvents = () => req('/api/school/events');
export const createEvent = (data) => req('/api/school/events', { method: 'POST', body: data });
export const updateEvent = (id, data) => req(`/api/school/events/${id}`, { method: 'PUT', body: data });
export const deleteEvent = (id) => req(`/api/school/events/${id}`, { method: 'DELETE' });
export const uploadEventMedia = (file) => uploadFile('/api/school/events/upload', file);
export const getSchoolNewsPosts = (params = {}) => req(`/api/school/news/posts${buildQuery(params)}`);
export const saveSchoolNewsPost = (data) => req('/api/school/news/posts', { method: 'POST', body: data });
export const submitSchoolNewsPost = (data) => req('/api/school/news/posts/submit', { method: 'POST', body: data });
export const reviewSchoolNewsPost = (postId, data) => req(`/api/school/news/posts/${postId}/review`, { method: 'POST', body: data });
export const publishSchoolNewsPost = (postId) => req(`/api/school/news/posts/${postId}/publish`, { method: 'POST' });
export const uploadSchoolNewsMedia = (file) => uploadFile('/api/school/news/upload', file);
export const getSchoolNewsEngagement = (postId) => req(`/api/school/news/posts/${postId}/engagement`);
export const reactToSchoolNewsPost = (postId, reaction) => req(`/api/school/news/posts/${postId}/engagement`, { method: 'POST', body: { kind: 'reaction', reaction } });
export const commentOnSchoolNewsPost = (postId, body) => req(`/api/school/news/posts/${postId}/engagement`, { method: 'POST', body: { kind: 'comment', body } });
export const getAdmissionsQueue = (params = {}) => req(`/api/school/admissions${buildQuery(params)}`);
export const reviewAdmissionApplication = (applicationId, data) => req(`/api/school/admissions/${applicationId}/review`, { method: 'POST', body: data });
export const getWebsiteEnquiries = (params = {}) => req(`/api/school/enquiries${buildQuery(params)}`);
export const reviewWebsiteEnquiry = (enquiryId, data) => req(`/api/school/enquiries/${enquiryId}/review`, { method: 'POST', body: data });
export const getParents = () => req('/api/school/parents');
export const bulkAddSubjects = (classId, data) => req(`/api/school/classes/${classId}/subjects/bulk`, { method: 'POST', body: data });
export const updateSubject = (subjectId, data) => req(`/api/school/subjects/${subjectId}`, { method: 'PUT', body: data });
export const deleteSubject = (subjectId) => req(`/api/school/subjects/${subjectId}`, { method: 'DELETE' });
export const updateClass = (classId, data) => req(`/api/school/classes/${classId}`, { method: 'PUT', body: data });
export const getUserProfile = (userId) => req(`/api/people/${userId}`);
export const updateUserProfile = (userId, data) => req(`/api/people/${userId}`, { method: 'PUT', body: data });
export const getContactChanges = () => req('/api/school/contact-changes');
export const buyContactChanges = (byBank = false) => req(`/api/school/contact-changes/buy${byBank ? '?payBy=bank' : ''}`, { method: 'POST', body: {} });
export const getPortalLink = () => req('/api/school/portal-link');
export const createBulkInvites = (studentIds) => req('/api/school/parent-invites/bulk', { method: 'POST', body: { studentIds } });
export const markInboxRead = (ids) => req('/api/communications/inbox/read', { method: 'POST', body: { ids } });
export const confirmContactChanges = (txRef) => req('/api/school/contact-changes/confirm', { method: 'POST', body: { txRef } });
export const getStudentEmailDomain = () => req('/api/school/student-email-domain');
export const saveStudentEmailDomain = (domain) => req('/api/school/student-email-domain', { method: 'PUT', body: { domain } });
export const getSchoolEmailFor = (userId) => req(`/api/people/${userId}/school-email`);
export const changePersonEmail = (userId, body) => req(`/api/people/${userId}/email`, { method: 'PUT', body });
export const createParentInvite = (data) => req('/api/school/parent-invites', { method: 'POST', body: data });
const inviteRequest = async (token, init) => {
  const response = await fetch(getApiUrl(`/api/public/parent-invites/${encodeURIComponent(token)}`), { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw Object.assign(new Error(data.message || 'Something went wrong. Please try again.'), { data });
  return data;
};
export const getParentInvite = (token) => inviteRequest(token);
export const acceptParentInvite = (token, form) => inviteRequest(token, { method: 'POST', body: JSON.stringify(form) });
export const linkParentStudent = (data) => req('/api/school/parent-student-link', { method: 'POST', body: data });
export const unlinkParentStudent = (data) => req('/api/school/parent-student-unlink', { method: 'POST', body: data });
export const turnOffParents = (data) => req('/api/school/parents/turn-off', { method: 'POST', body: data });
export const getFamilies = () => req('/api/school/families');
export const saveFamilies = (data) => req('/api/school/families/save', { method: 'POST', body: data });
export const getLinkOverview = () => req('/api/school/link-overview');
export const getSchoolLocation = () => req('/api/school/location');
export const saveSchoolLocation = (data) => req('/api/school/location', { method: 'POST', body: data });

// Fees
export const getFeesConfig = () => req('/api/school/fees-config');
export const saveFeesConfig = (data) => req('/api/school/fees-config', { method: 'POST', body: data });
export const saveFeesConfigSnapshot = (data) => req('/api/school/fees-config/snapshot', { method: 'PUT', body: data });
export const getFeesLedger = () => req('/api/school/fees-ledger');
export const getFeeReceipts = () => req('/api/school/fees-receipts');
export const issueFeeReceipt = (studentId) => req(`/api/school/fees/${studentId}/issue-receipt`, { method: 'POST' });
export const getFeesPaymentDetails = () => req('/api/school/fees/payment-details');
export const saveFeesPaymentDetails = (data) => req('/api/school/fees/payment-details', { method: 'POST', body: data });
export const getFeePaymentClaims = () => req('/api/school/fees/payment-claims');
export const submitFeePaymentClaim = (data) => req('/api/school/fees/payment-claims', { method: 'POST', body: data });
export const approveFeePaymentClaim = (claimId, data = {}) => req(`/api/school/fees/payment-claims/${claimId}/approve`, { method: 'POST', body: data });
export const rejectFeePaymentClaim = (claimId, data = {}) => req(`/api/school/fees/payment-claims/${claimId}/reject`, { method: 'POST', body: data });
export const markFeePaid = (studentId, data) => req(`/api/school/fees/${studentId}/pay`, { method: 'POST', body: data });
export const getPushPublicKey = () => req('/api/push/public-key');
export const savePushSubscription = (data) => req('/api/push/subscriptions', { method: 'POST', body: data });
export const removePushSubscription = (data) => req('/api/push/subscriptions', { method: 'DELETE', body: data });

// Expenditure
export const getExpenditure = () => req('/api/school/expenditure');
export const addExpenditure = (data) => req('/api/school/expenditure', { method: 'POST', body: data });

// Payroll
export const getPayroll = (period) => req(`/api/school/payroll${buildQuery(period ? { period } : {})}`);
export const updatePayrollStaff = (staffId, data) => req(`/api/school/payroll/staff/${staffId}`, { method: 'PUT', body: data });
export const approvePayroll = (period) => req('/api/school/payroll/approve', { method: 'POST', body: { period } });
export const submitPayroll = (period) => req('/api/school/payroll/submit', { method: 'POST', body: { period } });
/** Copy one month's payroll into another as a draft: { from, to, overwrite? }. */
export const copyPayroll = (data) => req('/api/school/payroll/copy', { method: 'POST', body: data });
/** Release payslips to staff: { period, staffIds? } — no staffIds releases every pending one. */
export const releasePayslips = (data) => req('/api/school/payroll/release', { method: 'POST', body: data });
export const getPayrollHistory = () => req('/api/school/payroll/history');
export const getPayrollSettings = () => req('/api/school/payroll/settings');
export const savePayrollSettings = (data) => req('/api/school/payroll/settings', { method: 'POST', body: data });
export const getPayrollNote = (period) => req(`/api/school/payroll/note${buildQuery(period ? { period } : {})}`);
export const savePayrollNote = (data) => req('/api/school/payroll/note', { method: 'POST', body: data });
export const getMyPayslip = (period) => req(`/api/school/payroll/my-payslip${buildQuery(period ? { period } : {})}`);
/** The signed-in staff member's own salary account: { bankName, accountName, accountNumber }. */
export const getMyBankDetails = () => req('/api/school/payroll/my-bank-details');
export const saveMyBankDetails = (data) => req('/api/school/payroll/my-bank-details', { method: 'PUT', body: data });

// A payroll row typed in while offline waits in the outbox and is sent when the connection returns.
registerSender('payroll-row', ({ staffId, payload }) => updatePayrollStaff(staffId, payload));

// Attendance
export const getStaffAttendance = (date) => req(`/api/school/staff-attendance?date=${date}`);
export const getDailyAttendanceLog = (date) => req(`/api/school/daily-attendance-log?date=${encodeURIComponent(date)}`);
export const getPromotionMap = () => req('/api/school/promotion-map');
export const savePromotionMap = (data) => req('/api/school/promotion-map', { method: 'POST', body: data });
export const runPromotion = () => req('/api/school/run-promotion', { method: 'POST' });

// Academic sessions, terms and breaks
const enc = encodeURIComponent;
export const getAcademicOverview = () => req('/api/school/academic/overview');
export const getAcademicSession = (sessionId) => req(`/api/school/academic/sessions/${enc(sessionId)}`);
export const createAcademicSession = (data) => req('/api/school/academic/sessions', { method: 'POST', body: data });
export const updateAcademicSession = (sessionId, data) => req(`/api/school/academic/sessions/${enc(sessionId)}`, { method: 'PUT', body: data });
export const activateAcademicSession = (sessionId) => req(`/api/school/academic/sessions/${enc(sessionId)}/activate`, { method: 'POST' });
export const archiveAcademicSession = (sessionId, archived) => req(`/api/school/academic/sessions/${enc(sessionId)}/archive`, { method: 'POST', body: { archived } });
export const saveAcademicTerms = (sessionId, terms) => req(`/api/school/academic/sessions/${enc(sessionId)}/terms`, { method: 'PUT', body: { terms } });
export const activateAcademicTerm = (termId) => req(`/api/school/academic/terms/${enc(termId)}/activate`, { method: 'POST' });
export const closeAcademicTerm = (termId) => req(`/api/school/academic/terms/${enc(termId)}/close`, { method: 'POST' });
export const saveAcademicBreak = (sessionId, data) => req(`/api/school/academic/sessions/${enc(sessionId)}/breaks`, { method: 'POST', body: data });
export const deleteAcademicBreak = (breakId) => req(`/api/school/academic/breaks/${enc(breakId)}`, { method: 'DELETE' });

// Session enrollment
export const getSessionEnrollments = (sessionId, params = {}) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  return req(`/api/school/academic/sessions/${enc(sessionId)}/enrollments${query ? `?${query}` : ''}`);
};
export const saveSessionEnrollment = (sessionId, data) => req(`/api/school/academic/sessions/${enc(sessionId)}/enrollments`, { method: 'POST', body: data });
// Catch a register up with the school roster: students admitted since the
// session was drafted, or a session created before registers filled themselves.
export const autoEnrolSession = (sessionId) => req(`/api/school/academic/sessions/${enc(sessionId)}/auto-enrol`, { method: 'POST' });
// Move a group of students into one class within a session — the manual half of
// a promotion that lands a whole year group in one default class.
export const moveSessionEnrollments = (sessionId, { studentIds, classId, status }) =>
  req(`/api/school/academic/sessions/${enc(sessionId)}/enrollments/move`, { method: 'POST', body: { studentIds, classId, status } });
export const getStudentEnrollmentHistory = (studentId) => req(`/api/school/academic/students/${enc(studentId)}/enrollments`);
// Teacher assignments per session. A new session starts with none; the school
// assigns teachers, optionally by confirming chosen rows from a previous session.
export const getSessionTeachingAssignments = (sessionId) => req(`/api/school/academic/sessions/${enc(sessionId)}/teaching-assignments`, { skipOfflineCache: true });
export const carryForwardTeachingAssignments = (fromSessionId, assignmentIds) =>
  req(`/api/school/academic/sessions/${enc(fromSessionId)}/teaching-assignments/carry-forward`, { method: 'POST', body: { assignmentIds } });

// Promotion rounds
export const getPromotionBatches = () => req('/api/school/promotion/batches');
export const createPromotionBatch = (data) => req('/api/school/promotion/batches', { method: 'POST', body: data });
export const getPromotionBatchDetail = (batchId) => req(`/api/school/promotion/batches/${enc(batchId)}`);
export const updatePromotionBatch = (batchId, updates) => req(`/api/school/promotion/batches/${enc(batchId)}`, { method: 'PATCH', body: { updates } });
export const commitPromotionBatch = (batchId, studentIds) => req(`/api/school/promotion/batches/${enc(batchId)}/commit`, { method: 'POST', body: studentIds ? { studentIds } : {} });
export const cancelPromotionBatch = (batchId) => req(`/api/school/promotion/batches/${enc(batchId)}`, { method: 'DELETE' });
export const getPromotionAudit = (params = {}) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  return req(`/api/school/promotion/audit${query ? `?${query}` : ''}`);
};

// Term fee assessments
export const getFeeAssessments = (params = {}) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)).toString();
  return req(`/api/school/fees/assessments${query ? `?${query}` : ''}`);
};
export const generateFeeAssessments = (data) => req('/api/school/fees/assessments/generate', { method: 'POST', body: data });
export const carryOpeningBalances = (data) => req('/api/school/fees/assessments/opening-balances', { method: 'POST', body: data });
export const getStudentFeeHistory = (studentId) => req(`/api/school/fees/students/${enc(studentId)}/history`);
export const getStudentFeeOutstanding = (studentId) => req(`/api/school/fees/students/${enc(studentId)}/outstanding`);
export const recordStudentFeePayment = (studentId, data) => req(`/api/school/fees/students/${enc(studentId)}/payments`, { method: 'POST', body: data });
export const getAlumni = () => req('/api/school/alumni');
export const addAlumni = (data) => req('/api/school/alumni', { method: 'POST', body: data });
export const deleteAlumni = (id) => req(`/api/school/alumni/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const getSchoolAccessRequests = () => req('/api/school/access-requests');
export const decideSchoolAccessRequest = (id, decision, hours) => req(`/api/school/access-requests/${encodeURIComponent(id)}/decide`, { method: 'POST', body: { decision, hours } });
export const revokeSchoolAccessRequest = (id) => req(`/api/school/access-requests/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
export const getStaffDocuments = () => req('/api/school/staff-documents');
export const uploadStaffDocument = (file, fields = {}) => uploadFile('/api/school/staff-documents/upload', file, fields);
export const deleteStaffDocument = (id) => req(`/api/school/staff-documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
// Store keeper / inventory
export const getStoreItems = () => req('/api/school/store/items');
export const saveStoreItem = (data) => req('/api/school/store/items', { method: 'POST', body: data });
export const deleteStoreItem = (id) => req(`/api/school/store/items/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const recordStoreMovement = (data) => req('/api/school/store/movement', { method: 'POST', body: data });
export const getStoreMovements = () => req('/api/school/store/movements');
export const recordStoreMisplacement = (data) => req('/api/school/store/misplacement', { method: 'POST', body: data });
export const getStoreSurcharges = () => req('/api/school/store/surcharges');
export const payStoreSurcharge = (id, amount) => req(`/api/school/store/surcharges/${encodeURIComponent(id)}/pay`, { method: 'POST', body: { amount } });
export const markStaffAttendance = (data) => req('/api/school/staff-attendance', { method: 'POST', body: data });
export const getStaffAttendanceColleagues = () => req('/api/school/staff-attendance/colleagues');
export const getStaffAttendanceSettings = () => req('/api/school/staff-attendance/settings');
export const saveStaffAttendanceSettings = (data) => req('/api/school/staff-attendance/settings', { method: 'POST', body: data });
export const rotateStaffAttendanceQr = () => req('/api/school/staff-attendance/settings/rotate-qr', { method: 'POST' });
export const getStaffAttendanceActivity = (params = {}) => {
  if (typeof params === 'string') {
    return req(`/api/school/staff-attendance/activity?date=${encodeURIComponent(params)}`);
  }
  return req(`/api/school/staff-attendance/activity${buildQuery(params)}`);
};
export const submitStaffAttendanceActivity = (data) => req('/api/school/staff-attendance/activity', { method: 'POST', body: data });
export const uploadStaffAttendanceFace = (file) => uploadFile('/api/school/staff-attendance/face-upload', file);
export const getStaffAttendancePermissionRequests = (params = {}) => req(`/api/school/staff-attendance/permissions${buildQuery(params)}`);
export const submitStaffAttendancePermissionRequest = (data) => req('/api/school/staff-attendance/permissions', { method: 'POST', body: data });
export const reviewStaffAttendancePermissionRequest = (requestId, data) => req(`/api/school/staff-attendance/permissions/${encodeURIComponent(requestId)}/review`, { method: 'POST', body: data });
export const getStudentAttendance = (dateOrFilters, classId) => {
  const params = new URLSearchParams();

  if (dateOrFilters && typeof dateOrFilters === 'object') {
    Object.entries(dateOrFilters).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') return;
      params.set(key, String(value));
    });
  } else {
    if (dateOrFilters) params.set('date', String(dateOrFilters));
    if (classId) params.set('classId', String(classId));
  }

  const query = params.toString();
  return req(`/api/school/student-attendance${query ? `?${query}` : ''}`);
};
const postStudentAttendance = (data) => req('/api/school/student-attendance', { method: 'POST', body: data });
// The register marks the same student and day once (a repeat overwrites), so a queued mark is safe to send again.
registerSender('student-attendance', data => postStudentAttendance(data));
/** Mark the class register. When Ndovera cannot be reached, the marks are kept on this device and sent when it is back. */
export const markStudentAttendance = async (data) => {
  try {
    return await postStudentAttendance(data);
  } catch (error) {
    if (!isRetryable(error)) throw error;
    await enqueue('student-attendance', data, { label: 'Class register' });
    return { success: true, queued: true, message: 'Ndovera cannot be reached right now, so the register is saved on this device and sent by itself when Ndovera is back.' };
  }
};
export const getAttendanceMonthlyReport = (params = {}) => req(`/api/school/attendance/monthly-report${buildQuery(params)}`);
export const runAttendanceAI = (payload = {}) => req('/api/school/attendance/ai-analysis', { method: 'POST', body: payload });

// School calendar & holidays
export const getSchoolCalendar = (params = {}) => req(`/api/school/calendar${buildQuery(params)}`);
export const addCalendarEvent = (data) => req('/api/school/calendar', { method: 'POST', body: data });
// Cancelling keeps the event on record; the reason is shown to managers and logged.
export const deleteCalendarEvent = (id, reason = '') => req(`/api/school/calendar/${encodeURIComponent(id)}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`, { method: 'DELETE' });
export const updateCalendarEvent = (id, data) => req(`/api/school/calendar/${encodeURIComponent(id)}`, { method: 'PUT', body: data });
export const getUpcomingCalendar = (days = 30) => req(`/api/school/calendar/upcoming?days=${days}`, { skipOfflineCache: true });

// Class timetable
export const getTimetable = (params = {}) => req(`/api/school/timetable${buildQuery(params)}`);
export const saveTimetable = (data) => req('/api/school/timetable', { method: 'POST', body: data });
// Timetable changes are drafted, then published; every publish is kept as a version.
export const getTimetableDraft = (classId) => req(`/api/school/timetable/draft?classId=${enc(classId)}`, { skipOfflineCache: true });
export const saveTimetableDraft = (data) => req('/api/school/timetable/draft', { method: 'PUT', body: data });
export const publishTimetable = (data) => req('/api/school/timetable/publish', { method: 'POST', body: data });
export const getTimetableVersions = (classId) => req(`/api/school/timetable/versions?classId=${enc(classId)}`, { skipOfflineCache: true });
export const restoreTimetableVersion = (versionId) => req(`/api/school/timetable/versions/${enc(versionId)}/restore`, { method: 'POST' });
/** The written finance report for a term (the current one when termId is left out). */
export const runFinanceAI = (termId, fresh = false) => req('/api/school/finance/ai-analysis', { method: 'POST', body: { ...(termId ? { termId } : {}), ...(fresh ? { fresh: true } : {}) } });
export const saveFinanceReport = (termId, document, discard = false) => req('/api/school/finance/report/save', { method: 'POST', body: { termId, document, discard } });
export const emailFinanceReport = (termId, document, to) => req('/api/school/finance/report/email', { method: 'POST', body: { termId, document, to } });
/** One term's fees, spending and payroll: the figures behind Income & Expenditure. */
export const getTermFinanceReport = (termId) => req(`/api/school/finance/term-report${termId ? `?termId=${encodeURIComponent(termId)}` : ''}`);

// Tuck shop finance
export const getTuckOrders = (placedBy) => req(`/api/tuck/orders${buildQuery(placedBy ? { placedBy } : {})}`);
export const getTuckWeekly = (weeks = 8) => req(`/api/tuck/orders/weekly${buildQuery({ weeks })}`);

// Results
export const getResultTemplates = () => req('/api/results/templates');
export const getResultSettings = (section = '') => req(`/api/results/settings${section ? `?section=${encodeURIComponent(section)}` : ''}`);
export const saveResultSettings = (data) => req('/api/results/settings', { method: 'POST', body: data });
// The practice sheet is never served from the offline cache: once exams lock it, a stale copy must not reappear.
export const getResultSheet = (params = {}) => req(`/api/results/sheet${buildQuery(params)}`, { skipOfflineCache: params.mode === 'practice' });
export const saveResultEntries = (data) => req('/api/results/entries', { method: 'POST', body: data });
export const saveResultProfiles = (data) => req('/api/results/profiles', { method: 'POST', body: data });
// The head's comment (HoS, Owner, Head Teacher, Principal) and last term's averages for its assistant.
export const saveHeadRemark = (data) => req('/api/results/head-remark', { method: 'POST', body: data });
export const getPreviousTermAverages = (params = {}) => req(`/api/results/previous-averages${buildQuery(params)}`, { skipOfflineCache: true });
export const updateResultBatchStatus = (data) => req('/api/results/batch-status', { method: 'POST', body: data });
export const publishResultBatch = (data) => req('/api/results/publish', { method: 'POST', body: data });
export const handInCaScores = (data) => req('/api/results/ca-submissions', { method: 'POST', body: data });
export const reviewCaScores = (id, data) => req(`/api/results/ca-submissions/${encodeURIComponent(id)}/review`, { method: 'POST', body: data });
export const scheduleResultHandIn = (data) => req('/api/results/handin-schedule', { method: 'POST', body: data });
export const getSubjectGroups = () => req('/api/results/subject-groups');
export const saveSubjectGroupChoice = (data) => req('/api/results/subject-groups', { method: 'POST', body: data });
export const getGroupScoreSheet = (groupId) => req(`/api/results/group-sheet?groupId=${encodeURIComponent(groupId)}`);
export const saveGroupScores = (data) => req('/api/results/group-entries', { method: 'POST', body: data });
export const submitGroupScores = (groupId) => req('/api/results/group-submit', { method: 'POST', body: { groupId } });
export const getResultPreview = (params = {}) => req(`/api/results/preview${buildQuery(params)}`, { skipOfflineCache: true });
export const getResultRankings = (params = {}) => req(`/api/results/rankings${buildQuery(params)}`, { skipOfflineCache: true });
export const getResultAudit = (params = {}) => req(`/api/results/audit${buildQuery(params)}`, { skipOfflineCache: true });
export const getResultExamPeriod = () => req('/api/results/exam-period', { skipOfflineCache: true });
export const setResultExamPeriod = (action) => req('/api/results/exam-period', { method: 'POST', body: { action } });
export const resetPracticeResults = (classId) => req('/api/results/practice/reset', { method: 'POST', body: { classId } });
export const bulkPublishResults = (data = {}) => req('/api/results/bulk-publish', { method: 'POST', body: data });
export const cancelResultsBulkJob = (id) => req(`/api/results/bulk-jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} });
/** HoS/Owner: approve a class's handed-in results for the term ({ classId, sessionName, termName, approve: false } withdraws). */
export const approveClassResults = (data = {}) => req('/api/results/approve', { method: 'POST', body: data });
/** HoS/Owner: a class's published results for the term, 15 at a time ({ nextOffset } is null at the end). */
export const getClassResultRecords = ({ classId, sessionName = '', termName = '', offset = 0 } = {}) => req(`/api/results/class-records?${new URLSearchParams({ classId, sessionName, termName, offset: String(offset) })}`);
export const getResultsBulkJobs = () => req('/api/results/bulk-jobs');
/** HoS/Owner: take published results down ({ scope: 'class' | 'students' | 'school', classId, studentIds, sessionName, termName, reason }). Nobody is notified; it is logged. */
export const unpublishResults = (data = {}) => req('/api/results/unpublish', { method: 'POST', body: data });
/** HoS/Owner: who published, republished or unpublished a class's results for the term, newest first. */
export const getResultPublishLog = ({ classId, sessionName = '', termName = '' } = {}) => req(`/api/results/publish-log?${new URLSearchParams({ classId, sessionName, termName })}`, { skipOfflineCache: true });
export const retryResultsBulkJob = (id) => req(`/api/results/bulk-jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' });
export const getResultOverview = () => req('/api/results/overview');
export const getResultRecords = (studentId = '') => req(`/api/results/records${buildQuery(studentId ? { studentId } : {})}`);

// Student 360° profile
export const getStudentProfile = (studentId) => req(`/api/students/${encodeURIComponent(studentId)}/profile`, { skipOfflineCache: true });
export const addStudentRecord = (studentId, data) => req(`/api/students/${encodeURIComponent(studentId)}/records`, { method: 'POST', body: data });
export const deleteStudentRecord = (studentId, recordId) => req(`/api/students/${encodeURIComponent(studentId)}/records/${encodeURIComponent(recordId)}`, { method: 'DELETE' });
export const updateStudentRecord = (studentId, recordId, data) => req(`/api/students/${encodeURIComponent(studentId)}/records/${encodeURIComponent(recordId)}`, { method: 'PUT', body: data });
export const generateStudentAiReport = (studentId) => req(`/api/students/${encodeURIComponent(studentId)}/ai-report`, { method: 'POST' });
export const uploadResultDocuments = (files, extraFields = {}) => uploadFiles('/api/results/documents/upload', files, extraFields);
export const deleteResultDocument = (documentId) => req(`/api/results/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' });
export const getResultsUnpublished = (params = {}) => req(`/api/results/unpublished${buildQuery(params)}`, { skipOfflineCache: true });
export const getLearningStudents = () => req('/api/learning/students');
export const getLessonPlans = (params = {}) => req(`/api/lesson-plans${buildQuery(params)}`);
export const saveLessonPlan = (data) => req('/api/lesson-plans', { method: 'POST', body: data });
export const reviewLessonPlan = (lessonPlanId, data) => req(`/api/lesson-plans/${lessonPlanId}/review`, { method: 'POST', body: data });
export const getPracticeQuestions = (params = {}) => req(`/api/practice/questions${buildQuery(params)}`);
export const getQuestionBankAccess = (teacherId = '') => req(`/api/question-bank/access${buildQuery(teacherId ? { teacherId } : {})}`);
export const setQuestionBankAccess = (data) => req('/api/question-bank/access', { method: 'POST', body: data });
export const getFeatureFlags = () => req('/api/feature-flags');

// Daily "Did you know?" + news digest
export const getDailyFeed = (date = '') => req(`/api/feed/daily${buildQuery(date ? { date } : {})}`);
export const getFeedHistory = () => req('/api/feed/history');
export const getNewsHeadlines = (edition = '') => req(`/api/news${buildQuery(edition ? { edition } : {})}`);


// Competitions shared by link (Owner/HoS for the school; Ami for Ndovera).
export const listLinkCompetitions = () => req('/api/link-competitions');
export const saveLinkCompetition = (data) => req('/api/link-competitions', { method: 'POST', body: data });
export const setLinkCompetitionStatus = (id, status) => req(`/api/link-competitions/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status } });
export const makeLinkCompetitionLink = (id) => req(`/api/link-competitions/${encodeURIComponent(id)}/link`, { method: 'POST', body: {} });
export const turnOffLinkCompetitionLink = (id) => req(`/api/link-competitions/${encodeURIComponent(id)}/link`, { method: 'DELETE' });
export const getLinkCompetitionEntries = (id) => req(`/api/link-competitions/${encodeURIComponent(id)}/entries`);
export const uploadCompetitionFlier = (file) => uploadFile('/api/link-competitions/flier', file);

// Smart Setup Centre: every step checked on the server from the school's own records.
export const getSchoolSetup = () => req('/api/school/setup', { skipOfflineCache: true });
export const saveSessionTransition = (keepTeachers) => req('/api/school/setup/session-transition', { method: 'PUT', body: { keepTeachers } });

// Terms Calendar: one per session, drafted, approved by a head, versioned.
export const getTermsCalendar = (sessionId) => req(`/api/school/terms-calendar${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`, { skipOfflineCache: true });
export const getTermsCalendarVersion = (sessionId, version) => req(`/api/school/terms-calendar/${encodeURIComponent(sessionId)}/versions/${version}`);
export const saveTermsCalendarDraft = (sessionId, entries) => req(`/api/school/terms-calendar/${encodeURIComponent(sessionId)}/draft`, { method: 'PUT', body: { entries } });
export const submitTermsCalendar = (sessionId) => req(`/api/school/terms-calendar/${encodeURIComponent(sessionId)}/submit`, { method: 'POST', body: {} });
export const approveTermsCalendar = (sessionId, note) => req(`/api/school/terms-calendar/${encodeURIComponent(sessionId)}/approve`, { method: 'POST', body: { note } });
export const returnTermsCalendar = (sessionId, note) => req(`/api/school/terms-calendar/${encodeURIComponent(sessionId)}/return`, { method: 'POST', body: { note } });

// Growth Centre (Ami for Ndovera; Owner/HoS for the school's admissions chat).
export const getGrowthCentre = (status = '') => req(`/api/growth-centre${status ? `?status=${encodeURIComponent(status)}` : ''}`, { skipOfflineCache: true });
export const getGrowthConversation = (id) => req(`/api/growth-centre/conversations/${encodeURIComponent(id)}`, { skipOfflineCache: true });
export const growthConversationAction = (id, action, body = {}) => req(`/api/growth-centre/conversations/${encodeURIComponent(id)}/${action}`, { method: 'POST', body });
export const draftGrowthAnswer = (data) => req('/api/growth-centre/knowledge', { method: 'POST', body: data });
export const growthAnswerAction = (id, action) => req(`/api/growth-centre/knowledge/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: {} });
export const dismissGrowthGap = (id) => req(`/api/growth-centre/gaps/${encodeURIComponent(id)}/dismiss`, { method: 'POST', body: {} });
