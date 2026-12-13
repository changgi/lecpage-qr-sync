// structure.js — turn a document's paragraph stream into lecture slides.
//
// 두 가지 문서를 같은 엔진으로 다룬다.
//  1) 강의 원고처럼 문단이 이어지는 문서 (HWP·DOCX·TXT)
//  2) 서식·표가 중심인 문서 (HWPX 43장 사례) — 라벨/값이 한 줄씩 흩어져 장이 폭주한다
// 2)번은 라벨↔값을 한 항목으로 묶고, 장을 강의 분량(기본 8~15장)으로 접어 올린다.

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

/** 장 수 기본 한계 — 강의 한 판이 감당하는 분량. */
export const SLIDE_LIMITS = { min: 6, max: 15, maxBullets: 8, bulletChars: 170 };

/** 1.4 / 2.3.1 처럼 두 단계 이상 번호가 붙은 항목 라벨. */
const ITEM_NUMBER = /^\d+(?:[.-]\d+)+\.?\s/;
/** "5. 필요 자원" 처럼 한 단계 번호 + 마침표로 시작하는 장 제목. */
const CHAPTER_NUMBER = /^\d+\.\s+\S/;
/** 숫자·기호만 있는 칸(표의 행 번호 1, 2, 3 …)은 강의 내용이 아니다. */
const NOISE_CELL = /^[\s\d.,()\[\]·:;\-–—/]{1,4}$/;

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

/** 문장이 끝난 줄인가(라벨이 아니라 설명). "수요"·"자원" 같은 명사형 라벨을 문장으로 오인하지 않는다. */
function isSentenceLike(text) {
  const t = String(text || '').trim();
  if (/[.!?。？！]$/.test(t)) return true;
  return /(습니다|입니다|합니다|됩니다|이다|한다|된다|있다|없다|같다|보인다|해요|에요|예요|네요|군요|지요|죠|니까|까요)$/.test(t);
}

/** 표·서식의 라벨 후보: 짧고, 문장이 아니고, 목록 표지가 아니다. */
export function looksLikeLabel(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 34) return false;
  if (isSentenceLike(t)) return false;
  if (/[,;]$/.test(t)) return false;
  return true;
}

/** "5. 필요 자원" — 장 제목으로 볼 번호. */
export function isChapterHeading(text) {
  return CHAPTER_NUMBER.test(String(text || '').trim());
}

/** "1.4 도메인 연구자 전문성" — 항목 라벨로 볼 번호(두 단계 이상). */
export function isItemLabel(text) {
  return ITEM_NUMBER.test(String(text || '').trim());
}

function cleanHeading(text) {
  return String(text || '')
    .replace(/^[\s□■◇◆▣▶◀▷◁▼▲※*]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ lines */
/**
 * 문단 스트림을 한 줄 단위 레코드로 편다. 표 안의 짧은 칸은 제목이 아니라 내용이다.
 * @param {{text: string, level?: number, inTable?: boolean, kind?: string}[]} paragraphs
 */
export function prepareLines(paragraphs) {
  return (paragraphs || [])
    .flatMap((p) =>
      normalizeText(p.text || '')
        .split('\n')
        .map((line) => ({ inTable: !!p.inTable, level: p.level || 0, kindHint: p.kind, text: line }))
    )
    .map((p) => {
      const text = p.text.trim();
      const info = classifyLine(text);
      // 문서 스타일(DOCX 제목/목록)이 있으면 정규식 추측보다 그쪽을 믿는다.
      const styled = !p.inTable && ['h1', 'h2', 'bullet', 'note'].includes(p.kindHint);
      const kind = styled ? (info.kind === 'h1' ? 'h1' : p.kindHint) : info.kind;
      return { ...p, ...info, kind, strong: info.strong || kind === 'h1' };
    })
    .filter((p) => {
      if (p.kind === 'empty' || isDivider(p.text)) return false;
      if (NOISE_CELL.test(p.text) && !/[가-힣a-zA-Z]/.test(p.text)) return false;
      return true;
    })
    .map((p) => {
      // 표 안의 짧은 칸/서식 라벨은 '제목'이 아니라 '목록 항목'으로 다룬다.
      if (p.inTable && p.kind !== 'note') return { ...p, kind: p.kind === 'bullet' ? 'cell' : 'cell' };
      return p;
    });
}

/* ---------------------------------------------------------------- grouping */
/** 서식 라벨의 흔한 꼬리말 — 값이 짧아도 라벨/값으로 묶는다. */
const LABEL_SUFFIX = /(명|시기|일자|기간|부서|담당|팀|과|년|월|일|내용|비고|구분|유형|기준|범위|대상|방법|절차|결과|계획|예산|인원|규격|수량|단가|금액|주소|연락처)$/;

/** 라벨과 바로 뒤 값 줄을 한 항목으로 묶는다. */
function canPair(line, next) {
  if (!next || next.kind === 'empty') return false;
  if (line.kind !== 'cell' && line.kind !== 'h2') return false;
  if (!looksLikeLabel(line.text)) return false;
  if (next.kind === 'section' || isChapterHeading(next.text)) return false;
  // 표 밖의 제목 다음에 표가 오면 그 제목은 절 제목이다(라벨이 아니다).
  if (!line.inTable && next.inTable) return false;
  if (line.kind === 'h2' && next.kind === 'h2') {
    // 표지(□·▶)는 제목이다. 서식 상단의 라벨/값 쌍만 묶는다.
    if (line.strong || next.strong) return false;
    const shorter = next.text.trim().length > line.text.trim().length + 1;
    return shorter || LABEL_SUFFIX.test(line.text.trim());
  }
  return true;
}

/** 짧은 제목처럼 보이는 줄인가(표 안 칸은 제외). */
function looksLikeSectionTitle(line, text) {
  if (line.kind !== 'h2') return false;
  if (text.length > 40) return false;
  if (isItemLabel(text)) return false;
  return line.strong || !isSentenceLike(text);
}

/** 줄 목록을 장(section)·항목(item)·문단(para) 단위로 묶는다. */
export function groupUnits(lines) {
  const units = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const text = cleanHeading(line.text);
    if (!text) continue;

    if (line.kind === 'h1') {
      units.push({ type: 'section', text });
      continue;
    }

    // 라벨↔값 짝을 먼저 본다(서식 문서의 표 칸이 장으로 폭주하는 것을 막는다).
    const next = lines[i + 1];
    if (canPair(line, next)) {
      units.push({ type: 'item', label: text, text: next.text.trim(), inTable: line.inTable });
      i++;
      continue;
    }

    if (isChapterHeading(text)) {
      units.push({ type: 'section', text });
      continue;
    }

    if (looksLikeSectionTitle(line, text)) {
      units.push({ type: 'section', text });
      continue;
    }

    if (line.kind === 'note') {
      units.push({ type: 'note', text });
      continue;
    }
    if (line.kind === 'h2' && looksLikeLabel(text)) {
      // 값이 뒤따르지 않는 라벨은 강조 항목으로 둔다.
      units.push({ type: 'label', text });
      continue;
    }
    units.push({ type: 'para', text, bullet: line.kind === 'bullet' || line.kind === 'cell' });
  }
  return units;
}

/** 항목들을 장별로 나눈다. 제목만 있고 내용이 없는 장은 잃지 않고 라벨 항목으로 남긴다. */
export function groupSections(units) {
  const sections = [];
  let current = { title: '', items: [] };
  const flush = () => {
    if (current.title || current.items.length) sections.push(current);
    current = { title: '', items: [] };
  };
  for (const unit of units) {
    if (unit.type === 'section') {
      if (!current.title) {
        current.title = unit.text;
        continue;
      }
      if (!current.items.length) {
        // 앞 제목 아래에 바로 또 제목이 왔다 → 뒤 제목을 부제목으로 붙인다(□ 추진배경 ▸ 쟁점사항).
        current.items.push({ type: 'label', text: unit.text });
        continue;
      }
      flush();
      current.title = unit.text;
      continue;
    }
    current.items.push(unit);
  }
  flush();
  return sections;
}

/* ------------------------------------------------------------------- text */
function splitSentences(text) {
  return text
    .split(/(?<=[.?!。？！])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 긴 문장을 max자 이하 덩어리로 나눈다. */
export function splitLongText(text, max = SLIDE_LIMITS.bulletChars) {
  if (text.length <= max) return [text];
  const chunks = [];
  let current = '';
  for (const sentence of splitSentences(text)) {
    if (sentence.length > max) {
      if (current) {
        chunks.push(current.trim());
        current = '';
      }
      // 문장 하나가 너무 길면 쉼표·가운뎃점에서 한 번 더 끊는다.
      const parts = sentence.split(/(?<=[,.·])\s+/);
      let piece = '';
      for (const part of parts) {
        if ((piece + ' ' + part).trim().length > max && piece) {
          chunks.push(piece.trim());
          piece = part;
        } else {
          piece = (piece + ' ' + part).trim();
        }
      }
      if (piece.trim()) chunks.push(piece.trim());
      continue;
    }
    if ((current + ' ' + sentence).trim().length > max && current) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = (current + ' ' + sentence).trim();
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

/** 서식 문서의 값은 ' · '로 항목이 나열되곤 한다 — 읽기 좋은 불릿으로 쪼갠다. */
function splitByDots(text, max) {
  if (text.length < 110 || (text.match(/\s·\s/g) || []).length < 2) return splitLongText(text, max);
  const parts = text
    .split(/\s·\s/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out = [];
  let current = '';
  for (const part of parts) {
    if ((current ? current + ' · ' + part : part).length > max && current) {
      out.push(current);
      current = part;
    } else {
      current = current ? `${current} · ${part}` : part;
    }
  }
  if (current) out.push(current);
  return out;
}

/** 항목 하나를 불릿 목록으로. 첫 불릿은 라벨을 함께 갖는다(굵게 표시). */
export function itemToBullets(unit, max = SLIDE_LIMITS.bulletChars) {
  if (unit.type === 'item') {
    const label = unit.label || '';
    const body = unit.text || '';
    if (!body) return [{ text: label, emphasis: true }];
    const chunks = splitByDots(body, max);
    return chunks.map((chunk, i) => ({
      text: chunk,
      label: i === 0 ? label : '',
      emphasis: false,
    }));
  }
  if (unit.type === 'note') {
    return splitLongText(unit.text, max).map((text) => ({ text, note: true }));
  }
  if (unit.type === 'label') {
    return [{ text: unit.text, emphasis: true }];
  }
  return splitLongText(unit.text, max).map((text) => ({ text, body: !unit.bullet }));
}

/* ------------------------------------------------------------------ packing */
/** 장 하나를 분량(bulletChars·maxBullets)에 맞춰 여러 장으로 나눈다. */
function packSection(section, { maxBullets, bulletChars }, limits) {
  const slides = [];
  let bullets = [];
  let chars = 0;
  const flush = () => {
    if (!bullets.length) return;
    slides.push({ title: section.title, bullets, charCount: chars });
    bullets = [];
    chars = 0;
  };
  for (const unit of section.items) {
    const made = itemToBullets(unit, bulletChars);
    for (const bullet of made) {
      const size = (bullet.label ? bullet.label.length : 0) + bullet.text.length;
      if (bullets.length && (bullets.length >= maxBullets || chars + size > bulletChars)) flush();
      bullets.push(bullet);
      chars += size;
    }
  }
  flush();
  const base = section.title || '문서 개요';
  const total = slides.length;
  return slides.map((slide, i) => ({
    ...slide,
    title: total > 1 ? `${base} (${i + 1}/${total})` : base,
  }));
}

/** "일반 사항 (2/3)" → "일반 사항" — 접을 때 부분 번호는 의미가 없다. */
export function baseTitle(title) {
  return String(title || '').replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();
}

function slideWeight(slide) {
  return (slide.title || '').length + slide.bullets.reduce((n, b) => n + (b.label || '').length + b.text.length, 0);
}

/** 짧은 장 두 개를 한 장으로 접는다. */
export function mergeSlidePair(a, b) {
  const bullets = [...a.bullets];
  const headingA = baseTitle(a.title);
  const headingB = baseTitle(b.title);
  if (headingB && headingB !== headingA) bullets.push({ text: headingB, subhead: true });
  bullets.push(...b.bullets);
  const title = headingA || headingB || '문서 내용';
  return { title, bullets, charCount: (a.charCount || 0) + (b.charCount || 0) };
}

/**
 * 장 수를 목표 범위로 맞춘다. 넘치면 가장 가벼운 이웃 두 장을 접고,
 * 모자라면 가장 빽빽한 장을 반으로 가른다(불릿이 4개 이상일 때만).
 */
export function enforceLimits(slides, limits = {}) {
  const min = limits.min ?? SLIDE_LIMITS.min;
  const max = limits.max ?? SLIDE_LIMITS.max;
  const out = slides.map((s) => ({ ...s }));

  let guard = 0;
  const maxBullets = limits.maxBullets ?? SLIDE_LIMITS.maxBullets;
  while (out.length > max && out.length > 1 && guard++ < 200) {
    let bestIndex = -1;
    let bestScore = Infinity;
    for (let i = 0; i < out.length - 1; i++) {
      const merged = mergeSlidePair(out[i], out[i + 1]);
      const sameSection = baseTitle(out[i].title) === baseTitle(out[i + 1].title);
      // 같은 장의 이어짐은 살짝 우대하되, 한 장에 불릿이 너무 많이 몰리면 뒤로 미룬다.
      let score = slideWeight(out[i]) + slideWeight(out[i + 1]);
      if (sameSection) score *= 0.75;
      if (merged.bullets.length > maxBullets + 2) score += 1e6;
      if (score < bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }
    if (bestIndex < 0) bestIndex = 0;
    out.splice(bestIndex, 2, mergeSlidePair(out[bestIndex], out[bestIndex + 1]));
  }

  guard = 0;
  while (out.length < min && guard++ < 40) {
    let target = -1;
    let heaviest = 0;
    out.forEach((slide, i) => {
      if (slide.bullets.length >= 4 && slideWeight(slide) > heaviest) {
        heaviest = slideWeight(slide);
        target = i;
      }
    });
    if (target < 0) break;
    const slide = out[target];
    const half = Math.ceil(slide.bullets.length / 2);
    const first = { ...slide, bullets: slide.bullets.slice(0, half) };
    const second = {
      ...slide,
      title: `${slide.title || '문서 내용'} · 계속`,
      bullets: slide.bullets.slice(half),
    };
    out.splice(target, 1, first, second);
  }
  return out;
}

/* -------------------------------------------------------------------- deck */
function makeCover(title, subtitle = '') {
  return { kind: 'cover', title: title || '무제 강의', subtitle, bullets: [], notes: '' };
}

/**
 * 문단 스트림 → 슬라이드 배열(0번은 표지).
 * @param {{text: string, level?: number, inTable?: boolean}[]} paragraphs
 * @param {{title?: string, maxBullets?: number, minSlides?: number, maxSlides?: number,
 *          bulletChars?: number, density?: 'auto'|'compact'|'detail'}} options
 */
export function paragraphsToSlides(paragraphs, options = {}) {
  const density = options.density || 'auto';
  const base = { ...SLIDE_LIMITS };
  const limits = {
    maxBullets: options.maxBullets ?? (density === 'compact' ? 9 : base.maxBullets),
    minSlides: options.minSlides ?? (density === 'compact' ? 8 : density === 'detail' ? base.min : 6),
    maxSlides: options.maxSlides ?? (density === 'compact' ? 14 : density === 'detail' ? 40 : base.max),
    bulletChars: options.bulletChars ?? (density === 'compact' ? 210 : density === 'detail' ? 130 : base.bulletChars),
  };

  const lines = prepareLines(paragraphs);
  if (!lines.length) return [makeCover(options.title || '무제 강의')];

  // 표지: 문서 제목 + 첫 제목 앞의 머리말(최대 3줄).
  const cover = makeCover(options.title || '', '');
  let start = 0;
  if (!cover.title) {
    const firstHeading = lines.find((l) => l.kind === 'h1' || (l.kind === 'h2' && l.strong));
    cover.title = cleanHeading(firstHeading?.text || lines[0].text).slice(0, 120) || '무제 강의';
  }
  const preamble = [];
  while (start < lines.length && preamble.length < 3) {
    const line = lines[start];
    if (line.kind === 'h1' || line.kind === 'h2' || isChapterHeading(line.text)) break;
    if (line.text.trim() === cover.title.trim()) {
      start++;
      continue;
    }
    preamble.push(line.text.trim());
    start++;
  }
  cover.subtitle = preamble.join(' ').slice(0, 240);

  const units = groupUnits(lines.slice(start));
  const sections = groupSections(units);
  if (!sections.length) return [cover];

  // 장 수가 넘칠 때를 대비해, 문서 전체 분량에서 장당 예산을 먼저 잡는다.
  const totalChars = sections.reduce(
    (n, s) =>
      n +
      s.items.reduce((m, item) => m + ((item.label || '').length + (item.text || '').length || 0), 0),
    0
  );
  // 문서 전체 분량을 목표 장 수로 나눠 장당 글자 예산을 잡는다(짧은 문서는 바닥값으로 두껍게).
  const perSection = Math.max(1, limits.maxSlides - 1);
  const autoBudget = Math.round((totalChars / perSection) * 1.45);
  const bulletChars = Math.max(280, Math.min(820, Math.max(limits.bulletChars, autoBudget)));

  let content = [];
  for (const section of sections) {
    const packed = packSection(section, { maxBullets: limits.maxBullets, bulletChars }, limits);
    content.push(...packed);
  }
  content = enforceLimits(content, {
    min: Math.max(1, limits.minSlides - 1),
    max: Math.max(2, limits.maxSlides - 1),
  });

  const slides = [cover, ...content].map((slide, i) => ({
    ...slide,
    index: i,
    kind: slide.kind || 'content',
    bullets: (slide.bullets || []).filter((b) => b && b.text),
    notes:
      slide.notes ||
      (slide.bullets || [])
        .map((b) => (b.label ? `${b.label}: ${b.text}` : b.text))
        .join('\n'),
  }));

  return slides.filter((s) => s.kind === 'cover' || s.title || s.bullets.length);
}
