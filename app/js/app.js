// app.js — the converter page: file in, lecture deck out.
import { $, toast, formatBytes, download, uid } from './util.js';
import { parseFile, detectType, SUPPORTED } from './parsers/index.js';
import { buildDeck, saveDeckLocal, listDecksLocal, deckSize } from './deck.js';
import { resolveRelay } from './sync.js';
import { drawQr } from './qr.js';
import { renderStaticHtml } from './export.js';

const state = {
  deck: null,
  room: null,
  relay: resolveRelay(),
  density: localStorage.getItem('lecpage.density') || 'auto',
  lastFile: null,
};

/** '자동'은 문서에 맞춰, '접기'는 8~14장, '촘촘히'는 장을 더 잘게 나눈다. */
function densityOptions() {
  if (state.density === 'compact') return { density: 'compact' };
  if (state.density === 'detail') return { density: 'detail' };
  return { density: 'auto' };
}

const drop = $('#drop');
const fileInput = $('#fileInput');
const progress = $('#progress');
const progressFill = $('#progressFill');
const progressLabel = $('#progressLabel');
const progressPct = $('#progressPct');
const result = $('#result');

/* ---------------------------------------------------------------- relay badge */
async function probeRelay() {
  const badge = $('#relayBadge');
  if (!state.relay) {
    badge.textContent = '로컬 모드';
    badge.title = '파일로 열었습니다. 발표자와 청중이 같은 브라우저일 때만 동기화됩니다.';
    return;
  }
  try {
    const res = await fetch(`${state.relay}/api/health`, { cache: 'no-store' });
    const data = await res.json();
    badge.textContent = data.ok ? '릴레이 연결됨' : '릴레이 응답 없음';
    badge.classList.toggle('is-follow', !!data.ok);
    badge.title = `${state.relay} · 방 ${data.rooms}개`;
  } catch {
    badge.textContent = '릴레이 없음';
    badge.title = '이 주소에서 릴레이를 찾지 못했습니다. 아래 릴레이 서버 항목에 주소를 넣어 주세요.';
  }
}

/* ---------------------------------------------------------------- progress */
function setProgress(percent, label) {
  progress.classList.add('is-on');
  progressFill.style.width = `${Math.max(3, Math.min(100, percent))}%`;
  progressPct.textContent = `${Math.round(percent)}%`;
  if (label) progressLabel.textContent = label;
}
function hideProgress() {
  setTimeout(() => progress.classList.remove('is-on'), 600);
}

/* ---------------------------------------------------------------- parse */
async function handleFile(file) {
  if (!file) return;
  if (!detectType(file.name)) {
    toast(`지원하지 않는 형식입니다: .${file.name.split('.').pop()}`, 'error');
    return;
  }
  drop.classList.add('is-busy');
  result.classList.remove('is-on');
  state.lastFile = file;
  setProgress(4, `${file.name} 읽는 중`);
  try {
    const parsed = await parseFile(file, {
      onProgress: ({ percent, message }) => setProgress(percent, message),
      slideOptions: densityOptions(),
    });
    setProgress(70, '강의 페이지 구성 중');
    const deck = await buildDeck(parsed, { fileName: file.name, fileSize: file.size });
    state.deck = deck;
    window.__lecpageDeck = deck; // 테스트/디버그용
    await saveDeckLocal(deck);
    setProgress(100, '완료');
    showResult(deck);
    toast(`${deck.slides.length}장으로 변환했습니다`, 'ok');
  } catch (err) {
    console.error(err);
    toast(err.message || '변환에 실패했습니다', 'error');
    progressLabel.textContent = '실패 — 다른 파일로 시도해 보세요';
  } finally {
    drop.classList.remove('is-busy');
    hideProgress();
    refreshRecent();
  }
}

function showResult(deck) {
  result.classList.add('is-on');
  $('#deckTitle').value = deck.title;
  const chars = deck.slides.reduce(
    (sum, s) => sum + (s.notes?.length || 0) + (s.title?.length || 0) + (s.bullets || []).reduce((n, b) => n + b.text.length, 0),
    0
  );
  const images = deck.slides.filter((s) => s.image || (s.blocks || []).some((b) => b.type === 'image')).length;
  $('#metricSlides').textContent = deck.slides.length;
  $('#metricChars').textContent = chars > 999 ? `${(chars / 1000).toFixed(1)}k` : chars;
  $('#metricImages').textContent = images;
  $('#metricSize').textContent = formatBytes(deckSize(deck));
  $('#deckMeta').textContent = `${SUPPORTED[deck.source.type] || deck.source.type} · ${deck.source.name} · ${deck.slides.filter((s) => s.kind === 'cover').length ? '표지 포함' : ''} ${new Date(deck.createdAt).toLocaleString('ko-KR')}`;

  const list = $('#thumbList');
  list.innerHTML = '';
  deck.slides.forEach((slide, i) => {
    const el = document.createElement('div');
    el.className = 'thumb';
    const preview = slide.image
      ? `<img src="${slide.image}" alt="" />`
      : `<span>${(slide.title || '').slice(0, 46) || `${i + 1}장`}</span>`;
    el.innerHTML = `
      <div class="thumb__frame">${preview}</div>
      <div class="thumb__meta"><span>${(slide.title || '—').slice(0, 18)}</span><span class="thumb__no">${i + 1}</span></div>`;
    el.addEventListener('click', () => openPresenter());
    list.appendChild(el);
  });

  prepareRoom(deck);
}

/* ---------------------------------------------------------------- room + QR */
// QR이 촘촘해지지 않도록, 설정 파일이 이미 아는 릴레이는 주소에 넣지 않는다.
function joinUrlFor(room) {
  const base = new URL('audience.html', location.href);
  base.searchParams.set('r', room);
  const relay = resolveRelay();
  const configured = (window.LECPAGE_RELAY || '').replace(/\/$/, '');
  if (relay && relay !== location.origin && relay !== configured) base.searchParams.set('relay', relay);
  return base.toString();
}

function prepareRoom(deck) {
  const room = state.room || uid(4);
  state.room = room;
  const url = joinUrlFor(room);
  $('#joinUrl').textContent = url;
  drawQr($('#qrSmall'), url, { size: 380 });
}

$('#copyJoin').addEventListener('click', async () => {
  if (!state.room) return;
  await navigator.clipboard.writeText(joinUrlFor(state.room));
  toast('청중 링크를 복사했습니다', 'ok');
});

// Publish the deck to the relay and open the presenter.
async function openPresenter() {
  if (!state.deck) return;
  const room = state.room || uid(4);
  state.room = room;
  const relay = resolveRelay();
  const params = new URLSearchParams({ deck: state.deck.id, room });
  if (relay && relay !== location.origin) params.set('relay', relay);

  if (relay) {
    try {
      let pkey = '';
      try {
        pkey = localStorage.getItem(`lecpage.pkey.${room}`) || '';
      } catch (err) {
        pkey = '';
      }
      const res = await fetch(`${relay}/api/rooms/${room}/deck`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(pkey ? { 'X-Presenter-Key': pkey } : {}) },
        body: JSON.stringify({ deck: state.deck }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      toast('릴레이에 교재를 올리지 못했습니다 — 이 기기에서만 동기화됩니다', 'error');
    }
  } else {
    toast('릴레이가 없어 같은 브라우저에서만 동기화됩니다', 'info');
  }
  location.href = `presenter.html?${params.toString()}`;
}

$('#startBtn').addEventListener('click', openPresenter);
$('#openPresenter').addEventListener('click', openPresenter);

$('#deckTitle').addEventListener('change', async (e) => {
  if (!state.deck) return;
  state.deck.title = e.target.value.trim() || state.deck.title;
  if (state.deck.slides[0]) state.deck.slides[0].title = state.deck.title;
  await saveDeckLocal(state.deck);
});

$('#deckJsonBtn').addEventListener('click', () => {
  if (!state.deck) return;
  download(`${state.deck.title || 'lecture'}.deck.json`, JSON.stringify(state.deck, null, 2));
});

$('#exportBtn').addEventListener('click', () => {
  if (!state.deck) return;
  const html = renderStaticHtml(state.deck);
  download(`${(state.deck.title || 'lecture').replace(/[\\/:*?"<>|]/g, '_')}.html`, html, 'text/html');
  toast('강의 사이트 HTML을 내려받았습니다', 'ok');
});

/* ---------------------------------------------------------------- 강의 분량 */
const densityButtons = [...document.querySelectorAll('.chip-btn')];
function paintDensity() {
  for (const button of densityButtons) {
    const on = button.dataset.density === state.density;
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const hint = $('#densityHint');
  if (hint) {
    hint.textContent =
      state.density === 'compact'
        ? '짧은 표·항목을 묶어 8~14장으로 접습니다 (서식 문서에 좋음)'
        : state.density === 'detail'
          ? '문서 구조를 그대로 살려 장을 더 잘게 나눕니다'
          : '서식·표 문서는 장을 자동으로 접어 강의 분량으로 맞춥니다';
  }
}
densityButtons.forEach((button) => {
  button.addEventListener('click', () => {
    state.density = button.dataset.density || 'auto';
    localStorage.setItem('lecpage.density', state.density);
    paintDensity();
    if (state.lastFile) handleFile(state.lastFile);
  });
});
paintDensity();

/* ---------------------------------------------------------------- file input */
drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener('change', (e) => handleFile(e.target.files?.[0]));

['dragenter', 'dragover'].forEach((type) =>
  drop.addEventListener(type, (e) => {
    e.preventDefault();
    drop.classList.add('is-over');
  })
);
['dragleave', 'drop'].forEach((type) =>
  drop.addEventListener(type, (e) => {
    e.preventDefault();
    if (type === 'dragleave' && e.relatedTarget && drop.contains(e.relatedTarget)) return;
    drop.classList.remove('is-over');
  })
);
drop.addEventListener('drop', (e) => {
  const file = e.dataTransfer?.files?.[0];
  handleFile(file);
});

/* ---------------------------------------------------------------- recent */
async function refreshRecent() {
  const decks = await listDecksLocal();
  const section = $('#recentSection');
  const list = $('#recentList');
  if (!decks.length) {
    section.style.display = 'none';
    return;
  }
  section.style.display = 'block';
  list.innerHTML = '';
  for (const item of decks.slice(0, 6)) {
    const deck = item.deck;
    const row = document.createElement('div');
    row.className = 'recent__item';
    row.innerHTML = `
      <div>
        <div class="recent__name">${deck.title}</div>
        <div class="recent__meta">${deck.slides.length}장 · ${SUPPORTED[deck.source.type] || deck.source.type} · ${new Date(item.savedAt).toLocaleString('ko-KR')}</div>
      </div>
      <button class="btn btn--ghost btn--sm">열기</button>`;
    row.addEventListener('click', async () => {
      state.deck = deck;
      state.room = null;
      showResult(deck);
      window.scrollTo({ top: 300, behavior: 'smooth' });
    });
    list.appendChild(row);
  }
}

/* ---------------------------------------------------------------- relay setting */
const relayInput = $('#relayInput');
relayInput.value = localStorage.getItem('lecpage.relay') || '';
$('#relaySave').addEventListener('click', async () => {
  const value = relayInput.value.trim();
  if (value) localStorage.setItem('lecpage.relay', value.replace(/\/$/, ''));
  else localStorage.removeItem('lecpage.relay');
  state.relay = resolveRelay();
  await probeRelay();
  toast('릴레이 주소를 저장했습니다', 'ok');
  if (state.deck) prepareRoom(state.deck);
});

/* ---------------------------------------------------------------- boot */
probeRelay();
refreshRecent();
setInterval(probeRelay, 60000);
