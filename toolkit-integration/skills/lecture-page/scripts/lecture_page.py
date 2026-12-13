#!/usr/bin/env python3
"""lecture_page.py — lecpage-qr-sync 앱을 CLI로 몰아 쓰는 도구.

  doctor   환경 점검 (node·chromium·저장소)
  convert  교재 → deck JSON
  export   교재 → 서버 없는 단일 HTML 강의 사이트
  check    deck JSON 품질 점검
  serve    릴레이 서버 기동 (교실 LAN)
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time
import urllib.request

DEFAULT_APP = pathlib.Path(os.environ.get("LECPAGE_APP", "~/lecpage-qr-sync")).expanduser()
FORMATS = {".pdf": "PDF", ".pptx": "PPTX", ".docx": "DOCX", ".hwpx": "HWPX", ".hwp": "HWP", ".txt": "TXT"}


def app_dir(value: str | None) -> pathlib.Path:
    path = pathlib.Path(value).expanduser() if value else DEFAULT_APP
    if not (path / "app" / "index.html").exists():
        sys.exit(f"lecpage 앱을 찾지 못했습니다: {path}\n  git clone https://github.com/changgi/lecpage-qr-sync {path}")
    return path


def node_bin() -> str:
    for candidate in [shutil.which("node"), "/workspace/.node/node-v22.23.5-linux-x64/bin/node"]:
        if candidate and pathlib.Path(candidate).exists():
            return candidate
    sys.exit("node를 찾지 못했습니다. Node 18+ 를 설치하세요.")


def launch_browser(p):
    kwargs = {"args": ["--no-sandbox"]}
    try:
        return p.chromium.launch(**kwargs)
    except Exception as exc:  # noqa: BLE001
        hint = "LD_LIBRARY_PATH로 크로미움 라이브러리를 지정해야 할 수 있습니다."
        sys.exit(f"Chromium 실행 실패: {exc}\n  힌트: {hint}\n  python3 -m playwright install chromium")


def convert_with_browser(app: pathlib.Path, source: pathlib.Path, want_html: bool, port: int = 8899) -> str:
    from playwright.sync_api import sync_playwright

    proc = subprocess.Popen(
        [node_bin(), "server/server.mjs", "--port", str(port)],
        cwd=app, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT,
    )
    try:
        for _ in range(80):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1):
                    break
            except Exception:  # noqa: BLE001
                time.sleep(0.25)
        with sync_playwright() as p:
            browser = launch_browser(p)
            page = browser.new_page()
            page.goto(f"http://127.0.0.1:{port}/index.html")
            page.set_input_files("#fileInput", str(source))
            page.wait_for_selector("#result.is-on", timeout=180000)
            js = (
                "async () => { const m = await import('/js/export.js');"
                " return m.renderStaticHtml(window.__lecpageDeck); }"
                if want_html
                else "() => JSON.stringify(window.__lecpageDeck)"
            )
            out = page.evaluate(js)
            browser.close()
            return out
    finally:
        proc.terminate()


def cmd_doctor(args):
    app = app_dir(args.app)
    ok = True
    print(f"앱 저장소   : {app}")
    node = shutil.which("node") or "/workspace/.node/node-v22.23.5-linux-x64/bin/node"
    if pathlib.Path(node).exists():
        version = subprocess.run([node, "--version"], capture_output=True, text=True).stdout.strip()
        print(f"node        : {version} ({node})")
    else:
        print("node        : 없음 — 릴레이 서버를 쓸 수 없습니다")
        ok = False
    try:
        from playwright.sync_api import sync_playwright  # noqa: F401
        print("playwright  : 설치됨")
    except Exception:  # noqa: BLE001
        print("playwright  : 없음 — pip install playwright && playwright install chromium")
        ok = False
    try:
        with __import__("playwright.sync_api", fromlist=["sync_playwright"]).sync_playwright() as p:
            browser = launch_browser(p)
            browser.close()
        print("chromium    : 실행 가능")
    except SystemExit:
        ok = False
    print("판정        :", "사용 가능" if ok else "일부 기능 제한")
    return 0 if ok else 1


def cmd_convert(args):
    source = pathlib.Path(args.file).expanduser()
    if not source.exists():
        sys.exit(f"파일이 없습니다: {source}")
    if source.suffix.lower() not in FORMATS:
        sys.exit(f"지원하지 않는 형식: {source.suffix} (가능: {', '.join(FORMATS)})")
    app = app_dir(args.app)
    deck_json = convert_with_browser(app, source, want_html=False)
    out = pathlib.Path(args.out or (source.with_suffix(".deck.json")))
    out.write_text(deck_json, encoding="utf-8")
    deck = json.loads(deck_json)
    print(f"{FORMATS[source.suffix.lower()]} → {len(deck['slides'])}장 · {out} ({out.stat().st_size/1024:.0f}KB)")
    return 0


def cmd_export(args):
    source = pathlib.Path(args.file).expanduser()
    if not source.exists():
        sys.exit(f"파일이 없습니다: {source}")
    app = app_dir(args.app)
    html = convert_with_browser(app, source, want_html=True)
    out = pathlib.Path(args.out or source.with_suffix(".html"))
    out.write_text(html, encoding="utf-8")
    print(f"단일 HTML 강의 사이트 → {out} ({out.stat().st_size/1024:.0f}KB, 외부 요청 없음)")
    return 0


def cmd_check(args):
    deck = json.loads(pathlib.Path(args.deck).read_text(encoding="utf-8"))
    slides = deck.get("slides", [])
    problems = []
    if len(slides) < 2:
        problems.append(f"장이 너무 적습니다: {len(slides)}")
    empty = [s["id"] for s in slides if not (s.get("title") or "").strip()]
    if empty:
        problems.append(f"제목 없는 장 {len(empty)}개: {empty[:5]}")
    huge = [s["id"] for s in slides if len(s.get("image") or "") > 1_500_000]
    if huge:
        problems.append(f"이미지가 큰 장 {len(huge)}개(전송 느림): {huge[:5]}")
    long_bullets = [(s["id"], i) for s in slides for i, b in enumerate(s.get("bullets", [])) if len(b.get("text", "")) > 260]
    if long_bullets:
        problems.append(f"너무 긴 항목 {len(long_bullets)}개(가독성): {long_bullets[:3]}")
    total = sum(len(json.dumps(s, ensure_ascii=False)) for s in slides)
    print(f"장 {len(slides)} · 글자 {sum(len(b.get('text','')) for s in slides for b in s.get('bullets', []))} · 크기 {total/1024:.0f}KB")
    if problems:
        print("점검 결과: 고칠 것")
        for item in problems:
            print("  -", item)
        return 1
    print("점검 결과: 통과")
    return 0


def cmd_serve(args):
    app = app_dir(args.app)
    env = dict(os.environ, PORT=str(args.port))
    print(f"릴레이 서버 기동 — http://localhost:{args.port} (같은 Wi-Fi는 http://<내 IP>:{args.port})")
    return subprocess.call([node_bin(), "server/server.mjs", "--port", str(args.port)], cwd=app, env=env)


def main():
    parser = argparse.ArgumentParser(prog="lecture_page", description="교재 → 참여형 강의 페이지 + QR 동기화")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("doctor", help="환경 점검")
    p.add_argument("--app")
    p.set_defaults(func=cmd_doctor)

    p = sub.add_parser("convert", help="교재 → deck JSON")
    p.add_argument("file")
    p.add_argument("--out")
    p.add_argument("--app")
    p.set_defaults(func=cmd_convert)

    p = sub.add_parser("export", help="교재 → 단일 HTML 강의 사이트")
    p.add_argument("file")
    p.add_argument("--out")
    p.add_argument("--app")
    p.set_defaults(func=cmd_export)

    p = sub.add_parser("check", help="deck 품질 점검")
    p.add_argument("deck")
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("serve", help="릴레이 서버 기동")
    p.add_argument("--port", type=int, default=8787)
    p.add_argument("--app")
    p.set_defaults(func=cmd_serve)

    args = parser.parse_args()
    sys.exit(args.func(args))


if __name__ == "__main__":
    main()
