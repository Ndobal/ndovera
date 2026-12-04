// Prints one part of the page on its own: a result, a receipt, a payslip.
//
// window.print() prints the whole app: its header, banners and menus come out above the
// document, and the app's scrolling panel prints only what fits on the screen, so a result
// longer than one page lost every page after the first. This copies the element and the
// page's styles into a hidden frame and prints that instead, every page and nothing else.

import { fitAllOneLine } from '../../features/results-engine/components/SchoolNameLine';

const PRINT_CSS = `
  @page { size: A4; margin: 10mm; }
  html, body { background: #ffffff !important; margin: 0; padding: 0; height: auto !important; overflow: visible !important; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  .result-record-print-hide, .no-print { display: none !important; }
  table, tr, img { break-inside: avoid; }
`;

/** The frame's document: the page's styles, then the element. Light theme (printed paper is white). */
export function buildPrintDocument(element, { title = 'Print', styles = [], baseUrl = '' } = {}) {
  const head = [
    '<meta charset="utf-8">',
    baseUrl ? `<base href="${baseUrl.replace(/"/g, '&quot;')}">` : '',
    `<title>${String(title).replace(/</g, '&lt;')}</title>`,
    ...styles,
    `<style>${PRINT_CSS}</style>`,
  ].join('\n');
  return `<!doctype html><html lang="en"><head>${head}</head><body>${element.outerHTML}</body></html>`;
}

/** Every stylesheet the page uses, as markup the frame can load. */
function pageStyles(doc) {
  return Array.from(doc.querySelectorAll('style, link[rel="stylesheet"]')).map(node => {
    if (node.tagName === 'LINK') return `<link rel="stylesheet" href="${node.href}">`;
    return `<style>${node.textContent || ''}</style>`;
  });
}

function whenLoaded(frameDoc) {
  const waits = [
    ...Array.from(frameDoc.querySelectorAll('link[rel="stylesheet"]')).map(link => new Promise(resolve => { if (link.sheet) resolve(); else { link.onload = resolve; link.onerror = resolve; } })),
    ...Array.from(frameDoc.images).map(image => new Promise(resolve => { if (image.complete) resolve(); else { image.onload = resolve; image.onerror = resolve; } })),
  ];
  // Never wait for ever on a slow image: print after 4 seconds whatever has loaded.
  return Promise.race([Promise.all(waits), new Promise(resolve => setTimeout(resolve, 4000))]);
}

export async function printElement(element, { title } = {}) {
  if (!element || typeof document === 'undefined') return false;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  // Laid out at the A4 text width (190 mm) off screen, so one-line names can be fitted to the paper.
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:718px;height:10px;border:0;visibility:hidden;';
  document.body.appendChild(frame);
  try {
    const frameDoc = frame.contentDocument;
    frameDoc.open();
    frameDoc.write(buildPrintDocument(element, { title: title || document.title, styles: pageStyles(document), baseUrl: window.location.origin + '/' }));
    frameDoc.close();
    await whenLoaded(frameDoc);
    try { fitAllOneLine(frameDoc); } catch { /* the name keeps its screen size */ }
    frame.contentWindow.focus();
    frame.contentWindow.print();
    return true;
  } catch {
    // A browser that will not print a frame prints the page as before.
    window.print();
    return false;
  } finally {
    setTimeout(() => frame.remove(), 60_000);
  }
}
