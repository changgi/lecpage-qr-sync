// report.js — 강의가 끝난 뒤 남는 기록: 질문·반응·퀴즈·키워드를 Markdown/HTML 한 장으로.
// DOM을 쓰지 않는 순수 함수라 Node 테스트에서 그대로 검증한다.
import { summarizeSession, reactionList, quizRows, REACTION_LABELS } from './insights.js';

const KST = 'Asia/Seoul';

function stamp(ts, withDate = true) {
  if (!ts) return '—';
  const date = new Date(ts);
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: KST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  const day = `${get('year')}-${get('month')}-${get('day')}`;
  const clock = `${get('hour')}:${get('minute')}`;
  return withDate ? `${day} ${clock}` : clock;
}

function durationText(start, end) {
  if (!start || !end) return '—';
  const total = Math.max(0, Math.round((end - start) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}시간 ${m}분`;
  if (m) return `${m}분 ${String(s).padStart(2, '0')}초`;
  return `${s}초`;
}

function escapeHtml(text = '') {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeName(text = '') {
  return (
    String(text)
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 48) || '강의'
  );
}

function markdownEscape(text = '') {
  return String(text).replace(/\|/g, '\\|').replace(/\n+/g, ' ');
}

/** 스스로 점검할 거리 — 다음 강의에서 손볼 곳. */
export function buildFollowUps(summary) {
  const out = [];
  const unanswered = summary.questions.filter((q) => !q.answered);
  if (unanswered.length) out.push(`답하지 않은 질문 ${unanswered.length}건 — 리포트의 질문 목록을 확인하세요.`);

  const peak = summary.audiencePeak || 0;
  if (peak > 0) {
    const weak = (summary.deck?.slides || [])
      .map((slide, index) => ({ slide, index, count: summary.checks?.[slide.id] || 0 }))
      .filter((row) => row.slide.kind === 'content' && row.count < peak * 0.5)
      .slice(0, 3);
    if (weak.length) {
      out.push(
        `따라오기 체크가 적은 장: ${weak.map((row) => `${row.index + 1}장(${row.count}/${peak})`).join(', ')} — 설명을 더 붙이거나 분량을 줄여 보세요.`
      );
    }
  }

  for (const slide of summary.quizSlides || []) {
    const counts = summary.quiz?.[slide.id] || {};
    const total = Object.values(counts).reduce((n, v) => n + v, 0);
    if (!total) out.push(`퀴즈 “${slide.quiz?.question || slide.title}”에 응답이 없습니다 — 청중 화면에서 퀴즈 장을 띄웠는지 확인하세요.`);
  }

  const lost = summary.reactions?.lost || 0;
  const like = summary.reactions?.like || 0;
  if (lost > like) out.push(`‘헷갈려요’(${lost})가 ‘이해됐어요’(${like})보다 많습니다 — 예시·그림을 늘릴 지점입니다.`);

  if (!summary.questions.length && !summary.notes.length) {
    out.push('질문·소감이 없습니다 — 라이브 보드를 한 번 띄워 참여를 열어 보세요.');
  }
  if (!out.length) out.push('특별히 걸리는 곳이 없습니다. 이 흐름을 다음 강의에도 그대로 쓰세요.');
  return out;
}

function toMarkdown(summary, meta) {
  const lines = [];
  lines.push(`# ${summary.deckTitle} — 강의 리포트`);
  lines.push('');
  lines.push(`> LecPage · ${stamp(meta.generatedAt)} (KST) · 방 코드 ${summary.room || '—'}`);
  lines.push('');
  lines.push('## 한눈에');
  lines.push('');
  lines.push(`- 교재: ${summary.slides}장`);
  lines.push(`- 진행: ${stamp(summary.startedAt)} ~ ${stamp(summary.endedAt, false)} (${durationText(summary.startedAt, summary.endedAt)})`);
  lines.push(
    `- 참여: 최대 ${summary.audiencePeak}명 · 질문 ${summary.questions.length} · 한 줄 소감 ${summary.notes.length} · 퀴즈 ${summary.quizSlides.length}장`
  );
  lines.push('');

  lines.push('## 반응');
  lines.push('');
  const reactions = reactionList(summary.reactions);
  if (!reactions.length) {
    lines.push('_반응이 기록되지 않았습니다._');
  } else {
    const total = reactions.reduce((n, r) => n + r.count, 0);
    lines.push('| 반응 | 횟수 | 비중 |');
    lines.push('| --- | ---: | ---: |');
    for (const row of reactions) {
      lines.push(`| ${row.label} | ${row.count} | ${Math.round((row.count / total) * 100)}% |`);
    }
  }
  lines.push('');

  const checkedRows = (summary.deck?.slides || [])
    .map((slide, index) => ({ slide, index, count: summary.checks?.[slide.id] || 0 }))
    .filter((row) => row.slide.kind !== 'cover');
  if (checkedRows.length) {
    lines.push('## 장별 참여');
    lines.push('');
    lines.push('| 장 | 제목 | 따라왔어요 |');
    lines.push('| ---: | --- | ---: |');
    for (const row of checkedRows) {
      lines.push(`| ${row.index + 1} | ${markdownEscape((row.slide.title || '—').slice(0, 60))} | ${row.count} |`);
    }
    lines.push('');
  }

  if (summary.quizSlides.length) {
    lines.push('## 퀴즈 결과');
    lines.push('');
    for (const slide of summary.quizSlides || []) {
      const index = (summary.deck?.slides || []).indexOf(slide);
      lines.push(`### ${index + 1}장 · ${markdownEscape(slide.quiz?.question || slide.title || '퀴즈')}`);
      lines.push('');
      for (const row of quizRows(slide, summary.quiz?.[slide.id] || {})) {
        lines.push(`- **${row.key}.** ${markdownEscape(row.text)} — ${row.count}명 (${row.percent}%)`);
      }
      lines.push('');
    }
  }

  lines.push(`## 질문 (${summary.questions.length}건 · 답변 ${summary.answered}건)`);
  lines.push('');
  if (!summary.questions.length) lines.push('_질문이 없습니다._');
  else
    for (const [i, q] of summary.questions.entries()) {
      lines.push(`${i + 1}. ${q.answered ? '✅' : '⬜'} **${markdownEscape(q.name || '익명')}** · ${stamp(q.ts, false)} — ${markdownEscape(q.text)}`);
    }
  lines.push('');

  lines.push(`## 한 줄 소감 (${summary.notes.length}건)`);
  lines.push('');
  if (!summary.notes.length) lines.push('_소감이 없습니다._');
  else for (const note of summary.notes) lines.push(`- **${markdownEscape(note.name || '익명')}** · ${stamp(note.ts, false)} — ${markdownEscape(note.text)}`);
  lines.push('');

  lines.push('## 키워드');
  lines.push('');
  lines.push(
    summary.keywords.length
      ? summary.keywords.map((k) => `\`${k.word}\` ${k.count}`).join(' · ')
      : '_키워드가 모이지 않았습니다._'
  );
  lines.push('');

  lines.push('## 다음에 볼 것');
  lines.push('');
  for (const item of buildFollowUps({ ...summary, deck: meta.deck })) lines.push(`- ${item}`);
  lines.push('');
  lines.push('---');
  lines.push('LecPage로 기록했습니다.');
  return lines.join('\n');
}

const REPORT_CSS = `
:root{--paper:#faf6ef;--card:#fffdf8;--ink:#191410;--ink2:#4b4239;--muted:#7d7266;--line:#e2d8c7;--accent:#c8452b;--teal:#1f6f63;
--font:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif;
--serif:"Nanum Myeongjo","Noto Serif KR",Georgia,serif}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--font);line-height:1.65;-webkit-font-smoothing:antialiased}
.page{max-width:860px;margin:0 auto;padding:56px 28px 96px}
.kicker{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--accent);font-weight:700;margin:0 0 10px}
h1{font-family:var(--serif);font-size:clamp(26px,4vw,38px);line-height:1.2;letter-spacing:-.03em;margin:0 0 10px}
.meta{color:var(--muted);font-size:12.5px;margin:0 0 30px}
.facts{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 34px;padding:0;list-style:none}
.facts li{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px;font-size:12.5px;color:var(--ink2)}
.facts b{display:block;font-family:var(--serif);font-size:19px;color:var(--ink);font-weight:700}
h2{font-family:var(--serif);font-size:19px;letter-spacing:-.02em;margin:38px 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line)}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line)}
th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:700}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
ul.q{list-style:none;margin:0;padding:0;display:grid;gap:8px}
ul.q li{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:11px 13px;font-size:13.5px}
ul.q li.done{opacity:.55}
.qmeta{display:block;font-size:11px;color:var(--muted);margin-top:4px}
.keywords{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.keywords li{background:var(--card);border:1px solid var(--line-strong);border-radius:999px;padding:6px 12px;font-size:12.5px}
.keywords b{color:var(--accent);margin-left:5px;font-variant-numeric:tabular-nums}
.quiz{border:1px solid var(--line);border-radius:12px;padding:14px 16px;background:var(--card);margin-bottom:10px}
.quiz h3{margin:0 0 8px;font-size:14px}
.bar{height:7px;border-radius:999px;background:#eee4d4;overflow:hidden;margin-top:4px}
.bar i{display:block;height:100%;background:var(--accent)}
.next{background:#eef5f2;border-left:3px solid var(--teal);border-radius:0 8px 8px 0;padding:12px 16px;font-size:13px;color:#1f4f47}
.next ul{margin:0;padding-left:18px}
.foot{margin-top:40px;font-size:11.5px;color:var(--muted)}
@media print{body{background:#fff}.page{padding:0}h2{page-break-after:avoid}}
`;

function toHtml(summary, meta) {
  const reactions = reactionList(summary.reactions);
  const totalReactions = reactions.reduce((n, r) => n + r.count, 0);
  const checkRows = (summary.deck?.slides || [])
    .map((slide, index) => ({ slide, index, count: summary.checks?.[slide.id] || 0 }))
    .filter((row) => row.slide.kind !== 'cover');

  const quizHtml = summary.quizSlides
    .map((slide) => {
      const index = (summary.deck?.slides || []).indexOf(slide);
      const rows = quizRows(slide, summary.quiz?.[slide.id] || {});
      return `<div class="quiz"><h3>${index + 1}장 · ${escapeHtml(slide.quiz?.question || slide.title || '퀴즈')}</h3>
        <table><tbody>${rows
          .map(
            (row) =>
              `<tr><td style="width:28px"><b>${row.key}</b></td><td>${escapeHtml(row.text)}<div class="bar"><i style="width:${row.percent}%"></i></div></td><td class="num">${row.count}명<br><span style="color:#7d7266">${row.percent}%</span></td></tr>`
          )
          .join('')}</tbody></table></div>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(summary.deckTitle)} — 강의 리포트</title><style>${REPORT_CSS}</style></head>
<body><div class="page">
  <p class="kicker">LecPage · Lecture report</p>
  <h1>${escapeHtml(summary.deckTitle)}</h1>
  <p class="meta">${stamp(meta.generatedAt)} (KST) · 방 코드 ${escapeHtml(summary.room || '—')} · ${summary.slides}장</p>

  <ul class="facts">
    <li><b>${durationText(summary.startedAt, summary.endedAt)}</b>진행 시간</li>
    <li><b>${summary.audiencePeak}</b>최대 참여</li>
    <li><b>${summary.questions.length}</b>질문 (답변 ${summary.answered})</li>
    <li><b>${summary.notes.length}</b>한 줄 소감</li>
    <li><b>${totalReactions}</b>반응</li>
  </ul>

  <h2>반응</h2>
  ${
    reactions.length
      ? `<table><thead><tr><th>반응</th><th class="num">횟수</th><th class="num">비중</th></tr></thead><tbody>${reactions
          .map((row) => `<tr><td>${row.label}</td><td class="num">${row.count}</td><td class="num">${Math.round((row.count / totalReactions) * 100)}%</td></tr>`)
          .join('')}</tbody></table>`
      : '<p class="meta">반응이 기록되지 않았습니다.</p>'
  }

  <h2>장별 참여</h2>
  <table><thead><tr><th class="num">장</th><th>제목</th><th class="num">따라왔어요</th></tr></thead><tbody>
  ${checkRows.map((row) => `<tr><td class="num">${row.index + 1}</td><td>${escapeHtml((row.slide.title || '—').slice(0, 70))}</td><td class="num">${row.count}</td></tr>`).join('')}
  </tbody></table>

  ${quizHtml ? `<h2>퀴즈 결과</h2>${quizHtml}` : ''}

  <h2>질문 (${summary.questions.length})</h2>
  ${
    summary.questions.length
      ? `<ul class="q">${summary.questions
          .map(
            (q) =>
              `<li class="${q.answered ? 'done' : ''}">${q.answered ? '✅ ' : ''}${escapeHtml(q.text)}<span class="qmeta">${escapeHtml(q.name || '익명')} · ${stamp(q.ts, false)}${q.answered ? ' · 답변함' : ''}</span></li>`
          )
          .join('')}</ul>`
      : '<p class="meta">질문이 없습니다.</p>'
  }

  <h2>한 줄 소감 (${summary.notes.length})</h2>
  ${
    summary.notes.length
      ? `<ul class="q">${summary.notes
          .map((note) => `<li>${escapeHtml(note.text)}<span class="qmeta">${escapeHtml(note.name || '익명')} · ${stamp(note.ts, false)}</span></li>`)
          .join('')}</ul>`
      : '<p class="meta">소감이 없습니다.</p>'
  }

  <h2>키워드</h2>
  ${
    summary.keywords.length
      ? `<ul class="keywords">${summary.keywords.map((k) => `<li>${escapeHtml(k.word)}<b>${k.count}</b></li>`).join('')}</ul>`
      : '<p class="meta">키워드가 모이지 않았습니다.</p>'
  }

  <h2>다음에 볼 것</h2>
  <div class="next"><ul>${buildFollowUps({ ...summary, deck: meta.deck }).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>

  <p class="foot">LecPage로 기록했습니다 · ${stamp(meta.generatedAt)} (KST)</p>
</div></body></html>`;
}

/**
 * 강의 한 판의 기록을 Markdown과 HTML 두 벌로 만든다.
 * @param {{deck: object, room?: string, reactions?: object, checks?: object, quiz?: object,
 *          questions?: object[], notes?: object[], audiencePeak?: number, startedAt?: number,
 *          endedAt?: number, generatedAt?: number}} input
 */
export function buildReport(input = {}) {
  const summary = summarizeSession(input);
  summary.deck = input.deck || { slides: [] };
  const meta = {
    deck: input.deck || { slides: [] },
    generatedAt: input.generatedAt || Date.now(),
  };
  const markdown = toMarkdown(summary, meta);
  const html = toHtml(summary, meta);
  const day = stamp(meta.generatedAt).slice(0, 10).replace(/-/g, '');
  return {
    summary,
    markdown,
    html,
    baseName: `${safeName(summary.deckTitle)}-강의리포트-${day}`,
  };
}

export { REACTION_LABELS };
