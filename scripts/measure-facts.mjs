#!/usr/bin/env node
// measure-facts.mjs — README·문서에 적는 수치를 코드에서 다시 잰다.
//   node scripts/measure-facts.mjs
// 문서에 적힌 숫자의 유일한 출처가 되려고 만든 스크립트다. scripts/verify_doc_sync.py 의 probe 가
// 여기 값을 읽어 문서와 대조한다(문서 ↔ 코드).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// ① 지원 교재 형식 — app/js/parsers/ 의 형식 파서(pdf·pptx·docx·hwp·hwpx) + TXT 는 텍스트 경로
const parserFiles = fs.readdirSync(path.join(ROOT, 'app/js/parsers')).filter((f) => f.endsWith('.js'));
const FORMAT_PARSERS = ['pdf.js', 'pptx.js', 'docx.js', 'hwp.js', 'hwpx.js'];
const formats = FORMAT_PARSERS.filter((f) => parserFiles.includes(f)).length + 1; // + TXT

// ② 검증 관문 수 — toolkit-integration 의 verify_lecture_page.py 가 세는 관문
const verifier = fs.readFileSync(
  path.join(ROOT, 'toolkit-integration/skills/lecture-page/tests/verify_lecture_page.py'), 'utf8');
const gates = [...verifier.matchAll(/gate\(\s*["'](\d{2})[\s·]/g)].map((m) => Number(m[1]));
const gateCount = gates.length ? Math.max(...gates) : null;

// ③ Node 시험 suite 수와 총 검사 수 — 각 suite 의 마지막 줄 "n/m 통과" 를 읽는다(실행은 npm test)
const suites = fs.readdirSync(path.join(ROOT, 'tests')).filter((f) => f.endsWith('.test.mjs'));

console.log(JSON.stringify({
  version: pkg.version,
  formats,
  gates: gateCount,
  node_suites: suites.length,
  parser_files: parserFiles.length,
}, null, 2));
