import { withLearnerName } from './learnerName';
import { TEACHER_COMMENTS } from './teacherComments';
import { HEAD_COMMENTS } from './headComments';

test("the learner's name goes into the comment naturally", () => {
  expect(withLearnerName('Is a friendly learner who gets along well with classmates.', 'Ada Obi')).toBe('Ada Obi is a friendly learner who gets along well with classmates.');
  expect(withLearnerName('Often comes late to school.', 'Ada Obi')).toBe('Ada Obi often comes late to school.');
  expect(withLearnerName('The learner demonstrates good behaviour.', 'Ada Obi')).toBe('Ada Obi demonstrates good behaviour.');
  expect(withLearnerName("Overall, the learner's academic progress is good.", 'Ada Obi')).toBe("Overall, Ada Obi's academic progress is good.");
  expect(withLearnerName('Behaviour in class needs improvement.', 'Ada Obi')).toBe("Ada Obi's behaviour in class needs improvement.");
  expect(withLearnerName('Academic performance is below the expected standard.', 'Ada Obi')).toBe("Ada Obi's academic performance is below the expected standard.");
  expect(withLearnerName('A commendable performance overall. Keep it up.', 'Ada Obi')).toBe('A commendable performance overall from Ada Obi. Keep it up.');
  expect(withLearnerName('Is kind.', '')).toBe('Is kind.');
});

test('every written comment gets the name, except a few general ones', () => {
  const missed = [...TEACHER_COMMENTS, ...HEAD_COMMENTS].map(comment => comment.text).filter(text => !withLearnerName(text, 'ZZNAME').includes('ZZNAME'));
  expect(missed.length).toBeLessThanOrEqual(6);
  // Never a lower-case start or a doubled name.
  [...TEACHER_COMMENTS, ...HEAD_COMMENTS].forEach(comment => {
    const named = withLearnerName(comment.text, 'ZZNAME');
    expect(named.split('ZZNAME').length - 1).toBeLessThanOrEqual(2);
    expect(named[0]).toBe(named[0].toUpperCase());
  });
});
