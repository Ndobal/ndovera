// Puts the learner's name into a written comment, reading naturally:
//   "Is a friendly learner…"            → "Ada Obi is a friendly learner…"
//   "The learner has made…"             → "Ada Obi has made…"
//   "Behaviour in class needs…"         → "Ada Obi's behaviour in class needs…"
//   "A commendable performance overall." → "A commendable performance overall from Ada Obi."
// The name is used as the school typed it (Ndovera does not guess which part is the first name).

const STARTS_WITH_SUBJECT_VERB = /^(always|often|sometimes|generally|usually|still|also|should|must|can|could|will|would|may|might)\b/i;
const POSSESSIVE_START = /^(behaviour|performance|academic performance|conduct|attitude|participation|progress|work)\b/i;

const lowerFirst = text => text.charAt(0).toLowerCase() + text.slice(1);

/** The comment with the learner's name in it (unchanged when there is no name). */
export function withLearnerName(text, name) {
  const comment = String(text || '').trim();
  const learner = String(name || '').trim().replace(/\s+/g, ' ');
  if (!comment || !learner) return comment;

  // "The learner" / "the learner's" anywhere: the name takes its place.
  if (/\bthe learner\b/i.test(comment)) {
    return comment
      .replace(/\bThe learner's\b/g, `${learner}'s`).replace(/\bthe learner's\b/g, `${learner}'s`)
      .replace(/\bThe learner\b/g, learner).replace(/\bthe learner\b/g, learner);
  }
  const firstWord = comment.split(/\s+/)[0].replace(/[^A-Za-z]/g, '');
  // "Behaviour in class…", "Academic performance is…" → the learner's behaviour, performance…
  if (POSSESSIVE_START.test(comment)) return `${learner}'s ${lowerFirst(comment)}`;
  // A sentence that starts with its verb ("Is", "Has", "Shows", "Needs", "Often comes"…).
  if (STARTS_WITH_SUBJECT_VERB.test(firstWord) || /^[A-Z][a-z]*s$/.test(firstWord)) return `${learner} ${lowerFirst(comment)}`;
  // "A commendable performance overall." → "… overall from Ada."
  if (/^(a|an)$/i.test(firstWord)) {
    const end = comment.search(/[.!]/);
    if (end > 0) return `${comment.slice(0, end)} from ${learner}${comment.slice(end)}`;
  }
  return comment;
}
