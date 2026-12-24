// Baut aus den Seiten ein PDF mit unsichtbarer Textebene:
// sichtbar ist der Scan, auslesbar und durchsuchbar ist der erkannte Text.

/** Breite einer A4-Seite in Punkt. Die Höhe folgt dem Seitenverhältnis des Scans. */
const PAGE_WIDTH = 595.28;

/** Steuerzeichen entfernen – jsPDF schreibt Standardschriften in WinAnsi. */
function sanitize(text) {
  return text.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

/**
 * @param {Array<{jpegDataUrl: string, width: number, height: number, words: Array}>} pages
 * @returns {Blob}
 */
export function buildPDF(pages, title) {
  const { jsPDF } = window.jspdf;
  let doc = null;

  pages.forEach((page, index) => {
    const pageWidth = PAGE_WIDTH;
    const pageHeight = Math.round(PAGE_WIDTH * (page.height / page.width) * 100) / 100;

    if (index === 0) {
      doc = new jsPDF({ unit: 'pt', format: [pageWidth, pageHeight], compress: true });
    } else {
      doc.addPage([pageWidth, pageHeight]);
    }

    doc.addImage(page.jpegDataUrl, 'JPEG', 0, 0, pageWidth, pageHeight, undefined, 'FAST');

    doc.setFont('helvetica', 'normal');
    const scale = pageWidth / page.width;

    for (const word of page.words) {
      const text = sanitize(word.text);
      if (!text) continue;

      const left = word.bbox.x0 * scale;
      const right = word.bbox.x1 * scale;
      const bottom = word.bbox.y1 * scale;
      const boxWidth = right - left;
      const boxHeight = (word.bbox.y1 - word.bbox.y0) * scale;
      if (boxWidth < 0.5 || boxHeight < 0.5) continue;

      try {
        // Schriftgrösse so wählen, dass das unsichtbare Wort die Breite des
        // erkannten Kastens einnimmt – dann stimmt später die Textauswahl.
        doc.setFontSize(10);
        const measured = doc.getTextWidth(text);
        if (!measured) continue;
        const size = Math.min(Math.max((10 * boxWidth) / measured, 1), 120);
        doc.setFontSize(size);
        doc.text(text, left, bottom - boxHeight * 0.18, { renderingMode: 'invisible' });
      } catch {
        // Einzelne nicht darstellbare Wörter überspringen, statt das PDF zu verlieren.
      }
    }
  });

  doc.setProperties({ title, creator: 'JH Paperscan' });
  return doc.output('blob');
}
