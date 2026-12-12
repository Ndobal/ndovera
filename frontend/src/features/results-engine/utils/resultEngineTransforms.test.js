import { attendanceFigures, buildEntryPayload, entryBlankParts, findScoreEntryProblems, normalizeCaComponentDefinitions, normalizeTeacherSheetResponse, recomputeTeacherSheet, rowBlankParts, scoreEntryProblem, termPromotes, uniqueComponentKeys } from './resultEngineTransforms';

const settings = {
  gradingScale: [{ minScore: 70, grade: 'A' }, { minScore: 0, grade: 'F' }],
  metadata: { caMaxScore: 40, examMaxScore: 60, caComponents: [{ key: 'ca1', label: 'CA 1', maxScore: 20 }, { key: 'ca2', label: 'CA 2', maxScore: 20 }] },
};

test('a subject teacher gets an empty row to fill for each of their subjects before any score exists', () => {
  const sheet = normalizeTeacherSheetResponse({
    classroom: { id: 'ss2a' },
    settings,
    permissions: { overrideRank: 0 },
    subjects: [{ id: 'phy', name: 'Physics' }],
    exclusions: { phy: ['s-2'] },
    students: [{ id: 's-1', name: 'Ada' }, { id: 's-2', name: 'Bola' }],
    entries: [{ studentId: 's-1', subjectId: 'math', subjectName: 'Mathematics', caScore: 30, examScore: 40 }],
  });
  const [ada, bola] = sheet.students;
  expect(ada.rows.map(row => [row.subjectName, row.editable])).toEqual([['Mathematics', false], ['Physics', true]]);
  expect(bola.rows).toEqual([]);
  expect(buildEntryPayload(sheet).map(row => [row.studentId, row.subjectId])).toEqual([['s-1', 'phy']]);
});

test('a row overridden from higher up is read-only and carries who overrode it', () => {
  const sheet = normalizeTeacherSheetResponse({
    classroom: { id: 'ss2a' },
    settings,
    permissions: { overrideRank: 1 },
    subjects: [{ id: 'phy', name: 'Physics' }],
    students: [{ id: 's-1', name: 'Ada' }],
    entries: [{ studentId: 's-1', subjectId: 'phy', subjectName: 'Physics', caScore: 30, examScore: 40, overrideRank: 2, overrideName: 'Mrs Bello' }],
  });
  const [row] = sheet.students[0].rows;
  expect(row.editable).toBe(false);
  expect(row.heldAbove).toBe(true);
  expect(row.override).toMatchObject({ rank: 2, name: 'Mrs Bello' });
  expect(buildEntryPayload(sheet)).toEqual([]);
});

test('after the class hand-in only students first scored since then can be edited; the class teacher can correct submitted subjects', () => {
  const data = {
    classroom: { id: 'jss1' },
    settings,
    permissions: { overrideRank: 1 },
    subjects: [{ id: 'm1', name: 'Mathematics' }],
    batch: { status: 'submitted', submittedAt: '2026-10-16T10:00:00.000Z' },
    caSubmissions: [{ subjectId: 'm1', componentKey: 'all', status: 'submitted' }],
    students: [{ id: 's-1', name: 'Ada' }, { id: 's-3', name: 'Chidi' }],
    entries: [{ studentId: 's-1', subjectId: 'm1', subjectName: 'Mathematics', caScore: 30, examScore: 40, updatedAt: '2026-10-16T09:00:00.000Z' }],
  };
  const [ada, chidi] = normalizeTeacherSheetResponse(data).students;
  expect([ada.late, ada.rows[0].editable, ada.rows[0].lockedByHandIn]).toEqual([false, false, true]);
  expect([chidi.late, chidi.rows[0].editable, chidi.rows[0].missing]).toEqual([true, true, true]);
  // Before the hand-in, the class teacher's rows are not frozen by the subject teacher's submission.
  const draft = normalizeTeacherSheetResponse({ ...data, batch: { status: 'draft' } });
  expect(draft.students[0].rows[0].frozenKeys).toEqual([]);
  const subjectTeacher = normalizeTeacherSheetResponse({ ...data, batch: { status: 'draft' }, permissions: { overrideRank: 0 } });
  expect(subjectTeacher.students[0].rows[0].frozenKeys).toEqual(['all']);
  // A typed zero is sent as entered.
  const rows = buildEntryPayload(draft, { studentIds: ['s-3'], touched: new Set(['s-3::m1']) });
  expect(rows).toEqual([expect.objectContaining({ studentId: 's-3', subjectId: 'm1', entered: true })]);
});

describe('a score typed above the maximum is kept as typed and flagged, never cut down', () => {
  const settings = { metadata: { caMaxScore: 40, examMaxScore: 60, caComponents: [{ key: 'ca1', label: 'CA 1', maxScore: 20 }, { key: 'ca2', label: 'CA 2', maxScore: 20 }] } };

  test('scoreEntryProblem names what is wrong', () => {
    expect(scoreEntryProblem('8', 20)).toBe('');
    expect(scoreEntryProblem('', 20)).toBe('');
    expect(scoreEntryProblem('20', 20)).toBe('');
    expect(scoreEntryProblem('28', 20)).toBe('The most is 20');
    expect(scoreEntryProblem('-1', 20)).toBe('Cannot be below 0');
  });

  test('the sheet lists every out-of-range score, and a corrected one drops off', () => {
    const sheet = { settings, students: [{ id: 's1', name: 'Ada', rows: [{ subjectId: 'm', subjectName: 'Mathematics', typed: { ca1: '28', ca2: '8', exam: '61' } }] }] };
    expect(findScoreEntryProblems(sheet).map(problem => `${problem.label}:${problem.value}`)).toEqual(['CA 1:28', 'Exam:61']);
    sheet.students[0].rows[0].typed = { ca1: '8', ca2: '8', exam: '60' };
    expect(findScoreEntryProblems(sheet)).toEqual([]);
  });
});

test('attendance figures: present ÷ times school opened × 100, the missing count worked out, mistakes named', () => {
  expect(attendanceFigures({ timesOpened: '108', daysPresent: '106' })).toMatchObject({ percent: 98.1, absent: 2, problem: '' });
  expect(attendanceFigures({ timesOpened: '100', daysAbsent: '25' })).toMatchObject({ present: 75, percent: 75 });
  expect(attendanceFigures({}, { timesOpened: '60', daysPresent: '60' }).percent).toBe(100);
  expect(attendanceFigures({ daysPresent: '50' }, { timesOpened: '60', daysPresent: '58' }).percent).toBe(83.3);
  expect(attendanceFigures({ timesOpened: '60', daysPresent: '61' }).problem).toMatch(/cannot be more/);
  expect(attendanceFigures({ timesOpened: '60', daysPresent: '50', daysAbsent: '5' }).problem).toMatch(/add up to 55/);
  expect(attendanceFigures({ timesOpened: '0', daysPresent: '0' }).percent).toBeNull();
  expect(attendanceFigures({}).percent).toBeNull();
});

test('an empty C.A. or exam box is sent as empty, a typed 0 as entered, and old rows with a 0 exam count as empty', () => {
  const settings = { metadata: { caComponents: [{ key: 'ca1', label: 'CA 1', maxScore: 20 }, { key: 'ca2', label: 'CA 2', maxScore: 20 }] } };
  expect(entryBlankParts(null, ['ca1', 'ca2'])).toEqual(['ca1', 'ca2', 'exam']);
  expect(entryBlankParts({ caScore: 30, caComponents: { ca1: 15, ca2: 15 }, examScore: 0 }, ['ca1', 'ca2'])).toEqual(['exam']);
  expect(entryBlankParts({ caScore: 30, examScore: 0, blankParts: [] }, ['ca1', 'ca2'])).toEqual([]);
  expect(rowBlankParts(['ca1', 'ca2', 'exam'], { ca1: '12', ca2: '0' })).toEqual(['exam']);
  expect(rowBlankParts([], { exam: '' })).toEqual(['exam']);
  const sheet = { settings, students: [{ id: 's1', rows: [{ subjectId: 'm', ca: 12, exam: 0, caComponents: { ca1: 12 }, blank: ['ca2', 'exam'], typed: { ca2: '0' } }] }] };
  expect(buildEntryPayload(sheet)[0].blankParts).toEqual(['exam']);
});

test('only the last term of the session shows promotion', () => {
  expect(['First Term', '1st term', 'Second Term', 'Term 2'].map(termPromotes)).toEqual([false, false, false, false]);
  expect(['Third Term', '3rd Term', 'Term 3'].map(termPromotes)).toEqual([true, true, true]);
});

describe('two C.A. parts with the same name stay two parts (Nony Academy: typing the 1st C.A. filled the 2nd)', () => {
  const twin = { ...settings, metadata: { ...settings.metadata, caComponents: [{ label: 'C.A.', maxScore: 20 }, { label: 'C.A', maxScore: 20 }] } };

  test('each part gets its own key', () => {
    expect(normalizeCaComponentDefinitions(twin).map(part => part.key)).toEqual(['c_a', 'c_a_2']);
    expect(uniqueComponentKeys([{ key: 'ca' }, { key: 'ca_2' }, { key: 'ca' }]).map(part => part.key)).toEqual(['ca', 'ca_2', 'ca_3']);
  });

  test('a score typed in the 1st part is not in the 2nd', () => {
    const sheet = normalizeTeacherSheetResponse({ classroom: { id: 'jss1' }, settings: twin, permissions: { overrideRank: 0 }, subjects: [{ id: 'm1', name: 'Mathematics' }], students: [{ id: 's-1', name: 'Ada' }], entries: [] });
    const [key1, key2] = normalizeCaComponentDefinitions(twin).map(part => part.key);
    const typed = recomputeTeacherSheet({ ...sheet, students: sheet.students.map(student => ({ ...student, rows: student.rows.map(row => ({ ...row, typed: { [key1]: '12' }, caComponents: { ...row.caComponents, [key1]: 12 } })) })) });
    expect(typed.students[0].rows[0].caComponents).toEqual({ [key1]: 12, [key2]: 0 });
  });
});

test('clearing every C.A. box does not spread the old total back into the boxes', () => {
  const sheet = normalizeTeacherSheetResponse({ classroom: { id: 'jss1' }, settings, permissions: { overrideRank: 0 }, subjects: [{ id: 'm1', name: 'Mathematics' }], students: [{ id: 's-1', name: 'Ada' }], entries: [{ studentId: 's-1', subjectId: 'm1', subjectName: 'Mathematics', caComponents: { ca1: 18, ca2: 10 }, caScore: 28, examScore: 40 }] });
  const cleared = recomputeTeacherSheet({ ...sheet, students: sheet.students.map(student => ({ ...student, rows: student.rows.map(row => ({ ...row, typed: { ca1: '', ca2: '' }, caComponents: { ca1: 0, ca2: 0 } })) })) });
  expect(cleared.students[0].rows[0]).toMatchObject({ caComponents: { ca1: 0, ca2: 0 }, ca: 0 });
});

test('a save sends only the subjects typed into, never the rest of an out-of-date copy', () => {
  const sheet = normalizeTeacherSheetResponse({ classroom: { id: 'jss1' }, settings, permissions: { overrideRank: 1 }, subjects: [{ id: 'm1', name: 'Mathematics' }, { id: 'e1', name: 'English' }], students: [{ id: 's-1', name: 'Ada' }], entries: [] });
  const rows = buildEntryPayload(sheet, { studentIds: ['s-1'], touched: new Set(['s-1::e1']) });
  expect(rows.map(row => row.subjectId)).toEqual(['e1']);
  // A student changed only in their behaviour record sends no score rows.
  expect(buildEntryPayload(sheet, { studentIds: ['s-1'], touched: new Set() })).toEqual([]);
});
