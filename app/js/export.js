// export.js — build a self-contained lecture page (one .html file, no server).
import { escapeHtml } from './util.js';

const EXPORT_CSS = `
:root{--paper:#faf6ef;--card:#fffdf8;--ink:#191410;--ink2:#4b4239;--muted:#7d7266;--line:#e2d8c7;--accent:#c8452b;--teal:#1f6f63;
--font:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif;
--serif:"Nanum Myeongjo","Noto Serif KR",Georgia,serif}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--font);line-height:1.65;-webkit-font-smoothing:antialiased}
a{color:inherit}
.wrap{display:grid;grid-template-columns:264px minmax(0,1fr);min-height:100vh}
nav{position:sticky;top:0;height:100vh;overflow:auto;border-right:1px solid var(--line);padding:26px 18px;background:#f5efe4}
nav .kicker{font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--accent);font-weight:700;margin-bottom:10px}
nav h1{font-family:var(--serif);font-size:19px;line-height:1.35;margin:0 0 18px;letter-spacing:-.02em}
nav ol{list-style:none;margin:0;padding:0;display:grid;gap:2px}
nav a{display:flex;gap:9px;padding:7px 9px;border-radius:8px;text-decoration:none;font-size:12.5px;color:var(--ink2)}
nav a:hover{background:#efe7d8}
nav a.on{background:var(--ink);color:var(--paper)}
nav a span{color:var(--muted);font-variant-numeric:tabular-nums;font-size:11px}
nav a.on span{color:#cdbfa8}
main{padding:0 0 120px}
.hero{padding:80px 64px 56px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,#fffdf8,#f7f1e6)}
.hero .kicker{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--accent);font-weight:700}
.hero h1{font-family:var(--serif);font-size:clamp(30px,4vw,46px);line-height:1.15;letter-spacing:-.035em;margin:14px 0 12px;max-width:24ch}
.hero p{font-size:15px;color:var(--ink2);max-width:60ch;margin:0}
.sec{padding:52px 64px;border-bottom:1px solid var(--line);scroll-margin-top:12px}
.sec__no{font-size:11px;letter-spacing:.14em;color:var(--muted);text-transform:uppercase}
.sec h2{font-family:var(--serif);font-size:clamp(22px,2.4vw,30px);letter-spacing:-.03em;margin:8px 0 20px}
.sec ul{margin:0;padding:0;list-style:none;display:grid;gap:11px;max-width:82ch}
.sec li{position:relative;padding-left:22px;font-size:15px;line-height:1.7;color:var(--ink2)}
.sec li:before{content:"";position:absolute;left:4px;top:.62em;width:6px;height:6px;border-radius:50%;background:var(--accent);opacity:.8}
.sec li.em{color:var(--ink);font-weight:650}
.sec li.sub{margin-top:14px;color:var(--ink);font-weight:700;padding-left:0;font-size:14px;letter-spacing:.02em}
.sec li.sub:before{display:none}
.sec li.note{color:var(--muted);font-size:13px}
.sec figure{margin:0 0 20px;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff}
.sec figure img{display:block;width:100%;height:auto}
.notes{margin-top:22px;padding:16px 18px;border-left:3px solid var(--teal);background:#eef5f2;border-radius:0 8px 8px 0;font-size:13px;color:#1f4f47;white-space:pre-wrap}
.notes b{display:block;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--teal);margin-bottom:6px}
.check{margin-top:20px;display:inline-flex;align-items:center;gap:9px;font-size:13px;cursor:pointer;padding:9px 14px;border:1px solid var(--line);border-radius:999px;background:var(--card)}
.check input{accent-color:var(--teal);width:15px;height:15px}
.pptx{position:relative;width:100%;container-type:inline-size;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff}
.pptx .b{position:absolute;overflow:hidden}
.pptx .b img{width:100%;height:100%;object-fit:contain;display:block}
.pptx p{margin:0;line-height:1.32;word-break:keep-all}
.pptx p.c{text-align:center}
.foot{padding:32px 64px;font-size:11.5px;color:var(--muted);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.progress{position:fixed;top:0;left:264px;right:0;height:2px;background:transparent;z-index:9}
.progress i{display:block;height:2px;background:var(--accent);width:0}
@media(max-width:900px){.wrap{grid-template-columns:1fr}nav{display:none}.hero,.sec{padding:40px 22px}.progress{left:0}}
@media print{nav,.progress,.check{display:none}.sec{page-break-inside:avoid}}
`;

function pptxBlock(block, size) {
  const pct = (v, total) => `${((v / total) * 100).toFixed(3)}%`;
  const style = `left:${pct(block.x, size.w)};top:${pct(block.y, size.h)};width:${pct(block.w, size.w)};height:${pct(block.h, size.h)};`;
  if (block.type === 'image') return `<div class="b" style="${style}"><img src="${block.src}" alt=""></div>`;
  if (block.type === 'rect') return `<div class="b" style="${style}background:${block.fill}"></div>`;
  if (block.type === 'table') {
    const rows = block.rows
      .map((r) => `<tr>${r.map((c) => `<td style="border:1px solid #cfc6b6;padding:2px 5px;vertical-align:top">${escapeHtml(c)}</td>`).join('')}</tr>`)
      .join('');
    return `<div class="b" style="${style}"><table style="width:100%;height:100%;border-collapse:collapse;font-size:1.9cqw">${rows}</table></div>`;
  }
  const widthPt = size.w / 12700;
  const paras = block.paragraphs
    .map((para) => {
      const sizePt = para.runs.find((r) => r.size)?.size || 18;
      const inner = para.runs
        .map((run) => {
          if (run.br) return '<br>';
          const styles = [
            run.bold ? 'font-weight:700' : '',
            run.italic ? 'font-style:italic' : '',
            run.color ? `color:${run.color}` : '',
            run.size ? `font-size:${((100 / widthPt) * run.size).toFixed(2)}cqw` : '',
          ].filter(Boolean).join(';');
          return `<span style="${styles}">${escapeHtml(run.text)}</span>`;
        })
        .join('');
      return `<p class="${para.align === 'ctr' ? 'c' : ''}" style="font-size:${((100 / widthPt) * sizePt).toFixed(2)}cqw;padding-left:${(para.level || 0) * 1.1}em;text-align:${para.align === 'ctr' ? 'center' : para.align === 'r' ? 'right' : 'left'}">${para.bullet ? `<span style="opacity:.7">${escapeHtml(para.bullet)} </span>` : ''}${inner}</p>`;
    })
    .join('');
  return `<div class="b" style="${style}${block.fill ? `background:${block.fill}` : ''};display:flex;flex-direction:column;gap:.35em">${paras}</div>`;
}

/** Render a deck as one standalone HTML document. */
export function renderStaticHtml(deck) {
  const size = deck.slideSize || { w: 12192000, h: 6858000 };
  const toc = deck.slides
    .map((s, i) => `<li><a href="#s${i + 1}"><span>${String(i + 1).padStart(2, '0')}</span>${escapeHtml((s.title || '—').slice(0, 34))}</a></li>`)
    .join('');

  const sections = deck.slides
    .map((slide, i) => {
      if (slide.kind === 'cover') {
        return `<section class="hero" id="s${i + 1}">
          <p class="kicker">Lecture · ${new Date(deck.createdAt).toLocaleDateString('ko-KR')}</p>
          <h1>${escapeHtml(slide.title)}</h1>
          ${slide.subtitle ? `<p>${escapeHtml(slide.subtitle)}</p>` : ''}
        </section>`;
      }
      let body = '';
      if (slide.layout === 'pptx' && slide.blocks) {
        body = `<div class="pptx" style="aspect-ratio:${size.w}/${size.h};background:${slide.background || '#fff'}">${slide.blocks
          .map((b) => pptxBlock(b, size))
          .join('')}</div>`;
      } else if (slide.image) {
        body = `<figure><img src="${slide.image}" alt="${escapeHtml(slide.title || '')}"></figure>`;
      }
      const bullets = (slide.bullets || []).filter((b) => b.text);
      const list = bullets.length
        ? `<ul>${bullets
            .map(
              (b) =>
                `<li class="${[b.emphasis ? 'em' : '', b.subhead ? 'sub' : '', b.note ? 'note' : ''].filter(Boolean).join(' ')}">${
                  b.label ? `<b>${escapeHtml(b.label)}</b> ` : ''
                }${escapeHtml(b.text)}</li>`
            )
            .join('')}</ul>`
        : '';
      const notes = slide.notes && slide.notes.length > (slide.title || '').length + 4
        ? `<div class="notes"><b>발표 노트</b>${escapeHtml(slide.notes.slice(0, 1200))}</div>`
        : '';
      return `<section class="sec" id="s${i + 1}">
        <p class="sec__no">${String(i + 1).padStart(2, '0')} / ${String(deck.slides.length).padStart(2, '0')}${slide.page ? ` · 원본 ${slide.page}쪽` : ''}</p>
        <h2>${escapeHtml(slide.title || '')}</h2>
        ${body}${list}${notes}
        <label class="check"><input type="checkbox" data-key="${deck.id}-s${i + 1}"> 이 장 확인함</label>
      </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(deck.title)}</title>
<style>${EXPORT_CSS}</style></head>
<body>
<div class="progress"><i id="bar"></i></div>
<div class="wrap">
  <nav>
    <p class="kicker">LecPage</p>
    <h1>${escapeHtml(deck.title)}</h1>
    <ol>${toc}</ol>
  </nav>
  <main>
    ${sections}
    <div class="foot"><span>${escapeHtml(deck.title)}</span><span>${deck.slides.length}장 · 원본 ${escapeHtml(deck.source?.name || '')}</span></div>
  </main>
</div>
<script>
(function(){
  var bar = document.getElementById('bar');
  document.addEventListener('scroll', function(){
    var h = document.body.scrollHeight - innerHeight;
    bar.style.width = (h > 0 ? (scrollY / h) * 100 : 0) + '%';
  }, {passive:true});
  var links = [].slice.call(document.querySelectorAll('nav a'));
  var targets = links.map(function(a){ return document.querySelector(a.getAttribute('href')); });
  var io = new IntersectionObserver(function(entries){
    entries.forEach(function(e){
      if (!e.isIntersecting) return;
      var i = targets.indexOf(e.target);
      links.forEach(function(l,j){ l.classList.toggle('on', j === i); });
    });
  }, {rootMargin:'-30% 0px -60% 0px'});
  targets.forEach(function(t){ if (t) io.observe(t); });
  document.querySelectorAll('.check input').forEach(function(cb){
    var k = 'lecpage.' + cb.dataset.key;
    cb.checked = localStorage.getItem(k) === '1';
    cb.addEventListener('change', function(){ localStorage.setItem(k, cb.checked ? '1' : '0'); });
  });
  document.addEventListener('keydown', function(e){
    if (e.key !== 'j' && e.key !== 'k') return;
    var idx = links.findIndex(function(l){ return l.classList.contains('on'); });
    var next = Math.min(links.length - 1, Math.max(0, idx + (e.key === 'j' ? 1 : -1)));
    links[next].click();
  });
})();
</script>
</body></html>`;
}
