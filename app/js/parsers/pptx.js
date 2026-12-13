// pptx.js — PowerPoint(.pptx) → layout-faithful slide blocks.
// Reads slide XML with shape geometry so the generated lecture page keeps the
// original slide layout instead of collapsing it into plain text.

import { first, all, attr, ensureJSZip } from './xml.js';

export const MIME_BY_EXT = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp',
};

function parseRels(xml) {
  const map = {};
  if (!xml) return map;
  const re = /<Relationship\b[^>]*>/g;
  let m;
  while ((m = re.exec(xml))) {
    const tag = m[0];
    const id = /Id="([^"]+)"/.exec(tag)?.[1];
    const target = /Target="([^"]+)"/.exec(tag)?.[1];
    const type = /Type="([^"]+)"/.exec(tag)?.[1] || '';
    if (id && target) map[id] = { target, type };
  }
  return map;
}

function resolveTarget(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function colorFromFill(fillEl) {
  if (!fillEl) return null;
  const srgb = first(fillEl, 'a:srgbClr');
  if (srgb) return `#${srgb.getAttribute('val')}`;
  const sys = first(fillEl, 'a:sysClr');
  if (sys) return `#${sys.getAttribute('lastClr') || '000000'}`;
  return null;
}

function schemeColor(fillEl, theme) {
  const scheme = first(fillEl, 'a:schemeClr')?.getAttribute('val');
  return colorFromFill(fillEl) || (scheme ? theme[scheme] : null);
}

function readTheme(themeXml) {
  const colors = {};
  if (!themeXml) return colors;
  const scheme = /<a:clrScheme[\s\S]*?<\/a:clrScheme>/.exec(themeXml)?.[0] || '';
  const re = /<a:(dk1|lt1|dk2|lt2|accent1|accent2|accent3|accent4|accent5|accent6|hlink|folHlink)>([\s\S]*?)<\/a:\1>/g;
  let m;
  while ((m = re.exec(scheme))) {
    const hex =
      /srgbClr val="([0-9A-Fa-f]{6})"/.exec(m[2])?.[1] ||
      /sysClr[^>]*lastClr="([0-9A-Fa-f]{6})"/.exec(m[2])?.[1];
    if (hex) colors[m[1]] = `#${hex}`;
  }
  return colors;
}

function parseTextBody(txBody, theme) {
  const paragraphs = [];
  for (const p of all(txBody, 'a:p')) {
    const runs = [];
    for (const r of p.children) {
      if (r.nodeName === 'a:r' || r.nodeName === 'a:fld') {
        const t = first(r, 'a:t')?.textContent || '';
        const rPr = first(r, 'a:rPr');
        const fill = first(rPr, 'a:solidFill');
        runs.push({
          text: t,
          bold: attr(rPr, 'b') === '1',
          italic: attr(rPr, 'i') === '1',
          size: rPr?.getAttribute('sz') ? Number(rPr.getAttribute('sz')) / 100 : null,
          color: fill ? schemeColor(fill, theme) : null,
          underline: attr(rPr, 'u') && attr(rPr, 'u') !== 'none',
        });
      } else if (r.nodeName === 'a:br') {
        runs.push({ text: '\n', br: true });
      }
    }
    const text = runs.map((r) => r.text).join('');
    if (!text.trim() && !runs.some((r) => r.br)) continue;
    const pPr = first(p, 'a:pPr');
    const bulletChar = first(pPr, 'a:buChar')?.getAttribute('char') || null;
    const numbering = !!first(pPr, 'a:buAutoNum');
    paragraphs.push({
      text,
      align: pPr?.getAttribute('algn') || 'l',
      level: Number(pPr?.getAttribute('lvl') || 0),
      runs,
      bullet: bulletChar || (numbering ? '•' : null),
    });
  }
  return paragraphs;
}

function shapeGeometry(spPr) {
  const xfrm = first(spPr, 'a:xfrm');
  if (!xfrm) return null;
  const off = first(xfrm, 'a:off');
  const ext = first(xfrm, 'a:ext');
  if (!off || !ext) return null;
  return {
    x: Number(off.getAttribute('x')),
    y: Number(off.getAttribute('y')),
    w: Number(ext.getAttribute('cx')),
    h: Number(ext.getAttribute('cy')),
    rot: Number(xfrm.getAttribute('rot') || 0) / 60000,
  };
}

function placeholderType(sp) {
  return first(sp, 'p:ph')?.getAttribute('type') || null;
}

function shapeFill(spPr, theme) {
  const solid = first(spPr, 'a:solidFill');
  return solid ? schemeColor(solid, theme) : null;
}

export async function parsePptx(arrayBuffer, { title } = {}) {
  const JSZip = await ensureJSZip();
  const zip = await JSZip.loadAsync(arrayBuffer);
  const readText = async (name) => {
    const f = zip.file(name);
    return f ? f.async('string') : null;
  };

  const presXml = await readText('ppt/presentation.xml');
  if (!presXml) throw new Error('PowerPoint 본문(presentation.xml)을 찾지 못했습니다.');
  const presRels = parseRels(await readText('ppt/_rels/presentation.xml.rels'));

  const sizeMatch = /<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(presXml);
  let slideW = sizeMatch ? Number(sizeMatch[1]) : 12192000;
  let slideH = sizeMatch ? Number(sizeMatch[2]) : 6858000;
  if (slideW < slideH) [slideW, slideH] = [slideH, slideW];

  const slideOrder = [];
  const sldIdRe = /<p:sldId\b[^>]*r:id="(rId\d+)"/g;
  let m;
  while ((m = sldIdRe.exec(presXml))) {
    const rel = presRels[m[1]];
    if (rel) slideOrder.push(resolveTarget('ppt/presentation.xml', rel.target));
  }
  if (!slideOrder.length) {
    Object.keys(zip.files)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/(\d+)\./)[1]) - Number(b.match(/(\d+)\./)[1]))
      .forEach((n) => slideOrder.push(n));
  }

  const theme = readTheme(await readText('ppt/theme/theme1.xml'));
  const slides = [];

  for (const [i, slidePath] of slideOrder.entries()) {
    const xml = await readText(slidePath);
    if (!xml) continue;
    const rels = parseRels(await readText(slidePath.replace(/slides\//, 'slides/_rels/') + '.rels'));
    const dom = new DOMParser().parseFromString(xml, 'application/xml');
    const spTree = first(dom, 'p:spTree');

    const bgEl = first(dom, 'p:bg');
    let background = '#ffffff';
    if (bgEl) {
      const solid = first(bgEl, 'a:solidFill');
      background = (solid && schemeColor(solid, theme)) || background;
    }

    const blocks = [];
    const imageRefs = [];
    let notesPath = null;

    const walk = (node) => {
      for (const el of node.children) {
        if (el.nodeName === 'p:sp') {
          const txBody = first(el, 'p:txBody');
          const paragraphs = txBody ? parseTextBody(txBody, theme) : [];
          const geom = shapeGeometry(first(el, 'p:spPr'));
          const fill = shapeFill(first(el, 'p:spPr'), theme);
          if (paragraphs.length) {
            blocks.push({
              type: 'text',
              ...(geom || { x: slideW * 0.08, y: slideH * 0.08, w: slideW * 0.84, h: slideH * 0.2 }),
              paragraphs,
              fill,
              ph: placeholderType(el),
            });
          } else if (geom && fill) {
            blocks.push({ type: 'rect', ...geom, fill });
          }
        } else if (el.nodeName === 'p:pic') {
          const geom = shapeGeometry(first(el, 'p:spPr'));
          const embedId = attr(first(el, 'a:blip'), 'r:embed');
          const rel = embedId ? rels[embedId] : null;
          if (geom && rel) imageRefs.push({ ...geom, mediaPath: resolveTarget(slidePath, rel.target) });
        } else if (el.nodeName === 'p:graphicFrame') {
          const tbl = first(el, 'a:tbl');
          const geom = shapeGeometry(first(el, 'p:xfrm'));
          if (tbl) {
            const rows = [];
            for (const tr of all(tbl, 'a:tr')) {
              const cells = all(tr, 'a:tc').map((tc) =>
                all(tc, 'a:t').map((t) => t.textContent).join(' ').trim()
              );
              if (cells.some(Boolean)) rows.push(cells);
            }
            if (rows.length && geom) blocks.push({ type: 'table', ...geom, rows });
          }
        } else if (el.nodeName === 'p:grpSp') {
          walk(el);
        }
      }
    };
    if (spTree) walk(spTree);

    for (const rel of Object.values(rels)) {
      if (/notesSlide$/.test(rel.type)) notesPath = resolveTarget(slidePath, rel.target);
    }
    let notes = '';
    if (notesPath) {
      const notesXml = await readText(notesPath);
      if (notesXml) {
        const ndom = new DOMParser().parseFromString(notesXml, 'application/xml');
        notes = all(ndom, 'a:t').map((t) => t.textContent).join('\n').trim();
      }
    }

    for (const img of imageRefs) {
      const f = zip.file(img.mediaPath);
      if (!f) continue;
      const ext = img.mediaPath.split('.').pop().toLowerCase();
      if (!MIME_BY_EXT[ext]) continue;
      const buf = await f.async('base64');
      blocks.push({
        type: 'image',
        x: img.x, y: img.y, w: img.w, h: img.h,
        src: `data:${MIME_BY_EXT[ext]};base64,${buf}`,
      });
    }

    const titleBlock =
      blocks.find((b) => b.type === 'text' && (b.ph === 'title' || b.ph === 'ctrTitle')) ||
      blocks.filter((b) => b.type === 'text').sort((a, b) => b.w * b.h - a.w * a.h)[0];
    const slideTitle = titleBlock?.paragraphs.map((p) => p.text).join(' ').trim() || '';

    slides.push({
      kind: i === 0 ? 'cover' : 'content',
      layout: 'pptx',
      background,
      title: slideTitle,
      blocks: blocks.sort((a, b) => (a.y || 0) - (b.y || 0)),
      notes,
    });
  }

  const docTitle = title || slides[0]?.title || 'PowerPoint 문서';
  return {
    type: 'pptx',
    title: docTitle,
    slideSize: { w: slideW, h: slideH },
    slides,
    stats: { slides: slides.length },
  };
}
