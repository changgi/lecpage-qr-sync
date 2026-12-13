---
name: lecture-page
description: "교재(PDF·PPTX·DOCX·HWP·HWPX)를 참여형 강의 페이지로 바꾸고, 서식 문서는 8~15장으로 스마트 병합하며, QR로 청중 화면을 발표자와 실시간 동기화한다. 라이브 보드(질문·한 줄 소감·키워드 월), 키네틱 5비트 인트로, 실시간 퀴즈 막대그래프, 발표자 하이라이트, 강의 리포트(MD/HTML)·아카이브 HTML까지 남긴다. \"강의 페이지 만들어\", \"교재로 강의 사이트\", \"QR로 같이 보기\", \"발표자 화면\", \"연수 자료\", \"라이브 보드\", \"강의 리포트\" 요청에 사용한다."
version: 1.2.0
metadata:
  author: ai-dev-toolkit
  tags: [lecture, conversion, hwp, realtime, qr, presentation]
---

# 강의 페이지 — 교재를 넣으면 강의가 되고, QR로 한 화면이 된다

## Purpose

1. **교재를 구조화한다** — PDF(쪽 이미지)·PPTX(배치 유지)·DOCX·HWP 5.0·HWPX를 장 단위로 나눈다.
2. **참여형 페이지를 만든다** — 장별 화면, 발표 노트, 체크, 퀴즈, 반응, 익명 질문.
3. **QR로 한 화면을 만든다** — 발표자가 넘기면 청중 휴대폰이 같은 장으로 따라온다.
4. **서버 없이도 남긴다** — 단일 HTML 강의 사이트로 내보내 복습·배포 자료로 쓴다.
5. **강의장을 함께 쓴다** — 라이브 보드(질문·한 줄 소감·키워드 월·퀴즈 분포), 키네틱 5비트 인트로,
   짚은 줄을 청중에게 보내는 하이라이트(`P`), 끝난 뒤 질문·반응·퀴즈·키워드를 Markdown/HTML 리포트로
   1클릭 저장하고, 교재와 기록을 **오프라인 아카이브 HTML 한 파일**로 묶는다.

이 스킬은 `lecpage-qr-sync` 앱(브라우저 변환기 + Node 릴레이)을 **CLI로 몰아서** 쓴다.
앱 저장소: https://github.com/changgi/lecpage-qr-sync

## 준비물

| 도구 | 왜 | 없으면 |
| --- | --- | --- |
| Node 18+ | 릴레이 서버(`server/server.mjs`) | 정적 HTML 내보내기만 가능 |
| Python 3.10+ · Playwright · Chromium | 교재 변환·검증 자동화 | 브라우저에서 손으로 변환 |
| lecpage 저장소 | 앱·서버 | `git clone https://github.com/changgi/lecpage-qr-sync` |

## 파일 — 스크립트

| Script | Purpose | Arguments |
| --- | --- | --- |
| `scripts/lecture_page.py` | 교재 → deck JSON/단일 HTML, 릴레이 기동, deck 점검 | `convert \| export \| serve \| check \| doctor` |
| `tests/verify_lecture_page.py` | **17관문** 검증(서버·WS·SSE·파서·변환·동기화·보안 기본값·라이브 보드·리포트·정적 앱) | `[--json] [--app DIR] [--sample FILE]` |

## 사용

```bash
# 0) 상태 확인 (node·chromium·저장소)
python3 scripts/lecture_page.py doctor --app ~/lecpage-qr-sync

# 1) 교재 → 구조화된 deck
python3 scripts/lecture_page.py convert 교재.pdf --out deck.json

# 2) 교재 → 서버 없는 단일 HTML 강의 사이트
python3 scripts/lecture_page.py export 교재.hwp --out 강의.html

# 3) 품질 점검(빈 제목·장 수 폭주·큰 이미지)
python3 scripts/lecture_page.py check deck.json

# 4) 교실에서 띄우기 (인터넷 없이)
python3 scripts/lecture_page.py serve --app ~/lecpage-qr-sync --port 8787
```

`export` 결과 HTML은 목차·발표 노트·체크리스트가 들어간 **단일 파일**이라 그대로 배포·배포·인쇄할 수 있다.

## 무엇을 조심하나 (실측으로 확인된 것)

- **HWP 5.0은 직접 해석한다.** 복합파일(CFB) → `BodyText/SectionN` → deflate-raw.
  스트림 끝에 섹터 패딩(0)이 붙어 있어, 끝에서 오류가 나도 **그때까지 풀린 내용을 쓴다**.
  (이 처리를 빼면 브라우저에서 문단 0개가 나온다 — Node에서는 통과하므로 놓치기 쉽다.)
- **XML 네임스페이스 선택자 금지.** `querySelector('p:sp')`는 XML 문서에서 동작하지 않는다.
  `getElementsByTagName('p:sp')`로 접근한다.
- **JSZip은 UMD**라 ESM `import`가 안 된다. 필요할 때 `<script>`로 주입한다.
- **압축 PDF·HWP 3.0·스캔 PDF**는 텍스트가 없다. PDF는 쪽 이미지로는 보이지만 제목·목차가 빈다.
- **서식(표) 문서**는 장이 폭주한다. 라벨↔값을 한 항목으로 묶고(`canPair`), 문서 전체 분량에서
  장당 글자 예산을 잡아 8~15장으로 접는다(`enforceLimits`). 실측: HWPX 사전제안서 양식 43장 → **15장**.
  표의 행 번호(1,2,3…)는 내용이 아니므로 버린다. 비표 제목 다음에 표가 오면 그 제목은 **절 제목**이다(라벨 아님).
- **서술어를 키워드로 세우지 않는다** — "됐어요·하나요·합니다" 같은 어미는 키워드 월에서 뺀다.
  `#해시태그`는 청중이 고른 키워드이므로 조사·어미 필터를 건너뛴다.
- **옛 릴레이 호환** — `kind:'note'`를 모르는 서버는 소감을 질문으로 저장한다. 그래도 내용은 보존된다
  (발표자는 `kind`가 없으면 질문 목록에 그대로 보여 준다).
- **공용 릴레이 = 자료가 외부 서버를 지나간다.** 민감 자료는 교실 LAN 모드로.

## 판정 기준 (gate)

| 관문 | 통과 조건 |
| --- | --- |
| 서버 | `/api/health` 200, `rooms` 응답 |
| 동기화 | 발표자 `goto` → 청중 `state` **500ms 이내** |
| 대체 경로 | WebSocket 없이 SSE로도 같은 페이지 |
| 권한 | 청중은 페이지를 바꿀 수 없다 |
| 늦은 접속 | 새로 들어온 청중이 **현재 장**부터 본다 |
| 변환 | PDF·PPTX·DOCX·HWP·HWPX 각각 2장 이상, 빈 제목 0개 |
| 내보내기 | 단일 HTML에 전체 장 수가 들어 있고 외부 요청 0건 |
| 스마트 병합 | 서식 문서가 8~15장, 라벨·값 보존, 불릿 9개 이하 |
| 소감·인트로 | `kind=note` 구분 전달, 발표자 인트로 신호가 청중에게(청중은 못 띄움) |
| 리포트 | 질문·반응·퀴즈·키워드가 MD/HTML로 생성, 값 이스케이프 |
| 배포 구조 | 정적 앱(다른 출처) + 별도 릴레이에서 동기화·보드·인트로·리포트 동작 |
