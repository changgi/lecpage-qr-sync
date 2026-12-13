// xml.js — DOMParser XML helpers.
// CSS selectors with namespace prefixes ("p:sp") are unreliable on XML documents,
// so every lookup here goes through qualified names or local names.

export function first(el, qname) {
  if (!el) return null;
  const list = el.getElementsByTagName(qname);
  return list.length ? list[0] : null;
}

export function all(el, qname) {
  return el ? [...el.getElementsByTagName(qname)] : [];
}

export function child(el, qname) {
  if (!el) return null;
  for (const node of el.children) if (node.nodeName === qname) return node;
  return null;
}

export function childrenNamed(el, qname) {
  if (!el) return [];
  return [...el.children].filter((node) => node.nodeName === qname);
}

export function attr(el, name) {
  return el ? el.getAttribute(name) : null;
}

/** Load JSZip (vendored UMD) on demand so the app also works from a bare page. */
let jszipPromise = null;
export function ensureJSZip() {
  if (globalThis.JSZip) return Promise.resolve(globalThis.JSZip);
  if (!jszipPromise) {
    jszipPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('../../vendor/jszip.min.js', import.meta.url).href;
      script.onload = () => resolve(globalThis.JSZip);
      script.onerror = () => reject(new Error('ZIP 해석기(JSZip)를 불러오지 못했습니다.'));
      document.head.appendChild(script);
    });
  }
  return jszipPromise;
}

/** Depth-first text of the given qualified names, in document order. */
export function textOf(el, names = ['a:t']) {
  let out = '';
  const walk = (node) => {
    for (const c of node.children) {
      if (names.includes(c.nodeName)) out += c.textContent;
      else if (c.nodeName === 'w:tab' || c.nodeName === 'hp:tab') out += '\t';
      else if (c.nodeName === 'w:br' || c.nodeName === 'hp:br') out += '\n';
      else walk(c);
    }
  };
  if (el) walk(el);
  return out;
}
