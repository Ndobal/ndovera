// "Download all results": every published result of a class (or of every class in the term) as
// a PDF per student, zipped as  Class/Student Name - Class - Session Term.pdf.
//
// Everything is drawn in the browser with the same report card parents see; the server only
// hands over the stored results, 15 at a time, so the Worker does no PDF work at all.

import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import QRCode from 'qrcode';
import JSZip from 'jszip';
import { getClassResultRecords } from '../../school/services/schoolApi';
import { normalizePublication } from './resultEngineTransforms';
import ResultReportCard from '../components/ResultReportCard';
import ProgressReportCard from '../components/ProgressReportCard';
import { resolveRecordBranding, resolveRecordScoreModel, buildVerificationLabel } from '../components/ResultRecordViewer';

/** A safe file or folder name: no slashes or characters Windows refuses, spaces kept. */
export function fileSafe(value, fallback = 'Result') {
  const printable = Array.from(String(value || '')).filter(ch => ch.charCodeAt(0) >= 32).join('');
  const clean = printable.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
  return clean || fallback;
}

/** "Ada Obi - JSS 1 A - 2026-2027 First Term.pdf" */
export function resultFileName({ studentName, className, sessionName, termName }) {
  return `${fileSafe(studentName, 'Student')} - ${fileSafe(className, 'Class')} - ${fileSafe(`${String(sessionName || '').replace(/\//g, '-')} ${termName || ''}`, 'Term')}.pdf`;
}

const studentNameOf = record => String(record?.payload?.student?.name || record?.student?.name || record?.payload?.studentName || record?.studentId || 'Student');

async function whenImagesLoaded(node) {
  const images = Array.from(node.querySelectorAll('img'));
  await Promise.race([
    Promise.all(images.map(image => (image.complete ? null : new Promise(resolve => { image.onload = resolve; image.onerror = resolve; })))),
    new Promise(resolve => setTimeout(resolve, 4000)),
  ]);
}

// The progress cards are drawn at a desktop width, so the behaviour, physical development and
// summary column sits beside the academic table as designed (at 794px it ran off the edge and was
// cut), then shrunk onto A4.
const PROGRESS_WIDTH = 1024;
const CLASSIC_WIDTH = 794;
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 8;
// A page taller than this many A4 heights is cut into A4 strips instead of shrunk (too small to read).
const MAX_SHRINK = 1.45;

/**
 * Fixes, on html2canvas's copy of the page only, what html2canvas draws wrongly:
 * - vertical column headings (writing-mode, which it does not support: they came out mirrored)
 *   become horizontal text turned a quarter turn, which it draws correctly;
 * - text drawn lower than the browser places it (the known Tailwind `img { display: block }`
 *   clash), which cut the bottom off the school's name and put words on the table lines;
 * then notes where each report page sits, so each becomes one PDF page.
 */
export function prepareCloneForPdf(clonedDocument, stageId) {
  const style = clonedDocument.createElement('style');
  style.textContent = 'img { display: inline-block !important; } [data-fit-line] { overflow: visible !important; line-height: 1.3 !important; padding-bottom: 2px; }';
  clonedDocument.head.appendChild(style);
  const stage = clonedDocument.getElementById(stageId);
  if (!stage) return [];
  stage.querySelectorAll('[class*="writing-mode"]').forEach(span => {
    const cell = span.parentElement;
    const room = Math.max(40, (cell?.clientHeight || 96) - 8);
    span.className = '';
    Object.assign(span.style, { display: 'block', width: `${room}px`, whiteSpace: 'normal', textAlign: 'left', lineHeight: '1.15', writingMode: 'horizontal-tb' });
    const thickness = span.offsetHeight || 14;
    const holder = clonedDocument.createElement('div');
    Object.assign(holder.style, { position: 'relative', width: `${thickness}px`, height: `${room}px`, margin: '0 auto' });
    cell.replaceChild(holder, span);
    holder.appendChild(span);
    Object.assign(span.style, { position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%) rotate(-90deg)' });
  });
  const origin = stage.getBoundingClientRect();
  return Array.from(stage.querySelectorAll('.report-page')).map(page => {
    const box = page.getBoundingClientRect();
    return { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height };
  });
}

/** Where a page of `width` × `height` px goes on A4: shrunk to fit inside the margins, centred. */
export function fitOnA4(width, height) {
  const maxW = PAGE_W - MARGIN * 2;
  const maxH = PAGE_H - MARGIN * 2;
  let w = maxW;
  let h = (height * maxW) / width;
  if (h > maxH) { w = (maxW * maxH) / h; h = maxH; }
  return { x: (PAGE_W - w) / 2, y: MARGIN, w, h };
}

function crop(canvas, x, y, width, height) {
  const slice = document.createElement('canvas');
  slice.width = Math.max(1, Math.round(width));
  slice.height = Math.max(1, Math.round(height));
  slice.getContext('2d').drawImage(canvas, Math.round(x), Math.round(y), slice.width, slice.height, 0, 0, slice.width, slice.height);
  return slice;
}

/** A long image as A4 strips (the classic card, or a page far too tall to shrink). */
function strips(canvas) {
  const width = PAGE_W - MARGIN * 2;
  const stripPx = Math.floor(canvas.width * ((PAGE_H - MARGIN * 2) / width));
  const out = [];
  for (let top = 0; top < canvas.height; top += stripPx) {
    const slice = crop(canvas, 0, top, canvas.width, Math.min(stripPx, canvas.height - top));
    out.push({ image: slice.toDataURL('image/jpeg', 0.85), x: MARGIN, y: MARGIN, w: width, h: (slice.height * width) / canvas.width });
  }
  return out;
}

/**
 * One result drawn off-screen → its A4 pages, each { image, x, y, w, h } in mm: one per report
 * page, shrunk to fit (so a page never breaks in the middle of a comment).
 */
/** The result as the school wants it on the downloaded copy (subject awards can be left out). */
export function forDownload(record, { leaveOutAwards = false } = {}) {
  if (!leaveOutAwards) return record;
  return { ...record, summary: { ...(record.summary || {}), subjectBadges: [] } };
}

export async function resultPageImages(sourceRecord, stage, options = {}) {
  const record = forDownload(sourceRecord, options);
  const { default: html2canvas } = await import('html2canvas');
  const branding = resolveRecordBranding(record);
  const scoreModel = resolveRecordScoreModel(record);
  const qrDataUrl = record.verificationUrl ? await QRCode.toDataURL(record.verificationUrl, { margin: 1, width: 220, color: { dark: '#800000', light: '#b5e3f4' } }).catch(() => '') : '';
  const progress = Boolean(record.payload?.templateLayout);
  stage.style.width = `${progress ? PROGRESS_WIDTH : CLASSIC_WIDTH}px`;
  const root = createRoot(stage);
  flushSync(() => {
    root.render(progress
      ? <ProgressReportCard record={record} branding={branding} scoreModel={scoreModel} qrDataUrl={qrDataUrl} />
      : <ResultReportCard record={record} branding={branding} scoreModel={scoreModel} qrDataUrl={qrDataUrl} verificationLabel={buildVerificationLabel(record.verificationUrl)} />);
  });
  try {
    await whenImagesLoaded(stage);
    const scale = 2;
    let pages = [];
    // html2canvas finds where text sits from a small unstyled image it adds to this page; Tailwind
    // makes every image a block, which puts all text a few pixels low (onto the table lines). For
    // the moment of drawing only, that measuring image is inline again.
    const metricsFix = document.createElement('style');
    metricsFix.textContent = 'body > div > img:not([class]) { display: inline !important; }';
    document.head.appendChild(metricsFix);
    let canvas;
    try {
      canvas = await html2canvas(stage, {
        scale, backgroundColor: '#ffffff', useCORS: true, logging: false,
        // The progress card's side column appears from 1024px (Tailwind lg), as on a desktop screen.
        ...(progress ? { windowWidth: PROGRESS_WIDTH } : {}),
        onclone: clonedDocument => { pages = prepareCloneForPdf(clonedDocument, stage.id); },
      });
    } finally {
      metricsFix.remove();
    }
    if (!pages.length) return strips(canvas);
    return pages.flatMap(page => {
      const image = crop(canvas, page.x * scale, page.y * scale, page.width * scale, page.height * scale);
      if (page.height / page.width > (PAGE_H / PAGE_W) * MAX_SHRINK) return strips(image);
      return [{ image: image.toDataURL('image/jpeg', 0.9), ...fitOnA4(page.width, page.height) }];
    });
  } finally {
    root.unmount();
  }
}

/** One result → an A4 PDF. */
async function resultPdf(record, stage, options) {
  const [pages, { jsPDF }] = await Promise.all([resultPageImages(record, stage, options), import('jspdf')]);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  pages.forEach((page, index) => {
    if (index) pdf.addPage();
    pdf.addImage(page.image, 'JPEG', page.x, page.y, page.w, page.h);
  });
  return pdf.output('blob');
}

/**
 * Builds the ZIP for the given classes ({ classId, className }) and term, and saves it.
 * onProgress({ done, total, label }) reports each student; a failed student is listed in
 * "not-included.txt" inside the ZIP rather than stopping the rest.
 */
export async function downloadResultsZip({ classes = [], sessionName = '', termName = '', leaveOutAwards = false, onProgress = () => {} }) {
  const zip = new JSZip();
  const problems = [];
  const stage = document.createElement('div');
  // Off-screen but laid out at A4 width, so the card draws as it prints.
  stage.id = `results-zip-stage-${Date.now()}`;
  stage.style.cssText = `position:fixed;left:-12000px;top:0;width:${CLASSIC_WIDTH}px;background:#ffffff;`;
  document.body.appendChild(stage);
  let done = 0;
  let total = 0;
  try {
    for (const klass of classes) {
      let offset = 0;
      while (offset !== null) {
        const page = await getClassResultRecords({ classId: klass.classId, sessionName, termName, offset });
        const className = page.className || klass.className;
        const folder = zip.folder(fileSafe(className, 'Class'));
        total += page.records.length;
        for (const raw of page.records) {
          const record = { ...normalizePublication(raw), verificationUrl: raw.verificationUrl };
          const studentName = studentNameOf(record);
          onProgress({ done, total, label: `${studentName} · ${className}` });
          try {
            folder.file(resultFileName({ studentName, className, sessionName: page.sessionName || sessionName, termName: page.termName || termName }), await resultPdf(record, stage, { leaveOutAwards }));
          } catch (error) {
            problems.push(`${studentName} (${className}): ${error?.message || 'could not be drawn'}`);
          }
          done += 1;
        }
        offset = page.nextOffset;
      }
    }
  } finally {
    stage.remove();
  }
  if (!done) throw new Error('No published results were found for that term.');
  if (problems.length) zip.file('not-included.txt', `These results could not be made into PDFs. Open them in Ndovera and print them one by one:\n\n${problems.join('\n')}\n`);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  const label = classes.length === 1 ? fileSafe(classes[0].className, 'Class') : 'All classes';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${label} - Results - ${fileSafe(`${String(sessionName).replace(/\//g, '-')} ${termName}`, 'Term')}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
  return { done, problems };
}
