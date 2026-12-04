// The head's (HoS, Owner, Head Teacher, Principal) performance comments: 50 written comments in
// ten groups, picked from the learner's real results on the score sheet — average, last term's
// average, subjects below the pass mark and how even the subjects are. Plain code, no AI. It never
// makes up a figure: no comparison without last term's results, and no definite comment while
// any subject still has no score.

export const HEAD_COMMENT_GROUPS = [
  { key: 'outstanding', label: 'Outstanding' },
  { key: 'excellent', label: 'Excellent' },
  { key: 'very_good', label: 'Very good' },
  { key: 'good', label: 'Good' },
  { key: 'average', label: 'Average' },
  { key: 'below_average', label: 'Below average' },
  { key: 'poor', label: 'Urgent improvement needed' },
  { key: 'improvement', label: 'Significant improvement' },
  { key: 'inconsistent', label: 'Uneven across subjects' },
  { key: 'general', label: 'General' },
];

const TEXTS = {
  outstanding: [
    'Has demonstrated outstanding academic performance this term. Maintains an excellent standard across subjects and should be encouraged to sustain this achievement.',
    'An exceptional performance this term. The learner has shown remarkable understanding and mastery of the subjects taught.',
    'Has consistently maintained a very high academic standard. This achievement is worthy of commendation.',
    'Demonstrates excellent academic ability and a strong commitment to learning. Should continue striving for even greater achievements.',
    "An outstanding result overall. The learner has demonstrated impressive academic consistency and dedication.",
  ],
  excellent: [
    'Has performed excellently this term, showing a commendable understanding of most subjects.',
    'A very impressive performance. The learner has maintained a high academic standard and should keep up the good work.',
    'Has demonstrated excellent academic potential through consistent performance across the subjects offered.',
    'Has achieved commendable results and displayed a good grasp of the concepts taught.',
    'A highly commendable academic performance. Continued commitment will lead to even greater success.',
  ],
  very_good: [
    'Has recorded a very good academic result this term. Should continue working hard to maintain this standard.',
    'Demonstrates a good understanding of the subjects taught and has performed commendably.',
    'Has shown good academic ability and a positive approach to learning.',
    'A very good result overall. More consistent effort will help the learner achieve an even higher standard.',
    'Has demonstrated considerable academic competence and should remain focused on continuous improvement.',
  ],
  good: [
    'Has achieved a good academic result this term and should continue building on this performance.',
    'Demonstrates satisfactory understanding of the subjects taught. More effort will improve overall achievement.',
    'Has shown good progress academically and should remain committed to learning.',
    'A commendable performance overall. Greater consistency across all subjects is encouraged.',
    'Has the ability to achieve better results with sustained effort and dedication.',
  ],
  average: [
    'Has recorded an average academic performance this term. Greater commitment and consistent study habits are encouraged.',
    'Has demonstrated a fair understanding of the subjects taught but needs to put in more effort.',
    'Performance is satisfactory in some subjects, but improvement is needed in others.',
    'Has the potential to achieve better results with increased concentration and regular revision.',
    'Should develop more effective study habits and take greater responsibility for academic progress.',
  ],
  below_average: [
    'Has performed below expectations this term. A more serious approach to learning and regular revision are necessary.',
    'Needs to demonstrate greater commitment to academic activities to improve overall performance.',
    'Has struggled in some subjects and requires additional effort and support to improve.',
    'Should pay closer attention to lessons, complete assignments and seek help where necessary.',
    'Greater dedication, improved study habits and consistent practice are required to achieve better results.',
  ],
  poor: [
    'Academic performance is below the expected standard. Immediate improvement in study habits and commitment is required.',
    'Has not demonstrated the expected level of academic progress this term. Close monitoring and additional academic support are recommended.',
    'Needs to take academic responsibilities more seriously and demonstrate greater commitment to learning.',
    'The learner must make a conscious effort to improve performance across the subjects offered.',
    'Requires considerable improvement in preparation, concentration and commitment to academic work.',
  ],
  improvement: [
    'Has made remarkable academic progress this term. This improvement is highly commendable and should be sustained.',
    'Has shown encouraging improvement compared with the previous term. Should continue working towards even better results.',
    'Demonstrates a renewed commitment to learning, as reflected in the improvement in academic performance.',
    'Has made significant strides in academic achievement and deserves encouragement to maintain this progress.',
    'The improvement recorded this term is encouraging. Continued dedication will produce even better outcomes.',
  ],
  inconsistent: [
    'Has performed well in some subjects but needs to improve consistency across all areas of learning.',
    'Shows considerable ability in certain subjects but should devote more attention to weaker areas.',
    'Performance varies across subjects. A more balanced approach to studying is encouraged.',
    'Should identify areas of academic weakness and work consistently towards improving them.',
    'Has demonstrated good potential, but greater consistency is needed to achieve a stronger overall result.',
  ],
  general: [
    'Has the potential to achieve greater academic success and is encouraged to remain focused and hardworking.',
    'Should continue developing good study habits, completing assignments and preparing adequately for assessments.',
    'With consistent effort, determination and appropriate guidance, the learner can achieve better academic results.',
    'Continued parental support, regular revision and commitment to learning will help strengthen academic performance.',
    "Overall, the learner's academic progress should be viewed as an opportunity for further growth and improvement. Greater dedication is encouraged in the coming term.",
  ],
};

/** The 50 comments: { id, group, text }. */
export const HEAD_COMMENTS = HEAD_COMMENT_GROUPS.flatMap((group, groupIndex) => TEXTS[group.key].map((text, index) => ({ id: groupIndex * 5 + index + 1, group: group.key, text })));

/** Default bands (lowest average for each), and the pass mark. The school can change them in Result settings. */
export const DEFAULT_COMMENT_BANDS = { outstanding: 80, excellent: 70, very_good: 60, good: 50, average: 40, below_average: 30, passMark: 40 };
const BAND_ORDER = ['outstanding', 'excellent', 'very_good', 'good', 'average', 'below_average', 'poor'];

/** The school's bands, each a whole number 0–100, kept in order (a band never below the next). */
export function normalizeCommentBands(value = {}) {
  const source = value && typeof value === 'object' ? value : {};
  const out = {};
  let ceiling = 100;
  for (const key of BAND_ORDER.slice(0, -1)) {
    const number = Number(source[key]);
    const picked = Number.isFinite(number) && source[key] !== '' && source[key] !== null ? Math.round(number) : DEFAULT_COMMENT_BANDS[key];
    out[key] = Math.max(0, Math.min(ceiling, picked));
    ceiling = out[key];
  }
  const pass = Number(source.passMark);
  out.passMark = Number.isFinite(pass) && source.passMark !== '' && source.passMark !== null ? Math.max(0, Math.min(100, Math.round(pass))) : DEFAULT_COMMENT_BANDS.passMark;
  return out;
}

export function bandOf(average, bands = DEFAULT_COMMENT_BANDS) {
  const clean = normalizeCommentBands(bands);
  return BAND_ORDER.find(key => key === 'poor' || average >= clean[key]);
}

const round1 = value => Math.round(value * 10) / 10;

/**
 * What the results say: { complete, missing, average, band, previousAverage, change, trend,
 * belowPass, strongest, weakest, spread }. `rows` are this term's subjects ({ subjectName, total,
 * missing }); `previousAverage` is null when last term's results are not on Ndovera.
 */
export function analysePerformance({ rows = [], previousAverage = null, bands = DEFAULT_COMMENT_BANDS } = {}) {
  const clean = normalizeCommentBands(bands);
  const missing = rows.filter(row => row.missing).map(row => row.subjectName);
  const scored = rows.filter(row => !row.missing && Number.isFinite(Number(row.total)));
  if (!scored.length) return { complete: false, missing, subjects: 0 };
  const totals = scored.map(row => Number(row.total));
  const average = round1(totals.reduce((sum, value) => sum + value, 0) / totals.length);
  const sorted = [...scored].sort((a, b) => Number(b.total) - Number(a.total));
  const hasPrevious = previousAverage !== null && previousAverage !== undefined && Number.isFinite(Number(previousAverage));
  const change = hasPrevious ? round1(average - Number(previousAverage)) : null;
  return {
    complete: missing.length === 0,
    missing,
    subjects: scored.length,
    average,
    band: bandOf(average, clean),
    passMark: clean.passMark,
    previousAverage: hasPrevious ? round1(Number(previousAverage)) : null,
    change,
    trend: change === null ? null : change >= 5 ? 'improved' : change <= -5 ? 'declined' : 'steady',
    belowPass: scored.filter(row => Number(row.total) < clean.passMark).map(row => row.subjectName),
    strongest: sorted.slice(0, 2).map(row => row.subjectName),
    weakest: sorted.slice(-2).reverse().filter(row => Number(row.total) < Number(sorted[0].total)).map(row => row.subjectName),
    spread: round1(Number(sorted[0].total) - Number(sorted[sorted.length - 1].total)),
  };
}

const listOf = names => names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Short sentences from the facts, added to the best comment (each only when its fact is true). */
function factSentences(analysis) {
  const out = [];
  const high = ['outstanding', 'excellent', 'very_good'].includes(analysis.band);
  if (analysis.trend === 'improved') out.push(high ? 'The improvement recorded this term is highly commendable.' : 'The improvement on last term is encouraging and should be sustained.');
  if (analysis.trend === 'declined') out.push('Performance declined compared with last term, so greater commitment, regular revision and closer attention to academic activities are necessary.');
  if (analysis.belowPass.length && analysis.band !== 'poor') {
    const named = analysis.belowPass.slice(0, 3);
    out.push(`Greater attention is needed in ${listOf(named)}${analysis.belowPass.length > named.length ? ' and other weaker subjects' : ''}.`);
  }
  return out;
}

/**
 * The suggested comments, best first: { id, group, text, why }. The first joins the band's comment
 * with sentences on what changed (improvement, decline, subjects below the pass mark). Returns []
 * when results are incomplete — no definite comment then.
 */
export function suggestHeadComments(analysis, { limit = 5 } = {}) {
  if (!analysis?.complete) return [];
  const bandIndex = BAND_ORDER.indexOf(analysis.band);
  const uneven = analysis.belowPass.length > 0 || analysis.spread >= 30;
  const weightOf = group => {
    if (group === analysis.band) return 10;
    const index = BAND_ORDER.indexOf(group);
    let weight = 0;
    if (index >= 0 && Math.abs(index - bandIndex) === 1) weight = 3;
    if (group === 'improvement' && analysis.trend === 'improved') weight = analysis.change >= 10 ? 12 : 9;
    if (group === 'inconsistent' && uneven) weight = analysis.band === 'poor' ? 4 : 8;
    // A decline: the comments one band lower speak to it better than praise.
    if (analysis.trend === 'declined' && index === bandIndex + 1) weight = 6;
    if (group === 'general') weight = 2;
    return weight;
  };
  const why = group => {
    if (group === analysis.band) return `Average ${analysis.average}% is ${HEAD_COMMENT_GROUPS.find(item => item.key === group)?.label.toLowerCase()}`;
    if (group === 'improvement') return `Up ${analysis.change} points on last term`;
    if (group === 'inconsistent') return analysis.belowPass.length ? `${analysis.belowPass.length} subject${analysis.belowPass.length === 1 ? '' : 's'} below the pass mark` : `${analysis.spread} points between the best and weakest subject`;
    if (group === 'general') return 'General advice';
    return 'Close to this average';
  };
  // Within a group the comments rotate by learner (same results → same order), so a class does not all get comment 1.
  const ranked = HEAD_COMMENTS
    .map((comment, index) => ({ ...comment, weight: weightOf(comment.group), order: index }))
    .filter(comment => comment.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.order - b.order);
  const byGroup = new Map();
  ranked.forEach(comment => { if (!byGroup.has(comment.group)) byGroup.set(comment.group, []); byGroup.get(comment.group).push(comment); });
  const rotation = Math.round(analysis.average * 10) % 5;
  const groups = [...byGroup.keys()];
  const picks = [];
  // Best first: the strongest group's rotated comment, then one from each further group, then the rest.
  for (let round = 0; picks.length < limit && round < 5; round += 1) {
    for (const group of groups) {
      const list = byGroup.get(group);
      const comment = list[(rotation + round) % list.length];
      if (comment && !picks.includes(comment) && picks.length < limit) picks.push(comment);
    }
  }
  const facts = factSentences(analysis);
  const factsFor = comment => (comment.group === 'improvement' ? facts.filter(sentence => !/improvement/i.test(sentence)) : facts);
  return picks.map((comment, index) => ({
    id: comment.id,
    group: comment.group,
    text: index === 0 && factsFor(comment).length ? `${comment.text} ${factsFor(comment).join(' ')}` : comment.text,
    why: why(comment.group),
  }));
}
