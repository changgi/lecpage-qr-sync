// hwp.js — HWP 5.0 (binary) text extractor.
// Reads the CFB container, then walks the BodyText record streams and pulls
// out paragraph text (HWPTAG_PARA_TEXT records, UTF-16LE with inline controls).

import { CompoundFile } from './cfb.js';

const TAG_BEGIN = 0x040;
const TAG_PARA_HEADER = TAG_BEGIN + 2; // 66
const TAG_PARA_TEXT = TAG_BEGIN + 3; // 67
const TAG_CTRL_HEADER = TAG_BEGIN + 7; // 71
const TAG_LIST_HEADER = TAG_BEGIN + 8; // 72
const TAG_TABLE = TAG_BEGIN + 13; // 77

// Control code units that carry 8 extra bytes (4 UTF-16 units) of payload.
const INLINE_8BYTE = new Set([1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);

async function inflateStream(bytes, format) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.length) {
        chunks.push(value);
        total += value.length;
      }
    }
  } catch (err) {
    // HWP 스트림은 섹터 패딩(0)이 붙어 있어 마지막에 오류가 난다.
    // 그때까지 풀린 내용은 그대로 쓴다.
    if (!total) throw err;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('이 브라우저는 압축 해제(DecompressionStream)를 지원하지 않습니다.');
  }
  // 1) raw deflate(HWP 5.0 표준), 2) zlib, 3) 뒤쪽 0 패딩을 잘라 재시도
  for (const attempt of ['deflate-raw', 'deflate']) {
    try {
      const out = await inflateStream(bytes, attempt);
      if (out.length) return out;
    } catch {
      /* try next */
    }
  }
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  for (const attempt of ['deflate-raw', 'deflate']) {
    try {
      const out = await inflateStream(bytes.subarray(0, end), attempt);
      if (out.length) return out;
    } catch {
      /* try next */
    }
  }
  throw new Error('HWP 본문 압축을 풀지 못했습니다.');
}

// Decode one PARA_TEXT record body into plain text.
function decodeParaText(data) {
  let out = '';
  let i = 0;
  const end = data.length - (data.length % 2);
  while (i < end) {
    const code = data[i] | (data[i + 1] << 8);
    if (code === 0) {
      i += 2;
      continue;
    }
    if (code < 32) {
      if (code === 10 || code === 13) out += '\n';
      else if (code === 9) out += '\t';
      i += 2;
      if (INLINE_8BYTE.has(code)) i += 8; // skip embedded payload
      continue;
    }
    out += String.fromCharCode(code);
    i += 2;
  }
  return out;
}

// Walk a section stream's records; returns paragraphs with nesting level.
function readRecords(sectionBytes) {
  const dv = new DataView(sectionBytes.buffer, sectionBytes.byteOffset, sectionBytes.byteLength);
  const paragraphs = [];
  let offset = 0;
  let guard = 0;
  const tableDepth = [];
  while (offset + 4 <= sectionBytes.length && guard++ < 500000) {
    const header = dv.getUint32(offset, true);
    const tagId = header & 0x3ff;
    const level = (header >> 10) & 0x3ff;
    let size = (header >> 20) & 0xfff;
    offset += 4;
    if (size === 0xfff) {
      if (offset + 4 > sectionBytes.length) break;
      size = dv.getUint32(offset, true);
      offset += 4;
    }
    if (offset + size > sectionBytes.length) size = sectionBytes.length - offset;

    if (tagId === TAG_TABLE) tableDepth.push(level);
    while (tableDepth.length && level <= tableDepth[tableDepth.length - 1]) tableDepth.pop();
    const inTable = tableDepth.length > 0;
    const inList = tagId === TAG_LIST_HEADER;

    if (tagId === TAG_PARA_TEXT) {
      const text = decodeParaText(sectionBytes.subarray(offset, offset + size));
      const cleaned = text.replace(/\u0000/g, '').replace(/[ \t]+$/gm, '').trim();
      if (cleaned) {
        paragraphs.push({ text: cleaned, level, inTable, inList });
      }
    }
    offset += size;
  }
  return paragraphs;
}

/**
 * Parse an .hwp (HWP 5.0) file.
 * @param {ArrayBuffer} buffer
 * @returns {Promise<{paragraphs: {text: string, level: number}[], meta: object}>}
 */
export async function parseHwp(buffer) {
  const cfb = new CompoundFile(buffer);

  const headerBytes = cfb.readStream('FileHeader');
  if (!headerBytes || headerBytes.length < 40) {
    throw new Error('HWP FileHeader를 찾지 못했습니다. HWP 5.0 파일인지 확인해 주세요.');
  }
  const magic = new TextDecoder('ascii').decode(headerBytes.subarray(0, 17));
  if (!magic.startsWith('HWP Document File')) {
    throw new Error('HWP 5.0 형식이 아닙니다(구버전 HWP 3.0은 지원하지 않습니다).');
  }
  const hdv = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
  const versionRaw = hdv.getUint32(32, true);
  const version = [
    (versionRaw >> 24) & 0xff,
    (versionRaw >> 16) & 0xff,
    (versionRaw >> 8) & 0xff,
    versionRaw & 0xff,
  ].join('.');
  const properties = hdv.getUint32(36, true);
  const compressed = (properties & 1) === 1;

  const sections = cfb.entries
    .filter((e) => e.type === 2 && e.name.startsWith('Section'))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (!sections.length) throw new Error('본문(BodyText) 스트림을 찾지 못했습니다.');

  const paragraphs = [];
  let inflateError = null;
  for (const section of sections) {
    let raw = cfb.readStream(section);
    if (!raw || !raw.length) continue;
    let body = raw;
    if (compressed) {
      try {
        body = await inflateRaw(raw);
      } catch (err) {
        // Some writers store an already-decompressed stream; try as-is.
        body = raw;
        inflateError = String(err?.message || err);
      }
    }
    const found = readRecords(body);
    for (const p of found) paragraphs.push({ ...p, section: section.name });
  }

  return {
    paragraphs,
    meta: { version, compressed, sections: sections.map((s) => s.name), inflateError },
  };
}
