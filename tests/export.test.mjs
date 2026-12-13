// export.test.mjs — 독립 HTML(오프라인 아카이브) 내보내기 검증.
// 실행: node tests/export.test.mjs
import assert from 'node:assert/strict';
import { renderStaticHtml } from '../app/js/export.js';
import { buildReport } from '../app/js/report.js';
import { demoDeck } from '../app/js/demo.js';

const results = [];
let failures = 0;

function check(name, fn) {
  try {
    fn();
    results.push(`✓ ${name}`);
  } catch (err) {
    failures++;
    results.push(`✗ ${name} — ${err.message}`);
  }
}

const deck = demoDeck();
const summary = buildReport({
  deck,
  room: 'VY7B',
  reactions: { like: 6, lost: 2, fast: 1 },
  checks: { s2: 5, s3: 4 },
  quiz: { s6: { 0: 1, 1: 6, 2: 2 } },
  questions: [{ id: 'q1', text: '보존기간 근거는 어디서 보나요?', name: '김수강', ts: Date.now(), answered: true }],
  notes: [{ id: 'n1', text: '예시가 이해에 도움이 됐어요 #유익해요', name: '이도현', ts: Date.now() }],
  audiencePeak: 7,
  startedAt: Date.now() - 25 * 60 * 1000,
  endedAt: Date.now(),
}).summary;

const archive = renderStaticHtml(deck, { summary, room: 'VY7B' });
const bare = renderStaticHtml(deck);

check('아카이브는 하나의 완결된 HTML 문서다', () => {
  assert.ok(archive.startsWith('<!DOCTYPE html>'));
  assert.ok(archive.trimEnd().endsWith('</html>'));
  assert.equal((archive.match(/<html /g) || []).length, 1);
});

check('v3 표식이 들어간다 (버전·아카이브 메타)', () => {
  assert.match(archive, /<meta name="lecpage-version" content="3.0.0">/);
  assert.match(archive, /<meta name="lecpage-export" content="archive-v3">/);
});

check('바깥 자원을 하나도 부르지 않는다 — 인터넷 없이 열린다', () => {
  const external = archive.match(/(?:src|href)\s*=\s*["']https?:/gi) || [];
  assert.deepEqual(external, [], `바깥 참조: ${external.join(', ')}`);
  assert.ok(!/@import\s+url\(/i.test(archive), 'CSS @import 발견');
  assert.ok(!/url\(\s*["']?https?:/i.test(archive), 'CSS url(http…) 발견');
});

check('그림은 파일 안에 박혀 있다(data: URL)', () => {
  assert.ok(!/<img [^>]*src="(?!data:)/.test(archive), 'data: 아닌 이미지가 있음');
});

check('강의 기록 절이 함께 들어간다 (참여·질문·소감·키워드)', () => {
  assert.match(archive, /id="recap"/);
  assert.match(archive, /강의 기록/);
  assert.match(archive, /보존기간 근거는 어디서 보나요\?/);
  assert.match(archive, /예시가 이해에 도움이 됐어요/);
  assert.match(archive, /유익해요/);
  assert.match(archive, /최대 참여/);
  assert.match(archive, /방 코드 VY7B/);
});

check('퀴즈 응답 분포가 막대로 남는다 (B 67%)', () => {
  const rowB = archive.match(/<div class="quiz-review__row[^"]*">[\s\S]*?<span class="k">B<\/span>[\s\S]*?<span class="p">(\d+)%<\/span>/);
  assert.ok(rowB, '퀴즈 B 행 없음');
  assert.equal(rowB[1], '67');
  assert.match(archive, /응답 9명/);
});

check('정답으로 표시된 선택지가 있다', () => {
  assert.match(archive, /quiz-review__row is-correct/);
});

check('기록이 없으면 강의 기록 없이 교재만 담는다', () => {
  assert.ok(!bare.includes('id="recap"'));
  assert.ok(bare.includes('오프라인 단일 파일'));
});

check('목차가 기록 절까지 이어진다', () => {
  assert.match(archive, /href="#recap"/);
});

check('제목·질문의 HTML이 이스케이프된다', () => {
  const risky = JSON.parse(JSON.stringify(deck));
  risky.title = '기록 <script>alert(1)</script>';
  risky.slides[0].title = risky.title;
  const out = renderStaticHtml(risky, { summary, room: 'VY7B' });
  assert.ok(!out.includes('<script>alert(1)</script>'));
  assert.ok(out.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

check('아카이브는 배포해도 될 만큼 가볍다 (2MB 미만)', () => {
  const bytes = Buffer.byteLength(archive, 'utf8');
  assert.ok(bytes < 2 * 1024 * 1024, `${(bytes / 1024).toFixed(0)}KB`);
});

check('인쇄용 규칙이 들어 있다', () => {
  assert.match(archive, /@media print/);
});

console.log('\n독립 HTML 아카이브 테스트');
for (const line of results) console.log('  ' + line);
console.log(`\n${results.length - failures}/${results.length} 통과`);
process.exitCode = failures ? 1 : 0;
