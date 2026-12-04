// The class teacher's comment library: 100 written comments, each tagged with the
// characteristics it describes. "Find a suitable comment" matches the teacher's answers to the
// tags and ranks the comments — plain code in the browser, no AI and no server calls.

/** The questions the teacher answers. More than one answer per question is allowed. */
export const COMMENT_QUESTIONS = [
  {
    key: 'behaviour', label: 'Behaviour', weight: 3, options: [
      { tag: 'excellent_behaviour', label: 'Excellent behaviour', tone: 'strength' },
      { tag: 'good_behaviour', label: 'Generally well-behaved', tone: 'strength' },
      { tag: 'respectful', label: 'Polite and respectful', tone: 'strength' },
      { tag: 'behaviour_needs_work', label: 'Behaviour needs improvement', tone: 'concern' },
      { tag: 'disruptive', label: 'Often disrupts the class', tone: 'concern' },
    ],
  },
  {
    key: 'attitude', label: 'Attitude towards learning', weight: 3, options: [
      { tag: 'enthusiastic', label: 'Enthusiastic about learning', tone: 'strength' },
      { tag: 'positive_attitude', label: 'Positive attitude', tone: 'strength' },
      { tag: 'hardworking', label: 'Hardworking', tone: 'strength' },
      { tag: 'curious', label: 'Curious, asks questions', tone: 'strength' },
      { tag: 'needs_motivation', label: 'Needs more motivation', tone: 'concern' },
      { tag: 'easily_distracted', label: 'Easily distracted', tone: 'concern' },
    ],
  },
  {
    key: 'participation', label: 'Class participation', weight: 2, options: [
      { tag: 'active_participation', label: 'Actively participates', tone: 'strength' },
      { tag: 'participates_when_encouraged', label: 'Participates when encouraged', tone: 'strength' },
      { tag: 'quiet', label: 'Quiet in class', tone: 'concern' },
      { tag: 'rarely_participates', label: 'Rarely participates', tone: 'concern' },
    ],
  },
  {
    key: 'social', label: 'Relationship with others', weight: 2, options: [
      { tag: 'friendly', label: 'Friendly and cooperative', tone: 'strength' },
      { tag: 'helpful', label: 'Helps others', tone: 'strength' },
      { tag: 'leadership', label: 'Shows leadership', tone: 'strength' },
      { tag: 'works_alone', label: 'Prefers to work alone', tone: 'concern' },
      { tag: 'conflicts', label: 'Quarrels with classmates', tone: 'concern' },
    ],
  },
  {
    key: 'discipline', label: 'Discipline', weight: 2, options: [
      { tag: 'self_discipline', label: 'Self-disciplined', tone: 'strength' },
      { tag: 'punctual', label: 'Punctual and organised', tone: 'strength' },
      { tag: 'follows_rules', label: 'Follows school rules', tone: 'strength' },
      { tag: 'late_often', label: 'Often late', tone: 'concern' },
      { tag: 'incomplete_work', label: 'Often leaves work incomplete', tone: 'concern' },
      { tag: 'needs_reminders', label: 'Needs reminders to follow rules', tone: 'concern' },
    ],
  },
  {
    key: 'improvement', label: 'Improvement during the term', weight: 2, options: [
      { tag: 'great_improvement', label: 'Has improved greatly', tone: 'strength' },
      { tag: 'has_improved', label: 'Has improved', tone: 'strength' },
      { tag: 'steady', label: 'Steady and consistent', tone: 'strength' },
      { tag: 'declined', label: 'Has gone down this term', tone: 'concern' },
      { tag: 'needs_improvement', label: 'Still needs to improve', tone: 'concern' },
    ],
  },
];

const OPTION_BY_TAG = new Map(COMMENT_QUESTIONS.flatMap(question => question.options.map(option => [option.tag, { ...option, area: question.key, weight: question.weight }])));

/** The question (area) and tone of a tag. */
export const tagInfo = tag => OPTION_BY_TAG.get(tag) || null;

const N = ['nursery'];
const P = ['primary'];
const NP = ['nursery', 'primary'];
const PS = ['primary', 'secondary'];

// [text, tags, levels?] — levels left out means every level.
const RAW = [
  // Behaviour and attitude (1–20)
  ['Always demonstrates excellent behaviour and maintains a positive attitude towards learning.', ['excellent_behaviour', 'positive_attitude', 'self_discipline']],
  ['Is a well-mannered learner who shows respect to teachers and classmates at all times.', ['excellent_behaviour', 'respectful', 'friendly']],
  ['Conducts himself or herself in an exemplary manner and is a good role model to others.', ['excellent_behaviour', 'leadership', 'self_discipline']],
  ['Is polite, respectful and well-behaved. A pleasure to have in class.', ['respectful', 'good_behaviour', 'friendly']],
  ['Shows a mature and responsible attitude to school work and conduct.', ['excellent_behaviour', 'hardworking', 'self_discipline'], PS],
  ['Is hardworking and takes learning seriously. Keep it up.', ['hardworking', 'positive_attitude']],
  ['Approaches every task with enthusiasm and a willingness to learn.', ['enthusiastic', 'positive_attitude', 'active_participation']],
  ['Has a lively interest in learning and asks thoughtful questions in class.', ['curious', 'enthusiastic', 'active_participation']],
  ['Is a cheerful and well-behaved pupil who enjoys coming to school.', ['good_behaviour', 'enthusiastic', 'friendly'], NP],
  ['Is a happy child who listens to instructions and plays well with others.', ['good_behaviour', 'friendly', 'follows_rules'], N],
  ['Is generally well-behaved and shows a good attitude towards school work.', ['good_behaviour', 'positive_attitude']],
  ['Behaves well in class and responds positively to correction.', ['good_behaviour', 'respectful', 'follows_rules']],
  ['Is respectful and cooperative, and shows growing confidence in class.', ['respectful', 'friendly', 'has_improved']],
  ['Shows commitment to learning and completes tasks carefully.', ['hardworking', 'self_discipline', 'punctual']],
  ['Is an eager learner who is always ready to try new things.', ['enthusiastic', 'curious', 'positive_attitude']],
  ['Displays a calm and responsible attitude in and out of the classroom.', ['good_behaviour', 'self_discipline', 'follows_rules']],
  ['Has shown determination and a strong desire to succeed this term.', ['hardworking', 'positive_attitude', 'has_improved']],
  ['Is diligent, well-behaved and dependable in carrying out tasks.', ['hardworking', 'good_behaviour', 'punctual']],
  ['Shows genuine interest in learning and takes pride in his or her work.', ['positive_attitude', 'hardworking', 'curious']],
  ['Is a disciplined learner with a positive outlook. Keep up the good work.', ['self_discipline', 'positive_attitude', 'good_behaviour']],
  // Enthusiasm and participation (21–35)
  ['Is enthusiastic about learning and participates actively in class activities.', ['enthusiastic', 'active_participation']],
  ['Contributes useful ideas during lessons and group work.', ['active_participation', 'curious', 'friendly']],
  ['Takes an active part in class discussions and answers questions confidently.', ['active_participation', 'positive_attitude']],
  ['Participates eagerly in songs, rhymes and play activities.', ['active_participation', 'enthusiastic'], N],
  ['Enjoys practical activities and takes part willingly.', ['active_participation', 'enthusiastic'], NP],
  ['Volunteers answers readily and shows a good understanding of lessons.', ['active_participation', 'curious', 'hardworking']],
  ['Actively participates in classroom activities and shows keen interest in learning.', ['active_participation', 'enthusiastic', 'positive_attitude']],
  ['Participates well when encouraged and is gaining confidence to speak up.', ['participates_when_encouraged', 'has_improved']],
  ['Is a quiet but attentive learner. Should be encouraged to share ideas more often.', ['quiet', 'good_behaviour', 'participates_when_encouraged']],
  ['Is quiet in class and needs more encouragement to take part in discussions.', ['quiet', 'rarely_participates']],
  ['Has good ideas but rarely shares them. More class participation is encouraged.', ['rarely_participates', 'quiet', 'curious']],
  ['Should take a more active part in class activities to benefit fully from lessons.', ['rarely_participates', 'needs_motivation']],
  ['Shows interest in some activities but needs to participate more consistently.', ['participates_when_encouraged', 'needs_improvement']],
  ['Is becoming more confident and now takes part in class activities more often.', ['participates_when_encouraged', 'has_improved', 'quiet']],
  ['Engages well in group tasks and presents work confidently.', ['active_participation', 'leadership', 'friendly'], PS],
  // Relationship with others (36–50)
  ['Is friendly and gets along well with classmates.', ['friendly']],
  ['Works well with others and is always willing to share.', ['friendly', 'helpful']],
  ['Is kind and helpful to classmates and shows care for others.', ['helpful', 'friendly', 'respectful']],
  ['Is a friendly and cooperative learner who relates well with classmates.', ['friendly', 'good_behaviour']],
  ['Shows good leadership qualities and is respected by classmates.', ['leadership', 'respectful']],
  ['Takes responsibility readily and leads group activities well.', ['leadership', 'active_participation', 'self_discipline']],
  ['Is a reliable class helper who can be trusted with responsibilities.', ['helpful', 'leadership', 'punctual']],
  ['Plays happily with other children and shares toys well.', ['friendly', 'helpful'], N],
  ['Is a team player who encourages others during group work.', ['friendly', 'leadership', 'active_participation']],
  ['Is a friendly and enthusiastic learner who cooperates well with others and participates actively in classroom activities.', ['friendly', 'enthusiastic', 'active_participation']],
  ['Prefers to work alone. Should be encouraged to work more with classmates.', ['works_alone', 'quiet']],
  ['Works well independently but should learn to cooperate more in group activities.', ['works_alone', 'hardworking']],
  ['Sometimes quarrels with classmates and needs to learn to settle differences calmly.', ['conflicts', 'behaviour_needs_work']],
  ['Should show more patience and tolerance towards classmates.', ['conflicts', 'needs_improvement']],
  ['Is learning to share and take turns with other children.', ['conflicts', 'has_improved'], N],
  // Discipline and responsibility (51–65)
  ['Is self-disciplined and can be relied on to complete tasks without supervision.', ['self_discipline', 'hardworking']],
  ['Is punctual, neat and well organised in his or her work.', ['punctual', 'self_discipline']],
  ['Obeys school rules and sets a good example for others.', ['follows_rules', 'excellent_behaviour', 'leadership']],
  ['Follows instructions carefully and completes work on time.', ['follows_rules', 'punctual', 'hardworking']],
  ['Keeps his or her books and belongings neat and well arranged.', ['punctual', 'self_discipline'], NP],
  ['Arrives early to school and is always prepared for lessons.', ['punctual', 'self_discipline', 'positive_attitude']],
  ['Has commendable self-control and handles responsibilities maturely.', ['self_discipline', 'excellent_behaviour'], PS],
  ['Needs to be more punctual to school to avoid missing lessons.', ['late_often', 'needs_improvement']],
  ['Often comes late to school. Parents are advised to ensure early arrival.', ['late_often']],
  ['Should complete class work and homework on time.', ['incomplete_work', 'needs_improvement']],
  ['Often leaves work unfinished. Needs to improve focus and time management.', ['incomplete_work', 'easily_distracted']],
  ['Needs reminders to follow class rules. Is encouraged to be more self-disciplined.', ['needs_reminders', 'behaviour_needs_work']],
  ['Is learning to follow class routines and instructions.', ['needs_reminders', 'has_improved'], N],
  ['Should take more responsibility for his or her work and belongings.', ['incomplete_work', 'needs_reminders']],
  ['Must learn to submit assignments promptly and present work neatly.', ['incomplete_work', 'late_often'], PS],
  // Areas needing improvement (66–80)
  ['Behaviour in class needs improvement. Is encouraged to listen and respect others.', ['behaviour_needs_work', 'needs_reminders']],
  ['Often disrupts lessons and needs to show more self-control.', ['disruptive', 'behaviour_needs_work']],
  ['Talks too much during lessons and should pay closer attention.', ['disruptive', 'easily_distracted']],
  ['Is easily distracted and needs to concentrate more during lessons.', ['easily_distracted', 'needs_improvement']],
  ['Has the ability to do better but needs to concentrate more in class.', ['easily_distracted', 'needs_motivation']],
  ['Needs more motivation to put in his or her best effort.', ['needs_motivation']],
  ['Shows little interest in some lessons. Encouragement at home and school will help.', ['needs_motivation', 'rarely_participates']],
  ['Should take studies more seriously and show greater commitment.', ['needs_motivation', 'incomplete_work'], PS],
  ['Needs to develop better study habits and a more positive attitude to learning.', ['needs_motivation', 'needs_improvement'], PS],
  ['Is capable but must put in more effort to reach his or her potential.', ['needs_motivation', 'needs_improvement']],
  ['Needs close guidance to improve conduct and concentration.', ['behaviour_needs_work', 'easily_distracted']],
  ['Must learn to respect classmates and avoid quarrels.', ['conflicts', 'behaviour_needs_work']],
  ['Is encouraged to listen more carefully to instructions and stay on task.', ['easily_distracted', 'needs_reminders'], NP],
  ['Should spend more time on revision and less on play.', ['needs_motivation', 'easily_distracted'], P],
  ['Performance and conduct have dropped this term. More effort and focus are needed.', ['declined', 'needs_motivation']],
  // Improvement and progress (81–90)
  ['Has improved greatly this term. This progress is commendable.', ['great_improvement']],
  ['Has improved this term and should keep up the effort.', ['has_improved']],
  ['Has shown remarkable progress in conduct and learning this term.', ['great_improvement', 'good_behaviour']],
  ['Is steadily improving and becoming more confident.', ['has_improved', 'participates_when_encouraged']],
  ['Has maintained a steady standard throughout the term.', ['steady', 'self_discipline']],
  ['Has been consistent in effort and conduct all term. Well done.', ['steady', 'good_behaviour', 'hardworking']],
  ['Has maintained commendable behaviour and demonstrated a growing interest in learning and personal development.', ['good_behaviour', 'has_improved', 'positive_attitude']],
  ['Has declined slightly this term. With more effort, he or she can do better.', ['declined', 'needs_improvement']],
  ['Has made encouraging progress, though more consistency is still needed.', ['has_improved', 'needs_improvement']],
  ['Has improved in behaviour and is now more settled in class.', ['has_improved', 'behaviour_needs_work', 'good_behaviour']],
  // Combined strengths and areas for growth (91–100)
  ['The learner demonstrates good behaviour and a positive attitude towards learning. Actively participates in classroom activities, relates well with classmates and has shown encouraging improvement this term.', ['good_behaviour', 'positive_attitude', 'enthusiastic', 'active_participation', 'friendly', 'has_improved']],
  ['Is well-behaved and friendly but needs to participate more actively in class.', ['good_behaviour', 'friendly', 'rarely_participates', 'quiet']],
  ['Is enthusiastic and participates well, but needs to be more careful to complete work on time.', ['enthusiastic', 'active_participation', 'incomplete_work']],
  ['Is hardworking and well-behaved, but should be more punctual to school.', ['hardworking', 'good_behaviour', 'late_often']],
  ['Is friendly and lively, but needs to control talking during lessons.', ['friendly', 'enthusiastic', 'disruptive']],
  ['Is well-behaved and curious, but easily distracted. More concentration will bring better results.', ['good_behaviour', 'curious', 'easily_distracted']],
  ['Shows leadership qualities but needs to set a better example in conduct.', ['leadership', 'behaviour_needs_work']],
  ['Is quiet and well-behaved, and has improved steadily this term. Should speak up more in class.', ['quiet', 'good_behaviour', 'has_improved', 'participates_when_encouraged']],
  ['Is respectful and hardworking, and has maintained steady progress. A dependable learner.', ['respectful', 'hardworking', 'steady', 'self_discipline']],
  ['Has the potential to excel. Greater focus, punctuality and effort will help him or her improve.', ['needs_improvement', 'easily_distracted', 'late_often', 'needs_motivation']],
];

const categoryOf = tags => {
  const areas = new Set(tags.map(tag => tagInfo(tag)?.area).filter(Boolean));
  if (areas.size >= 3) return 'mixed';
  return tagInfo(tags[0])?.area || 'mixed';
};

/** The 100 comments: { id, text, category, tags, levels, active }. */
export const TEACHER_COMMENTS = RAW.map(([text, tags, levels], index) => ({
  id: index + 1, text, category: categoryOf(tags), tags, levels: levels || ['nursery', 'primary', 'secondary'], active: true,
}));

export const COMMENT_CATEGORIES = [
  { key: 'behaviour', label: 'Behaviour' }, { key: 'attitude', label: 'Attitude' }, { key: 'participation', label: 'Participation' },
  { key: 'social', label: 'Relationships' }, { key: 'discipline', label: 'Discipline' }, { key: 'improvement', label: 'Improvement' }, { key: 'mixed', label: 'Mixed' },
];

/** Nursery, primary or secondary from a class name (or section); '' when unknown. */
export function levelOfClass(name = '') {
  const text = String(name || '').toLowerCase();
  if (/nurs|creche|crèche|play ?group|kg|kindergarten|reception|pre-?school|toddler|early years/.test(text)) return 'nursery';
  if (/\bj\.?s\.?s|\bs\.?s\.?s|\bss ?\d|\bjs ?\d|secondary|senior|junior sec|year (7|8|9|10|11|12)|grade (7|8|9|10|11|12)|form \d/.test(text)) return 'secondary';
  if (/primary|basic|grade|year|class|pry/.test(text)) return 'primary';
  return '';
}

/**
 * Rank the comments for the chosen tags. Each chosen tag a comment carries scores its question's
 * weight (behaviour and attitude +3, the rest +2). A comment that says the opposite of a choice
 * (praise where the teacher chose a concern in that area, or the reverse) loses 2 per clash, so
 * a mixed learner gets mixed comments. Returns the top `limit`, plus any tied with the last one.
 */
export function matchTeacherComments(selectedTags = [], { level = '', limit = 5 } = {}) {
  const chosen = [...new Set(selectedTags)].filter(tag => tagInfo(tag));
  if (!chosen.length) return [];
  const chosenSet = new Set(chosen);
  const toneByArea = new Map();
  chosen.forEach(tag => {
    const info = tagInfo(tag);
    const tones = toneByArea.get(info.area) || new Set();
    tones.add(info.tone);
    toneByArea.set(info.area, tones);
  });
  const ranked = TEACHER_COMMENTS
    .filter(comment => comment.active && (!level || comment.levels.includes(level)))
    .map(comment => {
      let score = 0;
      const matched = [];
      for (const tag of comment.tags) {
        const info = tagInfo(tag);
        if (!info) continue;
        if (chosenSet.has(tag)) { score += info.weight; matched.push(tag); continue; }
        const tones = toneByArea.get(info.area);
        if (tones && !tones.has(info.tone)) score -= 2;
      }
      return { ...comment, score, matched };
    })
    .filter(comment => comment.matched.length > 0 && comment.score > 0)
    // Higher score first; then the comment covering more of the choices; then the shorter one.
    .sort((a, b) => b.score - a.score || b.matched.length - a.matched.length || (a.tags.length - a.matched.length) - (b.tags.length - b.matched.length) || a.id - b.id);
  if (ranked.length <= limit) return ranked;
  const cut = ranked[limit - 1].score;
  return ranked.filter((comment, index) => index < limit || (comment.score === cut && index < limit + 3));
}

/** Browse: comments whose text has every word typed (and of the category, when one is chosen). */
export function browseTeacherComments({ query = '', category = '', level = '' } = {}) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  return TEACHER_COMMENTS.filter(comment => comment.active
    && (!category || comment.category === category)
    && (!level || comment.levels.includes(level))
    && words.every(word => comment.text.toLowerCase().includes(word)));
}
