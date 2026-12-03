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

/** One result drawn off-screen → an A4 PDF (pages added as the card runs on). */
async function resultPdf(record, stage) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const branding = resolveRecordBranding(record);
  const scoreModel = resolveRecordScoreModel(record);
  const qrDataUrl = record.verificationUrl ? await QRCode.toDataURL(record.verificationUrl, { margin: 1, width: 220, color: { dark: '#800000', light: '#b5e3f4' } }).catch(() => '') : '';
  const root = createRoot(stage);
  flushSync(() => {
    root.render(record.payload?.templateLayout
      ? <ProgressReportCard record={record} branding={branding} scoreModel={scoreModel} qrDataUrl={qrDataUrl} />
      : <ResultReportCard record={record} branding={branding} scoreModel={scoreModel} qrDataUrl={qrDataUrl} verificationLabel={buildVerificationLabel(record.verificationUrl)} />);
  });
  try {
    await whenImagesLoaded(stage);
    const canvas = await html2canvas(stage, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const pageWidth = 210;
    const pageHeight = 297;
    const margin = 8;
    const width = pageWidth - margin * 2;
    const sliceHeightPx = Math.floor(canvas.width * ((pageHeight - margin * 2) / width));
    for (let top = 0, page = 0; top < canvas.height; top += sliceHeightPx, page += 1) {
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.min(sliceHeightPx, canvas.height - top);
      slice.getContext('2d').drawImage(canvas, 0, top, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      if (page) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.85), 'JPEG', margin, margin, width, (slice.height * width) / canvas.width);
    }
    return pdf.output('blob');
  } finally {
    root.unmount();
  }
}

/**
 * Builds the ZIP for the given classes ({ classId, className }) and term, and saves it.
 * onProgress({ done, total, label }) reports each student; a failed student is listed in
 * "not-included.txt" inside the ZIP rather than stopping the rest.
 */
export async function downloadResultsZip({ classes = [], sessionName = '', termName = '', onProgress = () => {} }) {
  const zip = new JSZip();
  const problems = [];
  const stage = document.createElement('div');
  // Off-screen but laid out at A4 width, so the card draws as it prints.
  stage.style.cssText = 'position:fixed;left:-12000px;top:0;width:794px;background:#ffffff;';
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
            folder.file(resultFileName({ studentName, className, sessionName: page.sessionName || sessionName, termName: page.termName || termName }), await resultPdf(record, stage));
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
