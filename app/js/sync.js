// sync.js — realtime transport for one room.
// Priority: WebSocket relay (our server / Render) -> BroadcastChannel (same browser)
// Uses whichever is alive; delivers every remote message through one callback.

const RECONNECT_BASE = 800;
const HEARTBEAT_MS = 20000;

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
    return `${proto}//${url.host}/ws?room=${encodeURIComponent(this.room)}&role=${this.role}`;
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
    if (msg.id && this.seen.has(msg.id)) return;
    if (msg.id) {
      this.seen.add(msg.id);
      if (this.seen.size > 500) this.seen = new Set([...this.seen].slice(-250));
    }
    // Do not echo our own messages back into the UI.
    if (msg.from === this.sid) return;
    this.onMessage(msg, via);
  }

  get sid() {
    if (!this._sid) {
      this._sid = sessionStorage.getItem('lecpage.sid') || Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem('lecpage.sid', this._sid);
    }
    return this._sid;
  }

  send(msg, { local = true } = {}) {
    const payload = { ...msg, id: `${this.sid}-${Math.random().toString(36).slice(2, 8)}`, from: this.sid, ts: Date.now() };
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
    const res = await fetch(`${this.relay}/api/rooms/${encodeURIComponent(this.room)}/deck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
