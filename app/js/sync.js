// sync.js — realtime transport for one room.
// Priority: WebSocket relay (our server / Render) -> BroadcastChannel (same browser)
// Uses whichever is alive; delivers every remote message through one callback.

const RECONNECT_BASE = 800;
const HEARTBEAT_MS = 20000;

// 예측 가능한 Math.random() 대신 암호학적 난수. 세션 id 는 청중 식별(체크 집계)에 쓰여
// 남이 값을 맞히면 다른 사람인 척할 수 있었다(getRandomValues 는 http LAN 에서도 동작).
function randomId(bytes = 12) {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint8Array(bytes);
    c.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  throw new Error('보안 난수(crypto)를 사용할 수 없습니다');
}

export function resolveRelay(explicit) {
  if (explicit) return explicit.replace(/\/$/, '');
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get('relay');
  if (fromUrl) return fromUrl.replace(/\/$/, '');
  const configured = typeof window !== 'undefined' ? window.LECPAGE_RELAY : '';
  if (configured && /^https?:/i.test(configured) && configured.replace(/\/$/, '') !== location.origin) {
    return configured.replace(/\/$/, '');
  }
  const saved = localStorage.getItem('lecpage.relay');
  if (saved) return saved.replace(/\/$/, '');
  if (location.protocol === 'http:' || location.protocol === 'https:') return location.origin;
  return null;
}

export class Sync {
  constructor({ room, role, relay, name = '', onMessage, onStatus }) {
    this.room = room;
    this.role = role;
    this.relay = relay;
    this.name = name;
    this.onMessage = onMessage || (() => {});
    this.onStatus = onStatus || (() => {});
    this.ws = null;
    this.channel = null;
    this.attempts = 0;
    this.closed = false;
    this.seen = new Set();
    this.status = 'idle';
  }

  get wsUrl() {
    if (!this.relay) return null;
    const url = new URL(this.relay, location.origin);
    const proto = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const key = this.role === 'presenter' ? this.presenterKey : '';
    const keyParam = key ? `&key=${encodeURIComponent(key)}` : '';
    return `${proto}//${url.host}/ws?room=${encodeURIComponent(this.room)}&role=${this.role}${keyParam}`;
  }

  start() {
    this.openChannel();
    this.openSocket();
    return this;
  }

  openChannel() {
    try {
      this.channel = new BroadcastChannel(`lecpage-${this.room}`);
      this.channel.onmessage = (event) => this.handle(event.data, 'local');
    } catch (err) {
      this.channel = null;
    }
  }

  openSocket() {
    if (this.closed || !this.wsUrl) {
      this.setStatus(this.channel ? 'local' : 'offline');
      return;
    }
    this.setStatus('connecting');
    let ws;
    try {
      ws = new WebSocket(this.wsUrl);
    } catch (err) {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.attempts = 0;
      this.setStatus('live');
      this.send({ t: 'join', role: this.role, name: this.name, room: this.room }, { local: false });
      this.heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'ping', ts: Date.now() }));
      }, HEARTBEAT_MS);
    };
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.t === 'pong') return;
      this.handle(msg, 'ws');
    };
    ws.onclose = () => {
      clearInterval(this.heartbeat);
      this.ws = null;
      if (!this.closed) {
        this.setStatus(this.channel ? 'local' : 'offline');
        this.scheduleReconnect();
      }
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  scheduleReconnect() {
    if (this.closed) return;
    this.attempts++;
    const delay = Math.min(15000, RECONNECT_BASE * 2 ** Math.min(this.attempts, 4));
    setTimeout(() => this.openSocket(), delay);
  }

  handle(msg, via) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'presenter-key') {
      this.presenterKey = msg.key; // 서버가 발급한 발표자 열쇠 — 다시 붙을 때 함께 보낸다
      return;
    }
    if (msg.id && this.seen.has(msg.id)) return;
    if (msg.id) {
      this.seen.add(msg.id);
      if (this.seen.size > 500) this.seen = new Set([...this.seen].slice(-250));
    }
    // Do not echo our own messages back into the UI.
    if (msg.from === this.sid) return;
    this.onMessage(msg, via);
  }

  get presenterKey() {
    try {
      return localStorage.getItem(`lecpage.pkey.${this.room}`) || '';
    } catch (err) {
      return '';
    }
  }

  set presenterKey(key) {
    if (!key) return;
    try {
      localStorage.setItem(`lecpage.pkey.${this.room}`, key);
    } catch (err) {
      /* 저장 못 해도 이번 연결은 유지 */
    }
  }

  get sid() {
    if (!this._sid) {
      let saved = null;
      try {
        saved = sessionStorage.getItem('lecpage.sid');
      } catch (err) {
        saved = null;
      }
      this._sid = saved || randomId();
      try {
        sessionStorage.setItem('lecpage.sid', this._sid);
      } catch (err) {
        /* 저장 못 하면 이번 페이지만 유지 */
      }
    }
    return this._sid;
  }

  send(msg, { local = true } = {}) {
    const payload = { ...msg, id: `${this.sid}-${randomId(6)}`, from: this.sid, ts: Date.now() };
    const json = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(json);
    if (local && this.channel) {
      try {
        this.channel.postMessage(payload);
      } catch {
        /* ignore */
      }
    }
    return payload;
  }

  setStatus(status) {
    if (this.status === status) return;
    this.status = status;
    this.onStatus(status);
  }

  async fetchDeck() {
    if (!this.relay) return null;
    try {
      const res = await fetch(`${this.relay}/api/rooms/${encodeURIComponent(this.room)}/deck`, { cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      return data.deck || null;
    } catch {
      return null;
    }
  }

  async publishDeck(deck) {
    if (!this.relay) return { ok: false, reason: 'no-relay' };
    const key = this.presenterKey;
    const res = await fetch(`${this.relay}/api/rooms/${encodeURIComponent(this.room)}/deck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Presenter-Key': key } : {}) },
      body: JSON.stringify({ deck }),
    });
    if (!res.ok) return { ok: false, reason: `http-${res.status}` };
    return res.json();
  }

  close() {
    this.closed = true;
    clearInterval(this.heartbeat);
    if (this.ws) this.ws.close();
    if (this.channel) this.channel.close();
  }
}
