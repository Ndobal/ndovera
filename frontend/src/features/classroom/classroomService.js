import { getApiUrl } from '../../config/apiBase';
import { shrinkImage } from '../../shared/images/shrinkImage';
import { buildSelectedRoleHeader } from '../auth/services/authApi';
import { enqueue, isRetryable, registerSender } from '../../shared/offline/outbox';
import { currentUserKey, getItem, removeItem, setItem } from '../../shared/offline/offlineStore';
import { isServerUnavailable, setConnectionStatus } from '../../shared/offline/changeWatcher';
import { statusForFailure } from '../../shared/offline/networkErrors';

function apiFetch(path, options) {
  return fetch(getApiUrl(path), options);
}

function getAuthHeaders() {
  const token = localStorage.getItem('token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...buildSelectedRoleHeader(),
  };
}

async function readJsonResponse(res) {
  const text = await res.text();
  const trimmed = String(text || '').trim();

  if (!trimmed) return {};

  try {
    return JSON.parse(trimmed);
  } catch {
    const looksLikeHtml = /^<!doctype html/i.test(trimmed) || /^<html/i.test(trimmed);
    if (looksLikeHtml) {
      return {
        success: false,
        message: 'The classroom service returned the website shell instead of data. Please refresh and try again.',
      };
    }

    return {
      success: false,
      message: res.ok ? 'Unexpected server response.' : trimmed,
    };
  }
}

async function requestJson(path, options) {
  const res = await apiFetch(path, options);
  return readJsonResponse(res);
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

export async function createClass(payload) {
  return requestJson('/api/classrooms', { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
}

export async function getClass(id) {
  return requestJson(`/api/classrooms/${id}`, { headers: getAuthHeaders() });
}

export async function getAssignedClasses() {
  return requestJson('/api/classrooms/assigned', { headers: getAuthHeaders() });
}

export async function getArchivedMaterials() {
  return requestJson('/api/learning/materials/archive', { headers: getAuthHeaders() });
}

// Reuse references the original material and its stored file; `status` is
// 'draft' (edit before students see it) or 'published'.
export async function reuseArchivedMaterial(materialId, payload) {
  return requestJson(`/api/learning/materials/${encodeURIComponent(materialId)}/reuse`, {
    method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload),
  });
}

export async function getTeachingHistory() {
  return requestJson('/api/learning/teaching-history', { headers: getAuthHeaders() });
}

export async function getPosts(classId) {
  return requestJson(`/api/classrooms/${classId}/stream`, { headers: getAuthHeaders() });
}

export async function createPost(classId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/stream`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function updatePost(classId, postId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/stream/${postId}`, { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function deletePost(classId, postId) {
  const res = await apiFetch(`/api/classrooms/${classId}/stream/${postId}`, { method: 'DELETE', headers: getAuthHeaders() });
  return readJsonResponse(res);
}

export async function addPostComment(classId, postId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/posts/${postId}/comments`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function getAssignments(classId) {
  return requestJson(`/api/classrooms/${classId}/assignments`, { headers: getAuthHeaders() });
}

async function postAssignment(classId, body) {
  const res = await apiFetch(`/api/classrooms/${classId}/assignments`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(body) });
  if (isServerUnavailable(res.status) || res.status >= 500) throw Object.assign(new Error('Ndovera is very busy right now.'), { status: res.status });
  return readJsonResponse(res);
}

// Sent from the outbox when Ndovera is back. The request id makes a repeat harmless (the server
// returns the assignment it already made).
registerSender('assignment-create', async ({ classId, body }) => {
  const result = await postAssignment(classId, body);
  if (result && result.success === false) throw Object.assign(new Error(result.message || 'Ndovera could not accept this assignment.'), { status: 422 });
  return result;
});

/**
 * Create an assignment. When Ndovera cannot be reached — no network, or the server or its
 * database is down — it is kept on this device and posted by itself when Ndovera is back.
 */
export async function createAssignment(classId, payload) {
  const body = { ...payload, clientRequestId: payload?.clientRequestId || `asg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}` };
  try {
    return await postAssignment(classId, body);
  } catch (error) {
    if (!isRetryable(error)) throw error;
    await enqueue('assignment-create', { classId, body }, { label: `Assignment: ${body.title || 'new'}` });
    return { success: true, queued: true, message: 'Ndovera cannot be reached right now, so this assignment is saved on this device. It is posted by itself when Ndovera is back.' };
  }
}

export async function updateAssignment(classId, assignmentId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/assignments/${assignmentId}`, { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function deleteAssignment(classId, assignmentId) {
  const res = await apiFetch(`/api/classrooms/${classId}/assignments/${assignmentId}`, { method: 'DELETE', headers: getAuthHeaders() });
  return readJsonResponse(res);
}

export async function getTopics(classId, subjectId = '') {
  const query = subjectId ? `?subjectId=${encodeURIComponent(subjectId)}` : '';
  return requestJson(`/api/classrooms/${classId}/topics${query}`, { headers: getAuthHeaders() });
}

export async function addTopic(classId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/topics`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

// Removing a topic never deletes its content. If it has any, the server answers
// 409 with the counts until `contentAction` is 'move' (with targetTopicId) or 'unassign'.
export async function deleteTopic(classId, topicId, { contentAction = '', targetTopicId = '' } = {}) {
  const query = new URLSearchParams();
  if (contentAction) query.set('contentAction', contentAction);
  if (targetTopicId) query.set('targetTopicId', targetTopicId);
  const suffix = query.toString() ? `?${query}` : '';
  const res = await apiFetch(`/api/classrooms/${classId}/topics/${encodeURIComponent(topicId)}${suffix}`, { method: 'DELETE', headers: getAuthHeaders() });
  return readJsonResponse(res);
}

export async function updateTopic(classId, topicId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/topics/${encodeURIComponent(topicId)}`, { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function getTopicHub(classId, topicId, params = {}) {
  return requestJson(`/api/classrooms/${classId}/topics/${encodeURIComponent(topicId)}/hub${buildQuery(params)}`, { headers: getAuthHeaders() });
}

export async function recordTopicProgress(classId, topicId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/topics/${encodeURIComponent(topicId)}/progress`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function reorderTopics(classId, orderedIds) {
  const res = await apiFetch(`/api/classrooms/${classId}/topics/reorder`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ orderedIds }) });
  return readJsonResponse(res);
}

// The curriculum's topics for this class level and subject, to import as drafts.
export async function getCurriculumTopicsForSubject(classId, subjectId) {
  return requestJson(`/api/classrooms/${classId}/topics/curriculum?subjectId=${encodeURIComponent(subjectId)}`, { headers: getAuthHeaders() });
}

export async function importCurriculumTopics(classId, subjectId, curriculumTopicIds) {
  const res = await apiFetch(`/api/classrooms/${classId}/topics/import-curriculum`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ subjectId, curriculumTopicIds }) });
  return readJsonResponse(res);
}

export async function publishDraftTopics(classId, subjectId) {
  const res = await apiFetch(`/api/classrooms/${classId}/topics/publish-drafts`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ subjectId }) });
  return readJsonResponse(res);
}

export async function uploadAssignmentAsset(classId, payload) {
  const token = localStorage.getItem('token');
  const formData = new FormData();
  formData.append('file', await shrinkImage(payload.file, 'document'));
  if (payload.title) formData.append('title', payload.title);
  const res = await apiFetch(`/api/classrooms/${classId}/assignment-assets/upload`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...buildSelectedRoleHeader(),
    },
    body: formData,
  });
  return readJsonResponse(res);
}

async function postSubmission(assignmentId, body) {
  const res = await apiFetch(`/api/assignments/${assignmentId}/submit`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(body) });
  if (isServerUnavailable(res.status)) throw Object.assign(new Error('Ndovera is very busy right now.'), { status: res.status });
  return readJsonResponse(res);
}

// Sent from the outbox when Ndovera is back. A refusal (closed, out of attempts) comes back as
// success:false and is kept as "needs review" with the reason; the server ignores a repeat.
registerSender('assignment-submit', async ({ assignmentId, body }) => {
  const result = await postSubmission(assignmentId, body);
  if (!result?.success) throw Object.assign(new Error(result?.message || 'Ndovera could not accept this submission.'), { status: 422 });
  return result;
});

/**
 * Submit work. When Ndovera cannot be reached — no network, or the server is down or refusing
 * (502/503/504) — the submission is kept on the device and sent by itself when Ndovera is back;
 * it counts from now. Refusals (closed, attempts used) are returned as usual.
 */
export async function submitAssignment(assignmentId, payload) {
  // A timed attempt started with no connection carries its start, so Ndovera can hold it to its time.
  const timer = await keptTimer(assignmentId).catch(() => null);
  const body = {
    ...payload,
    clientSubmissionId: payload?.clientSubmissionId || `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
    capturedAt: payload?.capturedAt || new Date().toISOString(),
    ...(timer?.startedOfflineAt ? { startedOfflineAt: timer.startedOfflineAt } : {}),
  };
  try {
    const result = await postSubmission(assignmentId, body);
    if (result?.success) await dropTimer(assignmentId).catch(() => null);
    return result;
  } catch (error) {
    if (!isRetryable(error)) throw error;
    await enqueue('assignment-submit', { assignmentId, body }, { label: 'Assignment submission' });
    await dropTimer(assignmentId).catch(() => null);
    const status = statusForFailure(error);
    setConnectionStatus(status);
    return {
      success: true,
      queued: true,
      message: status === 'unavailable'
        ? 'Ndovera is very busy right now, so your work is saved on this device. It will be sent automatically when Ndovera is back, and counts from now.'
        : 'Your network (mobile data or Wi-Fi) is not reaching Ndovera, so your work is saved on this device. It will be sent automatically when your connection is back, and counts from now.',
      submission: { assignmentId, status: 'queued', queued: true, submittedAt: body.capturedAt, content: { answers: body.answers || {} } },
    };
  }
}

/** Timed assessments: start (or resume) the attempt; the server returns the deadline. Throws when Ndovera cannot be reached. */
export async function startAssignment(assignmentId) {
  const res = await apiFetch(`/api/assignments/${assignmentId}/start`, { method: 'POST', headers: getAuthHeaders(), body: '{}' });
  if (isServerUnavailable(res.status)) throw Object.assign(new Error('Ndovera is very busy right now.'), { status: res.status });
  return readJsonResponse(res);
}

// A timed attempt's clock, kept on the device so a reload with no network carries on
// where it was: { deadline (ms, server time), offset, startedOfflineAt? }.
const timerKey = assignmentId => `task-timer:${currentUserKey()}:${assignmentId}`;
export const keptTimer = assignmentId => getItem(timerKey(assignmentId));
export const keepTimer = (assignmentId, timer) => setItem(timerKey(assignmentId), timer);
const dropTimer = assignmentId => removeItem(timerKey(assignmentId));

export async function getMySubmission(assignmentId) {
  const res = await apiFetch(`/api/assignments/${assignmentId}/my-submission`, { headers: getAuthHeaders() });
  return readJsonResponse(res);
}

export async function getSubmissions(assignmentId) {
  const res = await apiFetch(`/api/assignments/${assignmentId}/submissions`, { headers: getAuthHeaders() });
  return readJsonResponse(res);
}

export async function gradeSubmission(submissionId, payload) {
  const res = await apiFetch(`/api/submissions/${submissionId}/grade`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function recordAttendance(classId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/attendance`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

// The whole class's register for a day: { date, marks: [{ studentId, status: 'present'|'absent', reason }] }.
export async function saveClassRegister(classId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/attendance/register`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function getAttendanceForDate(classId, date) {
  return requestJson(`/api/classrooms/${classId}/attendance?date=${encodeURIComponent(date)}`, { headers: getAuthHeaders() });
}

export async function getAttendance(classId, since) {
  const q = since ? `?since=${encodeURIComponent(since)}` : '';
  return requestJson(`/api/classrooms/${classId}/attendance${q}`, { headers: getAuthHeaders() });
}

export async function getClassStudents(classId) {
  return requestJson(`/api/classrooms/${classId}/students`, { headers: getAuthHeaders() });
}

export async function getClassMembers(classId) {
  return requestJson(`/api/classrooms/${classId}/members`, { headers: getAuthHeaders() });
}

export async function addClassMember(classId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/members`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function removeClassMember(classId, memberRole, userId) {
  const res = await apiFetch(`/api/classrooms/${classId}/members/${encodeURIComponent(memberRole)}/${encodeURIComponent(userId)}`, { method: 'DELETE', headers: getAuthHeaders() });
  return readJsonResponse(res);
}

export async function getClassSubjects(classId) {
  return requestJson(`/api/classrooms/${classId}/subjects`, { headers: getAuthHeaders() });
}

export async function addMaterial(classId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/materials`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function updateMaterial(classId, materialId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/materials/${materialId}`, { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function deleteMaterial(classId, materialId) {
  const res = await apiFetch(`/api/classrooms/${classId}/materials/${materialId}`, { method: 'DELETE', headers: getAuthHeaders() });
  return readJsonResponse(res);
}

// Publish a draft, hide a published material from students, or show it again.
export async function setMaterialStatus(classId, materialId, status) {
  const res = await apiFetch(`/api/classrooms/${classId}/materials/${encodeURIComponent(materialId)}/status`, {
    method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ status }),
  });
  return readJsonResponse(res);
}

export async function getMaterialHistory(classId, materialId) {
  return requestJson(`/api/classrooms/${classId}/materials/${encodeURIComponent(materialId)}/history`, { headers: getAuthHeaders() });
}

export async function getMaterials(classId, params = {}) {
  return requestJson(`/api/classrooms/${classId}/materials${buildQuery(params)}`, { headers: getAuthHeaders() });
}

export async function getLearningStudents() {
  return requestJson('/api/learning/students', { headers: getAuthHeaders() });
}

export async function uploadMaterial(classId, payload) {
  // prefer multipart if `file` is provided (FormData)
  const token = localStorage.getItem('token');
  if (payload.file) {
    const fd = new FormData();
    fd.append('file', await shrinkImage(payload.file, 'document'));
    ['title', 'subjectId', 'description', 'type', 'topic', 'weekLabel', 'week', 'visibility', 'releaseAt', 'status'].forEach(key => {
      if (payload[key]) fd.append(key, payload[key]);
    });
    const res = await apiFetch(`/api/classrooms/${classId}/materials/upload-multipart`, {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...buildSelectedRoleHeader(),
      },
      body: fd,
    });
    return readJsonResponse(res);
  }
  // fallback to base64 path
  return requestJson(`/api/classrooms/${classId}/materials/upload`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
}

export async function getLiveSessions(classId) {
  return requestJson(`/api/classrooms/${classId}/live`, { headers: getAuthHeaders() });
}

export async function startLiveSession(classId, payload) {
  const res = await apiFetch(`/api/classrooms/${classId}/live`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(payload) });
  return readJsonResponse(res);
}

export async function endLiveSession(classId, sessionId) {
  const res = await apiFetch(`/api/classrooms/${classId}/live/${sessionId}/end`, { method: 'POST', headers: getAuthHeaders() });
  return readJsonResponse(res);
}

export async function saveContent(classId, payload) {
  const res = await apiFetch('/api/save-content', { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ classId, ...payload }) });
  return readJsonResponse(res);
}

export async function getSubjectMembers(classId, subjectId) {
  const res = await apiFetch(`/api/classrooms/${classId}/subjects/${subjectId}/members`, { headers: getAuthHeaders() });
  return readJsonResponse(res);
}

export async function removeStudentFromSubject(classId, subjectId, studentId) {
  const res = await apiFetch(`/api/classrooms/${classId}/subjects/${subjectId}/remove-student`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ studentId }) });
  return readJsonResponse(res);
}

export async function restoreStudentToSubject(classId, subjectId, studentId) {
  const res = await apiFetch(`/api/classrooms/${classId}/subjects/${subjectId}/remove-student/${studentId}`, { method: 'DELETE', headers: getAuthHeaders() });
  return readJsonResponse(res);
}

// Class supervision (Owner / HOS). Join and exit change only the supervisor's
// own workspace; they never assign or unassign a teacher.
export async function setClassSupervision(classId, action) {
  const res = await apiFetch(`/api/supervision/classes/${encodeURIComponent(classId)}/${action === 'exit' ? 'exit' : 'join'}`, {
    method: 'POST', headers: getAuthHeaders(),
  });
  return readJsonResponse(res);
}

export async function setSupervisionPolicy(hosMode) {
  const res = await apiFetch('/api/supervision/policy', { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify({ hosMode }) });
  return readJsonResponse(res);
}
