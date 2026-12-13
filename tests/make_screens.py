#!/usr/bin/env python3
"""make_screens.py — README/보고용 화면 캡처 (내장 예시 강의 사용, 개인 문서 미노출)."""
import pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
SHOTS.mkdir(exist_ok=True)
PORT = 8797
BASE = f"http://127.0.0.1:{PORT}"

srv = subprocess.Popen(
    ["node", "server/server.mjs", "--port", str(PORT)], cwd=ROOT,
    stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT,
    env={"PATH": "/workspace/.node/node-v22.23.5-linux-x64/bin:/usr/bin:/bin"},
)
for _ in range(80):
    try:
        import urllib.request
        with urllib.request.urlopen(f"{BASE}/api/health", timeout=1):
            break
    except Exception:
        time.sleep(0.25)

try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--no-sandbox"])

        desk = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
        home = desk.new_page()
        home.goto(f"{BASE}/index.html")
        home.wait_for_timeout(700)
        home.screenshot(path=str(SHOTS / "home.png"))

        presenter = desk.new_page()
        presenter.goto(f"{BASE}/presenter.html?demo=1")
        presenter.wait_for_selector(".pres-canvas__inner .slide-outline", timeout=30000)
        presenter.wait_for_timeout(900)
        room = presenter.inner_text("#roomCode").strip()
        presenter.screenshot(path=str(SHOTS / "presenter-cover.png"))

        phone_ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
        phone = phone_ctx.new_page()
        phone.goto(f"{BASE}/audience.html?r={room}")
        phone.wait_for_selector(".aud-slide .slide-outline", timeout=30000)
        phone.wait_for_timeout(700)
        phone.screenshot(path=str(SHOTS / "audience-follow.png"))

        # 3장으로 이동 → 청중도 따라오는 장면
        presenter.keyboard.press("ArrowRight")
        presenter.keyboard.press("ArrowRight")
        phone.wait_for_function("() => document.querySelector('#pagePill').textContent.trim().startsWith('3')", timeout=8000)
        phone.wait_for_timeout(500)
        presenter.screenshot(path=str(SHOTS / "presenter-content.png"))
        phone.screenshot(path=str(SHOTS / "audience-content.png"))

        # 반응 + 질문
        phone.click('.react-btn[data-k="like"]')
        phone.click('.react-btn[data-k="clap"]')
        phone.click("#questionBtn")
        phone.fill(".q-sheet textarea", "보존기간 판정 근거는 어디서 확인하나요?")
        phone.click("#qSend")
        phone.wait_for_timeout(800)
        presenter.screenshot(path=str(SHOTS / "presenter-live.png"))

        # 퀴즈 장(6장)
        presenter.keyboard.press("ArrowRight")
        presenter.keyboard.press("ArrowRight")
        presenter.keyboard.press("ArrowRight")
        phone.wait_for_function("() => document.querySelector('#pagePill').textContent.trim().startsWith('6')", timeout=8000)
        phone.wait_for_timeout(500)
        phone.click(".quiz-option >> nth=1")
        phone.wait_for_timeout(700)
        phone.screenshot(path=str(SHOTS / "audience-quiz.png"))
        presenter.screenshot(path=str(SHOTS / "presenter-quiz.png"))

        # QR 크게
        presenter.keyboard.press("q")
        presenter.wait_for_selector(".qr-overlay", timeout=5000)
        presenter.wait_for_timeout(500)
        presenter.screenshot(path=str(SHOTS / "qr-overlay.png"))

        # 변환 결과(합성 PDF)
        home.set_input_files("#fileInput", str(ROOT / "samples" / "sample.pdf"))
        home.wait_for_selector("#result.is-on", timeout=120000)
        home.evaluate("() => window.scrollTo(0, 380)")
        home.wait_for_timeout(600)
        home.screenshot(path=str(SHOTS / "convert-result.png"))
        b.close()
    print("screenshots ok:", sorted(p.name for p in SHOTS.glob("*.png")))
finally:
    srv.terminate()
