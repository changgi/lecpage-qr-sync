// presenter.js — the speaker's screen: slides + QR + live audience signals.
import { $, uid, toast, formatTime, download } from './util.js';
import { loadDeckLocal, saveDeckLocal } from './deck.js';
import { resolveRelay, Sync } from './sync.js';
import { renderSlide, slideLabel, spotFromEvent, applySpot } from './render.js';
import { drawQr } from './qr.js';
import { demoDeck } from './demo.js';
import { LiveBoard } from './board.js';
import { playIntro } from './intro.js';
import { buildReport } from './report.js';
import { renderStaticHtml } from './export.js';
import { packSpot, packIntro } from './compat.js';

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
  notes: [],
  audiencePeak: 0,
  startedAt: Date.now(),
  board: null,
  highlightMode: false,
  spot: null,
  quizOpen: false,
  version: '3.0.0',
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
  applySpot(stage, state.spot && state.spot.page === state.page ? state.spot.index : null);
  renderQuizResult();
  [...document.querySelectorAll('.strip-thumb')].forEach((el, i) =>
    el.classList.toggle('is-current', i === state.page)
  );
}

// 퀴즈 장에서 응답 분포를 막대로 보여준다 — 사이드 패널 + 강의장이 같이 보는 큰 그래프.
function quizCounts(slide) {
  return (slide && state.totals?.quiz?.[slide.id]) || {};
}

function quizRowsFor(slide) {
  const counts = quizCounts(slide);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...Object.values(counts));
  return {
    total,
    rows: (slide.quiz?.options || []).map((text, i) => {
      const count = counts[String(i)] || 0;
      return {
        key: String.fromCharCode(65 + i),
        text,
        count,
        percent: total ? Math.round((count / total) * 100) : 0,
        width: total ? Math.max(count ? 4 : 0, Math.round((count / max) * 100)) : 0,
        correct: Number(slide.quiz?.answer) === i,
      };
    }),
  };
}

function renderQuizResult() {
  const block = $('#quizBlock');
  const live = $('#quizLive');
  const slide = state.deck?.slides[state.page];
  const isQuiz = !!(slide && slide.kind === 'quiz' && slide.quiz);
  if (block) block.style.display = isQuiz ? 'block' : 'none';
  if (live) live.hidden = !isQuiz;
  if (!isQuiz) {
    updateBoardData();
    return;
  }

  const { total, rows } = quizRowsFor(slide);
  const compact = $('#quizResult');
  if (compact) {
    compact.innerHTML = rows
      .map(
        (row) => `<div class="quiz-result__row${row.correct ? ' is-correct' : ''}">
        <span style="width:14px">${row.key}</span>
        <span class="quiz-result__bar"><i style="width:${row.percent}%"></i></span>
        <span class="quiz-result__count">${row.count}</span>
      </div>`
      )
      .join('');
  }

  if (live) {
    live.classList.toggle('is-open', !!state.quizOpen);
    live.querySelector('#quizLiveQ').textContent = slide.quiz.question || slide.title || '';
    live.querySelector('#quizLiveTotal').textContent = total ? `${total}명 응답 · 실시간` : '응답을 기다리는 중';
    live.querySelector('#quizLiveBars').innerHTML = rows
      .map(
        (row) => `<div class="quiz-live__row${row.correct ? ' is-correct' : ''}" data-opt="${row.key}">
          <span class="quiz-live__key">${row.key}</span>
          <span class="quiz-live__text">${escape(row.text)}</span>
          <span class="quiz-live__track"><i style="width:${row.width}%"></i></span>
          <b class="quiz-live__pct">${row.percent}%</b>
        </div>`
      )
      .join('');
    live.querySelector('#quizLiveSegments').innerHTML = rows
      .map((row) => {
        const weight = row.count || 0.12;
        return `<span class="quiz-live__seg${row.correct ? ' is-correct' : ''}${row.count ? '' : ' is-zero'}"
          style="flex:${weight} 1 0" title="${escape(row.text)}">${row.count ? `${row.key} ${row.percent}%` : row.key}</span>`;
      })
      .join('');
    const toggle = live.querySelector('#quizLiveToggle');
    if (toggle) toggle.textContent = state.quizOpen ? '접기' : '자세히';
    live.classList.toggle('has-answers', total > 0);
  }
  updateBoardData();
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
  if (state.spot && state.spot.page !== next) {
    state.spot = null;
    updateSpotChip();
  }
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
      if (typeof msg.audience === 'number') {
        $('#audienceCount').textContent = msg.audience;
        state.audiencePeak = Math.max(state.audiencePeak || 0, Number(msg.audience) || 0);
        updateBoardData();
      }
      // 다른 발표자 기기(또는 재접속)가 짚은 줄도 같이 본다.
      if (msg.spot !== undefined) {
        state.spot = msg.spot;
        applySpot(stage, state.spot && state.spot.page === state.page ? state.spot.index : null);
        updateSpotChip();
      }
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
      if (typeof msg.audience === 'number') state.audiencePeak = Math.max(state.audiencePeak || 0, msg.audience);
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
      const all = msg.questions || [];
      // 새 릴레이에서는 소감이 kind:'note'로 함께 온다(옛 릴레이는 질문으로 보낸다).
      state.questions = all.filter((q) => q.kind !== 'note');
      state.notes = all.filter((q) => q.kind === 'note');
      renderQuestions();
      renderNotes();
      updateBoardData();
      return;
    }
    case 'question': {
      if (msg.question?.kind === 'note') state.notes.push(msg.question);
      else state.questions.push(msg.question);
      renderQuestions();
      renderNotes();
      updateBoardData();
      return;
    }
    case 'intro': {
      // 다른 발표자 기기(또는 재접속)에서 띄운 인트로도 같은 화면으로 보여 준다.
      playIntro({
        title: msg.title || state.deck?.title || '',
        subtitle: '휴대폰으로 QR을 찍으면 함께 시작합니다',
        seconds: msg.seconds || 5,
        room: roomCode,
        meta: `${state.deck?.slides.length || 0}장`,
      });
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

/* ---------------------------------------------------------------- 한 줄 소감 · 라이브 보드 */
function renderNotes() {
  const list = $('#noteList');
  const counter = $('#noteCount');
  if (!list) return;
  if (!state.notes.length) {
    list.innerHTML = '<p class="q-empty">아직 소감이 없습니다.</p>';
    if (counter) counter.textContent = '';
    return;
  }
  if (counter) counter.textContent = `· ${state.notes.length}`;
  list.innerHTML = '';
  for (const note of [...state.notes].reverse().slice(0, 30)) {
    const el = document.createElement('div');
    el.className = 'q-item q-item--note';
    el.innerHTML = `<div>${escape(note.text)}</div>
      <div class="q-item__meta"><span>${escape(note.name || '익명')} · ${formatTime(note.ts)}</span></div>`;
    list.appendChild(el);
  }
}

function updateBoardData() {
  if (!state.board) return;
  const slide = state.deck?.slides[state.page];
  state.board.setData({
    questions: state.questions,
    notes: state.notes,
    audience: Number($('#audienceCount')?.textContent || 0),
    reactions: state.totals?.reactions || {},
    deckTitle: state.deck?.title || '',
    quiz: slide && slide.kind === 'quiz' && slide.quiz ? { slide, counts: quizCounts(slide) } : null,
  });
  const badge = $('#boardBadge');
  if (badge) {
    const n = state.questions.length + state.notes.length;
    badge.textContent = n ? String(n) : '';
    badge.classList.toggle('is-on', n > 0);
  }
}

function ensureBoard() {
  if (!state.board) {
    state.board = new LiveBoard({ room: roomCode, joinUrl: joinUrl() });
    updateBoardData();
  }
  return state.board;
}

function toggleBoard(force) {
  const board = ensureBoard();
  if (force === true && !board.isOpen) board.open();
  else if (force === false && board.isOpen) board.close();
  else board.toggle();
  if (board.isOpen) updateBoardData();
}

/* ---------------------------------------------------------------- 발표자 짚기 (하이라이트 동기화) */
function setHighlightMode(on) {
  state.highlightMode = on;
  document.body.classList.toggle('is-spotting', on);
  const btn = $('#spotBtn');
  if (btn) {
    btn.classList.toggle('is-on', on);
    btn.textContent = on ? '하이라이트 · 켜짐' : '하이라이트';
  }
  const hint = $('#spotHint');
  if (hint) hint.hidden = !on;
  if (!on) clearSpot();
}

function clearSpot({ broadcast = true } = {}) {
  const had = !!state.spot;
  state.spot = null;
  applySpot(stage, null);
  updateSpotChip();
  if (had && broadcast) {
    state.sync?.send({ t: 'spot', page: state.page, index: null });
    // 옛 릴레이 호환 — 발표자 공지 통로로도 보낸다(청중이 알아본다).
    state.sync?.send({ t: 'say', text: packSpot(state.page, -1) });
  }
}

function markSpot(index, label) {
  // 같은 줄을 다시 누르면 해제 — 켜고 끄기를 오가기 쉽게.
  if (state.spot && state.spot.page === state.page && state.spot.index === index) {
    clearSpot();
    return;
  }
  state.spot = { page: state.page, index, label };
  applySpot(stage, index);
  updateSpotChip();
  state.sync?.send({ t: 'spot', page: state.page, index, label });
  // 옛 릴레이도 짚은 줄을 청중에게 보낸다(릴레이 빌드와 상관없이 동작).
  state.sync?.send({ t: 'say', text: packSpot(state.page, index) });
}

function updateSpotChip() {
  const chip = $('#spotChip');
  if (!chip) return;
  const active = !!(state.spot && state.spot.page === state.page);
  chip.hidden = !active;
  if (active) {
    const text = chip.querySelector('#spotChipText');
    if (text) text.textContent = state.spot.label || `${state.spot.index + 1}번째 항목`;
  }
}

/* ---------------------------------------------------------------- 인트로 카운트다운 */
function startIntro(seconds = 5) {
  const deckTitle = state.deck?.title || '';
  // 인트로를 띄운 순간을 강의 시작 시각으로 삼는다(리포트의 진행 시간).
  state.startedAt = Date.now();
  playIntro({
    title: deckTitle,
    subtitle: '휴대폰으로 QR을 찍으면 함께 시작합니다',
    seconds,
    room: roomCode,
    meta: `${state.deck?.slides.length || 0}장 · ${new Date().toLocaleDateString('ko-KR')}`,
  });
  state.sync?.send({ t: 'intro', seconds, title: deckTitle });
  // 옛 릴레이는 intro를 중계하지 않는다 — 공지 통로로 같은 신호를 한 번 더 보낸다.
  state.sync?.send({ t: 'say', text: packIntro(seconds, deckTitle) });
}

/* ---------------------------------------------------------------- 리포트 */
function downloadReport(kind = 'md') {
  if (!state.deck) {
    toast('교재를 먼저 불러와 주세요', 'error');
    return;
  }
  const report = buildReport({
    deck: state.deck,
    room: roomCode,
    reactions: state.totals?.reactions || {},
    checks: state.totals?.checks || {},
    quiz: state.totals?.quiz || {},
    questions: state.questions,
    notes: state.notes,
    audiencePeak: state.audiencePeak,
    startedAt: state.startedAt,
    endedAt: Date.now(),
  });
  const isHtml = kind === 'html';
  download(
    `${report.baseName}.${isHtml ? 'html' : 'md'}`,
    isHtml ? report.html : report.markdown,
    isHtml ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8'
  );
  toast(`리포트(${isHtml ? 'HTML' : 'Markdown'})를 내려받았습니다`, 'ok');
}

/** 강의 기록까지 담은 오프라인 아카이브 — 서버·인터넷 없이 열리는 HTML 한 파일. */
function downloadArchive() {
  if (!state.deck) {
    toast('교재를 먼저 불러와 주세요', 'error');
    return;
  }
  const report = buildReport({
    deck: state.deck,
    room: roomCode,
    reactions: state.totals?.reactions || {},
    checks: state.totals?.checks || {},
    quiz: state.totals?.quiz || {},
    questions: state.questions,
    notes: state.notes,
    audiencePeak: state.audiencePeak,
    startedAt: state.startedAt,
    endedAt: Date.now(),
  });
  const html = renderStaticHtml(state.deck, { summary: report.summary, room: roomCode });
  download(`${report.baseName.replace(/-강의리포트-/, '-아카이브-')}.html`, html, 'text/html;charset=utf-8');
  toast('아카이브 HTML을 내려받았습니다 — 인터넷 없이 열립니다', 'ok');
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
    let pkey = '';
    try {
      pkey = localStorage.getItem(`lecpage.pkey.${roomCode}`) || '';
    } catch (err) {
      pkey = '';
    }
    await fetch(`${relay}/api/rooms/${roomCode}/deck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(pkey ? { 'X-Presenter-Key': pkey } : {}) },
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
$('#boardBtn').addEventListener('click', () => toggleBoard());
$('#boardBtnSide').addEventListener('click', () => toggleBoard(true));
$('#introBtn').addEventListener('click', () => startIntro(5));
$('#introBtnSide').addEventListener('click', () => startIntro(5));
$('#reportMdBtn').addEventListener('click', () => downloadReport('md'));
$('#reportHtmlBtn').addEventListener('click', () => downloadReport('html'));
$('#archiveBtn')?.addEventListener('click', downloadArchive);
$('#quizLiveToggle')?.addEventListener('click', () => {
  state.quizOpen = !state.quizOpen;
  renderQuizResult();
});
$('#spotBtn')?.addEventListener('click', () => setHighlightMode(!state.highlightMode));
$('#spotChipClear')?.addEventListener('click', () => clearSpot());
stage.addEventListener('click', (event) => {
  if (!state.highlightMode) return;
  const hit = spotFromEvent(event);
  if (!hit) {
    clearSpot();
    return;
  }
  markSpot(hit.index, hit.label);
});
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
  if (e.key === 'Escape' && state.board?.isOpen) {
    state.board.close();
    return;
  }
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
    case 'b':
    case 'B':
      toggleBoard();
      break;
    case 'p':
    case 'P':
      setHighlightMode(!state.highlightMode);
      break;
    case 'i':
    case 'I':
      startIntro(5);
      break;
    default:
      break;
  }
});

boot();
