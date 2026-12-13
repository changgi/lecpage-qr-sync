// report.test.mjs — 강의 리포트(Markdown/HTML)와 키워드 추출 검증. DOM 없이 돈다.
// 실행: node tests/report.test.mjs
import assert from 'node:assert/strict';
import { buildReport, buildFollowUps } from '../app/js/report.js';
import { extractKeywords, stripParticle, quizRows, reactionList } from '../app/js/insights.js';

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

const deck = {
  id: 'deck1',
  title: '공공기록 AI 활용 특강',
  slides: [
    { id: 's1', kind: 'cover', title: '공공기록 AI 활용 특강', bullets: [] },
    { id: 's2', kind: 'content', title: '왜 기록인가', bullets: [{ text: '기록은 증거다' }] },
    { id: 's3', kind: 'content', title: 'MCP 도구', bullets: [{ text: '연합 검색' }] },
    {
      id: 's4',
      kind: 'quiz',
      title: '퀴즈 — 보존기간',
      quiz: { question: '행정정보데이터세트의 보존기간 기준은?', options: ['기록관리기준표', '부서 재량', '없음'] },
    },
  ],
};

const started = Date.parse('2026-12-14T01:00:00+09:00');
const ended = Date.parse('2026-12-14T01:42:00+09:00');

const input = {
  deck,
  room: 'A1B2',
  reactions: { like: 6, lost: 3, fast: 1, slow: 0, clap: 2 },
  checks: { s2: 5, s3: 2 },
  quiz: { s4: { 0: 6, 1: 2, 2: 0 } },
  questions: [
    { id: 'q1', text: '보존기간 판정 근거는 어디서 보나요?', name: '김수강', ts: started + 600000, answered: true },
    { id: 'q2', text: 'MCP 서버는 사내망에서도 되나요?', name: '익명', ts: started + 900000, answered: false },
  ],
  notes: [
    { id: 'n1', text: '오늘 예시가 이해에 큰 도움이 됐어요 #유익해요', name: '이도현', ts: started + 1200000 },
    { id: 'n2', text: '기록 현장 이야기 더 듣고 싶어요', name: '박현장', ts: started + 1500000 },
  ],
  audiencePeak: 9,
  startedAt: started,
  endedAt: ended,
  generatedAt: ended,
};

const report = buildReport(input);

check('리포트 파일 이름이 강의 제목과 날짜로 만들어진다', () => {
  assert.match(report.baseName, /공공기록 AI 활용 특강-강의리포트-20261214/);
});

check('Markdown 머리말에 제목·방 코드·진행 시간이 들어간다', () => {
  assert.match(report.markdown, /# 공공기록 AI 활용 특강 — 강의 리포트/);
  assert.match(report.markdown, /방 코드 A1B2/);
  assert.match(report.markdown, /42분/);
  assert.match(report.markdown, /최대 9명/);
});

check('반응이 비중과 함께 표로 정리된다', () => {
  assert.match(report.markdown, /\| 이해됐어요 \| 6 \| 50% \|/);
  assert.match(report.markdown, /\| 헷갈려요 \| 3 \|/);
});

check('장별 “따라왔어요” 수가 나온다', () => {
  assert.match(report.markdown, /\| 2 \| 왜 기록인가 \| 5 \|/);
  assert.match(report.markdown, /\| 3 \| MCP 도구 \| 2 \|/);
});

check('퀴즈 선택지 분포가 계산된다', () => {
  assert.match(report.markdown, /기록관리기준표 — 6명 \(75%\)/);
  assert.match(report.markdown, /부서 재량 — 2명 \(25%\)/);
});

check('질문은 답변 여부와 이름·시각을 함께 남긴다', () => {
  assert.match(report.markdown, /✅ \*\*김수강\*\*/);
  assert.match(report.markdown, /⬜ \*\*익명\*\*/);
  assert.match(report.markdown, /보존기간 판정 근거/);
});

check('한 줄 소감과 키워드가 들어간다', () => {
  assert.match(report.markdown, /## 한 줄 소감 \(2건\)/);
  assert.match(report.markdown, /이도현/);
  assert.match(report.markdown, /`기록`|`유익해요`|`현장`/);
});

check('다음에 볼 것 — 답하지 않은 질문을 짚는다', () => {
  assert.match(report.markdown, /답하지 않은 질문 1건/);
});

check('HTML 리포트는 독립 문서이고 값을 이스케이프한다', () => {
  const html = buildReport({
    ...input,
    questions: [{ id: 'x', text: '<script>alert(1)</script> & 확인', name: '테스터', ts: started, answered: false }],
  }).html;
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<title>공공기록 AI 활용 특강 — 강의 리포트<\/title>/);
  assert.ok(!html.includes('<script>alert(1)</script>'), '스크립트가 그대로 들어감');
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

check('기록이 하나도 없어도 리포트가 만들어진다', () => {
  const empty = buildReport({ deck: { title: '빈 강의', slides: [] } });
  assert.match(empty.markdown, /# 빈 강의 — 강의 리포트/);
  assert.match(empty.markdown, /반응이 기록되지 않았습니다/);
  assert.match(empty.html, /LecPage로 기록했습니다/);
});

check('키워드는 조사를 떼고 불용어를 버린다', () => {
  assert.equal(stripParticle('기록이'), '기록');
  assert.equal(stripParticle('보존기간은'), '보존기간');
  const keywords = extractKeywords(['기록이 중요합니다', '기록은 증거입니다', 'AI와 기록', '그리고 그래서'], { limit: 5 });
  assert.equal(keywords[0].word, '기록');
  assert.equal(keywords[0].count, 3);
  assert.ok(!keywords.some((k) => k.word === '그리고'));
});

check('해시태그는 키워드로 살린다', () => {
  const keywords = extractKeywords(['#현장감 #기록 아주 좋았어요']);
  assert.ok(keywords.some((k) => k.word === '현장감'));
});

check('반응·퀴즈 요약 도우미가 빈 입력에서도 안전하다', () => {
  assert.deepEqual(reactionList({}), []);
  assert.deepEqual(quizRows(null, {}), []);
  assert.ok(buildFollowUps({ questions: [], notes: [], deck: { slides: [] }, checks: {}, quiz: {}, reactions: {}, audiencePeak: 0 }).length >= 1);
});

console.log('\n리포트·키워드 테스트');
for (const line of results) console.log('  ' + line);
console.log(`\n${results.length - failures}/${results.length} 통과`);
process.exitCode = failures ? 1 : 0;
