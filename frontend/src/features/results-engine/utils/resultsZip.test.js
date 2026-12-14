import { fileSafe, fitOnA4, forDownload, resultFileName } from './resultsZip';

jest.mock('html2canvas', () => jest.fn());
jest.mock('jspdf', () => ({ jsPDF: jest.fn() }));

test('each PDF is named by the student, class, session and term, safe on any computer', () => {
  expect(resultFileName({ studentName: 'Ada Obi', className: 'JSS 1 A', sessionName: '2026/2027', termName: 'First Term' }))
    .toBe('Ada Obi - JSS 1 A - 2026-2027 First Term.pdf');
  expect(resultFileName({ studentName: 'Prince-Amber "PA" Odinkalu', className: 'Grade 4: Gold', sessionName: '2026/2027', termName: 'Second Term' }))
    .toBe('Prince-Amber PA Odinkalu - Grade 4 Gold - 2026-2027 Second Term.pdf');
  expect(fileSafe('')).toBe('Result');
  expect(fileSafe('a\u0007b')).toBe('ab');
});

test('a report page goes on its own A4 page, shrunk to fit inside the margins and centred', () => {
  const wide = fitOnA4(1024, 1024 * 297 / 210 * 0.8);
  expect(wide.w).toBeCloseTo(194);
  expect(wide.x).toBeCloseTo(8);
  const tall = fitOnA4(1024, 1024 * 1.8);
  expect(tall.h).toBeCloseTo(281);
  expect(tall.w).toBeLessThan(194);
  expect(tall.x + tall.w / 2).toBeCloseTo(105);
});

test('subject awards can be left out of the downloaded copy, without touching the stored result', () => {
  const record = { summary: { average: 88, subjectBadges: [{ subjectName: 'History', place: 1 }] } };
  expect(forDownload(record, { leaveOutAwards: true }).summary).toEqual({ average: 88, subjectBadges: [] });
  expect(record.summary.subjectBadges).toHaveLength(1);
  expect(forDownload(record)).toBe(record);
});
