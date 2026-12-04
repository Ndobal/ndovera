import { COMMENT_QUESTIONS, TEACHER_COMMENTS, browseTeacherComments, levelOfClass, matchTeacherComments } from './teacherComments';
import { HEAD_COMMENTS, analysePerformance, normalizeCommentBands, suggestHeadComments } from './headComments';

const rows = list => list.map(([subjectName, total, missing]) => ({ subjectName, total, missing: Boolean(missing) }));

test('the libraries: 100 teacher comments with known tags, 50 head comments in ten groups', () => {
  expect(TEACHER_COMMENTS).toHaveLength(100);
  const tags = new Set(COMMENT_QUESTIONS.flatMap(question => question.options.map(option => option.tag)));
  TEACHER_COMMENTS.forEach(comment => comment.tags.forEach(tag => expect(tags.has(tag) ? tag : `${comment.id}:${tag}`).toBe(tag)));
  expect(new Set(TEACHER_COMMENTS.map(comment => comment.text)).size).toBe(100);
  expect(HEAD_COMMENTS).toHaveLength(50);
  expect(new Set(HEAD_COMMENTS.map(comment => comment.group)).size).toBe(10);
});

test("teacher matching: the comment covering most choices first, weighted, with contradictions pushed down", () => {
  const picks = matchTeacherComments(['good_behaviour', 'enthusiastic', 'active_participation', 'friendly', 'has_improved']);
  expect(picks[0].text).toMatch(/^The learner demonstrates good behaviour/);
  expect(picks[0].matched).toHaveLength(5);
  expect(picks.length).toBeGreaterThanOrEqual(5);
  // A mixed learner: well-behaved but easily distracted gets a comment saying both, not pure praise.
  const mixed = matchTeacherComments(['good_behaviour', 'easily_distracted']);
  expect(mixed[0].matched.sort()).toEqual(['easily_distracted', 'good_behaviour'].sort());
  expect(mixed.every(comment => !comment.tags.includes('excellent_behaviour') || comment.matched.length > 1)).toBe(true);
  expect(matchTeacherComments([])).toEqual([]);
  // Nursery comments only for nursery classes.
  expect(matchTeacherComments(['friendly', 'helpful'], { level: 'secondary' }).some(comment => /toys/.test(comment.text))).toBe(false);
  expect(levelOfClass('Nursery 2')).toBe('nursery');
  expect(levelOfClass('JSS 1A')).toBe('secondary');
  expect(levelOfClass('Primary 4')).toBe('primary');
  expect(browseTeacherComments({ query: 'punctual' }).length).toBeGreaterThan(0);
});

test('head comments come from the real results; nothing definite while incomplete; no comparison without last term', () => {
  // Example 1: 86%, up 7 on last term → outstanding, with the improvement noted.
  const strong = analysePerformance({ rows: rows([['Maths', 90], ['English', 82]]), previousAverage: 79 });
  expect([strong.band, strong.change, strong.trend]).toEqual(['outstanding', 7, 'improved']);
  const strongPick = suggestHeadComments(strong)[0];
  expect(strongPick.group).toBe('outstanding');
  expect(strongPick.text).toMatch(/improvement recorded this term is highly commendable/);

  // Example 2: 48%, down 14 → average, with the decline noted.
  const down = analysePerformance({ rows: rows([['Maths', 50], ['English', 46]]), previousAverage: 62 });
  expect([down.band, down.trend]).toEqual(['average', 'declined']);
  expect(suggestHeadComments(down)[0].text).toMatch(/declined compared with last term/);

  // Example 3: 74% with two subjects below the pass mark → the weak subjects are named.
  const uneven = analysePerformance({ rows: rows([['Maths', 95], ['English', 92], ['Basic Science', 90], ['French', 35], ['Music', 38], ['Civic', 94]]) });
  expect(uneven.band).toBe('excellent');
  expect(uneven.belowPass).toEqual(['French', 'Music']);
  const unevenPicks = suggestHeadComments(uneven);
  expect(unevenPicks[0].text).toMatch(/Greater attention is needed in French and Music/);
  expect(unevenPicks.some(pick => pick.group === 'inconsistent')).toBe(true);

  // No last term: no trend and no improvement sentence.
  expect(uneven.change).toBeNull();
  expect(unevenPicks.some(pick => pick.group === 'improvement')).toBe(false);

  // Incomplete: no suggestion.
  const partial = analysePerformance({ rows: rows([['Maths', 80], ['English', 0, true]]) });
  expect(partial.complete).toBe(false);
  expect(partial.missing).toEqual(['English']);
  expect(suggestHeadComments(partial)).toEqual([]);
});

test("the school's own bands and pass mark are used, kept in order", () => {
  const bands = normalizeCommentBands({ outstanding: 75, excellent: 90, passMark: 50 });
  expect(bands.excellent).toBe(75);
  const result = analysePerformance({ rows: rows([['Maths', 76], ['English', 45]]), bands: { outstanding: 60, passMark: 50 } });
  expect(result.band).toBe('outstanding');
  expect(result.belowPass).toEqual(['English']);
});
