// board.js — 발표자 화면의 라이브 보드: 청중이 보낸 질문·한 줄 소감이 실시간으로 모이는 판.
// 큰 화면(프로젝터)에 띄워 두면 강의장이 함께 쓰는 방명록 겸 Q&A 월이 된다.
import { extractKeywords, reactionList } from './insights.js';
import { drawQr } from './qr.js';

const CARD_LIMIT = 24;

function escapeHtml(text = '') {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function timeLabel(ts) {
  try {
    return new Date(ts).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export class LiveBoard {
  constructor({ room = '', joinUrl = '', onClose } = {}) {
    this.room = room;
    this.joinUrl = joinUrl;
    this.onClose = onClose;
    this.data = { questions: [], notes: [], audience: 0, reactions: {}, deckTitle: '', quiz: null };
    this.seen = new Set();
    this.root = null;
    this.qrDrawn = false;
  }

  get isOpen() {
    return !!this.root;
  }

  mount() {
    if (this.root) return this.root;
    const root = document.createElement('div');
    root.className = 'live-board';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', '라이브 보드');
    root.innerHTML = `
      <header class="lb-head">
        <div>
          <p class="lb-eyebrow">LIVE BOARD · QR 참여</p>
          <h2 class="lb-title">지금 올라온 이야기</h2>
          <p class="lb-sub" id="lbDeck"></p>
        </div>
        <div class="lb-head__right">
          <div class="lb-stats">
            <span class="lb-stat"><b id="lbAud">0</b>참여</span>
            <span class="lb-stat"><b id="lbQ">0</b>질문</span>
            <span class="lb-stat"><b id="lbN">0</b>소감</span>
          </div>
          <button class="btn btn--ghost btn--sm lb-close" id="lbClose">닫기 (Esc)</button>
        </div>
      </header>
      <div class="lb-grid">
        <div class="lb-stream" id="lbStream"><p class="lb-empty">아직 올라온 이야기가 없습니다. 청중이 QR로 들어와 질문·소감을 보내면 여기에 쌓입니다.</p></div>
        <aside class="lb-side">
          <section class="lb-panel lb-panel--quiz" id="lbQuizPanel" hidden>
            <p class="lb-panel__label">퀴즈 응답 <span class="lb-quiz__total" id="lbQuizTotal">0명</span></p>
            <p class="lb-quiz__q" id="lbQuizQ"></p>
            <div class="lb-quiz__bars" id="lbQuizBars"></div>
          </section>
          <section class="lb-panel lb-join">
            <p class="lb-panel__label">참여 코드</p>
            <div class="lb-join__row">
              <div class="lb-join__qr"><canvas id="lbQr" width="260" height="260"></canvas></div>
              <div>
                <div class="lb-join__code">${escapeHtml(this.room || '----')}</div>
                <p class="lb-join__url" id="lbUrl">${escapeHtml(this.joinUrl || '')}</p>
              </div>
            </div>
          </section>
          <section class="lb-panel">
            <p class="lb-panel__label">키워드 월</p>
            <div class="lb-cloud" id="lbCloud"><span class="lb-cloud__empty">키워드가 모이면 여기에 뜹니다</span></div>
          </section>
          <section class="lb-panel">
            <p class="lb-panel__label">지금 반응</p>
            <div class="lb-reactions" id="lbReactions"></div>
          </section>
        </aside>
      </div>`;
    document.body.appendChild(root);
    this.root = root;
    root.querySelector('#lbClose').addEventListener('click', () => this.close());
    root.addEventListener('click', (event) => {
      if (event.target === root) this.close();
    });
    return root;
  }

  open() {
    this.mount();
    this.root.classList.remove('is-out');
    this.render();
    if (!this.qrDrawn && this.joinUrl) {
      try {
        drawQr(this.root.querySelector('#lbQr'), this.joinUrl, { size: 260 });
        this.qrDrawn = true;
      } catch {
        /* QR을 못 그려도 보드는 뜬다 */
      }
    }
  }

  close() {
    if (!this.root) return;
    const root = this.root;
    root.classList.add('is-out');
    this.root = null;
    this.qrDrawn = false;
    setTimeout(() => root.remove(), 260);
    this.onClose?.();
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  setData(patch = {}) {
    this.data = { ...this.data, ...patch };
    if (this.isOpen) this.render();
  }

  render() {
    if (!this.root) return;
    const { questions, notes, audience, reactions, deckTitle } = this.data;
    this.root.querySelector('#lbAud').textContent = String(audience || 0);
    this.root.querySelector('#lbQ').textContent = String(questions.length);
    this.root.querySelector('#lbN').textContent = String(notes.length);
    this.root.querySelector('#lbDeck').textContent = deckTitle || '';

    // ── 흐름: 최신이 위. 질문과 소감을 한 줄기로 섞는다.
    const stream = [...questions.map((q) => ({ ...q, kind: 'question' })), ...notes.map((n) => ({ ...n, kind: 'note' }))]
      .sort((a, b) => (b.ts || 0) - (a.ts || 0))
      .slice(0, CARD_LIMIT);
    const list = this.root.querySelector('#lbStream');
    list.classList.toggle('is-sparse', stream.length > 0 && stream.length <= 3);
    if (!stream.length) {
      list.innerHTML = '<p class="lb-empty">아직 올라온 이야기가 없습니다. 청중이 QR로 들어와 질문·소감을 보내면 여기에 쌓입니다.</p>';
    } else {
      list.innerHTML = stream
        .map((item) => {
          const isNew = !this.seen.has(item.id);
          return `<article class="lb-card ${item.kind === 'note' ? 'is-note' : 'is-question'}${isNew ? ' is-new' : ''}">
            <div class="lb-card__top">
              <span class="lb-card__tag">${item.kind === 'note' ? '한 줄 소감' : '질문'}</span>
              <span class="lb-card__who">${escapeHtml(item.name || '익명')}</span>
              <span class="lb-card__time">${timeLabel(item.ts)}</span>
            </div>
            <p class="lb-card__text">${escapeHtml(item.text)}</p>
            ${item.answered ? '<span class="lb-card__done">답변함</span>' : ''}
          </article>`;
        })
        .join('');
    }
    if (stream.length && stream.length <= 3) {
      list.insertAdjacentHTML(
        'beforeend',
        '<p class="lb-hint">청중이 보내는 대로 이 자리에 쌓입니다 · 오른쪽 <b>QR</b>로 함께 참여하세요</p>'
      );
    }
    stream.forEach((item) => this.seen.add(item.id));

    // ── 키워드 월: 소감이 많을수록 글자가 커진다.
    const keywords = extractKeywords([...notes, ...questions].map((item) => item.text), { limit: 16 });
    const cloud = this.root.querySelector('#lbCloud');
    cloud.innerHTML = keywords.length
      ? keywords
          .map((k, i) => {
            const size = Math.min(38, 15 + k.count * 5 + Math.max(0, 6 - i));
            return `<span class="lb-word" style="font-size:${size}px;animation-delay:${i * 60}ms">${escapeHtml(k.word)}<i>${k.count}</i></span>`;
          })
          .join('')
      : '<span class="lb-cloud__empty">키워드가 모이면 여기에 뜹니다</span>';

    // ── 퀴즈 응답 막대그래프: 지금 장이 퀴즈일 때만 뜨고, 응답이 들어오는 만큼 자란다.
    this.renderQuiz();

    // ── 반응 막대
    const rows = reactionList(reactions || {});
    const max = rows.reduce((n, r) => Math.max(n, r.count), 1);
    this.root.querySelector('#lbReactions').innerHTML = rows.length
      ? rows
          .map(
            (row) =>
              `<div class="lb-react"><span class="lb-react__label">${row.label}</span>
               <span class="lb-react__bar"><i style="width:${Math.round((row.count / max) * 100)}%"></i></span>
               <b>${row.count}</b></div>`
          )
          .join('')
      : '<p class="lb-empty">아직 반응이 없습니다.</p>';
  }

  /** 현재 장의 퀴즈 분포 — 강의장 전체가 같이 보는 실시간 그래프. */
  renderQuiz() {
    if (!this.root) return;
    const panel = this.root.querySelector('#lbQuizPanel');
    if (!panel) return;
    const quiz = this.data.quiz;
    if (!quiz || !quiz.slide?.quiz) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const counts = quiz.counts || {};
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const max = Math.max(1, ...Object.values(counts));
    this.root.querySelector('#lbQuizTotal').textContent = total ? `${total}명 응답` : '응답 전';
    this.root.querySelector('#lbQuizQ').textContent = quiz.slide.quiz.question || quiz.slide.title || '';
    this.root.querySelector('#lbQuizBars').innerHTML = quiz.slide.quiz.options
      .map((opt, i) => {
        const n = counts[String(i)] || 0;
        const pct = total ? Math.round((n / total) * 100) : 0;
        return `<div class="lb-quiz__row" data-opt="${i}">
          <span class="lb-quiz__key">${String.fromCharCode(65 + i)}</span>
          <span class="lb-quiz__text">${escapeHtml(opt)}</span>
          <span class="lb-quiz__track"><i style="width:${total ? Math.max(3, Math.round((n / max) * 100)) : 0}%"></i></span>
          <b class="lb-quiz__pct">${pct}%</b>
          <span class="lb-quiz__n">${n}</span>
        </div>`;
      })
      .join('');
  }
}
