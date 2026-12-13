// cfb.js — minimal Compound File Binary (OLE2 / CFB) reader.
// Enough of the format to read the streams inside an .hwp (HWP 5.0) file.
// Spec: [MS-CFB]. No dependencies; runs in browsers and Node.

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;

function hasSignature(bytes) {
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) return false;
  return true;
}

export class CompoundFile {
  constructor(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 512 || !hasSignature(bytes)) {
      throw new Error('HWP 5.0(복합 파일) 형식이 아닙니다.');
    }
    this.bytes = bytes;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    this.sectorSize = 1 << dv.getUint16(30, true);
    this.miniSectorSize = 1 << dv.getUint16(32, true); // 64
    this.miniCutoff = dv.getUint32(56, true);
    const fatSectorCount = dv.getUint32(44, true);
    const firstDirSector = dv.getUint32(48, true);
    const firstMiniFat = dv.getUint32(60, true);
    const miniFatCount = dv.getUint32(64, true);
    const firstDifat = dv.getUint32(68, true);
    const difatCount = dv.getUint32(72, true);

    // ---- DIFAT: list of FAT sector numbers ----
    const fatSectors = [];
    for (let i = 0; i < 109 && fatSectors.length < fatSectorCount; i++) {
      const s = dv.getUint32(76 + i * 4, true);
      if (s === FREESECT || s === ENDOFCHAIN) break;
      fatSectors.push(s);
    }
    let difatSector = firstDifat;
    let guard = 0;
    while (difatSector !== ENDOFCHAIN && difatSector !== FREESECT && guard++ < difatCount + 4) {
      const base = this._offset(difatSector);
      const perSector = this.sectorSize / 4 - 1;
      for (let i = 0; i < perSector && fatSectors.length < fatSectorCount; i++) {
        const s = dv.getUint32(base + i * 4, true);
        if (s === FREESECT || s === ENDOFCHAIN) break;
        fatSectors.push(s);
      }
      difatSector = dv.getUint32(base + this.sectorSize - 4, true);
    }

    // ---- FAT ----
    const perSector = this.sectorSize / 4;
    this.fat = new Uint32Array(fatSectors.length * perSector);
    fatSectors.forEach((sector, idx) => {
      const base = this._offset(sector);
      for (let i = 0; i < perSector; i++) {
        this.fat[idx * perSector + i] = dv.getUint32(base + i * 4, true);
      }
    });

    // ---- directory ----
    this.entries = [];
    let dirSector = firstDirSector;
    let dirGuard = 0;
    while (dirSector !== ENDOFCHAIN && dirSector !== FREESECT && dirGuard++ < 65536) {
      const base = this._offset(dirSector);
      for (let off = 0; off < this.sectorSize; off += 128) {
        const entry = this._readDirEntry(base + off, dv);
        this.entries.push(entry);
      }
      dirSector = this.fat[dirSector];
    }

    const root = this.entries.find((e) => e.type === 5);
    this.root = root || null;

    // ---- mini FAT + mini stream ----
    this.miniFat = [];
    if (miniFatCount > 0 && firstMiniFat !== ENDOFCHAIN) {
      let s = firstMiniFat;
      let g = 0;
      while (s !== ENDOFCHAIN && s !== FREESECT && g++ < miniFatCount + 4) {
        const base = this._offset(s);
        for (let i = 0; i < perSector; i++) this.miniFat.push(dv.getUint32(base + i * 4, true));
        s = this.fat[s];
      }
    }
    this.miniStream = null;
  }

  _offset(sector) {
    return 512 + sector * this.sectorSize;
  }

  _readDirEntry(offset, dv) {
    let nameLen = dv.getUint16(offset + 64, true);
    if (nameLen > 64) nameLen = 64;
    let name = '';
    for (let i = 0; i < nameLen / 2 - 1; i++) {
      name += String.fromCharCode(dv.getUint16(offset + i * 2, true));
    }
    const type = dv.getUint8(offset + 66);
    const left = dv.getUint32(offset + 68, true);
    const right = dv.getUint32(offset + 72, true);
    const child = dv.getUint32(offset + 76, true);
    const startSector = dv.getUint32(offset + 116, true);
    const sizeLow = dv.getUint32(offset + 120, true);
    const sizeHigh = dv.getUint32(offset + 124, true);
    return { name, type, left, right, child, startSector, size: sizeLow + sizeHigh * 0x100000000 };
  }

  // Read a stream's bytes by walking its sector chain.
  readStream(entryOrName) {
    const entry =
      typeof entryOrName === 'string'
        ? this.find(entryOrName)
        : entryOrName;
    if (!entry) return null;
    if (entry.size === 0) return new Uint8Array(0);

    const small = entry.size < this.miniCutoff;
    const chunk = small ? this.miniSectorSize : this.sectorSize;
    const out = new Uint8Array(entry.size);
    let written = 0;
    let sector = entry.startSector;
    let guard = 0;

    if (small) {
      if (!this.miniStream) this.miniStream = this._readChain(this.root.startSector, this.root.size, false);
      let miniSector = entry.startSector;
      while (miniSector !== ENDOFCHAIN && miniSector !== FREESECT && written < entry.size && guard++ < 1e7) {
        const start = miniSector * this.miniSectorSize;
        const len = Math.min(chunk, entry.size - written);
        out.set(this.miniStream.subarray(start, start + len), written);
        written += len;
        miniSector = this.miniFat[miniSector];
      }
      return out;
    }

    while (sector !== ENDOFCHAIN && sector !== FREESECT && written < entry.size && guard++ < 1e7) {
      const start = this._offset(sector);
      const len = Math.min(chunk, entry.size - written);
      out.set(this.bytes.subarray(start, start + len), written);
      written += len;
      sector = this.fat[sector];
    }
    return out;
  }

  _readChain(startSector, size, small) {
    const chunk = small ? this.miniSectorSize : this.sectorSize;
    const out = new Uint8Array(Math.max(size, 0));
    let written = 0;
    let sector = startSector;
    let guard = 0;
    while (sector !== ENDOFCHAIN && sector !== FREESECT && written < out.length && guard++ < 1e7) {
      const start = this._offset(sector);
      const len = Math.min(chunk, out.length - written);
      out.set(this.bytes.subarray(start, start + len), written);
      written += len;
      sector = this.fat[sector];
    }
    return out;
  }

  // Directory-level lookup: "BodyText/Section0" style paths.
  find(path) {
    if (path.includes('/')) {
      const [dir, file] = path.split('/');
      const dirEntry = this.entries.find((e) => e.type === 1 && e.name === dir);
      if (!dirEntry) return null;
      return this.entries.find((e) => e.type === 2 && e.name === file && this._parentOf(e) === dirEntry) || null;
    }
    return this.entries.find((e) => e.type === 2 && e.name === path) || null;
  }

  // Best-effort parent resolution by walking the red-black tree links.
  _parentOf(target) {
    for (const dir of this.entries.filter((e) => e.type === 1)) {
      const stack = [dir.child];
      const seen = new Set();
      while (stack.length) {
        const idx = stack.pop();
        if (idx === undefined || idx === 0xffffffff || seen.has(idx)) continue;
        seen.add(idx);
        const e = this.entries[idx];
        if (!e) continue;
        if (e === target) return dir;
        stack.push(e.left, e.right);
      }
    }
    return null;
  }

  list() {
    return this.entries.filter((e) => e.type !== 0).map((e) => `${e.type === 5 ? 'root' : e.type === 1 ? 'dir' : 'file'}: ${e.name} (${e.size})`);
  }
}
