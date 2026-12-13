// presenter.js — the speaker's screen: slides + QR + live audience signals.
import { $, uid, toast, formatTime } from './util.js';
import { loadDeckLocal, saveDeckLocal } from './deck.js';
import { resolveRelay, Sync } from './sync.js';
import { renderSlide, slideLabel } from './render.js';
import { drawQr } from './qr.js';
import { demoDeck } from './demo.js';

const params = new URLSearchParams(location.search);
const roomCode = (params.get('room') || uid(4)).toUpperCase();
const deckParam = params.get('deck');
const isDemo = params.get('demo') === '1';
const relay = resolveRelay(params.get('relay'));

const state = {
  deck: null,
  page: 0,
  mode: 'sync',
  rev: -1,
  sync: null,
  checks: {},
  totals: null,
  questions: [],
  startedAt: Date.now(),
};

const stage = $('#stage');

/* ---------------------------------------------------------------- deck load */
async function loadDeck() {
  if (isDemo) return demoDeck();
  if (deckParam) {
    const local = await loadDeckLocal(deckParam);
    if (local) return local;
  }
  // fall back to whatever the relay holds for this room
  try {
    const res = await fetch(`${relay || location.origin}/api/rooms/${roomCode}/deck`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      return data.deck;
    }
  } catch {
    /* offline */
  }
  return null;
}

function joinUrl() {
  const url = new URL('audience.html', location.href);
  url.searchParams.set('r', roomCode);
  const configured = (window.LECPAGE_RELAY || '').replace(/\/$/, '');
  if (relay && relay !== location.origin && relay !== configured) url.searchParams.set('relay', relay);
  return url.toString();
}

/* ---------------------------------------------------------------- render */
function renderCurrent() {
  if (!state.deck) return;
  const slide = state.deck.slides[state.page];
  stage.innerHTML = '';
  stage.appendChild(renderSlide(slide, state.deck));
  $('#pagePill').textContent = `${state.page + 1} / ${state.deck.slides.length}`;
  $('.pres-title').textContent = state.deck.title;
  renderQuizResult();
  [...document.querySelectorAll('.strip-thumb')].forEach((el, i) =>
    el.classList.toggle('is-current', i === state.page)
  );
}

// 퀴즈 장에서 응답 분포를 막대로 보여준다.
function renderQuizResult() {
  const block = $('#quizBlock');
  const slide = state.deck?.slides[state.page];
  if (!slide || slide.kind !== 'quiz' || !slide.quiz) {
    block.style.display = 'none';
    return;
  }
  block.style.display = 'block';
  const counts = state.totals?.quiz?.[slide.id] || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
  $('#quizResult').innerHTML = slide.quiz.options
    .map((opt, i) => {
      const n = counts[String(i)] || 0;
      return `<div class="quiz-result__row">
        <span style="width:14px">${String.fromCharCode(65 + i)}</span>
        <span class="quiz-result__bar"><i style="width:${Math.round((n / total) * 100)}%"></i></span>
        <span class="quiz-result__count">${n}</span>
      </div>`;
    })
    .join('');
}

function buildStrip() {
  const strip = $('#slideStrip');
  strip.innerHTML = '';
  state.deck.slides.forEach((slide, i) => {
    const el = document.createElement('button');
    el.className = 'strip-thumb';
    el.title = slideLabel(slide, i);
    el.innerHTML = slide.image
      ? `<img src="${slide.image}" alt="" loading="lazy">`
      : `<span style="font-size:8px;color:#a79c8e;padding:4px;display:block;line-height:1.3">${(slide.title || '').slice(0, 24)}</span>`;
    el.innerHTML += `<span class="strip-thumb__no">${i + 1}</span>`;
    el.addEventListener('click', () => goto(i, { broadcast: true }));
    strip.appendChild(el);
  });
}

/* ---------------------------------------------------------------- navigation */
function goto(page, { broadcast = true } = {}) {
  if (!state.deck) return;
  const next = Math.max(0, Math.min(state.deck.slides.length - 1, page));
  const changed = next !== state.page;
  state.page = next;
  renderCurrent();
  if (broadcast) sendState();
  if (changed) history.replaceState(null, '', `?${params.toString()}`);
}

function sendState() {
  state.sync?.send({ t: 'goto', page: state.page, mode: state.mode });
}

function setMode(mode) {
  state.mode = mode;
  $('#lockBtn').textContent = mode === 'sync' ? '청중 따라오기 · 켜짐' : '청중 따라오기 · 꺼짐(자유 열람)';
  state.sync?.send({ t: 'mode', value: mode });
}

/* ---------------------------------------------------------------- sync wiring */
function statusLabel(status) {
  const dot = $('#statusDot');
  dot.className = 'dot';
  if (status === 'live') {
    dot.classList.add('is-live');
    $('#statusText').textContent = relay ? '릴레이 연결됨 · 실시간' : '실시간';
  } else if (status === 'connecting') {
    $('#statusText').textContent = '연결 중…';
  } else if (status === 'local') {
    dot.classList.add('is-local');
    $('#statusText').textContent = '이 브라우저에서만 동기화';
  } else if (status === 'offline') {
    dot.classList.add('is-off');
    $('#statusText').textContent = '오프라인';
  }
}

function onMessage(msg) {
  switch (msg.t) {
    case 'state': {
      if (typeof msg.audience === 'number') $('#audienceCount').textContent = msg.audience;
      // Another presenter (or a re-connect) advanced the deck.
      if (msg.rev > state.rev && msg.page !== state.page) {
        state.rev = msg.rev;
        state.page = Math.min(msg.page, (state.deck?.slides.length || 1) - 1);
        state.mode = msg.mode || 'sync';
        renderCurrent();
      } else if (msg.rev > state.rev) {
        state.rev = msg.rev;
      }
      return;
    }
    case 'totals': {
      state.totals = msg;
      for (const [k, v] of Object.entries(msg.reactions || {})) {
        const cell = document.querySelector(`[data-k="${k}"]`);
        if (cell) cell.textContent = v;
      }
      const slideId = `s${state.page + 1}`;
      $('#checkCount').textContent = msg.checks?.[slideId] || 0;
      if (msg.questions !== undefined) $('#questionCount').textContent = msg.questions ? `· ${msg.questions}` : '';
      renderQuizResult();
      return;
    }
    case 'questions': {
      state.questions = msg.questions || [];
      renderQuestions();
      return;
    }
    case 'question': {
      state.questions.push(msg.question);
      renderQuestions();
      return;
    }
    default:
      return;
  }
}

function renderQuestions() {
  const list = $('#questionList');
  if (!state.questions.length) {
    list.innerHTML = '<p class="q-empty">아직 질문이 없습니다.</p>';
    $('#questionCount').textContent = '';
    return;
  }
  $('#questionCount').textContent = `· ${state.questions.length}`;
  list.innerHTML = '';
  for (const q of [...state.questions].reverse().slice(0, 30)) {
    const el = document.createElement('div');
    el.className = `q-item${q.answered ? ' is-answered' : ''}`;
    el.innerHTML = `
      <div>${escape(q.text)}</div>
      <div class="q-item__meta"><span>${escape(q.name || '익명')} · ${formatTime(q.ts)}</span>
      <button class="btn btn--ghost btn--sm" data-id="${q.id}" style="padding:2px 8px;font-size:10.5px">${q.answered ? '되돌리기' : '답변함'}</button></div>`;
    el.querySelector('button').addEventListener('click', () => {
      state.sync?.send({ t: 'answer', id: q.id, answered: !q.answered });
      q.answered = !q.answered;
      renderQuestions();
    });
    list.appendChild(el);
  }
}

function escape(text = '') {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/* ---------------------------------------------------------------- QR overlay */
function openQrOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'qr-overlay';
  overlay.innerHTML = `
    <div class="qr-overlay__card">
      <h2>지금 화면으로 들어오세요</h2>
      <p>휴대폰 카메라로 아래 QR을 찍으세요</p>
      <div class="qr-frame" style="margin:0 auto"><canvas id="qrBig" width="520" height="520"></canvas></div>
      <div class="qr-overlay__code">${roomCode}</div>
      <p style="margin-top:10px">${escape(joinUrl())}</p>
    </div>
    <button class="btn btn--ghost qr-overlay__close">닫기 (Esc)</button>`;
  document.body.appendChild(overlay);
  drawQr(overlay.querySelector('#qrBig'), joinUrl(), { size: 520 });
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.classList.contains('qr-overlay__close')) close();
  });
  document.addEventListener('keydown', function onKey(e) {
    if (e.key === 'Escape') {
      close();
      document.removeEventListener('keydown', onKey);
    }
  });
}

/* ------------------------------------------------- witness deck upload (keeps the room usable after a refresh) */
async function publishDeck() {
  if (!relay || !state.deck) return;
  try {
    await fetch(`${relay}/api/rooms/${roomCode}/deck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deck: state.deck }),
    });
  } catch {
    /* the index page may have already published it */
  }
}

/* ---------------------------------------------------------------- boot */
async function boot() {
  const deck = await loadDeck();
  if (!deck) {
    stage.innerHTML = `<div class="waiting" style="color:#8d8275">
      <div>교재를 찾지 못했습니다.<br />변환 화면에서 <b>발표 시작</b>을 다시 눌러 주세요.</div>
    </div>`;
    $('#statusText').textContent = '교재 없음';
    return;
  }
  state.deck = deck;
  state.page = Math.max(0, Math.min(deck.slides.length - 1, Number(params.get('p') || 0)));
  document.title = `${deck.title} — 발표 LecPage`;
  renderCurrent();
  buildStrip();
  if (!isDemo) await saveDeckLocal(deck);

  $('#roomCode').textContent = roomCode;
  $('#joinUrl').textContent = joinUrl();
  drawQr($('#qr'), joinUrl(), { size: 440 });

  state.sync = new Sync({
    room: roomCode,
    role: 'presenter',
    relay,
    onMessage,
    onStatus: statusLabel,
  }).start();

  if (isDemo) {
    state.sync.send({ t: 'goto', page: state.page, mode: state.mode });
  }
  await publishDeck();

  // clock
  setInterval(() => {
    const elapsed = Math.floor((Date.now() - state.startedAt) / 1000);
    const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const ss = String(elapsed % 60).padStart(2, '0');
    $('#clock').textContent = `${mm}:${ss}`;
  }, 1000);
}

/* ---------------------------------------------------------------- controls */
$('#prevBtn').addEventListener('click', () => goto(state.page - 1));
$('#nextBtn').addEventListener('click', () => goto(state.page + 1));
$('#qrBtn').addEventListener('click', openQrOverlay);
$('#lockBtn').addEventListener('click', () => setMode(state.mode === 'sync' ? 'free' : 'sync'));
$('#resetBtn').addEventListener('click', () => {
  state.sync?.send({ t: 'reset' });
  toast('반응을 초기화했습니다');
});
$('#focusBtn').addEventListener('click', () => document.body.classList.toggle('is-focus'));
$('#copyJoin').addEventListener('click', async () => {
  await navigator.clipboard.writeText(joinUrl());
  toast('청중 링크를 복사했습니다', 'ok');
});

document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  switch (e.key) {
    case 'ArrowRight':
    case 'PageDown':
    case ' ':
      e.preventDefault();
      goto(state.page + 1);
      break;
    case 'ArrowLeft':
    case 'PageUp':
      e.preventDefault();
      goto(state.page - 1);
      break;
    case 'Home':
      goto(0);
      break;
    case 'End':
      goto(state.deck.slides.length - 1);
      break;
    case 'q':
    case 'Q':
      openQrOverlay();
      break;
    case 'f':
    case 'F':
      document.body.classList.toggle('is-focus');
      break;
    case 'l':
    case 'L':
      setMode(state.mode === 'sync' ? 'free' : 'sync');
      break;
    default:
      break;
  }
});

boot();
