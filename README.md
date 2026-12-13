# LecPage — 교재를 참여형 강의로, QR로 한 화면에

PDF · PPTX · DOCX · 한글(HWP/HWPX) 교재를 끌어다 놓으면 **참여형 강의 페이지**가 만들어지고,
발표자 화면의 QR을 청중이 찍으면 **발표자가 페이지를 넘길 때 청중의 휴대폰도 같은 장으로 함께 넘어갑니다.**

```
 ┌─── 발표자 PC ────────────────┐          ┌─── 청중 휴대폰 ─────────┐
 │  교재 드롭 → 슬라이드 8장      │   QR     │ 지금 장 화면            │
 │  [QR]  VY7B                  │ ───────▶ │ 👍 ❓ ⚡ 🐢 👏 반응     │
 │  ← → 페이지 이동 ────────────┼─────────▶│ 같은 장으로 따라옴       │
 │  접속 12 · 질문 3 · 퀴즈 B 5  │◀─────────┤ 질문 · 따라왔어요 체크   │
 └──────────────────────────────┘          └─────────────────────────┘
```

![발표자 화면](docs/screenshots/presenter-live.png)

## 무엇이 되나

| 기능 | 내용 |
| --- | --- |
| 교재 변환 | **PDF**(쪽 이미지 그대로) · **PPTX**(원래 배치·이미지 유지) · **DOCX** · **HWP 5.0**(복합파일+deflate 직접 해석) · **HWPX**(OWPML) · TXT |
| 서식 문서 스마트 병합 | 라벨↔값을 한 항목으로 묶고 문서 분량에 맞춰 **8~15장**으로 접는다(사전제안서 양식 43장 → **15장**). 분량은 자동/접기/촘촘히에서 고른다 |
| 참여형 강의 | 장별 화면 · 발표 노트 · 목차 · 체크 · 퀴즈 · 반응 · 익명 질문 |
| QR 실시간 동기화 | 발표자 페이지 이동 → 청중 화면 동기화(실측 **3ms** 같은 서버 · **17ms** 정적 앱+다른 출처 릴레이) |
| 라이브 보드 | 청중의 **질문·한 줄 소감**이 카드로 쌓이고 **키워드 월**·반응 막대·참여 QR이 함께 뜨는 전면 화면(`B`) |
| 인트로 카운트다운 | 시작 **5초** 카운트다운·키네틱 제목 — 청중 휴대폰에서도 같이 센다(`I`) |
| 강의 리포트 | 질문·반응·퀴즈·키워드·다음에 볼 것을 **Markdown/HTML 1클릭 다운로드** |
| 전송 계층 | **WebSocket** 기본 · **SSE** 자동 대체 · **BroadcastChannel**(같은 브라우저, 서버 없이) |
| 배포 | 한 서버(앱+릴레이) / 정적 호스팅(GitHub Pages) + 릴레이 / 교실 LAN(인터넷 없이) |
| 내보내기 | 서버 없는 **단일 HTML 강의 사이트** · deck JSON |

## 빠르게 쓰기

### 1) 교실에서 (인터넷 없이, 가장 확실)

```bash
npm install
npm start            # http://localhost:8787, 같은 Wi-Fi는 http://192.168.x.x:8787
```

강사 PC에서 `http://192.168.x.x:8787` 을 열고 교재를 넣은 뒤 **발표 시작**.
안내되는 QR을 청중이 찍으면 끝. (같은 서버라 외부로 나가는 데이터가 없습니다.)

### 2) 공개 주소로

- 앱: **https://changgi.github.io/lecpage-qr-sync/** (GitHub Pages, 정적)
- 릴레이: **https://lecpage-relay.onrender.com** (Render 무료, WebSocket/SSE + 교재 보관)

공개 주소에서 실측한 값(2026-12-14):

| 항목 | 결과 |
| --- | --- |
| Pages 앱이 릴레이 인식 | 1.1s (콜드스타트 후) |
| PDF 4장 변환 | 통과 |
| 발표자 → 청중 동기화 | **20ms** |
| 청중 반응 집계 | 통과 |
| 늦게 접속한 청중 | 현재 장부터 |

> 무료 인스턴스는 유휴 후 잠들어 첫 접속이 30~60초 걸릴 수 있습니다.
> 강의 직전에 앱을 한 번 열어 깨워 두세요.

정적 호스팅에서는 `app/config.js`의 `LECPAGE_RELAY`가 릴레이 주소를 가리킵니다.
같은 서버에서 열면 비워 두면 되고, 화면의 **릴레이 서버** 칸에 직접 넣어도 됩니다.

## v2에서 달라진 것 (2026-12-14)

| 무엇 | 전(v1) | 후(v2) |
| --- | --- | --- |
| 서식(HWPX) 교재 장 수 | 43장 (한 줄짜리 장 폭주) | **15장** (절·항목 단위, 분량 옵션 14장까지) |
| 청중 반응 버튼 | `⚡ 빠라요`(오타) | **`⚡ 빨라요`** |
| 청중 화면(390px) | 아래가 비고 버튼이 작음 | 참여 현황 4칸 · 버튼 64px · 가로 넘침 0 |
| 발표자 화면 | 반응·질문만 | **라이브 보드**·**5초 인트로**·**리포트 MD/HTML** |
| 테스트 | 15 + 8 + 20 + 10 | **20 + 8 + 16 + 13 + 36 + 10** |

![라이브 보드 — 질문·한 줄 소감·키워드 월](docs/screenshots/live-board.png)

| 인트로 카운트다운 | 발표자 화면(390px) |
| --- | --- |
| ![인트로](docs/screenshots/intro-countdown.png) | ![발표자 390](docs/screenshots/presenter-390.png) |

## 화면

| 변환기 | 발표자 | 청중 |
| --- | --- | --- |
| ![변환기](docs/screenshots/convert-result.png) | ![발표자](docs/screenshots/presenter-content.png) | ![청중](docs/screenshots/audience-content.png) |

퀴즈 장에서는 청중이 답을 고르고, 발표자 화면에 분포가 바로 쌓입니다.

| 퀴즈 (청중) | 퀴즈 집계 (발표자) |
| --- | --- |
| ![청중 퀴즈](docs/screenshots/audience-quiz.png) | ![발표자 퀴즈](docs/screenshots/presenter-quiz.png) |

## 구조

```
app/                 브라우저 앱 (빌드 없음, ES 모듈)
  index.html         변환기
  presenter.html     발표자 화면 (슬라이드 + QR + 반응/질문/퀴즈)
  audience.html      청중 화면 (휴대폰)
  js/parsers/        pdf · pptx · docx · hwpx · hwp(cfb+zlib) · structure
  js/sync.js         WebSocket · SSE · BroadcastChannel 전송 계층
  vendor/            pdf.js · JSZip · qrcode-generator (오프라인 동작용 로컬 사본)
server/server.mjs    릴레이 서버 (정적 파일 + WS/SSE + 교재 보관 + 방 상태)
tests/               릴레이 프로토콜 · 파서 · 브라우저 E2E(두 화면 동기화)
```

## 검증

```bash
npm test                       # 아래 세 스위트를 한 번에
node tests/relay.test.mjs      # 20/20 — 동기화·반응·질문·소감(kind=note)·인트로·권한·SSE·CORS·늦은 접속
node tests/parsers.test.mjs    #  8/8  — HWP 복합파일/압축/한글 텍스트/구조화
node tests/structure.test.mjs  # 16/16 — 서식 문서 스마트 병합(8~15장)·데이터 보존·분량 옵션
node tests/report.test.mjs     # 13/13 — 리포트 MD/HTML·키워드·이스케이프
python3 tests/e2e.py           # 36/36 — 실제 브라우저 두 대: 변환 5형식 + 동기화 + 보드·인트로·리포트·390px
python3 tests/static_e2e.py    # 10/10 — 정적 앱(다른 출처) + 별도 릴레이(배포 구조 그대로)
python3 tests/live_e2e.py      # 10/10 — 배포된 공개 주소(Pages+Render)로 같은 검증
```

E2E는 발표자(1440×900)와 청중(390×844, 모바일) 컨텍스트를 따로 띄워
**페이지 이동·반응·체크·질문·퀴즈·자유 열람·QR 확대·새로고침 복원**을 실제로 확인합니다.

## 개인정보

- 교재는 릴레이 서버 메모리/볼륨에만 보관되고, 방은 12시간 뒤 정리됩니다.
- 공용 릴레이를 쓸 때 강의 자료가 외부 서버를 거칩니다. 민감한 자료는 **교실 LAN 모드**를 쓰세요.
- 외부 분석·추적 스크립트는 넣지 않았습니다. 오프라인에서도 동작합니다.

## 라이선스

앱 코드는 자유롭게 쓰셔도 됩니다. 포함된 오픈소스(pdf.js — Apache-2.0, JSZip — MIT/GPLv3,
qrcode-generator — MIT)는 각 라이선스를 따릅니다.
