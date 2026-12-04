import React, { useEffect, useMemo, useState } from 'react';
import { RESULT_BODY, RESULT_HEADING, RESULT_INPUT, RESULT_LABEL } from './resultSheetTheme';
import {
  COMMENT_CATEGORIES, COMMENT_QUESTIONS, browseTeacherComments, levelOfClass, matchTeacherComments, tagInfo,
} from '../comments/teacherComments';
import {
  HEAD_COMMENTS, HEAD_COMMENT_GROUPS, analysePerformance, suggestHeadComments,
} from '../comments/headComments';
import { getPreviousAverages, saveHeadComment } from '../service/resultEngineService';

// Two comment helpers on the score sheet, both plain matching in the browser (no AI, no cost):
// the class teacher's (answer a few questions → closest of 100 comments) and the head's (the
// learner's real results → closest of 50 performance comments, saved on its own).

const CHIP = 'rounded-full border px-3 py-1 text-xs font-semibold transition';
const CHIP_ON = 'border-[#2447d8] bg-[#2447d8] text-white';
const CHIP_OFF = 'border-slate-300 bg-white text-slate-700 hover:border-[#2447d8] dark:border-white/15 dark:bg-slate-900 dark:text-slate-200';
const SMALL_BUTTON = 'rounded-lg border border-[#2447d8] bg-white px-3 py-1 text-xs font-bold text-[#2447d8] hover:bg-[#2447d8] hover:text-white disabled:opacity-50 dark:bg-slate-900 dark:text-sky-300 dark:border-sky-400';
const PRIMARY_BUTTON = 'rounded-lg bg-[#2447d8] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50';
const CARD = 'rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-slate-900';
const TAB = active => `rounded-lg px-3 py-1 text-xs font-bold ${active ? 'bg-[#0b1f3a] text-white dark:bg-sky-500 dark:text-slate-950' : 'text-slate-700 dark:text-slate-200'}`;

const LEVEL_LABEL = { nursery: 'nursery', primary: 'primary', secondary: 'secondary' };

/** The class teacher's helper: Find a suitable comment (questions) or Browse the 100. */
export function TeacherCommentAssistant({ className = '', disabled = false, onUse }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('find');
  const [chosen, setChosen] = useState([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const level = levelOfClass(className);
  const [levelOnly, setLevelOnly] = useState(Boolean(level));
  const usedLevel = levelOnly ? level : '';
  const matches = useMemo(() => matchTeacherComments(chosen, { level: usedLevel }), [chosen, usedLevel]);
  const browsed = useMemo(() => (mode === 'browse' ? browseTeacherComments({ query, category, level: usedLevel }) : []), [mode, query, category, usedLevel]);
  const toggle = tag => setChosen(current => (current.includes(tag) ? current.filter(item => item !== tag) : [...current, tag]));

  if (!open) {
    return (
      <button type="button" className={`mt-2 ${SMALL_BUTTON}`} disabled={disabled} onClick={() => setOpen(true)}>
        Find a suitable comment
      </button>
    );
  }
  return (
    <div className="mt-2 space-y-3 rounded-xl border border-[#7cc4e8]/60 bg-sky-50 p-3 dark:border-white/10 dark:bg-slate-800" aria-label="Comment helper">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'find'} className={TAB(mode === 'find')} onClick={() => setMode('find')}>Find a suitable comment</button>
          <button type="button" role="tab" aria-selected={mode === 'browse'} className={TAB(mode === 'browse')} onClick={() => setMode('browse')}>Browse comments</button>
        </div>
        <button type="button" className="text-xs font-bold text-slate-700 underline dark:text-slate-200" onClick={() => setOpen(false)}>Close</button>
      </div>
      {level ? (
        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={levelOnly} onChange={event => setLevelOnly(event.target.checked)} />
          Only comments suited to {LEVEL_LABEL[level]} classes
        </label>
      ) : null}

      {mode === 'find' ? (
        <>
          <p className={`text-xs ${RESULT_BODY}`}>Choose everything that describes the learner — strengths and areas to improve together. The closest comments come up below.</p>
          {COMMENT_QUESTIONS.map(question => (
            <fieldset key={question.key}>
              <legend className={`text-xs font-bold ${RESULT_HEADING}`}>{question.label}</legend>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {question.options.map(option => (
                  <button key={option.tag} type="button" aria-pressed={chosen.includes(option.tag)} className={`${CHIP} ${chosen.includes(option.tag) ? CHIP_ON : CHIP_OFF}`} onClick={() => toggle(option.tag)}>
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          {chosen.length ? (
            <div className="space-y-2">
              <p className={`micro-label ${RESULT_LABEL}`}>Suggested comments</p>
              {matches.length ? matches.map((comment, index) => (
                <div key={comment.id} className={CARD}>
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    {index === 0 ? 'Best match · ' : ''}{comment.matched.length} matching characteristic{comment.matched.length === 1 ? '' : 's'}
                  </p>
                  <p className="mt-1 text-sm text-slate-900 dark:text-slate-100">{comment.text}</p>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{comment.matched.map(tag => tagInfo(tag)?.label).join(' · ')}</p>
                  <button type="button" className={`mt-2 ${SMALL_BUTTON}`} disabled={disabled} onClick={() => onUse(comment.text)}>Use this comment</button>
                </div>
              )) : <p className={`text-sm ${RESULT_BODY}`}>No comment fits these choices together. Try fewer choices, or browse the comments.</p>}
              <button type="button" className="text-xs font-bold text-slate-700 underline dark:text-slate-200" onClick={() => setChosen([])}>Clear choices</button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_11rem]">
            <input className={RESULT_INPUT} aria-label="Search comments" placeholder="Search, e.g. punctual, improved, friendly" value={query} onChange={event => setQuery(event.target.value)} />
            <select className={RESULT_INPUT} aria-label="Comment group" value={category} onChange={event => setCategory(event.target.value)}>
              <option value="">All groups</option>
              {COMMENT_CATEGORIES.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </div>
          <p className={`text-xs ${RESULT_BODY}`}>{browsed.length} comment{browsed.length === 1 ? '' : 's'}</p>
          <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {browsed.map(comment => (
              <li key={comment.id} className={`${CARD} flex items-start justify-between gap-3`}>
                <p className="text-sm text-slate-900 dark:text-slate-100"><span className="font-bold text-slate-600 dark:text-slate-300">{comment.id}.</span> {comment.text}</p>
                <button type="button" className={SMALL_BUTTON} disabled={disabled} onClick={() => onUse(comment.text)}>Use</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="text-[11px] text-slate-600 dark:text-slate-300">“Use” puts the comment in the box above, where you can change any word before saving.</p>
    </div>
  );
}

// Last term's averages: fetched once per class and term while the page is open.
const previousCache = new Map();
export function previousAveragesFor(sheet) {
  const key = `${sheet?.classId}|${sheet?.period?.sessionName}|${sheet?.period?.termName}`;
  if (!previousCache.has(key)) {
    previousCache.set(key, Promise.resolve().then(() => getPreviousAverages(sheet)).catch(error => {
      previousCache.delete(key);
      throw error;
    }));
  }
  return previousCache.get(key);
}

/** The head's helper: reads the learner's results, suggests comments, and saves the chosen one. */
export function HeadCommentAssistant({ sheet, student, bands, onSaved }) {
  const published = sheet?.published || sheet?.batch?.status === 'published';
  const [text, setText] = useState(student?.profile?.principalRemark || '');
  const [savedText, setSavedText] = useState(student?.profile?.principalRemark || '');
  const [previous, setPrevious] = useState({ state: 'loading', average: null, label: '' });
  const [status, setStatus] = useState({ saving: false, message: '', error: '' });
  const [browse, setBrowse] = useState('');

  useEffect(() => {
    let live = true;
    if (!sheet || sheet.mode === 'practice') { setPrevious({ state: 'none', average: null, label: '' }); return undefined; }
    previousAveragesFor(sheet)
      .then(data => {
        if (!live) return;
        const found = data?.averages?.[student.id];
        const label = data?.previous ? `${data.previous.termName}, ${data.previous.sessionName}` : '';
        setPrevious(found ? { state: 'ready', average: Number(found.average), label } : { state: 'none', average: null, label });
      })
      .catch(() => { if (live) setPrevious({ state: 'failed', average: null, label: '' }); });
    return () => { live = false; };
  }, [sheet, student.id]);

  const analysis = useMemo(() => analysePerformance({
    rows: (student?.rows || []).map(row => ({ subjectName: row.subjectName, total: Number(row.total), missing: Boolean(row.missing) })),
    previousAverage: previous.state === 'ready' ? previous.average : null,
    bands,
  }), [student, previous, bands]);
  const suggestions = useMemo(() => suggestHeadComments(analysis), [analysis]);
  const browseList = browse ? HEAD_COMMENTS.filter(comment => comment.group === browse) : [];

  async function save() {
    setStatus({ saving: true, message: '', error: '' });
    try {
      await saveHeadComment(sheet, student.id, text.trim());
      setSavedText(text.trim());
      onSaved?.(student.id, text.trim());
      setStatus({ saving: false, message: text.trim() ? "Head's comment saved." : "Head's comment cleared.", error: '' });
    } catch (error) {
      setStatus({ saving: false, message: '', error: error?.message || 'Could not save the comment. Try again.' });
    }
  }

  const groupLabel = key => HEAD_COMMENT_GROUPS.find(group => group.key === key)?.label || key;
  return (
    <section className="space-y-3 rounded-2xl border border-[#c9a96e]/60 bg-amber-50 p-4 dark:border-[#c9a96e]/40 dark:bg-slate-800" aria-label="Head's comment">
      <div>
        <p className="micro-label text-[#8a6a2f] dark:text-[#c9a96e]">Head's comment · HoS, Owner, Head Teacher or Principal</p>
        <p className="mt-1 text-xs text-slate-700 dark:text-slate-200">Suggested from this learner's results on this sheet. Edit any word, then save.</p>
      </div>

      {analysis.subjects ? (
        <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className={CARD}><dt className="font-bold text-slate-600 dark:text-slate-300">Average</dt><dd className="text-base font-bold text-slate-900 dark:text-white">{analysis.average}%</dd></div>
          <div className={CARD}>
            <dt className="font-bold text-slate-600 dark:text-slate-300">Last term</dt>
            <dd className="text-slate-900 dark:text-white">
              {previous.state === 'loading' ? 'Checking…' : previous.state === 'ready'
                ? <><span className="text-base font-bold">{previous.average}%</span> <span className={analysis.change > 0 ? 'font-bold text-emerald-800 dark:text-emerald-300' : analysis.change < 0 ? 'font-bold text-rose-800 dark:text-rose-300' : ''}>({analysis.change > 0 ? '+' : ''}{analysis.change})</span></>
                : previous.state === 'failed' ? 'Could not check' : 'No results on Ndovera'}
            </dd>
          </div>
          <div className={CARD}><dt className="font-bold text-slate-600 dark:text-slate-300">Below {analysis.passMark ?? 40}%</dt><dd className="text-slate-900 dark:text-white">{analysis.belowPass?.length ? analysis.belowPass.join(', ') : 'None'}</dd></div>
          <div className={CARD}><dt className="font-bold text-slate-600 dark:text-slate-300">Strongest</dt><dd className="text-slate-900 dark:text-white">{analysis.strongest?.join(', ') || '—'}</dd></div>
        </dl>
      ) : null}

      {!analysis.complete ? (
        <p role="status" className="rounded-xl bg-white px-3 py-2 text-sm text-slate-800 dark:bg-slate-900 dark:text-slate-100">
          {analysis.subjects ? `Results are not complete (${analysis.missing.join(', ')} still without scores), so no performance comment is suggested yet.` : 'No scores yet, so no performance comment is suggested.'} You can still pick one from the list below.
        </p>
      ) : (
        <div className="space-y-2">
          {suggestions.map((comment, index) => (
            <div key={`${comment.id}-${index}`} className={CARD}>
              <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{index === 0 ? 'Best match · ' : ''}{groupLabel(comment.group)} · {comment.why}</p>
              <p className="mt-1 text-sm text-slate-900 dark:text-slate-100">{comment.text}</p>
              <button type="button" className={`mt-2 ${SMALL_BUTTON}`} disabled={published} onClick={() => setText(comment.text)}>Use this comment</button>
            </div>
          ))}
        </div>
      )}

      <label className="block">
        <span className={`text-xs font-bold ${RESULT_HEADING}`}>All 50 comments by group</span>
        <select className={`mt-1 ${RESULT_INPUT}`} value={browse} onChange={event => setBrowse(event.target.value)}>
          <option value="">Choose a group…</option>
          {HEAD_COMMENT_GROUPS.map(group => <option key={group.key} value={group.key}>{group.label}</option>)}
        </select>
      </label>
      {browseList.length ? (
        <ul className="space-y-2">
          {browseList.map(comment => (
            <li key={comment.id} className={`${CARD} flex items-start justify-between gap-3`}>
              <p className="text-sm text-slate-900 dark:text-slate-100">{comment.text}</p>
              <button type="button" className={SMALL_BUTTON} disabled={published} onClick={() => setText(comment.text)}>Use</button>
            </li>
          ))}
        </ul>
      ) : null}

      <label className="block">
        <span className={`text-xs font-bold ${RESULT_HEADING}`}>Head's comment on the report card</span>
        <textarea rows={3} className={`mt-1 ${RESULT_INPUT}`} value={text} disabled={published} onChange={event => setText(event.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={PRIMARY_BUTTON} disabled={published || status.saving || text.trim() === savedText.trim()} onClick={save}>
          {status.saving ? 'Saving…' : "Save head's comment"}
        </button>
        {published ? <span className="text-xs text-slate-700 dark:text-slate-200">Published — reopen the class to change it.</span> : null}
        {status.message ? <span role="status" className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{status.message}</span> : null}
        {status.error ? <span role="alert" className="text-xs font-bold text-rose-800 dark:text-rose-300">{status.error}</span> : null}
      </div>
    </section>
  );
}
