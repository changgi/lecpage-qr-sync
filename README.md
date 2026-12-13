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
| 참여형 강의 | 장별 화면 · 발표 노트 · 목차 · 체크 · 퀴즈 · 반응 · 익명 질문 |
| QR 실시간 동기화 | 발표자 페이지 이동 → 청중 화면 동기화(실측 **3ms**, 같은 서버 기준) |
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
node tests/relay.test.mjs      # 15/15 — 동기화·반응·질문·권한·SSE·CORS·늦은 접속
node tests/parsers.test.mjs    #  8/8  — HWP 복합파일/압축/한글 텍스트/구조화
python3 tests/e2e.py           # 20/20 — 실제 브라우저 두 대: 변환 5형식 + QR 동기화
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
