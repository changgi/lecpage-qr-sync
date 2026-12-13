// intro.js — 강의를 여는 5초 오프너(v3). ai-dev-toolkit v3.51.0 `kinetic_opening` 5비트를
// 브라우저 DOM만으로 옮겼다: 반전 플래시 → 배지·티커 → 대각 룰·유령 번호 → 슬램(잔상 3장·충격 링)
// → 종이 패널·가림막 걷기 → 강연 카드·와이프. 발표자 화면과 청중 휴대폰이 같은 것을 본다.

function escapeHtml(text = '') {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/** 제목을 단어 단위로 쪼개 하나씩 박히게 한다(한 단어가 너무 길면 그대로). */
function titleWords(title = '') {
  const words = String(title).trim().split(/\s+/).filter(Boolean);
  return (words.length ? words : ['강의를', '시작합니다']).slice(0, 9);
}

function titleMarkup(words = []) {
  return words
    .map(
      (word, i) =>
        `<span class="intro-word" style="--i:${i}">${escapeHtml(word)}</span>`
    )
    .join(' ');
}

/** 슬램 직후의 잔상 3장 — 같은 글자를 겹쳐 두고 순서대로 지운다. */
function afterimages(words = []) {
  const line = words.map(escapeHtml).join(' ');
  return [0, 1, 2]
    .map((i) => `<span class="intro-afterimage" style="--af:${i}" aria-hidden="true">${line}</span>`)
    .join('');
}

/**
 * 카운트다운 오프너를 띄운다.
 * @param {{title?: string, subtitle?: string, seconds?: number, room?: string, meta?: string, onDone?: Function}} options
 * @returns {{cancel: Function, done: Promise<void>}}
 */
export function playIntro({ title = '', subtitle = '', seconds = 5, room = '', meta = '', onDone } = {}) {
  document.querySelectorAll('.intro-overlay').forEach((el) => el.remove());
  const total = Math.max(3, Math.min(10, Number(seconds) || 5));
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const words = titleWords(title);
  const ghost = String(total).padStart(2, '0');
  const today = new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });

  const overlay = document.createElement('div');
  overlay.className = `intro-overlay${reduce ? ' is-reduced' : ''}`;
  overlay.style.setProperty('--k', String(total / 5));
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', '강의 시작 카운트다운');
  overlay.innerHTML = `
    <div class="intro-flashbeat" aria-hidden="true"></div>
    <div class="intro-grid" aria-hidden="true"></div>
    <span class="intro-reg intro-reg--tl" aria-hidden="true"></span>
    <span class="intro-reg intro-reg--tr" aria-hidden="true"></span>
    <span class="intro-reg intro-reg--bl" aria-hidden="true"></span>
    <span class="intro-reg intro-reg--br" aria-hidden="true"></span>

    <div class="intro-ticker" aria-hidden="true"><span class="intro-ticker__run">${titleWords(
      title
    )
      .concat(['LIVE LECTURE', 'QR SYNC', 'LecPage'])
      .map((w) => `<b>${escapeHtml(w)}</b><i>◆</i>`)
      .join('')}</span></div>

    <div class="intro-stage">
      <p class="intro-kicker-pill">
        <span class="intro-kicker-pill__dot" aria-hidden="true"></span>
        LECTURE STARTS IN
        <b class="intro-count" aria-live="polite">${total}</b>
      </p>

      <div class="intro-rules" aria-hidden="true">
        <span class="intro-rule intro-rule--gold"></span>
        <span class="intro-rule intro-rule--red"></span>
        <span class="intro-ghost">${ghost}</span>
        <span class="intro-vlabel">LEC PAGE · ${escapeHtml(today)}</span>
      </div>

      <div class="intro-slam">
        <h1 class="intro-title" aria-label="${escapeHtml(title)}">
          ${afterimages(words)}
          <span class="intro-words">${titleMarkup(words)}</span>
          <svg class="intro-underline" viewBox="0 0 240 14" preserveAspectRatio="none" aria-hidden="true">
            <path d="M3 9c38-6 82-7 118-5 33 2 74 3 116-1" />
          </svg>
          <span class="intro-shock" aria-hidden="true"></span>
          <span class="intro-spark intro-spark--a" aria-hidden="true"></span>
          <span class="intro-spark intro-spark--b" aria-hidden="true"></span>
          <span class="intro-spark intro-spark--c" aria-hidden="true"></span>
        </h1>
      </div>

      <div class="intro-panel">
        <span class="intro-curtain" aria-hidden="true">START</span>
        <p class="intro-sub">${escapeHtml(subtitle || '휴대폰으로 QR을 찍으면 함께 시작합니다')}</p>
      </div>

      <div class="intro-card">
        <p class="intro-card__kicker">LIVE LECTURE <span class="intro-rec">REC</span></p>
        <p class="intro-card__title">${escapeHtml(title || '오늘의 강의')}</p>
        <div class="intro-card__meta">
          ${room ? `<span>ROOM <b>${escapeHtml(room)}</b></span>` : '<span>QR SYNC</span>'}
          <span>${escapeHtml(meta || '')}</span>
        </div>
        <div class="intro-card__bar" aria-hidden="true"><i></i></div>
      </div>
    </div>

    <div class="intro-wipe" aria-hidden="true"></div>
    <div class="intro-flash" aria-hidden="true">시작합니다</div>`;
  document.body.appendChild(overlay);

  const countEl = overlay.querySelector('.intro-count');
  const ghostEl = overlay.querySelector('.intro-ghost');
  let current = total;
  let finished = false;
  let timer = null;
  let resolveDone = () => {};
  const done = new Promise((resolve) => (resolveDone = resolve));

  const finish = () => {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    overlay.classList.add('is-flash');
    countEl.textContent = '0';
    if (ghostEl) ghostEl.textContent = '00';
    const hold = reduce ? 260 : 700;
    setTimeout(() => {
      overlay.classList.add('is-out');
      setTimeout(() => {
        overlay.remove();
        onDone?.();
        resolveDone();
      }, 420);
    }, hold);
  };

  timer = setInterval(() => {
    current -= 1;
    if (current <= 0) {
      finish();
      return;
    }
    countEl.textContent = String(current);
    if (ghostEl) ghostEl.textContent = String(current).padStart(2, '0');
    countEl.classList.remove('is-pop');
    void countEl.offsetWidth; // 애니메이션 재시작
    countEl.classList.add('is-pop');
  }, 1000);

  countEl.classList.add('is-pop');
  overlay.addEventListener('click', finish);
  const onKey = (event) => {
    if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      finish();
    }
  };
  document.addEventListener('keydown', onKey);

  return {
    cancel: () => {
      clearInterval(timer);
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      resolveDone();
    },
    done: done.then(() => document.removeEventListener('keydown', onKey)),
  };
}
