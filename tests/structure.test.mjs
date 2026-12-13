// structure.test.mjs — 서식·표 중심 문서를 강의 분량(8~15장)으로 접는 엔진 회귀 테스트.
// 실행: node tests/structure.test.mjs
import assert from 'node:assert/strict';
import {
  paragraphsToSlides,
  classifyLine,
  groupUnits,
  prepareLines,
  enforceLimits,
  mergeSlidePair,
  baseTitle,
  looksLikeLabel,
} from '../app/js/parsers/structure.js';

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

/** 실제 HWPX 서식 문서(라벨/값 표)를 닮은 합성 문서. */
function formDocument({ sections = 5, items = 4, valueRepeat = 5 } = {}) {
  const paragraphs = [
    { text: '2027 사전제안서 (제출물 양식)' },
    { text: '별첨', inTable: true },
    { text: '※ 본 문서는 개인을 특정할 수 있는 정보를 기재하지 않았습니다.' },
    { text: '※ 참고문헌은 별첨 목록에 수록했습니다.' },
  ];
  const titles = ['일반 사항', '연구 문제와 활용 계획', 'Agent 설계 및 구현 계획', '목표 및 검증 계획', '필요 자원'];
  for (let s = 0; s < sections; s++) {
    paragraphs.push({ text: titles[s % titles.length] });
    for (let i = 0; i < items; i++) {
      paragraphs.push({ text: `${s + 1}.${i + 1} 항목 제목 ${i + 1}`, inTable: true });
      paragraphs.push({
        text: `값 ${i + 1}: ${'내용이 이어집니다 · '.repeat(valueRepeat)}마무리.`,
        inTable: true,
      });
    }
  }
  return paragraphs;
}

/** 표의 행 번호(1,2,3,4)까지 섞인, 가장 다루기 나쁜 형태의 서식 문서. */
function noisyTableDocument() {
  const paragraphs = [];
  for (let s = 1; s <= 6; s++) {
    paragraphs.push({ text: `${s}. 과제 ${s}` });
    for (let row = 0; row < 8; row++) {
      paragraphs.push({ text: String(row + 1), inTable: true });
      paragraphs.push({ text: `항목 ${s}-${row}`, inTable: true });
      paragraphs.push({ text: `설명 ${s}-${row}`, inTable: true });
    }
  }
  return paragraphs;
}

const form = paragraphsToSlides(formDocument(), { title: '사전제안서' });

check('서식 문서도 표지 + 강의 분량(8~15장)으로 묶인다', () => {
  assert.equal(form[0].kind, 'cover');
  assert.ok(form.length >= 8 && form.length <= 15, `장 수 ${form.length}`);
});

check('장 표지가 서식의 절 제목을 그대로 쓴다', () => {
  const titles = form.map((s) => s.title).join(' | ');
  for (const expected of ['일반 사항', '연구 문제와 활용 계획', '목표 및 검증 계획']) {
    assert.ok(titles.includes(expected), `${expected} 없음 — ${titles}`);
  }
});

check('라벨과 값이 한 항목으로 붙는다(장 폭주 방지)', () => {
  const joined = form.flatMap((s) => s.bullets).filter((b) => b.label);
  assert.ok(joined.length >= 10, `라벨 불릿 ${joined.length}`);
  assert.ok(
    joined.some((b) => b.label.includes('1.1 항목 제목 1') && b.text.startsWith('값 1')),
    '라벨/값 결합 실패'
  );
});

check('한 장의 불릿은 9개를 넘지 않는다', () => {
  for (const slide of form) {
    assert.ok(slide.bullets.length <= 9, `“${slide.title}” ${slide.bullets.length}개`);
  }
});

check('문서 내용이 사라지지 않는다(라벨·값 전부 보존)', () => {
  const haystack = form
    .flatMap((s) => s.bullets.map((b) => `${b.label || ''} ${b.text}`))
    .join('\n');
  for (let s = 1; s <= 4; s++) {
    for (let i = 1; i <= 4; i++) {
      assert.ok(haystack.includes(`${s}.${i} 항목 제목 ${i}`), `${s}.${i} 라벨 유실`);
    }
  }
});

const noisy = paragraphsToSlides(noisyTableDocument(), { title: '표 문서' });

check('행 번호만 있는 칸은 강의 내용에서 뺀다', () => {
  const texts = noisy.flatMap((s) => s.bullets.map((b) => b.text));
  assert.ok(!texts.some((t) => /^\d$/.test(t.trim())), '숫자만 있는 칸이 남아 있음');
});

check('표가 많아도 장 수가 목표를 넘지 않는다', () => {
  assert.ok(noisy.length <= 15, `장 수 ${noisy.length}`);
});

check('“접기”는 “촘촘히”보다 장이 적거나 같다', () => {
  const dense = paragraphsToSlides(formDocument({ valueRepeat: 9 }), { title: 't', density: 'detail' });
  const compact = paragraphsToSlides(formDocument({ valueRepeat: 9 }), { title: 't', density: 'compact' });
  assert.ok(compact.length <= dense.length, `compact ${compact.length} > detail ${dense.length}`);
  assert.ok(compact.length <= 14, `compact ${compact.length}`);
});

check('문단형 문서는 강의 흐름을 유지한다(문단이 사라지지 않음)', () => {
  const paragraphs = Array.from({ length: 40 }, (_, i) => ({ text: `문단 ${i} 설명이 이어집니다.` }));
  const slides = paragraphsToSlides(paragraphs, { title: '테스트' });
  const joined = slides.flatMap((s) => s.bullets.map((b) => b.text)).join(' ');
  for (const i of [5, 17, 33]) assert.ok(joined.includes(`문단 ${i}`), `문단 ${i} 유실`);
  assert.ok(slides.length >= 3 && slides.length <= 15, `장 수 ${slides.length}`);
});

check('cover 는 항상 맨 앞이고 장 번호가 이어진다', () => {
  assert.equal(form[0].kind, 'cover');
  form.forEach((slide, i) => assert.equal(slide.index, i));
});

check('label 두 글자 명사(수요·자원)를 문장으로 오인하지 않는다', () => {
  assert.equal(looksLikeLabel('2.2 연구 현장 수요'), true);
  assert.equal(looksLikeLabel('5.5 자체 보유 자원'), true);
  assert.equal(looksLikeLabel('이 설명은 문장입니다.'), false);
});

check('번호가 붙은 이어짐 제목은 접을 때 번호를 떼어 낸다', () => {
  assert.equal(baseTitle('일반 사항 (2/3)'), '일반 사항');
  assert.equal(baseTitle('5. 필요 자원'), '5. 필요 자원');
});

check('mergeSlidePair 는 서로 다른 장을 부제목으로 구분한다', () => {
  const merged = mergeSlidePair(
    { title: 'A (1/2)', bullets: [{ text: 'a1' }] },
    { title: 'B (1/2)', bullets: [{ text: 'b1' }] }
  );
  assert.equal(merged.title, 'A');
  assert.deepEqual(
    merged.bullets.map((b) => (b.subhead ? `#${b.text}` : b.text)),
    ['a1', '#B', 'b1']
  );
});

check('enforceLimits — 40장을 15장 이하로 접는다', () => {
  const slides = Array.from({ length: 40 }, (_, i) => ({
    title: `장 ${i % 7}`,
    bullets: [{ text: `내용 ${i} 입니다` }],
  }));
  const out = enforceLimits(slides, { max: 15, min: 6 });
  assert.ok(out.length <= 15, `장 수 ${out.length}`);
  const texts = out.flatMap((s) => s.bullets.map((b) => b.text)).join(' ');
  for (let i = 0; i < 40; i++) assert.ok(texts.includes(`내용 ${i} `), `내용 ${i} 유실`);
});

check('enforceLimits — 불릿이 많은 장을 반으로 갈라 최소 장 수를 채운다', () => {
  const slides = [
    { title: '한 장', bullets: Array.from({ length: 10 }, (_, i) => ({ text: `b${i}` })) },
  ];
  const out = enforceLimits(slides, { max: 15, min: 4 });
  assert.ok(out.length >= 2, `장 수 ${out.length}`);
  assert.equal(out.reduce((n, s) => n + s.bullets.length, 0), 10);
});

check('classifyLine 은 표 안 칸을 제목으로 만들지 않는다', () => {
  const lines = prepareLines([
    { text: '1.0 팀명', inTable: true },
    { text: '무결', inTable: true },
  ]);
  assert.equal(groupUnits(lines)[0].type, 'item');
  assert.equal(classifyLine('□ 추진배경').kind, 'h2');
});

console.log('\n구조화·병합 엔진 테스트');
for (const line of results) console.log('  ' + line);
console.log(`\n${results.length - failures}/${results.length} 통과`);
process.exitCode = failures ? 1 : 0;
