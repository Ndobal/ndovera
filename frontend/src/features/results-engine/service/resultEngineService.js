import { promptTermFeePayment } from '../../subscription/termFeePrompt';
import {
  handInCaScores,
  reviewCaScores,
  getResultAudit,
  getResultExamPeriod,
  getResultPreview,
  resetPracticeResults,
  setResultExamPeriod,
  getResultOverview as fetchResultOverview,
  getResultRecords as fetchResultRecords,
  getResultSettings as fetchResultSettings,
  getResultSheet as fetchResultSheet,
  publishResultBatch,
  scheduleResultHandIn,
  saveResultEntries,
  saveResultProfiles,
  saveHeadRemark as postHeadRemark,
  getPreviousTermAverages,
  saveResultSettings,
  updateResultBatchStatus,
  uploadResultDocuments,
} from '../../school/services/schoolApi';
import {
  buildEntryPayload,
  buildProfilePayload,
  buildSheetAnalytics,
  normalizeOverviewResponse,
  normalizeResultRecordsResponse,
  normalizeTeacherSheetResponse,
  recomputeTeacherSheet,
} from '../utils/resultEngineTransforms';
import { enqueue, flushOutbox, isRetryable, listOutbox, registerSender } from '../../../shared/offline/outbox';
import { currentUserKey, getItem, isOnline, setItem } from '../../../shared/offline/offlineStore';

function resolveSelectedBatch(batches = [], filters = {}) {
  if (!Array.isArray(batches) || batches.length === 0) return null;

  const exactMatch = batches.find(batch => (
    String(batch?.classId || '') === String(filters?.classId || '')
      && String(batch?.sessionName || '') === String(filters?.sessionName || filters?.session || '')
      && String(batch?.termName || '') === String(filters?.termName || filters?.term || '')
  ));

  return exactMatch || batches[0];
}

// Every sheet call carries the mode it was opened in, so practice never touches the real term.
function sheetRequest(sheet = {}, extra = {}) {
  return {
    classId: sheet.classId,
    sessionName: sheet.period?.sessionName,
    termName: sheet.period?.termName,
    mode: sheet.mode === 'practice' ? 'practice' : undefined,
    ...extra,
  };
}

export async function getTeacherScoreSheet(params = {}) {
  const data = await fetchResultSheet(params);
  return normalizeTeacherSheetResponse(data);
}

// ─── Working offline ─────────────────────────────────────────────────────────
// The sheet last opened for each class is kept on the device, so a teacher can open it and
// keep entering C.A. and exam scores with no connection. Scores saved offline wait in the
// outbox and are sent by themselves when the device is back online.

const sheetCacheKey = params => `ca-sheet:${currentUserKey() || 'me'}:${params.classId || ''}:${params.mode || 'live'}`;

/** C.A. saves for this class still waiting on the device (not yet sent, not refused). */
async function waitingSaves(params = {}) {
  const mode = params.mode === 'practice' ? 'practice' : undefined;
  const items = await listOutbox('ca-scores').catch(() => []);
  return items.filter(item => item.status === 'queued'
    && String(item.payload?.entries?.classId || '') === String(params.classId || '')
    && (item.payload?.entries?.mode || undefined) === mode);
}

/**
 * Scores saved offline that have not reached Ndovera yet, laid over the sheet (oldest first), so a
 * sheet opened before the outbox has sent them still shows what the teacher typed.
 */
export function overlayWaitingSaves(sheet, items = []) {
  if (!sheet || !items.length) return sheet;
  const byKey = new Map();
  items.forEach(item => (item.payload?.entries?.rows || []).forEach(row => byKey.set(`${row.studentId}::${row.subjectId}`, row)));
  if (!byKey.size) return sheet;
  return recomputeTeacherSheet({
    ...sheet,
    students: (sheet.students || []).map(student => ({
      ...student,
      rows: (student.rows || []).map(row => {
        const waiting = byKey.get(`${student.id}::${row.subjectId}`);
        if (!waiting) return row;
        return { ...row, caComponents: waiting.caComponents || {}, ca: Number(waiting.caScore || 0), exam: Number(waiting.examScore || 0), blank: Array.isArray(waiting.blankParts) ? waiting.blankParts : row.blank, missing: false };
      }),
    })),
  });
}

/** The sheet from Ndovera, or (offline) the copy kept on this device: { sheet, offline, savedAt }. */
export async function getTeacherScoreSheetWithCache(params = {}) {
  try {
    // Scores saved offline go first, so the sheet that comes back already has them.
    if (isOnline() && (await waitingSaves(params)).length) await flushOutbox().catch(() => null);
    const fetched = await getTeacherScoreSheet(params);
    // Any still waiting (the connection dropped again) are shown, not lost from the screen.
    const sheet = overlayWaitingSaves(fetched, await waitingSaves(params));
    setItem(sheetCacheKey(params), { sheet, savedAt: new Date().toISOString() }).catch(() => null);
    return { sheet, offline: false };
  } catch (error) {
    if (!isRetryable(error)) throw error;
    const kept = await getItem(sheetCacheKey(params)).catch(() => null);
    if (!kept?.sheet) throw Object.assign(new Error('You are offline and this sheet has not been opened on this device before. Open it once while online to use it offline.'), { status: error.status });
    return { sheet: overlayWaitingSaves(kept.sheet, await waitingSaves(params)), offline: true, savedAt: kept.savedAt };
  }
}

/** Keeps the sheet as now typed on the device (offline edits survive closing the app). */
export function keepSheetOnDevice(sheet) {
  if (!sheet?.classId) return Promise.resolve(null);
  return setItem(sheetCacheKey({ classId: sheet.classId, mode: sheet.mode === 'practice' ? 'practice' : undefined }), { sheet, savedAt: new Date().toISOString() }).catch(() => null);
}

/** Queues the students' scores (and behaviour records) to be sent when the device is back online. */
export async function queueTeacherSave(sheet = {}, { reason = '', studentIds = null, touched = null, profiles = false } = {}) {
  const payload = sheetRequest(sheet);
  const rows = buildEntryPayload(sheet, { studentIds, touched });
  const profileRows = profiles ? buildProfilePayload(sheet).filter(row => !studentIds || studentIds.includes(row.studentId)) : [];
  await enqueue('ca-scores', { entries: rows.length ? { ...payload, reason, rows } : null, profiles: profileRows.length ? { ...payload, rows: profileRows } : null }, { label: `C.A. scores: ${sheet.className || 'class'}` });
  await keepSheetOnDevice(sheet);
  return rows.length + profileRows.length;
}

registerSender('ca-scores', async ({ entries, profiles }) => {
  if (profiles?.rows?.length) await saveResultProfiles(profiles);
  if (entries?.rows?.length) await saveResultEntries(entries);
  return { success: true };
});

// `studentIds` saves just those students (the one on screen); `touched` marks rows the
// teacher typed into, so a deliberate zero (an absent student) is kept.
export async function saveTeacherScoreSheet(sheet = {}, { reason = '', studentIds = null, touched = null } = {}) {
  const payload = sheetRequest(sheet);
  const rows = buildEntryPayload(sheet, { studentIds, touched });
  const report = rows.length ? await saveResultEntries({ ...payload, reason, rows }) : null;
  const next = await getTeacherScoreSheet(payload);
  // The device copy follows every save, so opening the sheet offline later shows these scores.
  keepSheetOnDevice(next);
  return {
    ...next,
    lastSave: {
      savedRows: Number(report?.savedRows || 0),
      overrides: Number(report?.overrides || 0),
      locked: Array.isArray(report?.locked) ? report.locked : [],
    },
  };
}

// The head's comment for one student, saved on its own (works after the hand-in, until publishing).
export async function saveHeadComment(sheet = {}, studentId, remark) {
  return postHeadRemark(sheetRequest(sheet, { studentId, remark }));
}

// Last term's average per student ({ previous, averages: { id: { average, subjects } } }).
export async function getPreviousAverages(sheet = {}) {
  const data = await getPreviousTermAverages(sheetRequest(sheet));
  return { previous: data?.previous || null, averages: data?.averages && typeof data.averages === 'object' ? data.averages : {} };
}

export async function saveTeacherProfiles(sheet = {}, { studentIds = null, reload = true } = {}) {
  const payload = sheetRequest(sheet);
  const rows = buildProfilePayload(sheet).filter(row => !studentIds || studentIds.includes(row.studentId));
  if (rows.length) await saveResultProfiles({ ...payload, rows });
  return reload ? getTeacherScoreSheet(payload) : null;
}

// The class hand-in: one for the whole class, by the class teacher.
export async function submitTeacherResults(sheet = {}, { force = false } = {}) {
  const payload = sheetRequest(sheet);
  await updateResultBatchStatus({ ...payload, status: 'submitted', force: force || undefined });
  return getTeacherScoreSheet(payload);
}

export async function scheduleClassHandIn(sheet = {}, at = null) {
  const payload = sheetRequest(sheet);
  await scheduleResultHandIn({ ...payload, at });
  return getTeacherScoreSheet(payload);
}

export async function reopenTeacherResults(sheet = {}) {
  const payload = sheetRequest(sheet);
  await updateResultBatchStatus({ ...payload, status: 'draft' });
  return getTeacherScoreSheet(payload);
}

export async function approvePublishedResults(sheet = {}) {
  const payload = sheetRequest(sheet);
  try { await publishResultBatch(payload); } catch (error) {
    // Held for an unpaid term: offer to pay, then report it as usual.
    promptTermFeePayment(error);
    throw error;
  }
  return getTeacherScoreSheet(payload);
}

// Practice only: walks the release step without sending anything to students.
export async function publishPracticeResults(sheet = {}) {
  const payload = sheetRequest(sheet);
  await updateResultBatchStatus({ ...payload, status: 'published' });
  return getTeacherScoreSheet(payload);
}

export async function resetPracticeSheet(sheet = {}) {
  await resetPracticeResults(sheet.classId);
  return getTeacherScoreSheet(sheetRequest(sheet));
}

// What students will see once published, built by the same engine from the current sheet.
export async function getTeacherResultPreview(sheet = {}) {
  const data = await getResultPreview(sheetRequest(sheet));
  return {
    ...normalizeResultRecordsResponse(data),
    batchStatus: String(data?.batchStatus || ''),
    practice: data?.mode === 'practice',
  };
}

export async function getTeacherResultAudit(sheet = {}) {
  const data = await getResultAudit(sheetRequest(sheet));
  return Array.isArray(data?.logs) ? data.logs : [];
}

// A subject teacher submits all of a subject's scores to the class teacher.
export async function submitSubjectToClassTeacher(sheet = {}, subjectId) {
  await handInCaScores(sheetRequest(sheet, { subjectId, componentKey: 'all' }));
  return getTeacherScoreSheet(sheetRequest(sheet));
}

export async function reviewCa(sheet = {}, submissionId, action, note = '') {
  await reviewCaScores(submissionId, { action, note });
  return getTeacherScoreSheet(sheetRequest(sheet));
}

export async function getExamPeriodState() {
  return getResultExamPeriod();
}

export async function changeExamPeriod(action) {
  return setResultExamPeriod(action);
}

export async function getStudentResult(studentId = '') {
  const data = await fetchResultRecords(studentId);
  return normalizeResultRecordsResponse(data);
}

export async function getParentResult(studentId = '') {
  return getStudentResult(studentId);
}

export async function getResultSettings(section = '') {
  return fetchResultSettings(section);
}

export async function saveResultConfiguration(payload = {}) {
  return saveResultSettings(payload);
}

export async function getHoSResultAnalytics(filters = {}, classMap = {}) {
  const overview = normalizeOverviewResponse(await fetchResultOverview(), classMap);
  const requestedBatch = filters?.classId && filters?.sessionName && filters?.termName
    ? {
        classId: String(filters.classId || ''),
        sessionName: String(filters.sessionName || filters.session || ''),
        termName: String(filters.termName || filters.term || ''),
        className: classMap[String(filters.classId || '')] || String(filters.classId || ''),
        label: `${classMap[String(filters.classId || '')] || String(filters.classId || 'Class')} • ${filters.sessionName || filters.session || 'Session'} • ${filters.termName || filters.term || 'Term'}`,
        status: 'draft',
      }
    : null;
  const selectedBatch = resolveSelectedBatch(overview.batches, filters) || requestedBatch;

  if (!selectedBatch) {
    return {
      ...overview,
      selectedBatch: null,
      sheet: null,
      broadsheet: [],
      classAverage: 0,
      passRate: 0,
      atRiskCount: 0,
      attendanceAverage: 0,
      subjectPerformance: [],
    };
  }

  const sheet = await getTeacherScoreSheet({
    classId: selectedBatch.classId,
    sessionName: selectedBatch.sessionName,
    termName: selectedBatch.termName,
  });

  return {
    ...overview,
    selectedBatch,
    sheet,
    broadsheet: sheet.broadsheet,
    ...buildSheetAnalytics(sheet),
  };
}

export async function getOwnerResultAnalytics(filters = {}, classMap = {}) {
  const data = await getHoSResultAnalytics(filters, classMap);
  const publishedBatches = data.batches.filter(batch => String(batch?.status || '') === 'published').length;
  return {
    ...data,
    campuses: data.batches.map(batch => ({
      name: batch.className,
      average: batch.classId === data.selectedBatch?.classId ? data.classAverage : 0,
      passRate: batch.classId === data.selectedBatch?.classId ? data.passRate : 0,
      attendance: batch.classId === data.selectedBatch?.classId ? data.attendanceAverage : 0,
    })),
    globalAverage: data.classAverage,
    globalPassRate: data.passRate,
    publishedBatches,
  };
}

export async function uploadPublishedResultDocuments(payload = {}) {
  return uploadResultDocuments(payload.files || [], {
    classId: payload.classId,
    sessionName: payload.sessionName,
    termName: payload.termName,
    fileStudentMap: payload.fileStudentMap ? JSON.stringify(payload.fileStudentMap) : '',
  });
}

// Upload large PDF batches one chunk after another (sequential) so very large sets — up to thousands
// of files — never go out in a single oversized request. Reports are merged and progress is reported.
export async function uploadPublishedResultDocumentsSequential(payload = {}, options = {}) {
  const files = Array.isArray(payload.files) ? payload.files : [];
  const chunkSize = Math.max(1, Number(options.chunkSize || 5));
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const fileStudentMap = payload.fileStudentMap || {};

  const merged = {
    success: true,
    hasBlockingIssues: false,
    summary: { matchedCount: 0, manualMappedCount: 0, uploadedCount: 0, skippedCount: 0, unmatchedCount: 0, failedCount: 0, missingStudentCount: 0 },
    results: [],
    missingStudents: [],
  };

  if (files.length === 0) {
    onProgress(0, 0);
    return merged;
  }

  // Adaptive throttle: if the Worker pushes back (e.g. 503 after a burst of uploads), we slow the
  // remaining chunks down so the run keeps going instead of failing the rest.
  let cooldownMs = 250;

  // Retry a chunk several times with growing backoff before giving up, so transient 503s recover
  // and one hiccup never aborts the whole run — failed files are reported and the rest keep going.
  async function uploadChunkWithRetry(chunk, chunkMap) {
    let lastError = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        return await uploadPublishedResultDocuments({
          classId: payload.classId,
          sessionName: payload.sessionName,
          termName: payload.termName,
          files: chunk,
          fileStudentMap: chunkMap,
        });
      } catch (error) {
        lastError = error;
        cooldownMs = Math.min(cooldownMs + 600, 4000);
        // eslint-disable-next-line no-await-in-loop
        if (attempt < 4) await new Promise(resolve => setTimeout(resolve, Math.min(1200 * (attempt + 1), 8000)));
      }
    }
    throw lastError || new Error('Upload failed.');
  }

  let processed = 0;
  for (let index = 0; index < files.length; index += chunkSize) {
    const chunk = files.slice(index, index + chunkSize);
    const chunkMap = {};
    chunk.forEach(file => {
      const key = `${file?.name || 'result.pdf'}::${file?.size || 0}`;
      if (fileStudentMap[key]) chunkMap[key] = fileStudentMap[key];
    });

    let report = null;
    try {
      // eslint-disable-next-line no-await-in-loop
      report = await uploadChunkWithRetry(chunk, chunkMap);
    } catch (error) {
      // Whole chunk failed after retries — mark each file failed with the reason and continue.
      const reason = (error && error.message) ? error.message : 'Upload failed after several tries. Please re-upload these files.';
      chunk.forEach(file => merged.results.push({ fileName: file?.name || 'result.pdf', status: 'error', message: reason }));
      merged.summary.failedCount += chunk.length;
      merged.hasBlockingIssues = true;
      processed += chunk.length;
      onProgress(processed, files.length);
      continue;
    }

    const summary = report?.summary || {};
    ['matchedCount', 'manualMappedCount', 'uploadedCount', 'skippedCount', 'unmatchedCount'].forEach(key => {
      merged.summary[key] += Number(summary[key] || 0);
    });
    if (Array.isArray(report?.results)) {
      merged.results.push(...report.results);
      merged.summary.failedCount += report.results.filter(result => result?.status === 'error').length;
    }
    if (report?.hasBlockingIssues) merged.hasBlockingIssues = true;
    // The backend computes missing students against persisted documents, so the latest chunk's
    // list reflects who is still outstanding after everything uploaded so far.
    if (Array.isArray(report?.missingStudents)) {
      merged.missingStudents = report.missingStudents;
      merged.summary.missingStudentCount = report.missingStudents.length;
    }

    processed += chunk.length;
    onProgress(processed, files.length);

    // Breather between chunks (grows if the server pushed back) so sustained uploads don't 503.
    if (index + chunkSize < files.length) {
      const waitMs = cooldownMs;
      // eslint-disable-next-line no-await-in-loop
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }

  merged.success = !merged.hasBlockingIssues;
  return merged;
}