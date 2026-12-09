import React, { useState } from 'react';
import {
  RESULT_BODY,
  RESULT_HEADING,
  RESULT_INNER_SURFACE,
  RESULT_INPUT,
  RESULT_LABEL,
  RESULT_TABLE_HEAD,
  RESULT_TABLE_ROW,
  getBatchTone,
} from './resultSheetTheme';
import { HeadCommentAssistant, TeacherCommentAssistant } from './CommentAssistants';
import { attendanceFigures, normalizeCaComponentDefinitions, resolveResultScoreModel, rowBlankParts, scoreEntryProblem } from '../utils/resultEngineTransforms';

// A score above the maximum stays as typed, outlined in red with the reason under it.
const INVALID_INPUT = '!border-rose-500 ring-2 ring-rose-400/60';
const INVALID_NOTE = 'mt-1 block text-[11px] font-semibold text-rose-700 dark:text-rose-300';

// The behaviour section (attendance, affective areas, ratings, remarks) folds away; the choice
// is remembered on the device so it stays folded from student to student.
/** 'Exam', 'CA 1, CA 2' … for the boxes still empty on a row ('' when every box has a score). */
function blankLabel(row, components) {
  return rowBlankParts(row.blank, row.typed)
    .map(key => (key === 'exam' ? 'Exam' : key === 'ca' ? 'C.A.' : components.find(item => item.key === key)?.label || key))
    .join(', ');
}

const BEHAVIOUR_OPEN_KEY = 'ndovera:ca-behaviour-open';
function behaviourOpenSaved() {
  try { return localStorage.getItem(BEHAVIOUR_OPEN_KEY) !== '0'; } catch { return true; }
}

export default function TeacherResultStudentCard({
  index,
  student,
  settings,
  permissions,
  profileLocked = false,
  onCaComponentChange,
  onScoreChange,
  onProfileFieldChange,
  onProfileMapChange,
  reportCard = null,
  autoDetails = {},
  onProfileExtraChange = () => {},
  // { sheet, bands, onSaved } for the HoS, Owner, Head Teacher or Principal: the head's comment helper.
  headComment = null,
  // { canChange(subjectId), onRemove(student, row), onRestore(student, subject) }: take a student off
  // a subject they do not take (its teacher, the class teacher, ICT, HoS or Owner), or put them back.
  subjectChoice = null,
  // False on a first- or second-term sheet: only the last term of the session promotes.
  promotes = true,
}) {
  const [behaviourOpen, setBehaviourOpen] = useState(behaviourOpenSaved);
  // Attendance: three counts in, the percentage worked out (present ÷ opened × 100).
  const attendance = attendanceFigures(student.profile?.extra, autoDetails);
  const changeAttendance = (key, value) => {
    const clean = String(value).replace(/[^0-9]/g, '');
    onProfileExtraChange(student.id, key, clean);
    const next = attendanceFigures({ ...(student.profile?.extra || {}), [key]: clean }, autoDetails);
    onProfileFieldChange(student.id, 'attendanceRate', next.percent ?? 0);
  };
  const toggleBehaviour = () => setBehaviourOpen(current => {
    try { localStorage.setItem(BEHAVIOUR_OPEN_KEY, current ? '0' : '1'); } catch { /* private mode */ }
    return !current;
  });
  const affectiveDomains = Array.isArray(settings?.affectiveDomains) ? settings.affectiveDomains : [];
  const ratingDomains = Array.isArray(settings?.metadata?.ratingDomains) ? settings.metadata.ratingDomains : [];
  const scoreModel = resolveResultScoreModel(settings);
  const caComponentDefinitions = normalizeCaComponentDefinitions(settings);
  const componentTableWidth = 560 + (caComponentDefinitions.length * 120);

  return (
    <div className={`${RESULT_INNER_SURFACE} p-4 space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${getBatchTone(student.status === 'active' ? 'published' : 'draft')}`}>
              S/N {Number(index) + 1}
            </span>
            <span className={`text-xs font-semibold ${RESULT_LABEL}`}>Student Row</span>
          </div>
          <p className={`mt-2 text-lg font-semibold ${RESULT_HEADING}`}>{student.name} {student.displayId ? `• ${student.displayId}` : ''}</p>
          <p className={`text-xs mt-1 ${RESULT_BODY}`}>Average: {student.average}% • Grade: {student.grade || '—'} • Subject rows: {student.rows.length}</p>
        </div>
        <div className="text-right">
          <p className={`micro-label ${RESULT_LABEL}`}>Class</p>
          <p className={`text-sm mt-1 ${RESULT_BODY}`}>{student.className || 'Current class'}</p>
        </div>
      </div>

      <div className={`${RESULT_INNER_SURFACE} p-4 grid gap-3 md:grid-cols-4`}>
        <div>
          <p className={`micro-label ${RESULT_LABEL}`}>Student</p>
          <p className={`mt-2 text-sm font-semibold ${RESULT_HEADING}`}>{student.name}</p>
        </div>
        <div>
          <p className={`micro-label ${RESULT_LABEL}`}>Attendance</p>
          <p className={`mt-2 text-sm font-semibold ${RESULT_BODY}`}>{attendance.percent ?? student.profile?.attendanceRate ?? 0}%{attendance.opened ? ` (${attendance.present ?? '—'} of ${attendance.opened})` : ''}</p>
        </div>
        {promotes && (
          <div>
            <p className={`micro-label ${RESULT_LABEL}`}>Promotion</p>
            <p className={`mt-2 text-sm font-semibold ${RESULT_BODY}`}>{student.profile?.promotionStatus || '—'}</p>
          </div>
        )}
        <div>
          <p className={`micro-label ${RESULT_LABEL}`}>Result Status</p>
          <p className={`mt-2 text-sm font-semibold ${RESULT_BODY}`}>{student.status || 'active'}</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm" style={{ minWidth: `${componentTableWidth}px` }}>
          <thead className={RESULT_TABLE_HEAD}>
            <tr className="text-left">
              <th className="micro-label py-3 px-3">Subject</th>
              {caComponentDefinitions.map(component => (
                <th key={component.key} className="micro-label py-3 px-3">{component.label} ({component.maxScore})</th>
              ))}
              <th className="micro-label py-3 px-3">CA Total ({scoreModel.caMaxScore})</th>
              <th className="micro-label py-3 px-3">Exam ({scoreModel.examMaxScore})</th>
              <th className="micro-label py-3 px-3">Total ({scoreModel.totalMaxScore})</th>
              <th className="micro-label py-3 px-3">Grade</th>
              <th className="micro-label py-3 px-3">Remark</th>
            </tr>
          </thead>
          <tbody>
            {student.rows.map(row => (
              <tr key={`${student.id}-${row.subjectId}`} className={RESULT_TABLE_ROW}>
                <td className={`py-3 px-3 font-semibold ${RESULT_HEADING}`}>
                  {row.subjectName}
                  {row.override && (
                    <span
                      title={`Overridden by ${row.override.name || 'staff'}${row.override.at ? ` on ${new Date(row.override.at).toLocaleString()}` : ''}`}
                      className="ml-2 inline-block rounded-full border border-amber-400/60 bg-amber-100 px-2 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
                    >
                      {row.override.rank >= 2 ? 'HoS override' : 'Class teacher override'}
                    </span>
                  )}
                  {row.missing && row.editable !== false && (
                    <span className="block text-[10px] font-semibold text-amber-800 dark:text-amber-300">Not entered yet</span>
                  )}
                  {!row.missing && row.editable !== false && blankLabel(row, caComponentDefinitions) && (
                    <span className="block text-[10px] font-semibold text-amber-800 dark:text-amber-300">{blankLabel(row, caComponentDefinitions)} not entered (type 0 for a real 0)</span>
                  )}
                  {row.lockedByHandIn && (
                    <span className={`block text-[10px] font-normal ${RESULT_BODY}`}>Submitted</span>
                  )}
                  {row.editable === false && !row.heldAbove && !row.lockedByHandIn && (
                    <span className={`block text-[10px] font-normal ${RESULT_BODY}`}>View only</span>
                  )}
                  {row.heldAbove && (
                    <span className={`block text-[10px] font-normal ${RESULT_BODY}`}>Locked by a higher override</span>
                  )}
                  {subjectChoice?.canChange(row.subjectId) && (
                    <button
                      type="button"
                      onClick={() => subjectChoice.onRemove(student, row)}
                      aria-label={`${student.name} does not take ${row.subjectName}`}
                      className="mt-1 block text-[11px] font-semibold text-rose-700 underline hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200"
                    >
                      ✕ Doesn't take this subject
                    </button>
                  )}
                </td>
                {caComponentDefinitions.map(component => {
                  const problem = scoreEntryProblem(row.typed?.[component.key], component.maxScore);
                  return (
                  <td key={`${row.subjectId}-${component.key}`} className="py-3 px-3">
                    <input
                      type="number"
                      min={0}
                      max={component.maxScore}
                      aria-label={`${row.subjectName} ${component.label}`}
                      aria-invalid={problem ? true : undefined}
                      value={row.typed?.[component.key] ?? ((row.blank || []).includes(component.key) ? '' : row.caComponents?.[component.key] ?? '')}
                      onChange={event => onCaComponentChange(student.id, row.subjectId, component.key, event.target.value)}
                      disabled={row.editable === false || (row.frozenKeys || []).includes(component.key) || (row.frozenKeys || []).includes('all')}
                      title={(row.frozenKeys || []).includes(component.key) || (row.frozenKeys || []).includes('all') ? 'Submitted — locked until it is returned' : undefined}
                      className={`${RESULT_INPUT} disabled:cursor-not-allowed disabled:opacity-60 ${problem ? INVALID_INPUT : ''}`}
                    />
                    {problem && <span className={INVALID_NOTE}>{problem}</span>}
                  </td>
                  );
                })}
                <td className={`py-3 px-3 font-semibold ${RESULT_BODY}`}>{row.ca}</td>
                <td className="py-3 px-3">
                  <input
                    type="number"
                    min={0}
                    max={scoreModel.examMaxScore}
                    aria-label={`${row.subjectName} exam`}
                    aria-invalid={scoreEntryProblem(row.typed?.exam, scoreModel.examMaxScore) ? true : undefined}
                    value={row.typed?.exam ?? ((row.blank || []).includes('exam') ? '' : row.exam)}
                    onChange={event => onScoreChange(student.id, row.subjectId, 'exam', event.target.value)}
                    disabled={row.editable === false}
                    className={`${RESULT_INPUT} disabled:cursor-not-allowed disabled:opacity-60 ${scoreEntryProblem(row.typed?.exam, scoreModel.examMaxScore) ? INVALID_INPUT : ''}`}
                  />
                  {scoreEntryProblem(row.typed?.exam, scoreModel.examMaxScore) && <span className={INVALID_NOTE}>{scoreEntryProblem(row.typed?.exam, scoreModel.examMaxScore)}</span>}
                </td>
                <td className={`py-3 px-3 font-semibold ${RESULT_BODY}`}>{row.total}</td>
                <td className={`py-3 px-3 font-black ${RESULT_HEADING}`}>{row.grade || '—'}</td>
                <td className={`py-3 px-3 ${RESULT_BODY}`}>{row.remark || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {Array.isArray(student.excludedSubjects) && student.excludedSubjects.length > 0 && (
        <div className={`flex flex-wrap items-center gap-2 text-xs ${RESULT_BODY}`}>
          <span className="font-semibold">Does not take:</span>
          {student.excludedSubjects.map(subject => (
            <span key={subject.subjectId} className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-3 py-1 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
              {subject.subjectName}
              {subjectChoice?.canChange(subject.subjectId) && (
                <button
                  type="button"
                  onClick={() => subjectChoice.onRestore(student, subject)}
                  aria-label={`Put ${student.name} back on ${subject.subjectName}`}
                  className="font-semibold text-emerald-700 underline hover:text-emerald-800 dark:text-emerald-300 dark:hover:text-emerald-200"
                >
                  Put back
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {permissions?.canManageProfiles && (
        <section className={`${RESULT_INNER_SURFACE} p-4`}>
          <button type="button" onClick={toggleBehaviour} aria-expanded={behaviourOpen} className="flex w-full items-center justify-between gap-3 text-left">
            <span>
              <span className={`micro-label block ${RESULT_LABEL}`}>Behaviour &amp; remarks</span>
              <span className={`mt-1 block text-sm ${RESULT_BODY}`}>Attendance, affective areas, ratings and remarks for the report card.</span>
            </span>
            <span className={`shrink-0 rounded-full border border-[#2447d8]/40 px-3 py-1 text-xs font-bold text-[#2447d8]`}>{behaviourOpen ? 'Hide ▲' : 'Show ▼'}</span>
          </button>
        {behaviourOpen && (
        <fieldset disabled={profileLocked} className="mt-4 space-y-4 disabled:opacity-70">
          <div>
            <p className={`micro-label mb-1 ${RESULT_LABEL}`}>Attendance</p>
            <p className={`mb-3 text-xs ${RESULT_BODY}`}>Enter the times school opened and the times present (or absent). The percentage is worked out: times present ÷ times school opened × 100.</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[['timesOpened', 'Times school opened'], ['daysPresent', 'Times present'], ['daysAbsent', 'Times absent']].map(([key, label]) => (
                <label key={key} className="block">
                  <span className={`text-xs ${RESULT_BODY}`}>{label}</span>
                  <input type="text" inputMode="numeric" maxLength={4} value={student.profile?.extra?.[key] ?? ''}
                    aria-label={label}
                    placeholder={autoDetails[key] ? `${autoDetails[key]} (auto)` : key === 'daysAbsent' && attendance.absent !== null && !Number.isNaN(attendance.absent) ? String(attendance.absent) : key === 'daysPresent' && attendance.present !== null && !Number.isNaN(attendance.present) ? String(attendance.present) : ''}
                    onChange={event => changeAttendance(key, event.target.value)}
                    className={`mt-1 ${RESULT_INPUT} ${attendance.problem ? INVALID_INPUT : ''}`} />
                </label>
              ))}
              <div>
                <span className={`text-xs ${RESULT_BODY}`}>Attendance %</span>
                <p className={`mt-1 rounded-xl border border-[#c9a96e]/40 px-3 py-2 text-sm font-black ${RESULT_HEADING}`} aria-live="polite">{attendance.percent !== null ? `${attendance.percent}%` : '—'}</p>
              </div>
            </div>
            {attendance.problem ? <p role="alert" className={INVALID_NOTE}>{attendance.problem}</p> : null}
          </div>
          {promotes && <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Promotion Status</span>
              <input
                type="text"
                value={student.profile?.promotionStatus || ''}
                onChange={event => onProfileFieldChange(student.id, 'promotionStatus', event.target.value)}
                className={`mt-2 ${RESULT_INPUT}`}
              />
            </label>
          </div>}

          {affectiveDomains.length > 0 && (
            <div>
              <p className={`micro-label mb-3 ${RESULT_LABEL}`}>Affective Areas</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {affectiveDomains.map(domain => (
                  <label key={`${student.id}-${domain.key}`} className="block">
                    <span className={`text-xs ${RESULT_BODY}`}>{domain.label}</span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      value={student.profile?.affective?.[domain.key] ?? ''}
                      onChange={event => onProfileMapChange(student.id, 'affective', domain.key, event.target.value)}
                      className={`mt-2 ${RESULT_INPUT}`}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {ratingDomains.length > 0 && (
            <div>
              <p className={`micro-label mb-3 ${RESULT_LABEL}`}>Ratings</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {ratingDomains.map(domain => (
                  <label key={`${student.id}-${domain.key}`} className="block">
                    <span className={`text-xs ${RESULT_BODY}`}>{domain.label}</span>
                    <input
                      type="number"
                      min={0}
                      max={5}
                      value={student.profile?.ratings?.[domain.key] ?? ''}
                      onChange={event => onProfileMapChange(student.id, 'ratings', domain.key, event.target.value)}
                      className={`mt-2 ${RESULT_INPUT}`}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {reportCard?.layout ? (
            // The report card's extra details: attendance figures, age, resumption date and physical development.
            <div>
              <p className={`micro-label mb-1 ${RESULT_LABEL}`}>Report card details</p>
              <p className={`mb-3 text-xs ${RESULT_BODY}`}>Filled in for you from the class register, the student's date of birth and Sessions &amp; Terms (shown in grey). Type in a box only to change it.</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['age', 'Age', 'text'],
                  ...(reportCard.layout !== 'secondary' ? [['heightStart', 'Height at start (cm)', 'decimal'], ['heightEnd', 'Height at end (cm)', 'decimal'], ['weightStart', 'Weight at start (kg)', 'decimal'], ['weightEnd', 'Weight at end (kg)', 'decimal']] : []),
                  ['resumptionDate', 'Next term begins', 'text'],
                ].map(([key, label, mode]) => (
                  <label key={key} className={key === 'resumptionDate' ? 'col-span-2 block' : 'block'}>
                    <span className={`text-xs ${RESULT_BODY}`}>{label}</span>
                    <input type="text" inputMode={mode} maxLength={key === 'resumptionDate' ? 40 : 16} value={student.profile?.extra?.[key] ?? ''}
                      placeholder={autoDetails[key] ? `${autoDetails[key]} (auto)` : key === 'resumptionDate' ? 'e.g. Monday, 27th April, 2026' : ''}
                      onChange={event => onProfileExtraChange(student.id, key, event.target.value)} className={`mt-1 ${RESULT_INPUT}`} />
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {reportCard?.page2?.sections?.length ? (
            <div>
              <p className={`micro-label mb-1 ${RESULT_LABEL}`}>Page 2 · {reportCard.page2.title}</p>
              <p className={`mb-3 text-xs ${RESULT_BODY}`}>{reportCard.page2.mode === 'rating' ? 'Rate each skill 5 (excellent) to 1 (poor).' : 'Tick where the child is for each skill.'}</p>
              <div className="space-y-3">
                {reportCard.page2.sections.map(section => (
                  <div key={section.key} className="overflow-hidden rounded-xl border border-[#c9a96e]/35 dark:border-white/10">
                    <p className="bg-[#191970]/5 px-3 py-1.5 text-xs font-black uppercase tracking-wide text-[#191970] dark:bg-white/5 dark:text-slate-100">{section.title}</p>
                    <ul className="divide-y divide-[#c9a96e]/20 dark:divide-white/10">
                      {section.items.map(item => {
                        const answer = String(student.profile?.extra?.page2?.[item.key] ?? '');
                        return (
                          <li key={item.key} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                            <span className={`min-w-[12rem] flex-1 text-sm ${RESULT_BODY}`}>{item.label}</span>
                            <div className="flex gap-1" role="radiogroup" aria-label={item.label}>
                              {reportCard.page2.scale.map(option => (
                                <button key={option.value} type="button" role="radio" aria-checked={answer === option.value} title={option.label}
                                  onClick={() => onProfileExtraChange(student.id, item.key, answer === option.value ? '' : option.value, true)}
                                  className={`rounded-lg border px-2 py-1 text-xs font-bold ${answer === option.value ? 'border-[#2447d8] bg-[#2447d8] text-white' : 'border-slate-300 bg-white text-slate-700 dark:border-white/15 dark:bg-slate-900 dark:text-slate-200'}`}>
                                  {reportCard.page2.mode === 'rating' ? option.value : option.label}
                                </button>
                              ))}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Teacher Remark</span>
              <textarea
                rows={3}
                value={student.profile?.teacherRemark || ''}
                onChange={event => onProfileFieldChange(student.id, 'teacherRemark', event.target.value)}
                className={`mt-2 ${RESULT_INPUT}`}
              />
              <TeacherCommentAssistant className={student.className || settings?.section || ''} studentName={student.name || ''} disabled={profileLocked} onUse={text => onProfileFieldChange(student.id, 'teacherRemark', text)} />
            </label>
            {headComment ? null : <label className="block">
              <span className={`micro-label ${RESULT_LABEL}`}>Principal / HoS Remark</span>
              <textarea
                rows={3}
                value={student.profile?.principalRemark || ''}
                onChange={event => onProfileFieldChange(student.id, 'principalRemark', event.target.value)}
                className={`mt-2 ${RESULT_INPUT}`}
              />
            </label>}
          </div>
        </fieldset>
        )}
        </section>
      )}
      {headComment ? <HeadCommentAssistant key={student.id} sheet={headComment.sheet} student={student} bands={headComment.bands} onSaved={headComment.onSaved} /> : null}
    </div>
  );
}