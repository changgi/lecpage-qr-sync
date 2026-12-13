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
| 테스트 | 104 | **138** (25+8+16+13+12 단위 · 64 브라우저 · 12 정적+릴레이, 툴킷 15) |

## 2. 테스트 결과 (전부 실제 실행)

| 스위트 | 명령 | 결과 |
| --- | --- | --- |
| 릴레이 프로토콜 | `node tests/relay.test.mjs` | **25/25** (퀴즈 집계·spot 동기화·늦은 접속·권한·SSE) |
| 파서·구조화(HWP) | `node tests/parsers.test.mjs` | **8/8** |
| 서식 문서 스마트 병합 | `node tests/structure.test.mjs` | **16/16** |
| 강의 리포트·키워드 | `node tests/report.test.mjs` | **13/13** |
| 독립 HTML 아카이브 | `node tests/export.test.mjs` | **12/12** (바깥 참조 0·기록 포함·퀴즈 막대·이스케이프) |
| 브라우저 E2E(발표자+청중) | `python3 tests/e2e.py` | **64/64** |
| 정적 앱 + 별도 릴레이 | `python3 tests/static_e2e.py` | **12/12** |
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
  v3 커밋을 올린 뒤 Pages 빌드를 다시 트리거하고, 라이브 HTML의
  `<meta name="lecpage-version" content="3.0.0">`와 실제 화면으로 반영을 확인한다(아래 6절).
- 릴레이(Render): `/api/health`의 `version`이 `3.0.0`이면 v3. 무료 인스턴스는 유휴 후 첫 접속 30~60초.

## 5. 한계 (정직하게)

- **Render 릴레이가 v1 빌드로 떠 있으면** 하이라이트·인트로 전파가 되지 않는다(v1은 `spot`을 모른다).
  앱은 그래도 동작하고, 로컬 릴레이(`node server/server.mjs`)·정적 앱+별도 릴레이 구성에서는 전부 검증됐다.
  릴레이가 같은 저장소를 보고 있으면 v3 푸시 뒤 자동 재배포된다.
- 퀴즈 장은 현재 예시(데모) 교재에만 있다. 변환 문서에서 퀴즈를 만들려면 deck JSON에 `kind:'quiz'`를 넣는다.
- 하이라이트는 **줄 단위**다(글자 범위 선택은 아직 지원하지 않는다). PDF 교재는 쪽 단위로 짚는다.
- 아카이브는 그림을 data URL로 품기 때문에 교재가 크면 파일도 커진다(현재 샘플 132KB).

## 6. 이번 라운드의 배포 확인 (v3)

- 커밋·푸시: 아래 7절 해시
- Pages 빌드: 성공 여부와 라이브 URL 200/버전은 최종 보고에 적는다
- Render: `/api/health` 응답의 `version` 값으로 v3 여부를 판단

## 7. 파일

- 앱 코드: 이 저장소(`app/`, `server/`, `tests/`)
- 보고용 증빙: `deliverables/lecpage-qr-sync-v3/evidence/`
- 툴킷 이식본: `toolkit-integration/skills/lecture-page/` (+ `work/ai-dev-toolkit/skills/lecture-page/` 동기화)
