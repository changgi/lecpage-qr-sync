// intro.js — 강의를 여는 5초 카운트다운(키네틱 인트로 카드). 발표자·청중 화면이 같은 것을 본다.
// DOM만 그리므로 프레임워크 없이 어디서든 재생된다.

const WORD_STAGGER_MS = 120;

function escapeHtml(text = '') {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/** 제목을 단어 단위로 쪼개 하나씩 올라오게 한다(한 단어가 너무 길면 그대로). */
function titleMarkup(title = '') {
  const words = String(title).trim().split(/\s+/).filter(Boolean);
  const list = words.length ? words : ['강의를', '시작합니다'];
  return list
    .slice(0, 8)
    .map((word, i) => `<span class="intro-word" style="animation-delay:${120 + i * WORD_STAGGER_MS}ms">${escapeHtml(word)}</span>`)
    .join(' ');
}

/**
 * 카운트다운 인트로를 띄운다.
 * @param {{title?: string, subtitle?: string, seconds?: number, onDone?: Function}} options
 * @returns {{cancel: Function, done: Promise<void>}}
 */
export function playIntro({ title = '', subtitle = '', seconds = 5, onDone } = {}) {
  document.querySelectorAll('.intro-overlay').forEach((el) => el.remove());
  const total = Math.max(3, Math.min(10, Number(seconds) || 5));
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const overlay = document.createElement('div');
  overlay.className = 'intro-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', '강의 시작 카운트다운');
  overlay.innerHTML = `
    <div class="intro-stage">
      <p class="intro-kicker">LECTURE STARTS IN</p>
      <div class="intro-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle class="intro-ring__track" cx="60" cy="60" r="54"></circle>
          <circle class="intro-ring__bar" cx="60" cy="60" r="54" style="animation-duration:${total}s"></circle>
        </svg>
        <span class="intro-count" aria-live="polite">${total}</span>
      </div>
      <h1 class="intro-title">${titleMarkup(title)}</h1>
      ${subtitle ? `<p class="intro-sub">${escapeHtml(subtitle)}</p>` : ''}
      <p class="intro-hint">휴대폰을 준비하세요 · QR로 함께 들어옵니다</p>
      <div class="intro-flash" aria-hidden="true">시작합니다</div>
    </div>`;
  document.body.appendChild(overlay);

  let current = total;
  let finished = false;
  const countEl = overlay.querySelector('.intro-count');

  const finish = () => {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    overlay.classList.add('is-flash');
    countEl.textContent = '0';
    const hold = reduce ? 350 : 1100;
    setTimeout(() => {
      overlay.classList.add('is-out');
      setTimeout(() => overlay.remove(), 420);
      onDone?.();
      resolveDone();
    }, hold);
  };

  let resolveDone = () => {};
  const done = new Promise((resolve) => (resolveDone = resolve));

  const timer = setInterval(() => {
    current -= 1;
    if (current <= 0) {
      finish();
      return;
    }
    countEl.textContent = String(current);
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
