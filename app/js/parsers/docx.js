// docx.js — Word(.docx) → paragraph stream.
import { paragraphsToSlides, normalizeText } from './structure.js';
import { first, all, attr, textOf, ensureJSZip } from './xml.js';

function styleMap(dom) {
  const map = {};
  for (const style of all(dom, 'w:style')) {
    const id = attr(style, 'w:styleId');
    const name = attr(first(style, 'w:name'), 'w:val') || id;
    if (id) map[id] = name;
  }
  return map;
}

function styleKind(pPr, styles) {
  const styleId = attr(first(pPr, 'w:pStyle'), 'w:val') || '';
  const name = styles[styleId] || styleId;
  if (/^(Heading|제목|heading)\s*1$/i.test(name) || /^title$/i.test(name)) return 'h1';
  if (/^(Heading|제목|heading)\s*[23]$/i.test(name)) return 'h2';
  if (first(pPr, 'w:numPr')) return 'bullet';
  return 'body';
}

function tableRows(tbl) {
  const rows = [];
  for (const tr of all(tbl, 'w:tr')) {
    const cells = all(tr, 'w:tc').map((tc) => all(tc, 'w:t').map((t) => t.textContent).join(' ').trim());
    if (cells.some(Boolean)) rows.push(cells.filter(Boolean).join(' · '));
  }
  return rows;
}

export async function parseDocx(arrayBuffer, { title, ...slideOptions } = {}) {
  const JSZip = await ensureJSZip();
  const zip = await JSZip.loadAsync(arrayBuffer);
  const docXml = await zip.file('word/document.xml').async('string');
  const dom = new DOMParser().parseFromString(docXml, 'application/xml');
  const body = first(dom, 'w:body');
  if (!body) throw new Error('Word 본문(document.xml)을 찾지 못했습니다.');
  const styles = styleMap(dom);

  const paragraphs = [];
  let tableCount = 0;
  for (const node of body.children) {
    if (node.nodeName === 'w:p') {
      const text = normalizeText(textOf(node, ['w:t']));
      if (!text) continue;
      paragraphs.push({ text, kind: styleKind(first(node, 'w:pPr'), styles) });
    } else if (node.nodeName === 'w:tbl') {
      for (const row of tableRows(node)) paragraphs.push({ text: row, kind: 'bullet', inTable: true });
      tableCount++;
    }
  }

  const coverTitle =
    title ||
    all(dom, 'dc:title')[0]?.textContent ||
    paragraphs.find((p) => p.kind === 'h1')?.text ||
    '';

  return {
    type: 'docx',
    title: coverTitle,
    slides: paragraphsToSlides(paragraphs, { title: coverTitle, ...slideOptions }),
    stats: { paragraphs: paragraphs.length, tables: tableCount },
  };
}
