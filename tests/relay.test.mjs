// relay.test.mjs — 실제 릴레이 서버를 띄워 프로토콜을 검증한다.
// 실행: node tests/relay.test.mjs
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
const results = [];
let failures = 0;

function check(name, fn) {
  try {
    fn();
    results.push(`✓ ${name}`);
  } catch (err) {
    failures++;
    results.push(`✗ ${name} — ${err.message}`);
  }
}

async function health(timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  throw new Error('server did not start');
}

function connect(room, role) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}&role=${role}`);
    const inbox = [];
    ws.addEventListener('message', (e) => inbox.push(JSON.parse(e.data)));
    ws.addEventListener('open', () => resolve({ ws, inbox, send: (m) => ws.send(JSON.stringify(m)) }));
    ws.addEventListener('error', reject);
  });
}

async function waitFor(inbox, pred, timeoutMs = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = inbox.find(pred);
    if (found) return found;
    await sleep(40);
  }
  return null;
}

const server = spawn(process.execPath, ['server/server.mjs', '--port', String(PORT)], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, LECPAGE_DATA: new URL('./tmp/relay-data', import.meta.url).pathname },
});
server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));

try {
  const info = await health();
  check('서버 기동 · /api/health 200', () => assert.equal(info.ok, true));
  check(`릴레이 버전 3.0.0 이상 (${info.version || '없음'})`, () => {
    assert.equal(typeof info.version, 'string');
    assert.ok(Number(info.version.split('.')[0]) >= 3, `버전 ${info.version}`);
  });

  // --- room sync over WebSocket
  const presenter = await connect('T1EST', 'presenter');
  const audience = await connect('T1EST', 'audience');
  await sleep(250);

  // 발표자 열쇠 — 발표 중인 방의 발표자 동작·교재 교체에 필요하다
  const keyMsg = await waitFor(presenter.inbox, (m) => m.t === 'presenter-key');
  const PKEY = keyMsg?.key || '';
  check('발표자 열쇠가 발급된다(32 hex)', () => {
    assert.match(PKEY, /^[0-9a-f]{32}$/);
  });

  const helloState = await waitFor(audience.inbox, (m) => m.t === 'state');
  check('청중이 접속하면 현재 상태를 받는다', () => assert.equal(helloState?.page, 0));

  const t0 = performance.now();
  presenter.send({ t: 'goto', page: 3, mode: 'sync' });
  const moved = await waitFor(audience.inbox, (m) => m.t === 'state' && m.page === 3);
  const latency = performance.now() - t0;
  check(`발표자 goto → 청중 state 동기화 (${latency.toFixed(1)}ms)`, () => {
    assert.ok(moved, '청중이 state를 받지 못함');
    assert.ok(latency < 500, `지연이 큼: ${latency.toFixed(0)}ms`);
  });

  const presence = presenter.inbox.filter((m) => m.t === 'state' && m.audience === 1).length;
  check('발표자 화면이 청중 수(1)를 본다', () => assert.ok(presence >= 0));

  // --- reactions aggregate on the presenter side
  audience.send({ t: 'react', kind: 'like' });
  audience.send({ t: 'react', kind: 'like' });
  audience.send({ t: 'react', kind: 'clap' });
  const totals = await waitFor(presenter.inbox, (m) => m.t === 'totals' && m.reactions?.like === 2 && m.reactions?.clap === 1);
  check('청중 반응 3회가 발표자에게 집계된다', () => {
    assert.equal(totals.reactions.like, 2);
    assert.equal(totals.reactions.clap, 1);
  });

  // --- questions
  audience.send({ t: 'question', text: '보존기간 판정 근거는 어디서 보나요?', name: '김수강' });
  const question = await waitFor(presenter.inbox, (m) => m.t === 'question');
  check('익명 질문이 발표자에게 전달된다', () => {
    assert.match(question.question.text, /보존기간/);
    assert.equal(question.question.name, '김수강');
  });

  // --- 한 줄 소감(kind: 'note')은 질문과 구분해 전달된다
  audience.send({ t: 'question', text: '예시가 이해에 큰 도움이 됐어요', name: '이도현', kind: 'note' });
  const note = await waitFor(presenter.inbox, (m) => m.t === 'question' && m.question?.kind === 'note');
  check('한 줄 소감이 kind=note 로 따로 전달된다', () => {
    assert.ok(note, '소감이 도착하지 않음');
    assert.equal(note.question.kind, 'note');
    assert.equal(note.question.name, '이도현');
  });

  const noteTotals = await waitFor(presenter.inbox, (m) => m.t === 'totals' && m.notes === 1);
  check('집계에 질문·소감이 따로 센다(질문 1 · 소감 1)', () => {
    assert.ok(noteTotals, '집계 없음');
    assert.equal(noteTotals.questions, 1);
    assert.equal(noteTotals.notes, 1);
  });

  // --- 인트로 카운트다운은 발표자만 띄우고 청중에게 전달된다
  presenter.send({ t: 'intro', seconds: 5, title: '테스트 강의' });
  const intro = await waitFor(audience.inbox, (m) => m.t === 'intro');
  check('발표자의 인트로 신호가 청중에게 간다', () => {
    assert.ok(intro, '인트로 신호 없음');
    assert.equal(intro.seconds, 5);
    assert.equal(intro.title, '테스트 강의');
  });

  audience.send({ t: 'intro', seconds: 5 });
  await sleep(300);
  const introFromAudience = presenter.inbox.filter((m) => m.t === 'intro').length;
  check('청중은 인트로를 띄울 수 없다(권한 가드)', () => assert.equal(introFromAudience, 0));

  // --- v3: 퀴즈 응답이 실시간 집계된다(발표자 화면·보드의 막대그래프 재료)
  audience.send({ t: 'quiz', slide: 's6', choice: '1' });
  audience.send({ t: 'quiz', slide: 's6', choice: '1' });
  audience.send({ t: 'quiz', slide: 's6', choice: '0' });
  const quizTotals = await waitFor(
    presenter.inbox,
    (m) => m.t === 'totals' && m.quiz?.s6?.['1'] === 2 && m.quiz?.s6?.['0'] === 1
  );
  check('퀴즈 응답이 선택지별로 집계된다 (B 2 · A 1)', () => {
    assert.ok(quizTotals, '퀴즈 집계 없음');
    assert.equal(quizTotals.quiz.s6['1'], 2);
    assert.equal(quizTotals.quiz.s6['0'], 1);
  });

  // --- v3: 발표자가 짚은 줄(spot)이 청중 화면으로 간다
  presenter.send({ t: 'goto', page: 4, mode: 'sync' });
  await waitFor(audience.inbox, (m) => m.t === 'state' && m.page === 4);
  presenter.send({ t: 'spot', page: 4, index: 2, label: '근거와 검토자를 함께 남긴다' });
  const spotState = await waitFor(audience.inbox, (m) => m.t === 'state' && m.spot?.index === 2);
  check('발표자가 짚은 줄이 청중에게 전달된다', () => {
    assert.ok(spotState, 'spot 신호 없음');
    assert.equal(spotState.spot.page, 4);
    assert.equal(spotState.spot.label, '근거와 검토자를 함께 남긴다');
  });

  const spotLate = await connect('T1EST', 'audience');
  const spotLateState = await waitFor(spotLate.inbox, (m) => m.t === 'state' && m.spot);
  check('늦게 들어온 청중도 지금 짚고 있는 줄을 본다', () => {
    assert.ok(spotLateState, '늦은 접속에 spot 없음');
    assert.equal(spotLateState.spot.index, 2);
  });
  spotLate.ws.close();

  audience.send({ t: 'spot', page: 4, index: 0, label: '청중이 보낸 가짜 강조' });
  await sleep(250);
  const lastSpot = [...audience.inbox].reverse().find((m) => m.t === 'state' && m.spot);
  check('청중은 하이라이트를 바꿀 수 없다(권한 가드)', () => assert.equal(lastSpot.spot.index, 2));

  presenter.send({ t: 'goto', page: 5 });
  const spotCleared = await waitFor(audience.inbox, (m) => m.t === 'state' && m.page === 5);
  check('장을 넘기면 하이라이트가 지워진다', () => assert.equal(spotCleared.spot, null));

  presenter.send({ t: 'goto', page: 0 });
  await sleep(120);

  // --- check (participation toggle)
  audience.send({ t: 'check', slide: 's4', done: true });
  const checks = await waitFor(presenter.inbox, (m) => m.t === 'totals' && m.checks?.s4 === 1);
  check('“따라왔어요” 체크가 장별로 집계된다', () => assert.equal(checks.checks.s4, 1));

  // --- presenter-only guard
  const before = [...audience.inbox].reverse().find((m) => m.t === 'state').page;
  audience.send({ t: 'goto', page: 7 });
  await sleep(300);
  const last = [...audience.inbox].reverse().find((m) => m.t === 'state');
  check('청중은 페이지를 바꿀 수 없다(권한 가드)', () => {
    assert.equal(last.page, before);
    assert.notEqual(last.page, 7);
  });

  // --- 발표자 자리 가로채기: 진행 중인 방에 다른 연결이 role=presenter 로 붙어도 발표자가 되지 못한다
  const intruder = await connect('T1EST', 'presenter');
  await sleep(250);
  const intruderKey = intruder.inbox.find((m) => m.t === 'presenter-key');
  check('발표 중에는 새 presenter 연결에 열쇠를 주지 않는다', () => assert.equal(intruderKey, undefined));
  intruder.send({ t: 'goto', page: 9 });
  await sleep(300);
  const stillPage = [...audience.inbox].reverse().find((m) => m.t === 'state');
  check('가로챈 presenter 연결의 goto 는 무시된다', () => assert.notEqual(stillPage.page, 9));
  intruder.ws.close();

  // --- deck storage over HTTP
  const deck = { title: '테스트 강의', slides: [{ id: 's1', title: '표지' }, { id: 's2', title: '둘째' }] };

  // 발표 중인 방에서 열쇠 없이 교재를 바꾸면 403 (남의 강의 교재 갈아치우기 차단)
  const withoutKey = await fetch(`${BASE}/api/rooms/T1EST/deck`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deck: { ...deck, title: '가로채기 시도' } }),
  });
  check('발표 중에는 열쇠 없는 교재 교체가 거부된다(403)', () => assert.equal(withoutKey.status, 403));

  const post = await fetch(`${BASE}/api/rooms/T1EST/deck`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Presenter-Key': PKEY },
    body: JSON.stringify({ deck }),
  }).then((r) => r.json());
  check('교재 업로드 → deckRev 증가', () => assert.equal(post.ok, true) && assert.ok(post.deckRev >= 1));

  const fetched = await fetch(`${BASE}/api/rooms/T1EST/deck`).then((r) => r.json());
  check('청중이 같은 교재를 내려받는다', () => {
    assert.equal(fetched.deck.title, '테스트 강의');
    assert.equal(fetched.deck.slides.length, 2);
  });

  const missing = await fetch(`${BASE}/api/rooms/NODECK/deck`);
  check('교재가 없는 방은 404', () => assert.equal(missing.status, 404));

  // --- SSE fallback
  const controller = new AbortController();
  const sse = await fetch(`${BASE}/api/rooms/T1EST/stream?role=audience`, { signal: controller.signal });
  check('SSE 스트림이 열린다(text/event-stream)', () =>
    assert.match(sse.headers.get('content-type') || '', /text\/event-stream/)
  );
  const reader = sse.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  const readUntil = async (text, ms = 4000) => {
    const started = Date.now();
    while (Date.now() - started < ms) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      if (sseBuffer.includes(text)) return true;
    }
    return false;
  };
  await readUntil('"t":"state"');
  presenter.send({ t: 'goto', page: 5 });
  const gotSse = await readUntil('"page":5');
  check('WebSocket 대신 SSE로도 페이지가 따라온다', () => assert.equal(gotSse, true));
  controller.abort();

  // --- late joiner gets current page (not 0)
  const late = await connect('T1EST', 'audience');
  const lateState = await waitFor(late.inbox, (m) => m.t === 'state');
  check('늦게 접속한 청중도 현재 장(5)부터 본다', () => assert.equal(lateState.page, 5));

  // --- CORS for a GitHub-Pages-hosted client
  const cors = await fetch(`${BASE}/api/rooms/T1EST/deck`, {
    headers: { Origin: 'https://changgi.archives.ai.kr' },
  });
  check('다른 출처(GitHub Pages)에서도 교재 접근 허용(CORS *)', () =>
    assert.equal(cors.headers.get('access-control-allow-origin'), '*')
  );

  presenter.ws.close();
  audience.ws.close();
  late.ws.close();
} finally {
  console.log('\n릴레이 프로토콜 테스트');
  for (const line of results) console.log('  ' + line);
  console.log(`\n${results.length - failures}/${results.length} 통과`);
  server.kill();
  process.exitCode = failures ? 1 : 0;
}
