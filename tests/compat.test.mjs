// compat.test.mjs — 옛 릴레이(v1/v2)와도 하이라이트·인트로가 통하는 호환 신호 검증.
import assert from 'node:assert/strict';
import { MARK, packSpot, packIntro, unpack } from '../app/js/compat.js';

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

check('표식이 붙은 글만 호환 신호로 읽는다', () => {
  assert.equal(unpack('안녕하세요'), null);
  assert.equal(unpack(''), null);
  assert.equal(unpack(undefined), null);
  assert.equal(unpack(123), null);
});

check('짚은 줄 왕복 — 페이지·번호', () => {
  const packed = packSpot(4, 2);
  assert.ok(packed.startsWith(MARK));
  assert.deepEqual(unpack(packed), { kind: 'spot', page: 4, index: 2 });
});

check('짚기 해제는 index -1로 온다', () => {
  assert.equal(unpack(packSpot(3, -1)).index, -1);
  assert.equal(unpack(packSpot(3, null)).index, -1);
});

check('인트로 왕복 — 초·제목', () => {
  const parsed = unpack(packIntro(5, '기록관리 AI, 어디까지 쓸 수 있나'));
  assert.equal(parsed.kind, 'intro');
  assert.equal(parsed.seconds, 5);
  assert.equal(parsed.title, '기록관리 AI, 어디까지 쓸 수 있나');
});

check('인트로 초는 3~10초로 조인다', () => {
  assert.equal(unpack(packIntro(99, 'x')).seconds, 10);
  assert.equal(unpack(packIntro(1, 'x')).seconds, 3);
});

check('옛 릴레이의 120자 절단을 견딘다 (제목이 잘려도 인트로는 뜬다)', () => {
  const long = '가'.repeat(200);
  const wire = packIntro(5, long).slice(0, 120); // 릴레이가 자르는 그대로
  const parsed = unpack(wire);
  assert.equal(parsed.kind, 'intro');
  assert.equal(parsed.seconds, 5);
  assert.ok(parsed.title.length > 0);
});

check('호환 신호는 120자 안에 들어간다 (짚기)', () => {
  assert.ok(packSpot(999, 12).length < 120);
});

check('망가진 신호는 조용히 버린다', () => {
  assert.equal(unpack(`${MARK}spot|x|y`), null);
  assert.equal(unpack(`${MARK}intro|abc`), null);
  assert.equal(unpack(`${MARK}what|1|2`), null);
});

console.log('\n옛 릴레이 호환 신호 테스트');
for (const line of results) console.log('  ' + line);
console.log(`\n${results.length - failures}/${results.length} 통과`);
process.exitCode = failures ? 1 : 0;
