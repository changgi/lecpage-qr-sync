# ai-dev-toolkit 이식 묶음 — `lecture-page` 스킬

이 폴더는 **그대로 복사해서 넣을 수 있는** 스킬·스크립트·하네스 묶음입니다.
`ai-dev-toolkit`은 지금 **3.49.0**까지 올라가 있는 상태(`skills/hangeul-hwpx`, `book-typesetting` 등)라,
충돌을 피하려고 이 작업에서는 `work/ai-dev-toolkit`을 **건드리지 않고** 여기에 준비만 했습니다.

## 넣는 방법 (충돌 없이)

```bash
# 1) 스킬 폴더 복사 — 기존 스킬은 건드리지 않는다
cp -r toolkit-integration/skills/lecture-page  work/ai-dev-toolkit/skills/

# 2) 카탈로그 재생성 (기존 방식)
cd work/ai-dev-toolkit && python3 scripts/build_catalog.py

# 3) 확인
python3 skills/lecture-page/scripts/lecture_page.py doctor --app ~/lecpage-qr-sync
python3 skills/lecture-page/tests/verify_lecture_page.py --app ~/lecpage-qr-sync --sample <교재>
```

`CHANGELOG.md`에 한 줄(예: `## 3.50.0 — lecture-page 스킬`)을 추가하면 정식 반영입니다.
버전 충돌을 피하려고 이 묶음에는 `VERSION`·`toolkit.json`·`skills/index.json` 수정이 **들어 있지 않습니다**.

## 무엇이 들어 있나

| 파일 | 역할 | 실측 |
| --- | --- | --- |
| `skills/lecture-page/SKILL.md` | 스킬 정의(언제·어떻게 쓰는지, 실측으로 배운 함정) | — |
| `skills/lecture-page/scripts/lecture_page.py` | CLI: `doctor`·`convert`·`export`·`check`·`serve` | HWP 8장 변환 통과, PDF→단일 HTML 127KB·외부 요청 0 |
| `skills/lecture-page/tests/verify_lecture_page.py` | **12관문** 검증 하네스 | **12/12** |
| `skills/lecture-page/skill.json` | 스킬 메타(게이트 수·검증 수치) | — |

## 하네스가 재는 것

01 파일 구성 · 02 추적 스크립트 없음 · 03 오프라인 벤더 사본 · 04 릴레이 15/15 ·
05 동기화 <500ms · 06 SSE 대체 경로 · 07 청중 권한 가드 · 08 늦은 접속=현재 장 ·
09 HWP 5.0 파싱 · 10 교재 변환 · 11 단일 HTML(외부 요청 0) · 12 가이드/README

## 앱 저장소

https://github.com/changgi/lecpage-qr-sync (앱 + 릴레이 + E2E)
