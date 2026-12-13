# 증빙 — 검증 결과와 파일 위치

실행 시각: 2026-12-14 (KST) · 앱 저장소: https://github.com/changgi/lecpage-qr-sync

## 1. 배포 (실제 주소)

| 대상 | 주소 | 상태 |
| --- | --- | --- |
| 앱 (GitHub Pages, 정적) | https://changgi.github.io/lecpage-qr-sync/ | 200 |
| 릴레이 (Render, 무료) | https://lecpage-relay.onrender.com | `/api/health` 200 |
| 저장소 | https://github.com/changgi/lecpage-qr-sync | 공개 |

`/api/health` 응답(실측): `{"ok":true,"service":"lecpage-relay","rooms":0,"uptime":10,...}`

## 2. 테스트 결과

| 스위트 | 명령 | 결과 | 파일 |
| --- | --- | --- | --- |
| 릴레이 프로토콜 | `node tests/relay.test.mjs` | **15/15** | tests/relay.test.mjs |
| 파서·구조화(HWP) | `node tests/parsers.test.mjs` | **8/8** | tests/parsers.test.mjs |
| 브라우저 E2E (발표자+청중) | `python3 tests/e2e.py` | **20/20** | tests/e2e.py, tests/e2e-results.json |
| 배포 주소 E2E | `python3 tests/live_e2e.py` | **10/10** | tests/live_e2e.py |
| 툴킷 하네스 12관문 | `python3 toolkit-integration/skills/lecture-page/tests/verify_lecture_page.py` | **12/12** | toolkit-integration/.../verify_lecture_page.py |

### 측정값

- 발표자 → 청중 페이지 동기화: **3ms**(로컬) / **20ms**(공개 주소, Render 경유)
- 동기화 확인: `1 / 4 → 2 / 4` (청중 화면 `#pagePill`)
- QR 캔버스: 412px, 검은 모듈 82,320px (실제 코드가 그려짐)
- 변환 결과: PDF 4장 / PPTX 11장 / HWP 8장 / HWPX 43장(서식 문서) / DOCX 5장
- 단일 HTML 내보내기: 127KB, 외부 요청 0건

## 3. 스크린샷

| 파일 | 무엇 |
| --- | --- |
| screenshots/live-presenter.png | **공개 주소** 발표자 화면 (릴레이 연결됨 · 실시간) |
| screenshots/live-audience.png | **공개 주소** 청중 화면 |
| screenshots/07-presenter.png | 로컬 발표자 화면 + QR + 반응/질문/장 이동 |
| screenshots/08-audience.png | 청중 화면(휴대폰) |
| screenshots/09-audience-synced.png | 발표자가 넘긴 직후 청중 화면 |
| screenshots/10-presenter-live.png | 반응·체크·질문이 발표자에게 집계된 상태 |
| screenshots/presenter-quiz.png · audience-quiz.png | 퀴즈 응답 분포 |
| screenshots/qr-overlay.png | QR 확대(강의 시작용) |
| screenshots/01~05-convert-*.png | PDF·PPTX·HWP·HWPX·DOCX 변환 결과 |
| screenshots/06-join-card.png · convert-result.png · home.png | 변환기 화면 |

## 4. 구현 위치

- 변환 파서: `app/js/parsers/` (`hwp.js`+`cfb.js`는 한글 5.0 직접 해석)
- 동기화 계층: `app/js/sync.js` (WebSocket → BroadcastChannel 자동 전환, SSE 서버 경로)
- 릴레이: `server/server.mjs` (정적 + `/ws` + SSE `/stream` + 교재 보관 + 12h TTL)
- 발표자/청중: `app/presenter.html`·`app/js/presenter.js`, `app/audience.html`·`app/js/audience.js`
- 단일 HTML 내보내기: `app/js/export.js`
- 가이드: `GUIDE.md` (강사·청중·교실 모드·문제 해결)

## 5. 알려진 한계

- 무료 Render 인스턴스는 유휴 후 잠들어 첫 접속이 30~60초(강의 전 예열 필요).
- 서식(표) 형태의 한글 문서는 장이 잘게 나뉜다(43장 사례) — 강의용 문서보다 공문·서식에서 두드러짐.
- 암호 PDF·HWP 3.0 이전·스캔(글자 없는) PDF는 텍스트 구조를 얻지 못한다.
- 공용 릴레이 사용 시 교재가 외부 서버를 거친다 → 민감 자료는 교실 LAN 모드(`node server/server.mjs`).
