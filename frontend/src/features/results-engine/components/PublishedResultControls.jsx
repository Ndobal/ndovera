import React, { useCallback, useEffect, useState } from 'react';
import { bulkPublishResults, getResultPublishLog, publishResultBatch, unpublishResults } from '../../school/services/schoolApi';
import { promptTermFeePayment } from '../../subscription/termFeePrompt';
import { askConfirm, askText } from '../../../shared/components/AppDialog';
import { RESULT_BODY, RESULT_BUTTON, RESULT_HEADING, RESULT_INNER_SURFACE, RESULT_LABEL, RESULT_SECONDARY_BUTTON } from './resultSheetTheme';

// Once a class's results have been published, the HoS or Owner has two things left to do with
// them: unpublish (this class, chosen students, or the whole school) and republish. A republish
// builds the results again from the current score sheet and replaces what students and parents
// see, without messaging anyone. Every press is kept in the class's publish history.

const fmt = value => {
  try { return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch { return String(value || ''); }
};

const ACTION_WORDS = { published: 'Published', republished: 'Republished', unpublished: 'Unpublished' };
const SCOPE_WORDS = { class: 'the class', students: 'chosen students', school: 'the whole school' };

export default function PublishedResultControls({ batch, students = [], onChanged, onMessage, onError }) {
  const [busy, setBusy] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState([]);
  const [log, setLog] = useState([]);
  const period = { sessionName: batch.sessionName, termName: batch.termName };
  const className = batch.className || 'this class';
  const live = String(batch.status || '') === 'published' || Number(batch.publicationCount || 0) > 0;

  const loadLog = useCallback(() => {
    getResultPublishLog({ classId: batch.classId, ...period }).then(data => setLog(data?.log || [])).catch(() => setLog([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch.classId, batch.sessionName, batch.termName]);
  useEffect(() => { loadLog(); setChosen([]); setChoosing(false); }, [loadLog]);

  async function run(key, action) {
    setBusy(key); onError(''); onMessage('');
    try {
      const done = await action();
      if (done) { onMessage(done); await onChanged(); loadLog(); setChosen([]); setChoosing(false); }
    } catch (error) {
      promptTermFeePayment(error);
      onError(error.message || 'Something went wrong.');
    } finally { setBusy(''); }
  }

  const reasonFor = async what => {
    const reason = await askText(`Why are ${what} being unpublished? (kept in the record; nobody is messaged)`);
    return reason === null ? null : reason;
  };

  const unpublishClass = () => run('class', async () => {
    const reason = await reasonFor(`${className}'s results`);
    if (reason === null) return '';
    const result = await unpublishResults({ scope: 'class', classId: batch.classId, ...period, reason });
    return `${className}: ${result.removed} result${result.removed === 1 ? '' : 's'} unpublished. Students and parents no longer see them; the score sheet is open for corrections.`;
  });

  const unpublishChosen = () => run('students', async () => {
    const reason = await reasonFor(`${chosen.length} student${chosen.length === 1 ? "'s" : "s'"} results`);
    if (reason === null) return '';
    const result = await unpublishResults({ scope: 'students', classId: batch.classId, studentIds: chosen, ...period, reason });
    return `${result.removed} result${result.removed === 1 ? '' : 's'} unpublished. The score sheet is open for corrections; republish them when ready.`;
  });

  const unpublishSchool = () => run('school', async () => {
    if (!await askConfirm(`Unpublish every class's results for ${batch.termName}, ${batch.sessionName}? Students and parents stop seeing them at once.`)) return '';
    const reason = await reasonFor('the whole school\'s results');
    if (reason === null) return '';
    const result = await unpublishResults({ scope: 'school', ...period, reason });
    return `Whole school: ${result.removed} result${result.removed === 1 ? '' : 's'} unpublished across ${result.classes} class${result.classes === 1 ? '' : 'es'}.`;
  });

  const republish = (studentIds = []) => run(studentIds.length ? 'restudents' : 'reclass', async () => {
    const who = studentIds.length ? `${studentIds.length} chosen student${studentIds.length === 1 ? '' : 's'} in ${className}` : className;
    if (!await askConfirm(`Republish ${who} from the score sheet as it is now? The new results replace what students and parents see. Nobody is notified; it goes on the record.`)) return '';
    const result = await publishResultBatch({ classId: batch.classId, ...period, ...(studentIds.length ? { studentIds } : {}) });
    return `${who}: ${result.publishedCount} result${result.publishedCount === 1 ? '' : 's'} republished, replacing the earlier ones.`;
  });

  const republishSchool = () => run('reschool', async () => {
    if (!await askConfirm(`Republish every class published for ${batch.termName}, ${batch.sessionName}, from their score sheets as they are now? Nobody is notified; it goes on the record.`)) return '';
    const result = await bulkPublishResults({ republish: true, session: batch.sessionName, term: batch.termName });
    return `Republishing ${result.total} class${result.total === 1 ? '' : 'es'} in the background. You can leave this page.`;
  });

  const toggle = id => setChosen(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]));

  return (
    <div className={`${RESULT_INNER_SURFACE} w-full space-y-3 p-4`} aria-label="Published results">
      <p className={`text-sm font-semibold ${RESULT_HEADING}`}>
        {live
          ? `Published${batch.publishedAt ? ` on ${fmt(batch.publishedAt)}` : ''}.`
          : `Unpublished${batch.unpublishedBy ? ` by ${batch.unpublishedBy}` : ''}${batch.unpublishedAt ? ` on ${fmt(batch.unpublishedAt)}` : ''}: students and parents cannot see these results. Republish when the corrections are done.`}
        {live && batch.unpublishedAt ? ` Some results were unpublished${batch.unpublishedBy ? ` by ${batch.unpublishedBy}` : ''} on ${fmt(batch.unpublishedAt)}.` : ''}
      </p>
      <p className={`text-xs ${RESULT_BODY}`}>Republishing replaces the results students and parents see, without messaging anyone. Every unpublish and republish is recorded below.</p>

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={Boolean(busy)} className={RESULT_BUTTON} onClick={() => republish()}>{busy === 'reclass' ? 'Republishing…' : `Republish ${className}`}</button>
        {live && <button type="button" disabled={Boolean(busy)} className={RESULT_SECONDARY_BUTTON} onClick={unpublishClass}>{busy === 'class' ? 'Unpublishing…' : `Unpublish ${className}`}</button>}
        <button type="button" disabled={Boolean(busy)} className={RESULT_SECONDARY_BUTTON} aria-expanded={choosing} onClick={() => setChoosing(open => !open)}>Choose students…</button>
        <button type="button" disabled={Boolean(busy)} className={RESULT_SECONDARY_BUTTON} onClick={unpublishSchool}>{busy === 'school' ? 'Unpublishing…' : 'Unpublish whole school'}</button>
        <button type="button" disabled={Boolean(busy)} className={RESULT_SECONDARY_BUTTON} onClick={republishSchool}>{busy === 'reschool' ? 'Starting…' : 'Republish whole school'}</button>
      </div>

      {choosing && (
        <div className="space-y-2 border-t border-[#7cc4e8]/30 pt-3 dark:border-white/10">
          <p className={`micro-label ${RESULT_LABEL}`}>Students in {className}</p>
          {students.length ? (
            <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
              {students.map(student => (
                <label key={student.id} className={`flex items-center gap-2 text-sm ${RESULT_BODY}`}>
                  <input type="checkbox" checked={chosen.includes(student.id)} onChange={() => toggle(student.id)} />
                  {student.name || student.id}
                </label>
              ))}
            </div>
          ) : <p className={`text-sm ${RESULT_BODY}`}>No students on this score sheet.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={Boolean(busy) || !chosen.length} className={RESULT_SECONDARY_BUTTON} onClick={unpublishChosen}>{busy === 'students' ? 'Unpublishing…' : `Unpublish ${chosen.length || ''} chosen`}</button>
            <button type="button" disabled={Boolean(busy) || !chosen.length} className={RESULT_BUTTON} onClick={() => republish(chosen)}>{busy === 'restudents' ? 'Republishing…' : `Republish ${chosen.length || ''} chosen`}</button>
          </div>
        </div>
      )}

      {log.length > 0 && (
        <div className="border-t border-[#7cc4e8]/30 pt-3 dark:border-white/10">
          <p className={`micro-label ${RESULT_LABEL}`}>Publish history</p>
          <ul className={`mt-2 space-y-1 text-xs ${RESULT_BODY}`}>
            {log.map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                <strong>{ACTION_WORDS[entry.action] || entry.action}</strong>
                {` ${entry.studentCount} result${entry.studentCount === 1 ? '' : 's'}`}
                {entry.scope && entry.scope !== 'class' ? ` (${SCOPE_WORDS[entry.scope] || entry.scope})` : ''}
                {entry.actorName ? ` · ${entry.actorName}` : ''} · {fmt(entry.at)}
                {entry.reason ? ` · “${entry.reason}”` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
