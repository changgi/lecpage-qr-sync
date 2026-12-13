// render.js — draw one slide of a deck into a DOM element (shared by both views).
import { escapeHtml } from './util.js';

const EMU_PER_PT = 12700;

function pptxSlide(slide, deck) {
  const size = deck.slideSize || { w: 12192000, h: 6858000 };
  const wrap = document.createElement('div');
  wrap.className = 'slide-pptx';
  wrap.style.background = slide.background || '#ffffff';
  wrap.style.aspectRatio = `${size.w} / ${size.h}`;

  const widthPt = size.w / EMU_PER_PT;
  const pct = (v, total) => `${(v / total) * 100}%`;

  for (const [blockIndex, block] of (slide.blocks || []).entries()) {
    const el = document.createElement('div');
    el.className = 'pptx-block';
    // 발표자가 짚은 블록을 청중 화면에서도 같은 자리에 표시하기 위한 고정 번호.
    el.dataset.spot = String(blockIndex);
    if (block.type === 'rect') {
      el.style.cssText = `left:${pct(block.x, size.w)};top:${pct(block.y, size.h)};width:${pct(block.w, size.w)};height:${pct(block.h, size.h)};background:${block.fill};`;
      wrap.appendChild(el);
      continue;
    }
    if (block.type === 'table') {
      el.style.cssText = `left:${pct(block.x, size.w)};top:${pct(block.y, size.h)};width:${pct(block.w, size.w)};height:${pct(block.h, size.h)};`;
      const table = document.createElement('table');
      table.className = 'pptx-table';
      for (const row of block.rows) {
        const tr = document.createElement('tr');
        for (const cell of row) {
          const td = document.createElement('td');
          td.textContent = cell;
          tr.appendChild(td);
        }
        table.appendChild(tr);
      }
      el.appendChild(table);
      wrap.appendChild(el);
      continue;
    }
    if (block.type === 'image') {
      el.className = 'pptx-block pptx-image';
      el.style.cssText = `left:${pct(block.x, size.w)};top:${pct(block.y, size.h)};width:${pct(block.w, size.w)};height:${pct(block.h, size.h)};`;
      const img = document.createElement('img');
      img.src = block.src;
      img.alt = '';
      el.appendChild(img);
      wrap.appendChild(el);
      continue;
    }

    // text
    el.className = 'pptx-block pptx-text';
    el.style.cssText = `left:${pct(block.x, size.w)};top:${pct(block.y, size.h)};width:${pct(block.w, size.w)};height:${pct(block.h, size.h)};`;
    if (block.fill) el.style.background = block.fill;
    for (const para of block.paragraphs || []) {
      const p = document.createElement('p');
      p.className = `pptx-p align-${para.align || 'l'} lvl-${Math.min(para.level || 0, 4)}`;
      const sizePt = para.runs.find((r) => r.size)?.size || 18;
      p.style.fontSize = `${(100 / widthPt) * sizePt}cqw`;
      if (para.bullet) {
        const bullet = document.createElement('span');
        bullet.className = 'pptx-bullet';
        bullet.textContent = para.bullet;
        p.appendChild(bullet);
      }
      for (const run of para.runs) {
        if (run.br) {
          p.appendChild(document.createElement('br'));
          continue;
        }
        const span = document.createElement('span');
        span.textContent = run.text;
        if (run.bold) span.style.fontWeight = '700';
        if (run.italic) span.style.fontStyle = 'italic';
        if (run.underline) span.style.textDecoration = 'underline';
        if (run.color) span.style.color = run.color;
        if (run.size) span.style.fontSize = `${(100 / widthPt) * run.size}cqw`;
        p.appendChild(span);
      }
      el.appendChild(p);
    }
    wrap.appendChild(el);
  }
  return wrap;
}

/** 불릿 한 줄의 클래스(강조·본문·메모·부제목). */
export function bulletClasses(b) {
  if (!b) return '';
  return [b.emphasis ? 'is-emphasis' : '', b.body ? 'is-body' : '', b.note ? 'is-note' : '', b.subhead ? 'is-subhead' : '']
    .filter(Boolean)
    .join(' ');
}

/** 불릿 한 줄 — 서식 문서의 라벨(1.4 도메인 연구자 전문성)은 굵게 앞세운다. */
export function bulletHtml(b) {
  if (!b) return '';
  const label = b.label ? `<b class="li-label">${escapeHtml(b.label)}</b> ` : '';
  return `${label}${escapeHtml(b.text || '')}`;
}

function outlineSlide(slide) {
  const wrap = document.createElement('div');
  wrap.className = 'slide-outline';
  const bullets = (slide.bullets || []).filter((b) => b.text);
  if (slide.kind === 'cover') {
    wrap.innerHTML = `
      <div class="outline-cover">
        <p class="eyebrow">LECTURE</p>
        <h1 data-spot="0">${escapeHtml(slide.title)}</h1>
        ${slide.subtitle ? `<p class="cover-sub" data-spot="1">${escapeHtml(slide.subtitle)}</p>` : ''}
      </div>`;
    return wrap;
  }
  const density = bullets.length > 8 ? 'is-dense' : '';
  wrap.innerHTML = `
    <div class="outline-body ${density}">
      <h2 data-spot="0">${escapeHtml(slide.title || '')}</h2>
      <ul>
        ${bullets
          .map((b, i) => `<li class="${bulletClasses(b)}" data-spot="${i + 1}">${bulletHtml(b)}</li>`)
          .join('')}
      </ul>
    </div>`;
  return wrap;
}

function pdfSlide(slide) {
  const wrap = document.createElement('div');
  wrap.className = 'slide-pdf';
  if (slide.image) {
    const img = document.createElement('img');
    img.src = slide.image;
    img.alt = slide.title || '';
    img.dataset.spot = '0';
    wrap.appendChild(img);
  } else {
    wrap.appendChild(outlineSlide(slide));
  }
  return wrap;
}

function quizSlide(slide) {
  const wrap = document.createElement('div');
  wrap.className = 'slide-quiz';
  const options = (slide.quiz?.options || [])
    .map(
      (opt, i) =>
        `<li data-spot="${i + 1}"><span class="quiz-key">${String.fromCharCode(65 + i)}</span>${escapeHtml(opt)}</li>`
    )
    .join('');
  wrap.innerHTML = `
    <div class="quiz-inner">
      <p class="eyebrow">QUIZ</p>
      <h2 data-spot="0">${escapeHtml(slide.quiz?.question || slide.title || '')}</h2>
      <ul>${options}</ul>
    </div>`;
  return wrap;
}

export function renderSlide(slide, deck, { audience = false } = {}) {
  if (!slide) return document.createElement('div');
  let node;
  if (slide.kind === 'quiz' && slide.quiz) node = quizSlide(slide);
  else if (slide.layout === 'pptx' && slide.blocks) node = pptxSlide(slide, deck);
  else if (slide.layout === 'pdf') node = pdfSlide(slide);
  else node = outlineSlide(slide);

  if (audience && (slide.layout === 'pdf' || slide.layout === 'pptx')) {
    node.classList.add('is-audience');
  }
  return node;
}

export function slideLabel(slide, i) {
  const t = (slide.title || '').trim();
  return t.length > 42 ? `${t.slice(0, 42)}…` : t || `${i + 1}장`;
}

/* ---------------------------------------------------------------- 발표자 짚기(하이라이트) */

/** 짚을 수 있는 요소 — 발표자·청중 화면이 같은 번호(data-spot)를 쓴다. */
export function spotTargets(root) {
  return root ? [...root.querySelectorAll('[data-spot]')] : [];
}

/** 발표者が 클릭한 요소의 번호와 짧은 이름. */
export function spotFromEvent(event) {
  const el = event.target?.closest?.('[data-spot]');
  if (!el) return null;
  // 퀴즈 선택지의 A·B 표시는 이름에 넣지 않는다(청중 화면에서도 같은 규칙).
  const clone = el.cloneNode(true);
  clone.querySelectorAll?.('.quiz-key').forEach((node) => node.remove());
  const text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
  return {
    index: Number(el.dataset.spot),
    label: text.length > 46 ? `${text.slice(0, 46)}…` : text,
  };
}

/** 한 요소에만 표시를 달고 나머지는 지운다. index가 null이면 모두 지운다. */
export function applySpot(root, index) {
  if (!root) return;
  for (const el of root.querySelectorAll('[data-spot].is-spot')) el.classList.remove('is-spot');
  if (index === null || index === undefined || index === '') return;
  const target = root.querySelector(`[data-spot="${Number(index)}"]`);
  if (target) target.classList.add('is-spot');
}
