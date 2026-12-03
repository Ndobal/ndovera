import { fileSafe, resultFileName } from './resultsZip';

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
