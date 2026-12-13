#!/usr/bin/env python3
"""verify_lecture_page.py — lecture-page 스킬 하네스 (12관문).

  python3 tests/verify_lecture_page.py [--app DIR] [--sample FILE] [--json]

교재 샘플이 없어도 정적 점검·서버·동기화 관문은 돈다(--sample 없으면 변환 관문은 SKIP).
"""
from __future__ import annotations

import argparse
import json
import pathlib
import re
import shutil
import subprocess
import sys

GATES: list[tuple[str, bool | None, str]] = []


def gate(name: str, ok: bool | None, detail: str = ""):
    GATES.append((name, ok, detail))
    mark = "SKIP" if ok is None else ("✓" if ok else "✗")
    print(f"  {mark} {name}" + (f" — {detail}" if detail and not ok else ""))


def node() -> str:
    return shutil.which("node") or "/workspace/.node/node-v22.23.5-linux-x64/bin/node"


def run_node(script: pathlib.Path, cwd: pathlib.Path) -> tuple[int, str]:
    proc = subprocess.run([node(), str(script)], cwd=cwd, capture_output=True, text=True, timeout=300)
    return proc.returncode, proc.stdout + proc.stderr


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", default="~/lecpage-qr-sync")
    ap.add_argument("--sample")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    app = pathlib.Path(args.app).expanduser()

    # 1 — 파일 구성
    needed = ["app/index.html", "app/presenter.html", "app/audience.html",
              "app/js/sync.js", "app/js/parsers/hwp.js", "server/server.mjs"]
    missing = [n for n in needed if not (app / n).exists()]
    gate("01 앱·서버 파일 구성", not missing, f"없음: {missing}")
    if missing:
        return report()  # noqa: RET504

    # 2 — 추적·외부 요청 없음 (개인정보 기본값)
    external = []
    for path in list((app / "app").rglob("*.html")) + list((app / "app").rglob("*.js")):
        text = path.read_text(encoding="utf-8", errors="ignore")
        for hit in re.findall(r"https?://[a-zA-Z0-9.\-]+", text):
            if any(bad in hit for bad in ("google-analytics", "googletagmanager", "hotjar", "facebook", "doubleclick")):
                external.append(f"{path.name}: {hit}")
    gate("02 추적 스크립트 없음", not external, ", ".join(external[:3]))

    # 3 — 벤더 라이브러리 로컬 사본(오프라인 동작)
    vendors = ["app/vendor/pdfjs/pdf.min.mjs", "app/vendor/jszip.min.js", "app/vendor/qrcode.js"]
    gate("03 오프라인 벤더 사본", all((app / v).exists() for v in vendors),
         f"없음: {[v for v in vendors if not (app / v).exists()]}")

    # 4 — 릴레이 테스트 스위트
    code, out = run_node(app / "tests/relay.test.mjs", app)
    passed = len(re.findall(r"✓", out))
    total = passed + len(re.findall(r"✗", out))
    gate(f"04 릴레이 프로토콜 {passed}/{total}", code == 0 and total >= 10, out.strip().splitlines()[-1] if out else "")

    # 5 — 동기화 지연(테스트 출력에서 측정값 추출)
    latency = re.search(r"동기화 \(([\d.]+)ms\)", out)
    gate("05 동기화 지연 < 500ms", bool(latency) and float(latency.group(1)) < 500,
         latency.group(0) if latency else "측정값 없음")

    # 6 — SSE 대체 경로
    gate("06 SSE 대체 경로", "SSE로도 페이지" in out)

    # 7 — 권한 가드
    gate("07 청중 권한 가드", "청중은 페이지를 바꿀 수 없다" in out)

    # 8 — 늦은 접속 현재 장
    gate("08 늦은 접속 = 현재 장", "늦게 접속한 청중도 현재 장" in out)

    # 9 — HWP 파서
    code, out2 = run_node(app / "tests/parsers.test.mjs", app)
    hwp_ok = code == 0 and "HWP 한글 텍스트가 깨지지 않는다" in out2
    gate("09 HWP 5.0 파싱", hwp_ok, "parsers.test.mjs 실패" if not hwp_ok else "")

    # 10·11 — 변환 + 단일 HTML (샘플이 있을 때)
    if args.sample and pathlib.Path(args.sample).exists():
        try:
            sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
            from lecture_page import convert_with_browser  # type: ignore

            deck_json = convert_with_browser(app, pathlib.Path(args.sample), want_html=False, port=8898)
            deck = json.loads(deck_json)
            gate(f"10 교재 변환 ({len(deck['slides'])}장)", len(deck["slides"]) >= 2)
            html = convert_with_browser(app, pathlib.Path(args.sample), want_html=True, port=8897)
            pure = "http://" not in html and "https://" not in html
            gate(f"11 단일 HTML 내보내기 ({len(html)//1024}KB, 외부 요청 0)", pure and len(html) > 5000)
        except Exception as exc:  # noqa: BLE001
            gate("10 교재 변환", False, str(exc)[:120])
            gate("11 단일 HTML 내보내기", False, str(exc)[:120])
    else:
        gate("10 교재 변환 (샘플 없음)", None)
        gate("11 단일 HTML 내보내기 (샘플 없음)", None)

    # 12 — 문서·가이드
    gate("12 사용 가이드·README", (app / "GUIDE.md").exists() and (app / "README.md").exists())

    return report()


def report() -> int:
    done = [g for g in GATES if g[1] is not None]
    passed = [g for g in done if g[1]]
    skipped = len(GATES) - len(done)
    print(f"\n{len(passed)}/{len(done)} 통과" + (f" (SKIP {skipped})" if skipped else ""))
    return 0 if len(passed) == len(done) else 1


if __name__ == "__main__":
    sys.exit(main())
