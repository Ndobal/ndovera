function clampNumber(value, min, max) {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric)) return min;
  return Math.max(min, Math.min(max, numeric));
}

export function resolveResultScoreModel(settings = {}) {
  const configuredCa = Number(settings?.metadata?.caMaxScore);
  const configuredExam = Number(settings?.metadata?.examMaxScore);
  const caMaxScore = Number.isFinite(configuredCa) && configuredCa > 0 ? clampNumber(configuredCa, 1, 99) : 40;
  const examMaxScore = Number.isFinite(configuredExam) && configuredExam > 0 ? clampNumber(configuredExam, 1, 99) : 60;

  return {
    caMaxScore,
    examMaxScore,
    totalMaxScore: caMaxScore + examMaxScore,
  };
}

function sortedGradingScale(gradingScale = []) {
  return [...(Array.isArray(gradingScale) ? gradingScale : [])]
    .map(entry => ({
      minScore: Number(entry?.minScore || 0),
      grade: String(entry?.grade || '').trim(),
      remark: String(entry?.remark || '').trim(),
    }))
    .filter(entry => entry.grade)
    .sort((left, right) => right.minScore - left.minScore);
}

export function computeGrade(total, gradingScale = []) {
  const orderedScale = sortedGradingScale(gradingScale);
  // Below every band: the lowest band (as the server does), never a blank or "Pending".
  const match = orderedScale.find(entry => Number(total || 0) >= entry.minScore) || orderedScale[orderedScale.length - 1];
  return match?.grade || '';
}

export function computeRemark(total, gradingScale = []) {
  const orderedScale = sortedGradingScale(gradingScale);
  const match = orderedScale.find(entry => Number(total || 0) >= entry.minScore) || orderedScale[orderedScale.length - 1];
  return match?.remark || '';
}

/** Each part keeps its own key even when two share a name ("C.A." twice → ca, ca_2), as on the server. */
export function uniqueComponentKeys(components = []) {
  const used = new Set();
  return components.map(component => {
    let key = component.key;
    for (let n = 2; used.has(key); n += 1) key = `${component.key}_${n}`;
    used.add(key);
    return key === component.key ? component : { ...component, key };
  });
}

export function normalizeCaComponentDefinitions(settings = {}) {
  const scoreModel = resolveResultScoreModel(settings);
  return uniqueComponentKeys((Array.isArray(settings?.metadata?.caComponents) ? settings.metadata.caComponents : [])
    .map((component, index) => ({
      key: String(component?.key || component?.label || `ca_${index + 1}`)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || `ca_${index + 1}`,
      label: String(component?.label || component?.key || `CA ${index + 1}`).trim(),
      maxScore: clampNumber(component?.maxScore, 1, scoreModel.caMaxScore),
    }))
    .filter(component => component.label));
}

/**
 * The parts of a saved score still empty ('exam' and C.A. component keys). Rows saved before
 * empty parts were kept say nothing, so there a 0 counts as not entered (type 0 to keep a real 0).
 */
export function entryBlankParts(entry, componentKeys = []) {
  const caKeys = componentKeys.length ? componentKeys : ['ca'];
  if (!entry || entry.placeholder) return [...caKeys, 'exam'];
  if (Array.isArray(entry.blankParts)) return entry.blankParts.map(String);
  const caZero = Number(entry.caScore || 0) === 0 && Object.values(entry.caComponents || {}).every(value => Number(value || 0) === 0);
  return [...(caZero ? caKeys : []), ...(Number(entry.examScore || 0) === 0 ? ['exam'] : [])];
}

/** The parts still empty once what was typed is counted: a typed box (even 0) is entered; a cleared box is empty. */
export function rowBlankParts(blank = [], typed = {}) {
  const typedKeys = Object.keys(typed || {});
  return [...new Set([...(blank || []), ...typedKeys])]
    .filter(key => (typedKeys.includes(key) ? String(typed[key] ?? '').trim() === '' : true));
}

function normalizeCaComponentScores(value = {}, definitions = [], fallbackCa = 0, caMaxScore = 40) {
  if (!definitions.length) return {};

  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const normalized = Object.fromEntries(definitions.map(component => [
    component.key,
    clampNumber(source?.[component.key], 0, component.maxScore),
  ]));
  const hasAny = Object.values(normalized).some(score => Number(score || 0) > 0);

  if (!hasAny && Number(fallbackCa || 0) > 0) {
    let remaining = clampNumber(fallbackCa, 0, caMaxScore);
    definitions.forEach(component => {
      const allocated = clampNumber(Math.min(remaining, component.maxScore), 0, component.maxScore);
      normalized[component.key] = allocated;
      remaining -= allocated;
    });
  }

  return normalized;
}

function computeCaFromComponents(scores = {}, definitions = [], fallbackCa = 0, caMaxScore = 40) {
  if (!definitions.length) return clampNumber(fallbackCa, 0, caMaxScore);
  return clampNumber(
    definitions.reduce((sum, component) => sum + Number(scores?.[component.key] || 0), 0),
    0,
    caMaxScore,
  );
}

function normalizeStudentProfile(profile = {}) {
  return {
    attendanceRate: clampNumber(profile?.attendanceRate, 0, 100),
    affective: profile?.affective && typeof profile.affective === 'object' ? profile.affective : {},
    ratings: profile?.ratings && typeof profile.ratings === 'object' ? profile.ratings : {},
    teacherRemark: String(profile?.teacherRemark || ''),
    principalRemark: String(profile?.principalRemark || ''),
    promotionStatus: String(profile?.promotionStatus || ''),
    // Report-card extras: physical development, attendance figures, page-2 answers.
    extra: profile?.extra && typeof profile.extra === 'object' ? profile.extra : {},
  };
}

function buildTeacherBroadsheet(students = []) {
  return [...students]
    .sort((left, right) => right.average - left.average || left.name.localeCompare(right.name))
    .map((student, index) => ({
      rank: index + 1,
      studentId: student.id,
      studentName: student.name,
      className: student.className,
      attendance: clampNumber(student.profile?.attendanceRate, 0, 100),
      average: student.average,
      grade: student.grade,
    }));
}

export function recomputeTeacherSheet(sheet = {}) {
  const gradingScale = Array.isArray(sheet?.settings?.gradingScale) ? sheet.settings.gradingScale : [];
  const scoreModel = resolveResultScoreModel(sheet?.settings);
  const caComponentDefinitions = normalizeCaComponentDefinitions(sheet?.settings);
  const students = (Array.isArray(sheet?.students) ? sheet.students : []).map(student => {
    const rows = (Array.isArray(student?.rows) ? student.rows : [])
      .map(row => {
        // Once a C.A. box is typed into, the boxes are the score: an old total is never spread back
        // across them (clearing every box would otherwise refill the 1st and spill into the 2nd).
        const typedCa = caComponentDefinitions.some(component => Object.prototype.hasOwnProperty.call(row?.typed || {}, component.key));
        const fallbackCa = typedCa ? 0 : row?.ca;
        const caComponents = normalizeCaComponentScores(row?.caComponents, caComponentDefinitions, fallbackCa, scoreModel.caMaxScore);
        const ca = computeCaFromComponents(caComponents, caComponentDefinitions, fallbackCa, scoreModel.caMaxScore);
        const exam = clampNumber(row?.exam, 0, scoreModel.examMaxScore);
        const total = clampNumber(ca + exam, 0, scoreModel.totalMaxScore);
        return {
          ...row,
          caComponents,
          ca,
          exam,
          rawTotal: total,
          total,
          grade: computeGrade(total, gradingScale),
          remark: computeRemark(total, gradingScale),
        };
      })
      .sort((left, right) => String(left?.subjectName || '').localeCompare(String(right?.subjectName || '')));

    const average = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.total, 0) / rows.length) : 0;

    return {
      ...student,
      average,
      grade: computeGrade(average, gradingScale),
      rows,
      profile: normalizeStudentProfile(student?.profile),
    };
  });

  return {
    ...sheet,
    students,
    broadsheet: buildTeacherBroadsheet(students),
  };
}

/**
 * Promotion belongs on the last term's result only: false for a first or second term,
 * true for the third (and for a term whose name says neither).
 */
export function termPromotes(termName) {
  const text = String(termName || '').toLowerCase();
  return !(/\b(first|1st|second|2nd)\b|term\s*[12]\b|\b[12]\s*term/.test(text));
}

export function normalizePublication(publication) {
  const payload = publication?.payload && typeof publication.payload === 'object' ? publication.payload : null;
  const summary = payload?.summary && typeof payload.summary === 'object' ? payload.summary : {};
  return {
    id: String(publication?.id || `${publication?.sessionName || 'session'}_${publication?.termName || 'term'}`),
    sessionName: String(publication?.sessionName || payload?.sessionName || ''),
    termName: String(publication?.termName || payload?.termName || ''),
    label: `${payload?.termName || publication?.termName || 'Term'} • ${payload?.sessionName || publication?.sessionName || 'Session'}`,
    publishedAt: publication?.publishedAt || publication?.updatedAt || '',
    payload,
    student: payload?.student || null,
    summary,
    subjects: Array.isArray(payload?.subjects) ? payload.subjects : [],
    affective: Array.isArray(payload?.affective) ? payload.affective : [],
    ratings: Array.isArray(payload?.ratings) ? payload.ratings : [],
  };
}

/**
 * One row per subject the student has a score in, plus an empty row for every
 * subject this user may fill in (unless the student was removed from it), so a
 * subject teacher can start entering scores before any exist. Rows outside the
 * user's subjects stay visible but read-only, and a row overridden by someone
 * of higher standing is read-only too.
 */
function buildSubjectRows(entries = [], gradingScale = [], settings = {}, context = {}) {
  const scoreModel = resolveResultScoreModel(settings);
  const caComponentDefinitions = normalizeCaComponentDefinitions(settings);
  const editableSubjects = Array.isArray(context.editableSubjects) ? context.editableSubjects : [];
  const editableIds = new Set(editableSubjects.map(subject => String(subject?.id || '')));
  const myRank = Number(context.overrideRank || 0);
  const excluded = context.excludedSubjectIds || new Set();
  // A subject the student does not take is off their sheet, even where a score was typed (kept).
  const byId = new Map(entries
    .filter(entry => !excluded.has(String(entry?.subjectId || '')))
    .map(entry => [String(entry?.subjectId || ''), entry]));
  editableSubjects.forEach(subject => {
    const subjectId = String(subject?.id || '');
    if (byId.has(subjectId) || (context.excludedSubjectIds || new Set()).has(subjectId)) return;
    byId.set(subjectId, { subjectId, subjectName: String(subject?.name || ''), caComponents: {}, caScore: 0, examScore: 0, placeholder: true });
  });

  return [...byId.values()]
    .map(entry => {
      const caComponents = normalizeCaComponentScores(entry?.caComponents, caComponentDefinitions, entry?.caScore, scoreModel.caMaxScore);
      const ca = computeCaFromComponents(caComponents, caComponentDefinitions, entry?.caScore, scoreModel.caMaxScore);
      const exam = clampNumber(entry?.examScore, 0, scoreModel.examMaxScore);
      const total = clampNumber(ca + exam, 0, scoreModel.totalMaxScore);
      const subjectId = String(entry?.subjectId || '');
      const overrideRank = Number(entry?.overrideRank || 0);
      const heldAbove = overrideRank > myRank;
      return {
        subjectId,
        subjectName: String(entry?.subjectName || ''),
        caComponents,
        ca,
        exam,
        rawTotal: total,
        total,
        grade: computeGrade(total, gradingScale),
        remark: computeRemark(total, gradingScale),
        editable: editableIds.has(subjectId) && !heldAbove,
        heldAbove,
        // No saved score yet: still to be entered (and never frozen by a submission).
        missing: Boolean(entry?.placeholder),
        // Boxes left empty: shown empty, and the sheet cannot be submitted until they are filled.
        blank: entryBlankParts(entry, caComponentDefinitions.map(component => component.key)),
        override: overrideRank > 0 ? {
          rank: overrideRank,
          name: String(entry?.overrideName || ''),
          role: String(entry?.overrideRole || ''),
          at: entry?.overrideAt || '',
        } : null,
      };
    })
    .sort((left, right) => left.subjectName.localeCompare(right.subjectName));
}

export function normalizeTeacherSheetResponse(data = {}) {
  const gradingScale = Array.isArray(data?.settings?.gradingScale) ? data.settings.gradingScale : [];
  const profileMap = new Map((Array.isArray(data?.profiles) ? data.profiles : []).map(profile => [String(profile?.studentId || ''), profile]));
  const entryMap = new Map();

  (Array.isArray(data?.entries) ? data.entries : []).forEach(entry => {
    const studentId = String(entry?.studentId || '');
    if (!entryMap.has(studentId)) entryMap.set(studentId, []);
    entryMap.get(studentId).push(entry);
  });

  const editableSubjects = Array.isArray(data?.subjects) ? data.subjects : [];
  const caSubmissions = Array.isArray(data?.caSubmissions) ? data.caSubmissions : [];
  // Scores handed in (and not returned) are frozen for their teacher. The class teacher can
  // still correct subjects submitted to them; the HoS/Owner may correct anything, with a reason.
  const frozenBySubject = new Map();
  const viewerRank = Number(data?.permissions?.overrideRank || 0);
  if (!data?.permissions?.canEditApprovedCa) {
    caSubmissions.filter(item => item.status !== 'returned' && !(viewerRank >= 1 && item.status === 'submitted')).forEach(item => {
      const keys = frozenBySubject.get(item.subjectId) || new Set();
      keys.add(item.componentKey);
      frozenBySubject.set(item.subjectId, keys);
    });
  }
  const exclusions = data?.exclusions && typeof data.exclusions === 'object' ? data.exclusions : {};
  const overrideRank = Number(data?.permissions?.overrideRank || 0);
  // After the class hand-in only students first scored since then (new to the class) stay open.
  const handedIn = String(data?.batch?.status || '') === 'submitted';
  const handInAt = String(data?.batch?.submittedAt || '');
  const scoredBeforeHandIn = new Set((Array.isArray(data?.entries) ? data.entries : [])
    .filter(entry => !handInAt || String(entry?.updatedAt || '') <= handInAt)
    .map(entry => String(entry?.studentId || '')));

  const students = (Array.isArray(data?.students) ? data.students : []).map(student => {
    const studentId = String(student?.id || '');
    const excludedSubjectIds = new Set(Object.entries(exclusions)
      .filter(([, studentIds]) => Array.isArray(studentIds) && studentIds.map(String).includes(studentId))
      .map(([subjectId]) => subjectId));
    const rows = buildSubjectRows(entryMap.get(studentId) || [], gradingScale, data?.settings || {}, { editableSubjects, excludedSubjectIds, overrideRank })
      .map(row => ({ ...row, frozenKeys: row.missing ? [] : [...(frozenBySubject.get(row.subjectId) || [])] }));
    const late = handedIn && !scoredBeforeHandIn.has(studentId);
    const average = rows.length ? Math.round(rows.reduce((sum, row) => sum + row.total, 0) / rows.length) : 0;
    const profile = profileMap.get(studentId) || {};
    return {
      id: studentId,
      name: String(student?.name || ''),
      email: String(student?.email || ''),
      displayId: String(student?.displayId || ''),
      classId: String(student?.classId || data?.classroom?.id || ''),
      className: String(student?.className || data?.classroom?.className || ''),
      status: String(student?.status || 'active'),
      average,
      grade: computeGrade(average, gradingScale),
      late,
      // Subjects this student does not take (shown with a "Put back" button).
      excludedSubjects: [...excludedSubjectIds].map(subjectId => ({
        subjectId,
        subjectName: String(editableSubjects.find(subject => String(subject?.id || '') === subjectId)?.name
          || (entryMap.get(studentId) || []).find(entry => String(entry?.subjectId || '') === subjectId)?.subjectName || 'Subject'),
      })),
      rows: handedIn && !late ? rows.map(row => ({ ...row, editable: false, lockedByHandIn: true })) : rows,
      profile: normalizeStudentProfile(profile),
    };
  });

  const batchStatus = String(data?.batch?.status || 'draft');
  return recomputeTeacherSheet({
    mode: data?.mode === 'practice' ? 'practice' : 'live',
    practice: data?.practice || { available: true, reason: '', sampleRoster: false },
    examPeriod: data?.examPeriod || { status: 'none' },
    currentPeriod: data?.currentPeriod || null,
    classId: String(data?.classroom?.id || ''),
    classroom: data?.classroom || {},
    period: data?.period || {},
    settings: data?.settings || {},
    // The report card this term uses: its layout and the page 2 the teacher fills in.
    reportCard: data?.reportCard || null,
    // Per student: times opened, attendance, days absent, age, next term (from the school's records).
    reportDetails: data?.reportDetails && typeof data.reportDetails === 'object' ? data.reportDetails : {},
    templates: Array.isArray(data?.templates) ? data.templates : [],
    configurationReady: Boolean(data?.configurationReady),
    configurationError: String(data?.configurationError || ''),
    permissions: data?.permissions || {},
    subjects: Array.isArray(data?.subjects) ? data.subjects : [],
    exclusions,
    caSubmissions,
    batch: data?.batch || {},
    status: batchStatus,
    published: batchStatus === 'published',
    publishedAt: data?.batch?.publishedAt || '',
    hosApproved: batchStatus === 'published',
    hosApprovedAt: data?.batch?.approvedAt || data?.batch?.publishedAt || '',
    hosApprovedBy: String(data?.batch?.approvedBy || ''),
    submitted: batchStatus === 'submitted',
    submittedAt: data?.batch?.submittedAt || '',
    // The class approved by the HoS or Owner (handed in, waiting to be published).
    classApprovedAt: batchStatus === 'submitted' ? (data?.batch?.approvedAt || '') : '',
    classApprovedBy: batchStatus === 'submitted' ? String(data?.batch?.approvedBy || '') : '',
    scheduledHandInAt: data?.batch?.scheduledHandInAt || '',
    scheduledHandInName: String(data?.batch?.scheduledHandInName || ''),
    handInNote: String(data?.batch?.handInNote || ''),
    missingScores: Array.isArray(data?.missingScores) ? data.missingScores : [],
    missingCount: Number(data?.missingCount || 0),
    students,
    broadsheet: [],
  });
}

export function buildEntryPayload(sheet = {}, { studentIds = null, touched = null } = {}) {
  const scoreModel = resolveResultScoreModel(sheet?.settings);
  return (Array.isArray(sheet?.students) ? sheet.students : [])
    .filter(student => !studentIds || studentIds.includes(student.id))
    .flatMap(student =>
      // With `touched`, only the subjects typed into are sent: the other subjects on this copy of
      // the sheet may be out of date (opened earlier, offline, or another teacher saved since), and
      // sending them would write the old scores back over the newer ones.
      (Array.isArray(student?.rows) ? student.rows : []).filter(row => row.editable !== false && (!touched || touched.has(`${student.id}::${row.subjectId}`))).map(row => ({
        studentId: student.id,
        subjectId: row.subjectId,
        caComponents: row.caComponents || {},
        caScore: clampNumber(row.ca, 0, scoreModel.caMaxScore),
        examScore: clampNumber(row.exam, 0, scoreModel.examMaxScore),
        entered: touched ? true : undefined,
        blankParts: rowBlankParts(row.blank, row.typed),
      }))
    );
}

export function buildProfilePayload(sheet = {}) {
  return (Array.isArray(sheet?.students) ? sheet.students : []).map(student => ({
    studentId: student.id,
    attendanceRate: clampNumber(student?.profile?.attendanceRate, 0, 100),
    affective: student?.profile?.affective || {},
    ratings: student?.profile?.ratings || {},
    teacherRemark: String(student?.profile?.teacherRemark || ''),
    principalRemark: String(student?.profile?.principalRemark || ''),
    promotionStatus: String(student?.profile?.promotionStatus || ''),
    extra: student?.profile?.extra || {},
  }));
}

export function normalizeResultRecordsResponse(data = {}) {
  const publications = (Array.isArray(data?.publications) ? data.publications : []).map(normalizePublication);
  return {
    role: String(data?.role || ''),
    students: Array.isArray(data?.students) ? data.students : [],
    activeStudentId: String(data?.activeStudentId || publications[0]?.student?.id || ''),
    lockedByFees: Boolean(data?.lockedByFees),
    feeStatus: String(data?.feeStatus || ''),
    publications,
    documents: Array.isArray(data?.documents) ? data.documents : [],
    activeRecord: publications[0] || null,
  };
}

export function buildSheetAnalytics(sheet = {}) {
  const broadsheet = Array.isArray(sheet?.broadsheet) ? sheet.broadsheet : [];
  const rows = (Array.isArray(sheet?.students) ? sheet.students : []).flatMap(student => student.rows || []);
  const subjectTotals = new Map();

  rows.forEach(row => {
    if (!subjectTotals.has(row.subjectName)) subjectTotals.set(row.subjectName, []);
    subjectTotals.get(row.subjectName).push(Number(row.total || 0));
  });

  return {
    classAverage: broadsheet.length ? Math.round(broadsheet.reduce((sum, row) => sum + Number(row.average || 0), 0) / broadsheet.length) : 0,
    passRate: rows.length ? Math.round((rows.filter(row => Number(row.total || 0) >= 50).length / rows.length) * 100) : 0,
    atRiskCount: broadsheet.filter(row => Number(row.average || 0) < 50).length,
    attendanceAverage: broadsheet.length ? Math.round(broadsheet.reduce((sum, row) => sum + Number(row.attendance || 0), 0) / broadsheet.length) : 0,
    subjectPerformance: [...subjectTotals.entries()]
      .map(([subject, totals]) => ({
        subject,
        average: totals.length ? Math.round(totals.reduce((sum, value) => sum + value, 0) / totals.length) : 0,
      }))
      .sort((left, right) => right.average - left.average),
  };
}

export function normalizeOverviewResponse(data = {}, classMap = {}) {
  const batches = (Array.isArray(data?.batches) ? data.batches : []).map(batch => ({
    ...batch,
    className: classMap[String(batch?.classId || '')] || String(batch?.classId || ''),
    label: `${classMap[String(batch?.classId || '')] || String(batch?.classId || 'Class')} • ${batch?.sessionName || 'Session'} • ${batch?.termName || 'Term'}`,
  }));

  return {
    settings: data?.settings || {},
    templates: Array.isArray(data?.templates) ? data.templates : [],
    suggestedSettings: data?.suggestedSettings || {},
    configurationReady: Boolean(data?.configurationReady),
    configurationError: String(data?.configurationError || ''),
    batches,
    recentDocuments: Array.isArray(data?.recentDocuments) ? data.recentDocuments : [],
    canManageSettings: Boolean(data?.canManageSettings),
    canPublish: Boolean(data?.canPublish),
    canUploadDocuments: Boolean(data?.canUploadDocuments),
  };
}
/** Why a typed score cannot be kept ('' when it can): above the most allowed, below 0, or not a number. */
export function scoreEntryProblem(text, max) {
  const value = String(text ?? '').trim();
  if (value === '') return '';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 'Not a number';
  if (numeric < 0) return 'Cannot be below 0';
  if (numeric > Number(max)) return `The most is ${max}`;
  return '';
}

/**
 * Every score typed on the sheet that is out of range. The box keeps what the teacher typed
 * (it is never cut down to the maximum behind their back); such a score is not saved and the
 * sheet cannot be handed in until it is corrected.
 */
export function findScoreEntryProblems(sheet = {}) {
  const scoreModel = resolveResultScoreModel(sheet?.settings);
  const components = normalizeCaComponentDefinitions(sheet?.settings);
  const problems = [];
  (Array.isArray(sheet?.students) ? sheet.students : []).forEach(student => {
    (student?.rows || []).forEach(row => {
      Object.entries(row?.typed || {}).forEach(([key, text]) => {
        const component = components.find(item => item.key === key);
        const max = key === 'exam' ? scoreModel.examMaxScore : component?.maxScore;
        if (max === undefined) return;
        const problem = scoreEntryProblem(text, max);
        if (problem) problems.push({ studentId: student.id, studentName: student.name, subjectName: row.subjectName, label: key === 'exam' ? 'Exam' : component.label, value: String(text), max, problem });
      });
    });
  });
  return problems;
}

/**
 * A student's attendance for the term from three counts: times school opened, times present,
 * times absent. A typed count wins over the register's (`auto`); a missing present or absent
 * count is worked out from the other two. Percentage = present ÷ opened × 100 (one decimal).
 */
export function attendanceFigures(extra = {}, auto = {}) {
  const pick = key => (String(extra?.[key] ?? '').trim() !== '' ? extra[key] : auto?.[key]);
  const count = value => {
    const text = String(value ?? '').trim();
    if (!text) return null;
    const number = Number(text);
    return Number.isInteger(number) && number >= 0 ? number : NaN;
  };
  const opened = count(pick('timesOpened'));
  let present = count(pick('daysPresent'));
  let absent = count(pick('daysAbsent'));
  if ([opened, present, absent].some(Number.isNaN)) return { opened, present, absent, percent: null, problem: 'Enter whole numbers only.' };
  if (present === null && opened !== null && absent !== null) present = opened - absent;
  if (absent === null && opened !== null && present !== null) absent = opened - present;
  let problem = '';
  if (opened === 0) problem = 'Times school opened must be more than 0.';
  else if (opened !== null && present !== null && present > opened) problem = 'Times present cannot be more than times school opened.';
  else if (opened !== null && present !== null && present < 0) problem = 'Times absent cannot be more than times school opened.';
  else if (opened !== null && present !== null && absent !== null && present + absent !== opened) problem = `Present (${present}) and absent (${absent}) add up to ${present + absent}, but school opened ${opened} times.`;
  const percent = !problem && opened && present !== null ? Math.round((present / opened) * 1000) / 10 : null;
  return { opened, present, absent, percent, problem };
}
