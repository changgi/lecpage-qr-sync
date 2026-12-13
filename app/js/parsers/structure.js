// structure.js — turn a document's paragraph stream into lecture slides.

const HEADING_PATTERNS = [
  [/^제\s*\d+\s*[장절편]/, 1],
  [/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\s*[.．]/, 1],
  [/^\d+\s*[장절]\s/, 1],
  [/^[□■◇◆▣]/, 2],
  [/^[▶◀▷◁▼▲]\s*/, 2],
  [/^\d+\.\d+\s*[.\s]/, 2],
  [/^\d+\s*[.)]\s+/, 2],
];

const BULLET_PATTERN = /^[○●◦·•‣∙⦁\-–—]\s*/;
const NOTE_PATTERN = /^(※|＊|\*)\s*/;

export function normalizeText(text) {
  return text
    .replace(/\r/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 구분선(—, ---, ···)만 있는 줄은 내용이 아니다. */
function isDivider(text) {
  return /^[\s—–\-·•∙…\._,~=]{1,6}$/.test(text.trim());
}

export function classifyLine(raw) {
  const text = raw.trim();
  if (!text) return { kind: 'empty', text: '' };
  for (const [re, level] of HEADING_PATTERNS) {
    if (re.test(text)) {
      const body = text.replace(BULLET_PATTERN, '').replace(/^[□■◇◆▣▶◀▷◁▼▲]\s*/, '').trim();
      // 제N장·□·▶ 같은 표지는 강한 제목, 숫자 목록은 약한 제목으로 둔다.
      const strong = level === 1 || !/^\d+\s*[.)]/.test(text);
      return { kind: level === 1 ? 'h1' : 'h2', text: body.length ? body : text, strong };
    }
  }
  if (BULLET_PATTERN.test(text)) {
    return { kind: 'bullet', text: text.replace(BULLET_PATTERN, '').trim() };
  }
  if (NOTE_PATTERN.test(text)) {
    return { kind: 'note', text: text.replace(NOTE_PATTERN, '').trim() };
  }
  const sentenceEnd = /[.!?。？！]$|(다|요|함|음|됨|임|바|까|죠)\.?$/.test(text);
  if (text.length <= 28 && !sentenceEnd && !/[,:;]$/.test(text)) {
    return { kind: 'h2', text, strong: false };
  }
  return { kind: 'body', text };
}

function splitLongText(text, max = 200) {
  if (text.length <= max) return [text];
  const sentences = text.split(/(?<=[.?!。？！])\s+/);
  const chunks = [];
  let current = '';
  for (const s of sentences) {
    if ((current + ' ' + s).trim().length > max && current) {
      chunks.push(current.trim());
      current = s;
    } else {
      current = (current + ' ' + s).trim();
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

/**
 * Build slides from a flat paragraph stream (DOCX / HWP / HWPX / TXT).
 * @param {{text: string, level?: number, inTable?: boolean}[]} paragraphs
 * @param {{title?: string, maxBullets?: number}} options
 */
export function paragraphsToSlides(paragraphs, options = {}) {
  const maxBullets = options.maxBullets || 8;
  const maxChars = 520;
  const lines = paragraphs
    .flatMap((p) => normalizeText(p.text).split('\n').map((line) => ({ ...p, text: line })))
    .map((p) => {
      const info = classifyLine(p.text);
      // 표 안의 짧은 칸은 제목이 아니라 내용이다(서식 문서에서 장이 폭주하는 것을 막는다).
      if (p.inTable && (info.kind === 'h1' || info.kind === 'h2')) return { ...p, ...info, kind: 'bullet' };
      return { ...p, ...info };
    })
    .filter((p) => p.kind !== 'empty' && !isDivider(p.text));

  const slides = [];
  const cover = {
    kind: 'cover',
    title: (options.title || '').trim() || lines.find((l) => l.kind === 'h1' || l.kind === 'h2')?.text || '무제 강의',
    subtitle: '',
    bullets: [],
    notes: '',
  };

  // Lines before the first heading become the cover subtitle (at most three).
  let index = 0;
  const preamble = [];
  while (index < lines.length && preamble.length < 3 && lines[index].kind !== 'h1' && lines[index].kind !== 'h2') {
    preamble.push(lines[index].text);
    index++;
  }
  if (preamble.length) {
    cover.subtitle = preamble.slice(0, 3).join(' ');
    if (cover.title === preamble[0]) cover.subtitle = preamble.slice(1, 3).join(' ');
  }
  slides.push(cover);

  let current = null;
  let lastWasContent = false;
  const pushSlide = () => {
    if (current && (current.bullets.length || current.title)) slides.push(current);
    current = null;
  };
  const startSlide = (title) => {
    pushSlide();
    current = {
      kind: 'content',
      title,
      bullets: [],
      notes: '',
      charCount: 0,
    };
    lastWasContent = false;
  };

  const addBullet = (item) => {
    if (!current) startSlide('');
    current.bullets.push(item);
    current.charCount += item.text.length;
    lastWasContent = true;
    if (current.bullets.length >= maxBullets || current.charCount > maxChars) pushSlide();
  };

  while (index < lines.length) {
    const line = lines[index];
    if (line.kind === 'h1' || line.kind === 'h2') {
      // 약한 제목이 연달아 나오면(라벨 목록) 앞 장의 항목으로 붙인다.
      if (!line.strong && current && !lastWasContent) {
        addBullet({ text: line.text, emphasis: false });
      } else {
        startSlide(line.text);
      }
      index++;
      continue;
    }
    const parts = splitLongText(line.text, line.kind === 'bullet' ? 180 : 220);
    for (const part of parts) {
      if (line.kind === 'bullet') addBullet({ text: part, emphasis: false });
      else if (line.kind === 'note') addBullet({ text: part, emphasis: false, note: true });
      else addBullet({ text: part, emphasis: false, body: true });
    }
    index++;
  }
  pushSlide();

  const compacted = compactThinSlides(slides);

  return compacted
    .map((s, i) => ({
      ...s,
      index: i,
      notes: s.bullets?.map((b) => b.text).join('\n') || '',
    }))
    .filter((s) => s.kind === 'cover' || (s.title || s.bullets.length));
}

/**
 * 서식·공문서는 짧은 칸이 한 장씩 나오기 쉽다. 한 줄짜리 장들을 묶어
 * 읽을 수 있는 밀도로 만든다(장 수 폭주 방지).
 */
function compactThinSlides(slides) {
  const out = [];
  let group = [];
  const flush = () => {
    if (!group.length) return;
    if (group.length === 1) {
      out.push(group[0]);
    } else {
      out.push({
        kind: 'content',
        title: group[0].title || '문서 내용',
        bullets: group.map((s) => ({
          text: s.bullets.length ? `${s.title ? s.title + ' — ' : ''}${s.bullets[0].text}` : s.title,
          emphasis: false,
        })),
        notes: '',
      });
    }
    group = [];
  };

  for (const slide of slides) {
    const thin =
      slide.kind === 'content' &&
      slide.bullets.length <= 2 &&
      (slide.title || '').length + slide.bullets.reduce((n, b) => n + b.text.length, 0) <= 90;
    if (thin) {
      group.push(slide);
      if (group.length >= 6) flush();
    } else {
      flush();
      out.push(slide);
    }
  }
  flush();
  return out;
}
