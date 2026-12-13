# 증빙 — 검증 결과와 파일 위치 (v2 · 2026-12-14)

앱 저장소: https://github.com/changgi/lecpage-qr-sync · 앱 배포: https://changgi.github.io/lecpage-qr-sync/
릴레이: https://lecpage-relay.onrender.com

> **이번 라운드의 배포 상태**: 소스는 v2로 완성·검증했고 **로컬 커밋까지** 마쳤습니다.
> GitHub 토큰이 재인증 상태(`403`/`auth_required`)여서 **푸시·Pages 반영은 대기**입니다(아래 6절).
> 공개 주소는 아직 v1이며, 그 주소에서도 기존 검증(live 10/10)은 그대로 통과합니다.

## 1. v2에서 바뀐 것

| 항목 | v1 | v2 (실측) |
| --- | --- | --- |
| 청중 반응 버튼 오타 | `⚡ 빠라요` | **`⚡ 빨라요`** |
| 서식(HWPX) 교재 장 수 | 43장 | **15장** (Node 엔진 14장, 분량 옵션 '접기' 14장) |
| 강의 분량 옵션 | 없음 | 자동 / 8~14장으로 접기 / 촘촘히 나누기 |
| 라이브 보드 | 없음 | 질문·한 줄 소감 카드 + 키워드 월 + 반응 막대 + 참여 QR |
| 인트로 | 없음 | 5초 카운트다운(발표자·청중 동시), 키네틱 제목 |
| 리포트 | 없음 | 질문·반응·퀴즈·키워드·다음에 볼 것 → **MD/HTML 1클릭** |
| 청중 화면(390px) | 아래 여백 큼, 버튼 56px | 참여 현황 4칸·버튼 64px·텍스트 16px·가로 넘침 0 |
| 테스트 | 15+8+20+10 | **20+8+16+13+37+10**(=104) |

## 2. 테스트 결과 (전부 실제 실행)

| 스위트 | 명령 | 결과 |
| --- | --- | --- |
| 릴레이 프로토콜 | `node tests/relay.test.mjs` | **20/20** |
| 파서·구조화(HWP) | `node tests/parsers.test.mjs` | **8/8** |
| 서식 문서 스마트 병합 | `node tests/structure.test.mjs` | **16/16** |
| 강의 리포트·키워드 | `node tests/report.test.mjs` | **13/13** |
| 브라우저 E2E(발표자+청중) | `python3 tests/e2e.py` | **37/37** |
| 정적 앱 + 별도 릴레이 | `python3 tests/static_e2e.py` | **10/10** |
| 배포 주소 E2E(현재 v1) | `python3 tests/live_e2e.py` | **10/10** |
| 툴킷 하네스 | `python3 toolkit-integration/skills/lecture-page/tests/verify_lecture_page.py --app .` | **17/17** |

### 측정값

- 발표자 → 청중 페이지 동기화: **3~17ms**(로컬 3ms, 정적 앱+다른 출처 릴레이 17ms, 공개 주소 16ms)
- HWPX 사전제안서 양식: **43장 → 15장**(브라우저 변환 실측), 라벨·값 유실 0(테스트로 확인)
- 분량 옵션: 접기 **14장** < 촘촘히 **37장**
- 청중 화면 390×844: `scrollWidth 390 / clientWidth 390` (가로 넘침 0)
- 발표자 화면 390×844: 가로 넘침 0, 콘솔 오류 0
- 키워드 월: "보존기간 · 판정 · 근거 · 예시 · 이해 · 도움 · #유익해요" (서술어·조사 제거 후)
- 리포트: 질문 2건·소감 2건·반응 12회·퀴즈 8응답이 MD/HTML에 모두 반영

## 3. 스크린샷

보고용: `deliverables/lecpage-qr-sync-v2/screenshots/` (같은 파일이 저장소 `screenshots/`에도 있음)

| 파일 | 무엇 |
| --- | --- |
| `13-live-board.png` | 라이브 보드 — 질문·한 줄 소감 카드, 키워드 월, 참여 QR |
| `14-intro-countdown.png` | 발표자 5초 카운트다운 인트로 |
| `15-intro-audience.png` / `18-intro-audience-static.png` | 청중 휴대폰의 같은 카운트다운 |
| `16-presenter-390.png` | 발표자 화면 390px |
| `09-audience-synced.png`, `08-audience.png` | 청중 화면 390px — `⚡ 빨라요`, 참여 현황 4칸 |
| `04-convert-hwpx.png` | HWPX 변환 결과(15장) |
| `17-live-board-static.png` | 정적 앱 + 다른 출처 릴레이에서 같은 보드 |
| `lecture-report-sample.md` / `lecture-report-sample.html` | 실제 내려받은 리포트 원본 |
| `01~05-convert-*.png`, `07-presenter.png`, `10-presenter-live.png`, `12-qr-overlay.png` | 변환 5형식·발표자·집계·QR 확대 |

## 4. 구현 위치

- 스마트 병합 엔진: `app/js/parsers/structure.js` (`canPair`·`groupSections`·`packSection`·`enforceLimits`)
- 라이브 보드: `app/js/board.js` (+ `app/js/insights.js` 키워드·요약)
- 인트로: `app/js/intro.js` (발표자·청중 공용)
- 리포트: `app/js/report.js` (DOM 없는 순수 함수 → Node에서 검증)
- 소감 전송: `app/js/audience.js` → `{t:'question', kind:'note'}` / 릴레이 `server/server.mjs`가 `kind` 보존
- 인트로 중계: 릴레이 `case 'intro'` (발표자만, 청중에게 broadcast)
- 분량 옵션 UI: `app/index.html` + `app/js/app.js` (`slideOptions`)
- 스타일: `app/css/app.css` (라이브 보드·인트로·청중 390px·발표자 390px)

## 5. 툴킷 동기화

- `toolkit-integration/skills/lecture-page/` — **1.1.0 · 17관문**으로 갱신(17/17 통과)
- `work/ai-dev-toolkit/skills/lecture-page/` — 같은 내용으로 갱신(로컬 커밋). 카탈로그 재생성은 별도 필요.

## 6. 알려진 한계 · 남은 일

- **GitHub 푸시 대기** — 토큰 재인증이 필요합니다(`git push` → 403 / `auth_required`). 재인증 후
  `git push origin main` 한 번이면 Pages가 v2로 바뀝니다. Render 릴레이도 같은 저장소를 보고 있으면
  자동 반영되지만, 아니면 대시보드에서 재배포가 필요합니다(새 `kind`·`intro` 처리).
  릴레이가 v1인 동안에도 앱은 동작합니다: 소감은 질문 목록에 표시되고, 인트로는 발표자 화면에만 뜹니다.
- 무료 Render 인스턴스는 유휴 후 첫 접속 30~60초(강의 전 예열).
- 암호 PDF·HWP 3.0 이전·스캔 PDF는 텍스트 구조를 얻지 못한다.
- 공용 릴레이 사용 시 교재가 외부 서버를 거친다 → 민감 자료는 교실 LAN 모드.
