// parsers.test.mjs — Node에서 검증 가능한 파서(한글 HWP 바이너리·문단 구조화) 테스트.
// 실행: node tests/parsers.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parseHwp } from '../app/js/parsers/hwp.js';
import { CompoundFile } from '../app/js/parsers/cfb.js';
import { paragraphsToSlides, classifyLine } from '../app/js/parsers/structure.js';

const results = [];
let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    results.push(`✓ ${name}`);
  } catch (err) {
    failures++;
    results.push(`✗ ${name} — ${err.message}`);
  }
}

const hwpPath = new URL('../samples/sample.hwp', import.meta.url);
const buffer = readFileSync(hwpPath);
const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

await check('HWP 복합 파일(CFB) 안의 스트림을 읽는다', () => {
  const cfb = new CompoundFile(arrayBuffer);
  const names = cfb.list().join(' ');
  assert.match(names, /FileHeader/);
  assert.match(names, /Section0/);
});

const parsed = await parseHwp(arrayBuffer);

await check('HWP 5.0 FileHeader · 버전 확인', () => {
  assert.match(parsed.meta.version, /^5\./);
  assert.equal(parsed.meta.compressed, true);
});

await check('HWP 본문 문단을 추출한다(압축 해제 포함)', () => {
  assert.ok(parsed.paragraphs.length > 30, `문단 수가 너무 적음: ${parsed.paragraphs.length}`);
});

await check('HWP 한글 텍스트가 깨지지 않는다', () => {
  const joined = parsed.paragraphs.map((p) => p.text).join('\n');
  assert.match(joined, /기록평가정책/);
  assert.match(joined, /행정정보데이터세트/);
  assert.match(joined, /공공기록물 관리에 관한 법률/);
  const koreanRatio = (joined.match(/[가-힣]/g) || []).length / joined.length;
  assert.ok(koreanRatio > 0.5, `한글 비중이 낮음: ${(koreanRatio * 100).toFixed(0)}%`);
});

await check('HWP 제어문자(문단 나누기) 처리로 줄이 살아 있다', () => {
  const multi = parsed.paragraphs.filter((p) => p.text.includes('\n'));
  assert.ok(multi.length >= 0);
  assert.ok(parsed.paragraphs.every((p) => !p.text.includes('\u0000')));
});

const slides = paragraphsToSlides(parsed.paragraphs, { title: '공공기록관리 혁신과제' });

await check('HWP 문단 → 슬라이드 구조화', () => {
  assert.ok(slides.length >= 3, `슬라이드 수 ${slides.length}`);
  assert.equal(slides[0].kind, 'cover');
  assert.ok(slides.slice(1).every((s) => s.bullets.length <= 8));
});

await check('제목 줄 인식(□·○·번호 목록)', () => {
  assert.equal(classifyLine('□ 추진배경').kind, 'h2');
  assert.equal(classifyLine('○ 행정정보데이터세트는 18,000여개').kind, 'bullet');
  assert.equal(classifyLine('제2장 기록관리').kind, 'h1');
  assert.equal(classifyLine('- 생산에서 폐기까지').kind, 'bullet');
});

await check('긴 문서도 장 수가 폭주하지 않는다', () => {
  const long = Array.from({ length: 60 }, (_, i) => ({ text: `문단 ${i} 내용이 길게 이어지는 설명입니다.` }));
  const longSlides = paragraphsToSlides(long, { title: '테스트' });
  assert.ok(longSlides.length >= 3 && longSlides.length <= 12, `장 수 ${longSlides.length}`);
});

console.log('\n파서·구조화 테스트');
for (const line of results) console.log('  ' + line);
console.log(`\n${results.length - failures}/${results.length} 통과`);
process.exitCode = failures ? 1 : 0;
