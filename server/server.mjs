#!/usr/bin/env node
// server.mjs — lecpage relay: static app + WebSocket/SSE room sync + deck storage.
// Run: node server/server.mjs [--port 8787]
// Serves ../app at /, and the relay at /ws and /api/*.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..', 'app');
const DATA_DIR = process.env.LECPAGE_DATA || path.resolve(__dirname, 'data');
const PORT = Number(process.env.PORT || argOf('--port') || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const ROOM_TTL_MS = 1000 * 60 * 60 * 12;

function argOf(flag) {
  const i = process.argv.indexOf(flag);
  return i > -1 ? process.argv[i + 1] : null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
};

// ---------------------------------------------------------------- room store
/** @type {Map<string, Room>} */
const rooms = new Map();

function newRoom(code) {
  return {
    code,
    deck: null,
    deckRev: 0,
    state: { page: 0, mode: 'sync', rev: 0, ts: Date.now(), spot: null },
    reactions: { like: 0, lost: 0, fast: 0, slow: 0, clap: 0 },
    questions: [],
    checks: new Map(), // slideId -> Set(clientId)
    quiz: new Map(), // slideId -> Map(choice -> count)
    clients: new Set(),
    updatedAt: Date.now(),
  };
}

function getRoom(code) {
  const key = normalizeCode(code);
  if (!key) return null;
  if (!rooms.has(key)) rooms.set(key, newRoom(key));
  const room = rooms.get(key);
  room.updatedAt = Date.now();
  return room;
}

function normalizeCode(code) {
  if (!code) return null;
  return String(code).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
}

function persist() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const dump = [...rooms.values()].map((r) => ({
      code: r.code,
      deck: r.deck,
      deckRev: r.deckRev,
      state: r.state,
      updatedAt: r.updatedAt,
    }));
    fs.writeFileSync(path.join(DATA_DIR, 'rooms.json'), JSON.stringify(dump));
  } catch (err) {
    // persistence is best-effort (read-only filesystems happen)
  }
}

const persistSoon = debounce(persist, 1200);

function restore() {
  try {
    const file = path.join(DATA_DIR, 'rooms.json');
    if (!fs.existsSync(file)) return;
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const item of list) {
      const room = newRoom(item.code);
      room.deck = item.deck || null;
      room.deckRev = item.deckRev || 0;
      room.state = item.state || room.state;
      room.updatedAt = item.updatedAt || Date.now();
      rooms.set(item.code, room);
    }
    console.log(`  복원된 방: ${rooms.size}개`);
  } catch (err) {
    console.warn('방 복원 실패:', err.message);
  }
}

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// ---------------------------------------------------------------- helpers
function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function readBody(req, limit = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function roomSnapshot(room) {
  return {
    t: 'state',
    room: room.code,
    page: room.state.page,
    mode: room.state.mode,
    rev: room.state.rev,
    deckRev: room.deckRev,
    hasDeck: !!room.deck,
    audience: [...room.clients].filter((c) => c.role !== 'presenter').length,
    presenters: [...room.clients].filter((c) => c.role === 'presenter').length,
    // 발표자가 지금 짚고 있는 줄 — 늦게 들어온 청중도 같은 곳을 본다.
    spot: room.state.spot || null,
    ts: room.state.ts,
  };
}

function totals(room) {
  return {
    t: 'totals',
    reactions: room.reactions,
    checks: countMap(room.checks),
    quiz: nestedCountMap(room.quiz),
    questions: room.questions.filter((q) => q.kind !== 'note').length,
    notes: room.questions.filter((q) => q.kind === 'note').length,
  };
}

function countMap(map) {
  const out = {};
  for (const [key, set] of map) out[key] = set.size;
  return out;
}

function nestedCountMap(map) {
  const out = {};
  for (const [key, inner] of map) {
    out[key] = Object.fromEntries(inner);
  }
  return out;
}

function broadcast(room, message, except = null) {
  const data = JSON.stringify(message);
  for (const client of room.clients) {
    if (client === except) continue;
    sendTo(client, data);
  }
}

function sendTo(client, data) {
  if (client.kind === 'ws') {
    if (client.ws.readyState === client.ws.OPEN) client.ws.send(data);
  } else if (client.res) {
    client.res.write(`data: ${data}\n\n`);
  }
}

function applyEvent(room, msg, client) {
  switch (msg.t) {
    case 'goto': {
      if (client.role !== 'presenter') return;
      const page = Number(msg.page);
      if (!Number.isFinite(page)) return;
      room.state.page = Math.max(0, Math.round(page));
      room.state.mode = msg.mode === 'free' ? 'free' : room.state.mode;
      // 장을 넘기면 이전 장의 하이라이트는 의미가 없다.
      if (room.state.spot && room.state.spot.page !== room.state.page) room.state.spot = null;
      room.state.rev++;
      room.state.ts = Date.now();
      broadcast(room, roomSnapshot(room));
      persistSoon();
      return;
    }
    case 'spot': {
      // 발표자가 짚은 줄(하이라이트) — 번호 하나만 나르므로 가볍다.
      if (client.role !== 'presenter') return;
      const raw = msg.index;
      const index = raw === null || raw === undefined || raw === '' ? null : Math.max(0, Math.round(Number(raw)));
      if (index === null) {
        room.state.spot = null;
      } else if (!Number.isFinite(index)) {
        return;
      } else {
        room.state.spot = {
          page: Math.max(0, Math.round(Number(msg.page) || 0)),
          index,
          label: String(msg.label || '').slice(0, 80),
          ts: Date.now(),
        };
      }
      room.state.ts = Date.now();
      broadcast(room, roomSnapshot(room));
      return;
    }
    case 'mode': {
      if (client.role !== 'presenter') return;
      room.state.mode = msg.value === 'free' ? 'free' : 'sync';
      room.state.rev++;
      room.state.ts = Date.now();
      broadcast(room, roomSnapshot(room));
      return;
    }
    case 'focus': {
      // presenter highlights one slide element (optional)
      broadcast(room, { t: 'focus', slide: msg.slide, ts: Date.now() });
      return;
    }
    case 'react': {
      const kind = String(msg.kind || '').slice(0, 12);
      if (!kind) return;
      room.reactions[kind] = (room.reactions[kind] || 0) + 1;
      broadcast(room, totals(room));
      persistSoon();
      return;
    }
    case 'check': {
      const slide = String(msg.slide || '').slice(0, 40);
      if (!slide) return;
      if (!room.checks.has(slide)) room.checks.set(slide, new Set());
      const set = room.checks.get(slide);
      if (msg.done === false) set.delete(client.id);
      else set.add(client.id);
      broadcast(room, totals(room));
      return;
    }
    case 'quiz': {
      const slide = String(msg.slide || '').slice(0, 40);
      const choice = String(msg.choice ?? '').slice(0, 8);
      if (!slide || !choice) return;
      if (!room.quiz.has(slide)) room.quiz.set(slide, new Map());
      const inner = room.quiz.get(slide);
      inner.set(choice, (inner.get(choice) || 0) + 1);
      broadcast(room, totals(room));
      return;
    }
    case 'question': {
      const text = String(msg.text || '').trim().slice(0, 400);
      if (!text) return;
      const question = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        text,
        name: String(msg.name || '익명').slice(0, 24),
        ts: Date.now(),
        answered: false,
        // 'note' = 한 줄 소감(라이브 보드용). 옛 클라이언트는 보내지 않는다.
        kind: msg.kind === 'note' ? 'note' : 'question',
      };
      room.questions.push(question);
      if (room.questions.length > 200) room.questions.shift();
      broadcast(room, { t: 'question', question });
      broadcast(room, totals(room));
      persistSoon();
      return;
    }
    case 'answer': {
      if (client.role !== 'presenter') return;
      const q = room.questions.find((item) => item.id === msg.id);
      if (q) q.answered = !!msg.answered;
      broadcast(room, { t: 'questions', questions: room.questions });
      return;
    }
    case 'reset': {
      if (client.role !== 'presenter') return;
      room.reactions = { like: 0, lost: 0, fast: 0, slow: 0, clap: 0 };
      room.checks.clear();
      room.quiz.clear();
      broadcast(room, totals(room));
      return;
    }
    case 'intro': {
      // 강의 시작 카운트다운 — 발표자가 띄우면 청중 휴대폰에서도 같이 센다.
      if (client.role !== 'presenter') return;
      broadcast(
        room,
        { t: 'intro', seconds: Math.max(3, Math.min(10, Number(msg.seconds) || 5)), title: String(msg.title || '').slice(0, 120), ts: Date.now() },
        client
      );
      return;
    }
    case 'say': {
      // presenter announcement banner
      if (client.role !== 'presenter') return;
      broadcast(room, { t: 'say', text: String(msg.text || '').slice(0, 120), ts: Date.now() });
      return;
    }
    default:
      break;
  }
}

function attachClient(room, client) {
  room.clients.add(client);
  client.role = client.role || 'audience';
  client.id = client.id || Math.random().toString(36).slice(2, 10);
  sendTo(client, JSON.stringify(roomSnapshot(room)));
  sendTo(client, JSON.stringify(totals(room)));
  sendTo(client, JSON.stringify({ t: 'questions', questions: room.questions }));
  broadcast(room, roomSnapshot(room));
  console.log(`[${room.code}] +${client.role} (${room.clients.size})`);
}

function detachClient(room, client) {
  room.clients.delete(client);
  broadcast(room, roomSnapshot(room));
  console.log(`[${room.code}] -${client.role} (${room.clients.size})`);
}

// ---------------------------------------------------------------- HTTP
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'OPTIONS') {
    json(res, 204, {});
    return;
  }

  if (url.pathname === '/api/health') {
    json(res, 200, {
      ok: true,
      service: 'lecpage-relay',
      version: '3.0.0',
      rooms: rooms.size,
      uptime: Math.round(process.uptime()),
      now: Date.now(),
    });
    return;
  }

  const deckMatch = /^\/api\/rooms\/([A-Za-z0-9]+)\/deck$/.exec(url.pathname);
  if (deckMatch) {
    const room = getRoom(deckMatch[1]);
    if (!room) {
      json(res, 400, { ok: false, error: 'bad-room' });
      return;
    }
    if (req.method === 'GET') {
      if (!room.deck) {
        json(res, 404, { ok: false, error: 'no-deck' });
        return;
      }
      json(res, 200, { ok: true, deck: room.deck, deckRev: room.deckRev });
      return;
    }
    if (req.method === 'POST') {
      try {
        const body = JSON.parse(await readBody(req));
        if (!body.deck || !Array.isArray(body.deck.slides)) {
          json(res, 400, { ok: false, error: 'invalid-deck' });
          return;
        }
        room.deck = body.deck;
        room.deckRev++;
        if (body.resetState) {
          room.state.page = 0;
          room.state.rev++;
        }
        room.updatedAt = Date.now();
        broadcast(room, roomSnapshot(room));
        persistSoon();
        json(res, 200, { ok: true, deckRev: room.deckRev, slides: room.deck.slides.length });
      } catch (err) {
        json(res, 400, { ok: false, error: err.message });
      }
      return;
    }
  }

  const stateMatch = /^\/api\/rooms\/([A-Za-z0-9]+)\/state$/.exec(url.pathname);
  if (stateMatch && req.method === 'GET') {
    const room = getRoom(stateMatch[1]);
    json(res, 200, { ok: true, state: room.state, deckRev: room.deckRev, hasDeck: !!room.deck });
    return;
  }

  const questionMatch = /^\/api\/rooms\/([A-Za-z0-9]+)\/questions$/.exec(url.pathname);
  if (questionMatch && req.method === 'GET') {
    const room = getRoom(questionMatch[1]);
    json(res, 200, { ok: true, questions: room.questions });
    return;
  }

  // SSE fallback: EventSource subscribers + POST emit
  const streamMatch = /^\/api\/rooms\/([A-Za-z0-9]+)\/stream$/.exec(url.pathname);
  if (streamMatch && req.method === 'GET') {
    const room = getRoom(streamMatch[1]);
    const role = url.searchParams.get('role') === 'presenter' ? 'presenter' : 'audience';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    const client = { kind: 'sse', res, role, id: url.searchParams.get('sid') || Math.random().toString(36).slice(2, 10) };
    attachClient(room, client);
    const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), 15000);
    req.on('close', () => {
      clearInterval(keepAlive);
      detachClient(room, client);
    });
    return;
  }

  const emitMatch = /^\/api\/rooms\/([A-Za-z0-9]+)\/emit$/.exec(url.pathname);
  if (emitMatch && req.method === 'POST') {
    const room = getRoom(emitMatch[1]);
    try {
      const msg = JSON.parse(await readBody(req, 256 * 1024));
      const client = { kind: 'http', role: msg.role === 'presenter' ? 'presenter' : 'audience', id: msg.from || 'http' };
      applyEvent(room, msg, client);
      json(res, 200, { ok: true });
    } catch (err) {
      json(res, 400, { ok: false, error: err.message });
    }
    return;
  }

  // ---- static files
  let filePath = path.join(APP_DIR, decodeURIComponent(url.pathname));
  if (url.pathname === '/' || url.pathname === '') filePath = path.join(APP_DIR, 'index.html');
  if (!filePath.startsWith(APP_DIR)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA-ish: unknown path without extension -> index.html
      if (!path.extname(url.pathname)) {
        const fallback = path.join(APP_DIR, 'index.html');
        fs.readFile(fallback, (e2, data) => {
          if (e2) res.writeHead(404).end('not found');
          else {
            res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
            res.end(data);
          }
        });
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=60',
      'Access-Control-Allow-Origin': '*',
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

// ---------------------------------------------------------------- WebSocket
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const code = normalizeCode(url.searchParams.get('room'));
  const role = url.searchParams.get('role') === 'presenter' ? 'presenter' : 'audience';
  if (!code) {
    ws.close(1008, 'room required');
    return;
  }
  const room = getRoom(code);
  const client = { kind: 'ws', ws, role, id: Math.random().toString(36).slice(2, 10) };
  attachClient(room, client);

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg.t === 'ping') {
      ws.send(JSON.stringify({ t: 'pong', ts: Date.now() }));
      return;
    }
    if (msg.t === 'join') {
      if (msg.role === 'presenter') client.role = 'presenter';
      if (msg.name) client.name = String(msg.name).slice(0, 24);
      sendTo(client, JSON.stringify(roomSnapshot(room)));
      broadcast(room, roomSnapshot(room));
      return;
    }
    applyEvent(room, msg, client);
  });

  ws.on('close', () => detachClient(room, client));
  ws.on('error', () => detachClient(room, client));
});

// ---------------------------------------------------------------- housekeeping
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.clients.size === 0 && now - room.updatedAt > ROOM_TTL_MS) {
      rooms.delete(code);
      console.log(`[${code}] 만료 정리`);
    }
  }
}, 60 * 1000);

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

restore();
server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  lecpage relay 준비 완료');
  console.log(`  · 이 컴퓨터:   http://localhost:${PORT}`);
  for (const ip of lanAddresses()) {
    console.log(`  · 같은 Wi-Fi:  http://${ip}:${PORT}   ← 청중이 접속할 주소`);
  }
  console.log(`  · 상태 확인:   http://localhost:${PORT}/api/health`);
  console.log('');
});

// keep the process honest about unhandled socket errors
process.on('uncaughtException', (err) => console.error('uncaught:', err));
