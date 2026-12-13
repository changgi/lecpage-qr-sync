// deck.js — the deck model: normalize parser output, persist, share.
import { uid, shrinkDataUrl, gzipToBase64, gunzipFromBase64 } from './util.js';

const DB_NAME = 'lecpage';
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('decks')) db.createObjectStore('decks', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDeckLocal(deck) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('decks', 'readwrite');
      tx.objectStore('decks').put({ id: deck.id, deck, savedAt: Date.now() });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('local save failed', err);
  }
}

export async function loadDeckLocal(id) {
  const db = await openDb();
  const value = await new Promise((resolve, reject) => {
    const tx = db.transaction('decks', 'readonly');
    const req = tx.objectStore('decks').get(id);
    req.onsuccess = () => resolve(req.result?.deck || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return value;
}

export async function listDecksLocal() {
  const db = await openDb();
  const all = await new Promise((resolve, reject) => {
    const tx = db.transaction('decks', 'readonly');
    const req = tx.objectStore('decks').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return all.sort((a, b) => b.savedAt - a.savedAt);
}

/** Normalize whatever a parser returned into the deck model. */
export async function buildDeck(parsed, { fileName = '', fileSize = 0, title } = {}) {
  const slides = [];
  for (const [i, slide] of (parsed.slides || []).entries()) {
    const normalized = {
      id: `s${i + 1}`,
      index: i,
      kind: slide.kind || (i === 0 ? 'cover' : 'content'),
      layout: slide.layout || 'outline',
      title: slide.title || '',
      subtitle: slide.subtitle || '',
      bullets: (slide.bullets || []).map((b) => (typeof b === 'string' ? { text: b } : b)),
      image: slide.image || null,
      blocks: slide.blocks || null,
      background: slide.background || null,
      notes: slide.notes || '',
    };
    if (slide.page) normalized.page = slide.page;
    if (normalized.image) {
      normalized.image = await shrinkDataUrl(normalized.image, 1100, 0.74);
    }
    slides.push(normalized);
  }

  const deckTitle = title || parsed.title || fileName.replace(/\.[^.]+$/, '') || '새 강의';
  return {
    id: uid(10),
    title: deckTitle,
    subtitle: slides[0]?.subtitle || '',
    source: { name: fileName, type: parsed.type || 'unknown', size: fileSize, stats: parsed.stats || {} },
    slideSize: parsed.slideSize || null,
    createdAt: Date.now(),
    theme: { accent: '#C8452B', ink: '#171310', paper: '#FBF7F0' },
    slides,
  };
}

export async function deckToBase64(deck) {
  const json = JSON.stringify(deck);
  return gzipToBase64(json);
}

export async function deckFromBase64(b64) {
  return JSON.parse(await gunzipFromBase64(b64));
}

/** Rough byte size of a deck once serialized. */
export function deckSize(deck) {
  return new Blob([JSON.stringify(deck)]).size;
}
