// pdf.js — PDF → page bitmaps + text outline (faithful slides for a textbook).
import * as pdfjsLib from '../../vendor/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const TARGET_WIDTH = 1240;

function groupLines(items) {
  const lines = [];
  const sorted = items
    .filter((it) => it.str && it.str.trim())
    .map((it) => {
      const [a, , , d, e, f] = it.transform;
      const size = Math.hypot(it.transform[2] || 0, d) || Math.abs(d) || 10;
      return { text: it.str, x: e, y: f, size: Math.round(size), width: it.width };
    })
    .sort((p, q) => (Math.abs(p.y - q.y) < 3 ? p.x - q.x : q.y - p.y));

  let current = null;
  for (const item of sorted) {
    if (!current || Math.abs(current.y - item.y) > Math.max(3, item.size * 0.6)) {
      current = { y: item.y, parts: [item], size: item.size };
      lines.push(current);
    } else {
      current.parts.push(item);
      current.size = Math.max(current.size, item.size);
    }
  }
  return lines.map((line) => ({
    text: line.parts.map((p) => p.text).join(' ').replace(/\s{2,}/g, ' ').trim(),
    size: line.size,
    y: line.y,
  }));
}

export async function parsePdf(arrayBuffer, { title } = {}) {
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer), useSystemFonts: true }).promise;
  const pageCount = doc.numPages;
  const slides = [];

  for (let n = 1; n <= pageCount; n++) {
    const page = await doc.getPage(n);
    const textContent = await page.getTextContent();
    const lines = groupLines(textContent.items).filter((l) => l.text.length > 0);

    // Page bitmap — the truest representation of a textbook page.
    let image = null;
    try {
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2.4, Math.max(0.8, TARGET_WIDTH / base.width));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      image = canvas.toDataURL('image/jpeg', 0.78);
    } catch (err) {
      image = null;
    }

    const maxSize = Math.max(...lines.map((l) => l.size), 0);
    const titleLine = lines.find((l) => l.size >= maxSize * 0.95 && l.text.length <= 70) || lines[0];
    const bullets = lines
      .filter((l) => l !== titleLine)
      .map((l) => ({ text: l.text.slice(0, 200), emphasis: l.size >= maxSize * 0.85 }))
      .slice(0, 10);

    slides.push({
      kind: n === 1 ? 'cover' : 'content',
      layout: 'pdf',
      title: titleLine?.text?.slice(0, 90) || `${n}쪽`,
      bullets,
      image,
      page: n,
      notes: lines.map((l) => l.text).join('\n'),
    });
    page.cleanup();
  }

  const docTitle = title || slides[0]?.title || 'PDF 문서';
  return {
    type: 'pdf',
    title: docTitle,
    slides,
    stats: { pages: pageCount },
  };
}
