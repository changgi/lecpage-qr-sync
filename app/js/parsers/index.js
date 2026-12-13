// index.js — pick a parser by extension and return a parsed document.
import { parsePdf } from './pdf.js';
import { parsePptx } from './pptx.js';
import { parseDocx } from './docx.js';
import { parseHwpx } from './hwpx.js';
import { parseHwp } from './hwp.js';
import { paragraphsToSlides, normalizeText } from './structure.js';

export const SUPPORTED = {
  pdf: 'PDF',
  pptx: 'PowerPoint',
  docx: 'Word',
  hwpx: '한글(HWPX)',
  hwp: '한글(HWP)',
  txt: '텍스트',
  md: '마크다운',
};

export function detectType(name = '') {
  const ext = name.split('.').pop().toLowerCase();
  return SUPPORTED[ext] ? ext : null;
}

function textToParagraphs(text) {
  return normalizeText(text)
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (/^#{1,2}\s/.test(trimmed)) return { text: trimmed.replace(/^#+\s*/, ''), kind: 'h1' };
      if (/^#{3,}\s/.test(trimmed)) return { text: trimmed.replace(/^#+\s*/, ''), kind: 'h2' };
      return { text: trimmed };
    })
    .filter((p) => p.text);
}

export async function parseFile(file, { onProgress, slideOptions } = {}) {
  const type = detectType(file.name);
  if (!type) {
    throw new Error(`지원하지 않는 형식입니다: .${file.name.split('.').pop()} (PDF·PPTX·DOCX·HWP·HWPX·TXT)`);
  }
  onProgress?.({ stage: 'read', percent: 5, message: '파일 읽는 중' });
  const buffer = await file.arrayBuffer();
  const title = file.name.replace(/\.[^.]+$/, '');

  onProgress?.({ stage: 'parse', percent: 25, message: `${SUPPORTED[type]} 구조 분석 중` });

  if (type === 'pdf') return { ...(await parsePdf(buffer, { title })), type };
  if (type === 'pptx') return { ...(await parsePptx(buffer, { title })), type };
  if (type === 'docx') return { ...(await parseDocx(buffer, { title, ...slideOptions })), type };
  if (type === 'hwpx') return { ...(await parseHwpx(buffer, { title, ...slideOptions })), type };
  if (type === 'hwp') {
    const { paragraphs, meta } = await parseHwp(buffer);
    return {
      type,
      title,
      slides: paragraphsToSlides(paragraphs, { title, ...slideOptions }),
      stats: { paragraphs: paragraphs.length, hwpVersion: meta.version },
    };
  }

  // txt / md
  const text = new TextDecoder('utf-8').decode(buffer);
  return {
    type,
    title,
    slides: paragraphsToSlides(textToParagraphs(text), { title, ...slideOptions }),
    stats: { characters: text.length },
  };
}
