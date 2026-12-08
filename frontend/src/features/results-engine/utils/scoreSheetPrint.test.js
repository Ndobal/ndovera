import { scoreSheetCsv, scoreSheetHtml } from './scoreSheetPrint';

const sheet = {
  className: 'JSS 1 A',
  period: { sessionName: '2026/2027', termName: 'First Term' },
  settings: { metadata: { caComponents: [{ key: 'ca1', label: 'CA 1', maxScore: 20 }, { key: 'ca2', label: 'CA 2', maxScore: 20 }] }, gradingScale: [{ min: 0, max: 100, grade: 'A', remark: 'Fine' }] },
  subjects: [{ id: 'm', name: 'Mathematics' }, { id: 'e', name: 'English' }],
  students: [
    { id: 'b', name: 'Bola Ade', rows: [{ subjectId: 'm', subjectName: 'Mathematics', caComponents: { ca1: 15, ca2: 12 }, ca: 27, exam: 50, total: 77, grade: 'A' }, { subjectId: 'e', subjectName: 'English', caComponents: {}, ca: 0, exam: 0, total: 0, missing: true }] },
    { id: 'a', name: 'Ada Obi', rows: [{ subjectId: 'm', subjectName: 'Mathematics', caComponents: { ca1: 18 }, ca: 18, exam: 0, total: 18 }] },
  ],
};

test('the score sheet lists each student with the scores entered, session and term, and no grade', () => {
  const csv = scoreSheetCsv(sheet).split('\r\n');
  expect(csv[0]).toBe('Student name,Class,Session,Term,Subject,CA 1 (/20),CA 2 (/20),CA total (/40),Exam (/60),Total (/100)');
  expect(csv).toContain('Bola Ade,JSS 1 A,2026/2027,First Term,Mathematics,15,12,27,50,77');
  expect(csv).toContain('Ada Obi,JSS 1 A,2026/2027,First Term,Mathematics,18,,18,0,18');
  expect(csv).toContain('Bola Ade,JSS 1 A,2026/2027,First Term,English,,,,,');
  expect(csv.join('\n')).not.toMatch(/Grade|Remark/);
  const html = scoreSheetHtml(sheet);
  expect(html).toContain('Mathematics — JSS 1 A · 2026/2027 · First Term');
  expect(html).not.toContain('Grade');
});
