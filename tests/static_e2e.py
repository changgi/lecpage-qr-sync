#!/usr/bin/env python3
"""static_e2e.py — 배포 구조 그대로 검증한다: 정적 앱(다른 출처) + 별도 릴레이.

GitHub Pages(정적) + Render(릴레이)와 같은 구성이다. 앱은 8789, 릴레이는 8788에서 띄우고
서로 다른 출처로 붙여 CORS·WebSocket·교재 전송·새 기능(라이브 보드·인트로·리포트)을 확인한다.

실행:
  export LD_LIBRARY_PATH=/workspace/.libs/sys/usr/lib/x86_64-linux-gnu:/workspace/.libs/nspr/usr/lib/x86_64-linux-gnu:/workspace/.libs/nss/usr/lib/x86_64-linux-gnu
  python3 tests/static_e2e.py
"""
import functools
import http.server
import json
import pathlib
import socketserver
import subprocess
import sys
import threading
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
SHOTS = ROOT / "screenshots"
V2 = ROOT.parent / "lecpage-qr-sync-v2" / "screenshots"
V2.mkdir(parents=True, exist_ok=True)
V3 = ROOT.parent / "lecpage-qr-sync-v3" / "evidence"
V3.mkdir(parents=True, exist_ok=True)
RELAY_PORT = 8792
APP_PORT = 8793
RELAY = f"http://127.0.0.1:{RELAY_PORT}"
APP = f"http://127.0.0.1:{APP_PORT}"

results = []


def check(name, ok, detail=""):
    results.append({"name": name, "ok": bool(ok), "detail": str(detail)})
    print(("  ✓ " if ok else "  ✗ ") + name + (f" — {detail}" if detail and not ok else ""))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class ReuseServer(socketserver.TCPServer):
    allow_reuse_address = True


def start_static():
    handler = functools.partial(QuietHandler, directory=str(APP_DIR))
    httpd = ReuseServer(("127.0.0.1", APP_PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def start_relay():
    proc = subprocess.Popen(
        ["node", "server/server.mjs", "--port", str(RELAY_PORT)],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        env={
            "PATH": "/workspace/.node/node-v22.23.5-linux-x64/bin:/usr/local/bin:/usr/bin:/bin",
            "LECPAGE_DATA": str(ROOT / "tests/tmp/relay-data"),
        },
    )
    for _ in range(80):
        try:
            with urllib.request.urlopen(f"{RELAY}/api/health", timeout=1) as r:
                if r.status == 200:
                    return proc
        except Exception:
            time.sleep(0.25)
    raise RuntimeError("relay did not start")


def shot(page, name):
    page.screenshot(path=str(SHOTS / name))
    for folder in (V2, V3):
        try:
            page.screenshot(path=str(folder / name))
        except Exception:
            pass


def main():
    httpd = start_static()
    relay = start_relay()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--no-sandbox"])
            desk = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
            presenter = desk.new_page()
            errors = []
            presenter.on("pageerror", lambda e: errors.append(str(e)))

            # 방 코드는 실행마다 새로 만든다(릴레이가 방 상태를 복원하므로).
            room = ("S" + "".join(ch for ch in str(int(time.time() * 1000))[-6:]))[:7]
            presenter.goto(f"{APP}/presenter.html?demo=1&room={room}&relay={RELAY}")
            presenter.wait_for_selector(".pres-canvas__inner .slide-outline", timeout=60000)
            presenter.wait_for_timeout(1500)
            status = presenter.inner_text("#statusText")
            check(f"정적 앱(다른 출처)이 릴레이에 붙는다: “{status}”", "릴레이" in status or "실시간" in status, status)

            join = presenter.inner_text("#joinUrl").strip()
            check(
                f"청중 링크에 릴레이 주소가 실린다 ({len(join)}자)",
                "relay=" in join and ("127.0.0.1%3A8792" in join or f"relay={RELAY}" in join),
                join,
            )

            phone_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
            phone = phone_ctx.new_page()
            phone_errors = []
            phone.on("pageerror", lambda e: phone_errors.append(str(e)))
            phone.goto(join)
            phone.wait_for_selector(".aud-slide .slide-outline", timeout=60000)
            phone.wait_for_timeout(700)
            title = phone.inner_text("#deckTitle")
            check(f"청중이 다른 출처에서 교재를 받는다: “{title}”", len(title) > 3, title)

            # 발표자 화면이 청중 수(≥1)를 볼 때까지 기다린다 — 붙기 전에 넘기면 신호가 사라진다.
            presenter.wait_for_function(
                "() => Number(document.querySelector('#audienceCount').textContent.trim()) >= 1", timeout=20000
            )
            phone.wait_for_timeout(500)

            before = phone.inner_text("#pagePill")
            t0 = time.time()
            ms = None
            after = before
            for _ in range(2):
                presenter.keyboard.press("ArrowRight")
                try:
                    phone.wait_for_function(
                        "() => document.querySelector('#pagePill').textContent.trim().split('/')[0].trim() !== '1'",
                        timeout=5000,
                    )
                    ms = (time.time() - t0) * 1000
                    break
                except Exception:
                    phone.wait_for_timeout(300)
            after = phone.inner_text("#pagePill")
            check(f"다른 출처에서도 페이지 동기화 {before} → {after} ({ms or 0:.0f}ms)", after != before and (ms or 9999) < 6000, after)

            # 새 기능 — 소감·보드·인트로·리포트
            phone.click("#noteBtn")
            phone.fill("#nText", "외부 릴레이에서도 소감이 잘 보여요")
            phone.click("#nSend")
            presenter.wait_for_function(
                "() => document.querySelector('#noteList')?.textContent?.includes('잘 보여요')", timeout=10000
            )
            check("한 줄 소감이 다른 출처 경유로 발표자에게 도착", True)

            presenter.click("#boardBtn")
            presenter.wait_for_selector(".live-board", timeout=5000)
            presenter.wait_for_timeout(600)
            board = presenter.inner_text(".live-board")
            check("라이브 보드가 소감을 카드로 보여 준다", "잘 보여요" in board, board[:120])
            shot(presenter, "17-live-board-static.png")
            presenter.keyboard.press("Escape")

            # v3 — 다른 출처(정적 앱 + 별도 릴레이)에서도 하이라이트가 청중 화면에 간다
            presenter.keyboard.press("p")
            presenter.wait_for_timeout(300)
            presenter.click('#stage [data-spot="1"]')
            phone.wait_for_function(
                "() => document.querySelectorAll('.aud-slide [data-spot].is-spot').length === 1", timeout=10000
            )
            check("다른 출처에서도 발표자 하이라이트가 청중에게 간다", phone.is_visible("#spotNote"))
            shot(phone, "18-highlight-static.png")
            presenter.keyboard.press("p")

            # v3 — 독립 HTML 아카이브도 정적 앱에서 만들어진다
            with presenter.expect_download(timeout=20000) as arch:
                presenter.click("#archiveBtn")
            archive_html = pathlib.Path(arch.value.path()).read_text(encoding="utf-8")
            check("정적 앱에서 아카이브 HTML 다운로드", "lecpage-export" in archive_html and not "href=\"http" in archive_html)
            (V3 / "archive-static.html").write_text(archive_html, encoding="utf-8")

            presenter.click("#introBtn")
            presenter.wait_for_selector(".intro-overlay", timeout=5000)
            phone.wait_for_selector(".intro-overlay", timeout=10000)
            check("인트로가 다른 출처의 청중 화면에도 뜬다", phone.is_visible(".intro-overlay"))
            shot(phone, "18-intro-audience-static.png")
            presenter.wait_for_timeout(1200)
            presenter.keyboard.press("Escape")
            presenter.wait_for_selector(".intro-overlay", state="detached", timeout=15000)

            with presenter.expect_download(timeout=15000) as dl:
                presenter.click("#reportHtmlBtn")
            html = pathlib.Path(dl.value.path()).read_text(encoding="utf-8")
            check("리포트 HTML이 정적 앱에서도 만들어진다", "<!DOCTYPE html>" in html and "강의 리포트" in html)
            (V2 / "lecture-report-static.html").write_text(html, encoding="utf-8")

            check("발표자 콘솔 오류 없음", not errors, "; ".join(errors[:3]))
            check("청중 콘솔 오류 없음", not phone_errors, "; ".join(phone_errors[:3]))
            browser.close()
    finally:
        relay.terminate()
        httpd.shutdown()

    passed = sum(1 for r in results if r["ok"])
    (ROOT / "tests" / "static-e2e-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n{passed}/{len(results)} 통과")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
