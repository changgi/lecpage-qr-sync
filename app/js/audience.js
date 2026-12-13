// audience.js — the phone view: follows the presenter, answers, asks.
import { $, toast } from './util.js';
import { resolveRelay, Sync } from './sync.js';
import { renderSlide, applySpot } from './render.js';
import { playIntro } from './intro.js';
import { unpack as unpackCompat } from './compat.js';

const params = new URLSearchParams(location.search);
const room = (params.get('r') || params.get('room') || '').toUpperCase();
const relay = resolveRelay(params.get('relay'));

const state = {
  deck: null,
  page: 0,
  presenterPage: 0,
  mode: 'sync',
  sync: null,
  checked: new Set(),
  myName: sessionStorage.getItem('lecpage.name') || '',
  quizChoice: null,
  fetchTries: 0,
  totals: null,
  audienceCount: 0,
  myReactions: 0,
  spot: null,
  introShownAt: 0,
};

const stage = $('#stage');

/* ---------------------------------------------------------------- deck */
async function fetchDeck() {
  if (!relay) {
    $('#stage').innerHTML = `<div class="waiting">릴레이 주소가 없어 교재를 받을 수 없습니다.<br />발표자에게 QR을 다시 요청해 주세요.</div>`;
    return;
  }
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const res = await fetch(`${relay}/api/rooms/${room}/deck`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        state.deck = data.deck;
        document.title = `${data.deck.title} — 참여`;
        $('#deckTitle').textContent = data.deck.title;
        state.page = Math.min(state.page, data.deck.slides.length - 1);
        render();
        return;
      }
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  $('#stage').innerHTML = `<div class="waiting">교재를 받지 못했습니다.<br />발표자가 <b>발표 시작</b>을 눌렀는지 확인해 주세요.</div>`;
}

/* ---------------------------------------------------------------- render */
function render() {
  if (!state.deck) return;
  const slide = state.deck.slides[state.page];
  stage.innerHTML = '';
  stage.appendChild(renderSlide(slide, state.deck, { audience: true }));
  $('#slideTitle').textContent = slide.title || '';
  $('#pagePill').textContent = `${state.page + 1} / ${state.deck.slides.length}`;
  $('#roomLabel').textContent = room;

  const btn = $('#checkBtn');
  const isChecked = state.checked.has(slide.id);
  btn.classList.toggle('is-on', isChecked);
  btn.textContent = isChecked ? '✓ 따라왔어요 (완료)' : '✓ 이 장 따라왔어요';

  renderQuiz(slide);
  applySpot(stage, state.spot && state.spot.page === state.page ? state.spot.index : null);
  updateSpotNote();
  // 퀴즈 장에서는 같은 질문을 두 번 보여 주지 않는다 — 아래 답 고르기 판이 본문이다.
  document.body.classList.toggle('is-quiz', !!(slide.kind === 'quiz' && slide.quiz));
  updateFollowPill();
}

function updateFollowPill() {
  const pill = $('#followPill');
  if (state.mode === 'free') {
    pill.textContent = state.page === state.presenterPage ? '자유 열람' : '자유 열람 · 발표자와 다름';
    pill.classList.remove('is-follow');
  } else {
    pill.textContent = '발표자와 같은 화면';
    pill.classList.add('is-follow');
  }
}

function renderQuiz(slide) {
  const slot = $('#quizSlot');
  slot.innerHTML = '';
  if (slide.kind !== 'quiz' || !slide.quiz) return;
  const counts = state.totals?.quiz?.[slide.id] || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...Object.values(counts));
  // 답을 고르기 전에는 분포를 감춘다(남의 답을 보고 고르지 않도록).
  const showResults = state.quizChoice !== null;
  const wrap = document.createElement('div');
  wrap.className = 'panel panel--pad quiz-panel';
  wrap.innerHTML = `<p class="eyebrow" style="margin-bottom:8px">답 고르기</p>
    <h2 class="quiz-panel__q">${escape(slide.quiz?.question || slide.title || '')}</h2>
    <p class="muted" style="font-size:12.5px;margin:0 0 10px">${
      state.quizChoice === null
        ? '맞다고 생각하는 항목을 눌러 주세요 · 발표자 화면에 바로 집계됩니다'
        : '답을 보냈습니다 · 지금 모인 응답입니다'
    }</p>`;
  slide.quiz.options.forEach((opt, i) => {
    const btn = document.createElement('button');
    const count = counts[String(i)] || 0;
    const pct = total ? Math.round((count / total) * 100) : 0;
    btn.className = `quiz-option${state.quizChoice === i ? ' is-picked' : ''}${
      Number(slide.quiz.answer) === i && showResults ? ' is-correct' : ''
    }`;
    btn.innerHTML = `<span class="quiz-option__key">${String.fromCharCode(65 + i)}</span><span class="quiz-option__text">${escape(opt)}</span>${
      showResults
        ? `<span class="quiz-option__result"><span class="quiz-option__track"><i style="width:${total ? Math.round((count / total) * 100) : 0}%"></i></span><b>${pct}%</b></span>`
        : ''
    }`;
    btn.addEventListener('click', () => {
      if (state.quizChoice !== null) return;
      state.quizChoice = i;
      state.answeredSlide = slide.id;
      state.sync?.send({ t: 'quiz', slide: slide.id, choice: String(i) });
      renderQuiz(slide);
      toast('답을 보냈습니다', 'ok');
    });
    wrap.appendChild(btn);
  });
  if (showResults) {
    wrap.insertAdjacentHTML(
      'beforeend',
      `<p class="quiz-panel__sum" id="quizSum">지금 <b>${total}</b>명이 답했습니다 · 발표자 화면과 같은 그래프</p>`
    );
  }
  slot.appendChild(wrap);
}

function escape(text = '') {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/** 옛 릴레이의 공지 통로로 온 하이라이트 — 지금 장이면 그 자리에 표시한다. */
function applyCompatSpot(compat) {
  if (compat.index < 0) {
    state.spot = null;
    applySpot(stage, null);
    updateSpotNote();
    return;
  }
  const same = state.spot && state.spot.page === compat.page && state.spot.index === compat.index;
  const el = compat.page === state.page ? stage.querySelector(`[data-spot="${compat.index}"]`) : null;
  const clone = el ? el.cloneNode(true) : null;
  clone?.querySelectorAll?.('.quiz-key').forEach((node) => node.remove());
  const fallbackLabel = (clone?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 46);
  state.spot = {
    page: compat.page,
    index: compat.index,
    label: same && state.spot.label ? state.spot.label : fallbackLabel,
  };
  if (compat.page === state.page) applySpot(stage, compat.index);
  updateSpotNote();
}

/* ---------------------------------------------------------------- sync */
function onMessage(msg) {
  if (msg.t === 'state') {
    state.presenterPage = msg.page;
    state.mode = msg.mode;
    if (msg.spot !== undefined) state.spot = msg.spot;
    if (msg.mode !== 'free' && msg.page !== state.page) {
      state.page = Math.min(msg.page, (state.deck?.slides.length || 1) - 1);
      state.quizChoice = null;
      render();
    } else {
      applySpot(stage, state.spot && state.spot.page === state.page ? state.spot.index : null);
      updateSpotNote();
      updateFollowPill();
    }
    if (typeof msg.audience === 'number') {
      state.audienceCount = msg.audience;
      $('.aud-head').dataset.audience = msg.audience;
    }
    updatePulse();
    return;
  }
  if (msg.t === 'totals') {
    state.totals = msg;
    updatePulse();
    // 퀴즈 장이면 모인 응답을 바로 반영한다(발표자 화면과 같은 그래프).
    const slide = state.deck?.slides[state.page];
    if (slide && slide.kind === 'quiz' && state.quizChoice !== null) renderQuiz(slide);
    return;
  }
  if (msg.t === 'say') {
    // 옛 릴레이 호환 신호 — 공지 통로에 실려 온 하이라이트·인트로.
    const compat = unpackCompat(msg.text);
    if (compat?.kind === 'spot') {
      applyCompatSpot(compat);
      return;
    }
    if (compat?.kind === 'intro') {
      if (Date.now() - state.introShownAt > 3000) {
        state.introShownAt = Date.now();
        playIntro({
          title: compat.title || state.deck?.title || '',
          subtitle: '곧 시작합니다 · 지금 화면에 함께 있습니다',
          seconds: compat.seconds,
          room,
          meta: `${state.deck?.slides.length || 0}장`,
        });
        if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
      }
      return;
    }
    toast(msg.text);
  }
  if (msg.t === 'intro') {
    if (Date.now() - state.introShownAt > 3000) {
      state.introShownAt = Date.now();
      playIntro({
        title: msg.title || state.deck?.title || '',
        subtitle: '곧 시작합니다 · 지금 화면에 함께 있습니다',
        seconds: msg.seconds || 5,
        room,
        meta: `${state.deck?.slides.length || 0}장`,
      });
      if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
    }
  }
}

function updatePulse() {
  const totals = state.totals || {};
  const people = state.audienceCount || (totals.audience ?? 0);
  const set = (id, value) => {
    const el = $(id);
    if (el) el.textContent = value === undefined || value === null ? '–' : String(value);
  };
  set('#pulsePeople', people > 0 ? people : '–');
  set('#pulseQ', totals.questions ?? 0);
  set('#pulseN', totals.notes ?? '–');
  set('#pulseMine', state.myReactions);
}

function updateSpotNote() {
  const note = $('#spotNote');
  if (!note) return;
  const active = !!(state.spot && state.spot.page === state.page);
  note.hidden = !active;
  if (active) {
    const label = state.spot.label || `${state.spot.index + 1}번째 항목`;
    note.querySelector('#spotNoteText').textContent = label;
  }
}

function movePage(delta) {
  if (!state.deck) return;
  state.page = Math.max(0, Math.min(state.deck.slides.length - 1, state.page + delta));
  state.quizChoice = null;
  render();
  if (state.mode === 'sync' && state.page !== state.presenterPage) {
    toast('발표자 화면과 다릅니다 · 따라가려면 아래 버튼', 'info');
  }
}

/* ---------------------------------------------------------------- question sheet */
function openQuestionSheet() {
  const host = $('#sheetHost');
  host.innerHTML = `
    <div class="q-sheet">
      <div class="q-sheet__card">
        <p class="eyebrow" style="margin:0">질문 보내기</p>
        <input class="input" id="qName" placeholder="이름 (선택)" value="${escape(state.myName)}" />
        <textarea id="qText" placeholder="궁금한 점을 적어 주세요. 발표자 화면에 바로 뜹니다."></textarea>
        <div class="aud-row">
          <button class="btn btn--ghost" id="qCancel">취소</button>
          <button class="btn" id="qSend">보내기</button>
        </div>
      </div>
    </div>`;
  const sheet = host.querySelector('.q-sheet');
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) host.innerHTML = '';
  });
  $('#qCancel').addEventListener('click', () => (host.innerHTML = ''));
  $('#qSend').addEventListener('click', () => {
    const text = $('#qText').value.trim();
    if (!text) return;
    state.myName = $('#qName').value.trim().slice(0, 20);
    sessionStorage.setItem('lecpage.name', state.myName);
    state.sync?.send({ t: 'question', text, name: state.myName || '익명' });
    host.innerHTML = '';
    toast('질문을 보냈습니다 · 발표자 화면에 표시됩니다', 'ok');
  });
  $('#qText').focus();
}

/* ---------------------------------------------------------------- 한 줄 소감 시트 */
const QUICK_WORDS = ['#유익해요', '#기록', '#AI', '#더듣고싶어요', '#현장감'];

function openNoteSheet() {
  const host = $('#sheetHost');
  host.innerHTML = `
    <div class="q-sheet">
      <div class="q-sheet__card">
        <p class="eyebrow" style="margin:0">한 줄 소감</p>
        <p class="muted" style="font-size:12.5px;margin:-4px 0 2px">짧게 남겨 주세요 · 발표자 라이브 보드에 바로 올라갑니다</p>
        <input class="input" id="nName" placeholder="이름 (선택)" value="${escape(state.myName)}" />
        <textarea id="nText" maxlength="160" placeholder="예) 오늘 예시가 이해에 큰 도움이 됐어요"></textarea>
        <div class="quick-chips" id="quickChips">
          ${QUICK_WORDS.map((word) => `<button type="button" class="quick-chip" data-word="${escape(word)}">${escape(word)}</button>`).join('')}
        </div>
        <div class="aud-row">
          <button class="btn btn--ghost" id="nCancel">취소</button>
          <button class="btn" id="nSend">보내기</button>
        </div>
      </div>
    </div>`;
  const sheet = host.querySelector('.q-sheet');
  sheet.addEventListener('click', (event) => {
    if (event.target === sheet) host.innerHTML = '';
  });
  $('#nCancel').addEventListener('click', () => (host.innerHTML = ''));
  host.querySelectorAll('.quick-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const field = $('#nText');
      const word = chip.dataset.word || '';
      field.value = `${field.value ? field.value.trim() + ' ' : ''}${word} `;
      field.focus();
    });
  });
  $('#nSend').addEventListener('click', () => {
    const text = $('#nText').value.trim();
    if (!text) {
      toast('한 줄만 적어 주세요');
      return;
    }
    state.myName = $('#nName').value.trim().slice(0, 20);
    sessionStorage.setItem('lecpage.name', state.myName);
    // 옛 릴레이는 kind를 버리지만 질문으로라도 도착한다(발표자가 소감으로 분류).
    state.sync?.send({ t: 'question', text: text.slice(0, 160), name: state.myName || '익명', kind: 'note' });
    host.innerHTML = '';
    toast('소감을 보냈습니다 · 발표자 보드에 올라갔어요', 'ok');
    if (navigator.vibrate) navigator.vibrate(18);
  });
  $('#nText').focus();
}

/* ---------------------------------------------------------------- wiring */
$('#prevBtn').addEventListener('click', () => movePage(-1));
$('#nextBtn').addEventListener('click', () => movePage(1));
$('#checkBtn').addEventListener('click', () => {
  if (!state.deck) return;
  const slide = state.deck.slides[state.page];
  const has = state.checked.has(slide.id);
  if (has) state.checked.delete(slide.id);
  else state.checked.add(slide.id);
  state.sync?.send({ t: 'check', slide: slide.id, done: !has });
  render();
});
$('#questionBtn').addEventListener('click', openQuestionSheet);
$('#noteBtn').addEventListener('click', openNoteSheet);

document.querySelectorAll('.react-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const kind = btn.dataset.k;
    state.myReactions += 1;
    updatePulse();
    state.sync?.send({ t: 'react', kind });
    btn.classList.add('is-on');
    setTimeout(() => btn.classList.remove('is-on'), 900);
    if (navigator.vibrate) navigator.vibrate(12);
  });
});

// swipe between slides
let touchStartX = null;
document.addEventListener('touchstart', (e) => {
  touchStartX = e.touches[0].clientX;
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (touchStartX === null) return;
  const dx = e.changedTouches[0].clientX - touchStartX;
  if (Math.abs(dx) > 55) movePage(dx < 0 ? 1 : -1);
  touchStartX = null;
}, { passive: true });

document.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') movePage(1);
  if (e.key === 'ArrowLeft') movePage(-1);
});

/* ---------------------------------------------------------------- boot */
async function boot() {
  if (!room) {
    stage.innerHTML = `<div class="waiting">방 코드가 없습니다.<br />발표자가 보여 준 QR을 다시 찍어 주세요.</div>`;
    return;
  }
  $('#roomLabel').textContent = room;
  state.sync = new Sync({
    room,
    role: 'audience',
    relay,
    onMessage,
    onStatus: (status) => {
      if (status === 'live') $('#followPill').classList.add('is-follow');
    },
  }).start();
  await fetchDeck();
}

boot();
