import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';

export type SnapshotFormat = 'png' | 'pdf';

// Browsers cap canvas size (about 16k px per side); the capture scale is reduced to stay under it.
const MAX_CANVAS_PX = 16000;

const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

function download(href: string, filename: string) {
  const link = document.createElement('a');
  link.download = filename;
  link.href = href;
  link.click();
}

/**
 * Captures a whole page section as one image: elements marked `data-snapshot-hide` (buttons, filters) are hidden,
 * elements marked `data-snapshot-only` (a report header) are shown, and wide scrolling tables are laid out in full.
 */
export async function snapshotElement(el: HTMLElement, filename: string, format: SnapshotFormat): Promise<void> {
  const hidden = Array.from(el.querySelectorAll<HTMLElement>('[data-snapshot-hide]'));
  const only = Array.from(el.querySelectorAll<HTMLElement>('[data-snapshot-only]'));
  const previous = { width: el.style.width, hidden: hidden.map(n => n.style.display), only: only.map(n => n.style.display) };

  hidden.forEach(n => { n.style.display = 'none'; });
  only.forEach(n => { n.style.display = 'block'; });
  try {
    const widest = Array.from(el.querySelectorAll<HTMLElement>('.overflow-x-auto, .overflow-auto'))
      .reduce((max, n) => Math.max(max, n.scrollWidth), el.scrollWidth);
    el.style.width = `${widest}px`;
    await nextFrame();

    const width = el.scrollWidth;
    const height = el.scrollHeight;
    const scale = Math.max(0.5, Math.min(2, MAX_CANVAS_PX / width, MAX_CANVAS_PX / height));
    // The browser draws the page itself (not a canvas re-implementation), so inset shadows, grids and fonts match the screen.
    if (document.fonts?.ready) await document.fonts.ready;
    const canvas = await toCanvas(el, { pixelRatio: scale, backgroundColor: '#ffffff', cacheBust: true, width, height });

    if (format === 'png') {
      download(canvas.toDataURL('image/png'), `${filename}.png`);
      return;
    }

    // PDF: one landscape A4 page per slice of the capture, scaled to the page width.
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const ratio = pageW / canvas.width;
    const slicePx = Math.floor(pageH / ratio);
    for (let y = 0, page = 0; y < canvas.height; y += slicePx, page++) {
      const sliceH = Math.min(slicePx, canvas.height - y);
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = sliceH;
      const ctx = slice.getContext('2d');
      if (!ctx) throw new Error('Could not prepare the PDF page');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
      if (page > 0) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pageW, sliceH * ratio);
    }
    pdf.save(`${filename}.pdf`);
  } finally {
    el.style.width = previous.width;
    hidden.forEach((n, i) => { n.style.display = previous.hidden[i]; });
    only.forEach((n, i) => { n.style.display = previous.only[i]; });
  }
}
