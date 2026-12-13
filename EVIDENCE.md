# 증빙 — 검증 결과와 파일 위치 (v3 · 2026-12-14)

앱 저장소: https://github.com/changgi/lecpage-qr-sync · 앱 배포: https://changgi.github.io/lecpage-qr-sync/
릴레이: https://lecpage-relay.onrender.com

> 이번 라운드(v3)는 **① 실시간 퀴즈 막대그래프 ② 발표자 하이라이트 동기화
> ③ 독립 HTML 아카이브 ④ 키네틱 인트로 5비트**를 더하고, v2의 Pages 배포 실패를 다시 밀어 올린 회차입니다.

## 1. v3에서 바뀐 것

| 항목 | v2 | v3 (실측) |
| --- | --- | --- |
| 퀴즈 응답 | 발표자 사이드 패널의 작은 막대 | **발표자 화면 하단 실시간 띠**(접힌 분포 바 ↔ ‘자세히’ 막대) + **라이브 보드 퀴즈 패널** + **청중 응답 분포** |
| 정답 표시 | 없음 | 퀴즈에 `answer`가 있으면 정답 선택지를 청록으로 구분(발표자·보드·청중) |
| 발표자 짚기 | 없음(릴레이에 미사용 `focus`만 존재) | **하이라이트 모드(P)** — 짚은 줄이 청중 화면에 같은 위치로 강조 + 안내 칩, 장을 넘기면 자동 해제, 늦은 접속도 현재 강조를 봄 |
| 내보내기 | 교재만 담은 단일 HTML | **아카이브 HTML** — 교재 + 세션 기록(참여·반응·장별 체크·퀴즈 분포·질문·소감·키워드·다음에 볼 것)을 한 파일에, **바깥 요청 0건** |
| 인트로 | 5초 카운트다운 + 키네틱 제목 | **kinetic_opening 5비트**(반전 플래시 → 배지·티커 → 대각 룰·유령 번호 → 슬램 1.7→1.0·잔상 3·충격 링 → 종이 패널·가림막 → 강연 카드·와이프) |
| 릴레이 | v2 프로토콜 | **3.0.0** — `spot`(하이라이트) 이벤트·상태 동기화, 장 이동 시 자동 해제 |
| 테스트 | 104 | **175** (25+8+16+13+12+8 단위 · E2E 64 · 정적 12 · 라이브 17) |

## 2. 테스트 결과 (전부 실제 실행)

| 스위트 | 명령 | 결과 |
| --- | --- | --- |
| 릴레이 프로토콜 | `node tests/relay.test.mjs` | **25/25** (퀴즈 집계·spot 동기화·늦은 접속·권한·SSE) |
| 파서·구조화(HWP) | `node tests/parsers.test.mjs` | **8/8** |
| 서식 문서 스마트 병합 | `node tests/structure.test.mjs` | **16/16** |
| 강의 리포트·키워드 | `node tests/report.test.mjs` | **13/13** |
| 독립 HTML 아카이브 | `node tests/export.test.mjs` | **12/12** (바깥 참조 0·기록 포함·퀴즈 막대·이스케이프) |
| 옛 릴레이 호환 신호 | `node tests/compat.test.mjs` | **8/8** (짚기·인트로 왕복, 120자 절단 견딤) |
| 브라우저 E2E(발표자+청중) | `python3 tests/e2e.py` | **64/64** |
| 정적 앱 + 별도 릴레이 | `python3 tests/static_e2e.py` | **12/12** |
| 공개 주소(Pages+Render) | `python3 tests/live_e2e.py` | **17/17** |
| 툴킷 하네스 | `python3 toolkit-integration/skills/lecture-page/tests/verify_lecture_page.py --app .` | **15/15** (SKIP 2: 샘플 미포함) |

### 측정값

- 발표자 → 청중 페이지 동기화: **7~12ms** (로컬), 다른 출처 릴레이 **12ms**
- 발표자 짚기 → 청중 강조: state 브로드캐스트 1회(수십 ms), 늦은 접속도 같은 강조를 수신
- 퀴즈: 1명 응답 → 접힌 분포 바 `B 100%`, 펼친 막대 `B 100% 1명`, 보드 패널 4선택지
- 아카이브: PDF 4장 + 세션 기록 = **132KB**, `file://`로 열어 바깥 요청 **0건**
- 청중 화면(390×844) 퀴즈 장: `scrollHeight 844 / innerHeight 844` (스크롤 없음, 가로 넘침 0)
- 인트로: 5초 5비트, 청중 휴대폰 동시 재생, 자동 종료(5초+0.7초 유지)

## 3. 스크린샷

보고용: `deliverables/lecpage-qr-sync-v3/evidence/` (같은 파일이 저장소 `screenshots/`에도 있음)

| 파일 | 무엇 |
| --- | --- |
| `14-intro-countdown.png` | 인트로 v3 — 배지·대각 룰·유령 번호·슬램 제목·손글씨 밑줄·강연 카드 |
| `15-intro-audience.png` | 청중 휴대폰의 같은 인트로 |
| `18-quiz-live-empty.png` | 퀴즈 장 — 발표자 하단 실시간 분포 바(응답 전) |
| `19-quiz-live-result.png` | 응답 1명 — 접힌 분포 바 `B 100%`, 정답 청록 |
| `19b-quiz-live-open.png` / `19c-quiz-live-expanded.png` | ‘자세히’로 펼친 막대 목록 |
| `19-audience-quiz-result.png` | 청중 화면 — 답을 보낸 뒤 응답 분포 막대 |
| `20-live-board-quiz.png` | 라이브 보드 — 퀴즈 응답 패널 |
| `21-presenter-highlight.png` / `21-audience-highlight.png` | 발표자 하이라이트 → 청중 화면 강조 + 안내 칩 |
| `17-archive-offline.png` | 아카이브 HTML을 `file://`로 연 화면(강의 기록 절) |
| `lecpage-archive-sample.html` | 실제 내려받은 아카이브 원본(132KB, 오프라인) |
| `lecture-report-sample.html` | 실제 내려받은 리포트 원본 |
| `01~05-convert-*.png`, `07-presenter.png`, `08~09-audience*.png`, `10-presenter-live.png`, `12-qr-overlay.png`, `13-live-board.png`, `16-presenter-390.png` | 변환 5형식·발표자·청중·보드·390px |

## 4. 배포

- Pages: `main` 브랜치 루트(legacy build) → https://changgi.github.io/lecpage-qr-sync/
- v2(`efe7127`)의 Pages 빌드가 `Deployment failed, try again later`로 실패해 라이브가 v1에 머물렀다.
  v3로 다시 밀어 올려 **빌드 성공·라이브 반영을 확인**했다(아래 6절).
- 릴레이(Render): `/api/health`의 `version`이 `3.0.0`이면 v3. 현재 공개 릴레이는 **예전 빌드**라
  하이라이트·인트로를 직접 중계하지 못한다 — 그래서 앱에 **공지 통로 호환 신호**(`app/js/compat.js`)를 넣어
  옛 릴레이에서도 짚기·인트로가 청중에게 도달하게 했다(실제 공개 주소로 검증).

## 5. 한계 (정직하게)

- **Render 릴레이가 예전 빌드**다(health에 `version` 없음, `spot` 무시). 정식 경로는 릴레이를 v3로 재배포해야
  켜지며, 그전까지는 호환 신호가 같은 일을 한다(공지 120자 제한 → 하이라이트 라벨은 청중이 자기 화면에서 읽음).
  호환 모드에서는 소감(kind=note)을 구분하지 못해 질문으로 보인다(릴레이 v3에서 해결).
- 퀴즈 장은 현재 예시(데모) 교재에만 있다. 변환 문서에서 퀴즈를 만들려면 deck JSON에 `kind:'quiz'`를 넣는다.
- 하이라이트는 **줄 단위**다(글자 범위 선택은 아직 지원하지 않는다). PDF 교재는 쪽 단위로 짚는다.
- 아카이브는 그림을 data URL로 품기 때문에 교재가 크면 파일도 커진다(현재 샘플 132KB).

## 6. 이번 라운드의 배포 확인 (v3)

| 항목 | 결과 |
| --- | --- |
| 커밋(1) | `15aeb74` — v3 기능·테스트·문서 |
| 커밋(2) | `301a911` — 옛 릴레이 호환(공개 주소 검증 뒤 추가) |
| 커밋(3) | `b3240cd` — 선택지 라벨 정리·늦은 접속 검사 안정화·증빙 수치 |
| 커밋(4, 최종) | `43085e0` — 퀴즈 분포 펼침을 2~3열로 압축해 컨트롤이 화면 안에 남게 · 스크린샷 갱신 |
| Pages 빌드 | `15aeb74` success · `301a911` success · `b3240cd` success · **`43085e0` success** (`pages.status = built`) |
| 라이브 200 | `/` 200 · `/app/` 200 · `/app/presenter.html` 200 · `/app/js/presenter.js` 200 |
| 버전 확인 | 라이브 `app/index.html`의 `<meta name="lecpage-version" content="3.0.0">` |
| 공개 주소 E2E | `python3 tests/live_e2e.py` → **17/17** |
| 그중 | PDF 변환 4장 · 동기화 19~26ms · 보드·인트로·리포트·아카이브 · **하이라이트 → 청중(옛 릴레이 호환)** · **인트로 → 청중 휴대폰** |
| Render 릴레이 | HTTP 200 · `ok:true` · **version 없음(예전 빌드)** — 재배포 필요 |

증빙 사진: `live-presenter.png`, `live-audience.png`, `live-v2-board.png`,
`live-v3-highlight.png`, `live-v3-highlight-phone.png`, `live-v3-intro-phone.png`.

## 7. 파일

- 앱 코드: 이 저장소(`app/`, `server/`, `tests/`)
- 보고용 증빙: `deliverables/lecpage-qr-sync-v3/evidence/`
- 툴킷 이식본: `toolkit-integration/skills/lecture-page/` (+ `work/ai-dev-toolkit/skills/lecture-page/` 동기화)
