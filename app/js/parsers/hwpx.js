// hwpx.js — Hangul(.hwpx, OWPML zip) → paragraph stream.
import { paragraphsToSlides, normalizeText } from './structure.js';
import { ensureJSZip } from './xml.js';

const HP = 'http://www.hancom.co.kr/hwpml/2011/paragraph';

function collectTexts(node, out, depth = 0) {
  for (const child of node.children) {
    const name = child.localName;
    if (name === 't') out.text += child.textContent;
    else if (name === 'br') out.text += '\n';
    else if (name === 'tab') out.text += '\t';
    else if (name === 'tbl' && depth < 2) out.hasTable = true;
    else if (name !== 'linesegarray' && name !== 'lineseg') collectTexts(child, out, depth + 1);
  }
}

export async function parseHwpx(arrayBuffer, { title, ...slideOptions } = {}) {
  const JSZip = await ensureJSZip();
  const zip = await JSZip.loadAsync(arrayBuffer);
  const sections = Object.keys(zip.files)
    .filter((n) => /Contents\/section\d+\.xml$/i.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
  if (!sections.length) throw new Error('HWPX 본문(section*.xml)을 찾지 못했습니다.');

  const paragraphs = [];
  let tables = 0;
  let cells = 0;

  for (const sectionName of sections) {
    const xml = await zip.file(sectionName).async('string');
    const dom = new DOMParser().parseFromString(xml, 'application/xml');
    const ps = [...dom.getElementsByTagNameNS(HP, 'p')];
    for (const p of ps) {
      if (p.parentNode?.localName === 'tc') continue; // 셀 안 문단은 표에서 따로 처리
      const collected = { text: '', hasTable: false };
      collectTexts(p, collected);
      const text = normalizeText(collected.text);
      if (text) paragraphs.push({ text });

      if (collected.hasTable) {
        tables++;
        for (const tc of p.getElementsByTagNameNS(HP, 'tc')) {
          const cellText = [...tc.getElementsByTagNameNS(HP, 'p')]
            .map((cp) => [...cp.getElementsByTagNameNS(HP, 't')].map((t) => t.textContent).join(''))
            .join(' ')
            .trim();
          if (cellText) {
            paragraphs.push({ text: normalizeText(cellText), inTable: true });
            cells++;
          }
        }
      }
    }
  }

  const coverTitle = title || paragraphs.find((p) => !p.inTable)?.text || 'HWPX 문서';
  return {
    type: 'hwpx',
    title: coverTitle,
    slides: paragraphsToSlides(paragraphs, { title: coverTitle, ...slideOptions }),
    stats: { paragraphs: paragraphs.length, tables, cells },
  };
}
