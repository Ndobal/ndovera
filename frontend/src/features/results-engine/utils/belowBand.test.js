import { computeGrade, computeRemark } from './resultEngineTransforms';

const scale = [{ minScore: 70, grade: 'A', remark: 'Excellent' }, { minScore: 40, grade: 'E', remark: 'Pass' }];

test('a score below every band gets the lowest band, never a blank', () => {
  expect(computeGrade(25, scale)).toBe('E');
  expect(computeRemark(25, scale)).toBe('Pass');
});

test('the school’s “below” band (from 0) catches low scores', () => {
  const withBelow = [...scale, { minScore: 0, grade: 'F', remark: 'Fail' }];
  expect(computeGrade(25, withBelow)).toBe('F');
  expect(computeRemark(39.5, withBelow)).toBe('Fail');
  expect(computeGrade(40, withBelow)).toBe('E');
});
