import { overlayWaitingSaves } from './resultEngineService';
import { normalizeTeacherSheetResponse } from '../utils/resultEngineTransforms';

const settings = {
  gradingScale: [{ minScore: 70, grade: 'A' }, { minScore: 0, grade: 'F' }],
  metadata: { caMaxScore: 40, examMaxScore: 60, caComponents: [{ key: 'ca1', label: 'CA 1', maxScore: 20 }, { key: 'ca2', label: 'CA 2', maxScore: 20 }] },
};

test('scores saved offline and not yet sent show on a sheet fetched before the outbox sent them', () => {
  const sheet = normalizeTeacherSheetResponse({ classroom: { id: 'jss1' }, settings, permissions: { overrideRank: 0 }, subjects: [{ id: 'm1', name: 'Mathematics' }, { id: 'e1', name: 'English' }], students: [{ id: 's-1', name: 'Ada' }], entries: [] });
  const waiting = [{ status: 'queued', payload: { entries: { classId: 'jss1', rows: [{ studentId: 's-1', subjectId: 'm1', caComponents: { ca1: 15, ca2: 12 }, caScore: 27, examScore: 50, blankParts: [] }] } } }];
  const shown = overlayWaitingSaves(sheet, waiting);
  const maths = shown.students[0].rows.find(row => row.subjectId === 'm1');
  const english = shown.students[0].rows.find(row => row.subjectId === 'e1');
  expect(maths).toMatchObject({ caComponents: { ca1: 15, ca2: 12 }, ca: 27, exam: 50, total: 77, blank: [] });
  expect(english.ca).toBe(0);
  expect(overlayWaitingSaves(sheet, [])).toBe(sheet);
});
