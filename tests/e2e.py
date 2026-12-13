#!/usr/bin/env python3
"""e2e.py — 실제 브라우저 두 대(발표자 PC + 청중 휴대폰)로 변환과 QR 실시간 동기화를 검증한다.

실행:
  export LD_LIBRARY_PATH=/workspace/.libs/sys/usr/lib/x86_64-linux-gnu:/workspace/.libs/nspr/usr/lib/x86_64-linux-gnu:/workspace/.libs/nss/usr/lib/x86_64-linux-gnu
  python3 tests/e2e.py
"""
import json
import pathlib
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
SHOTS.mkdir(exist_ok=True)
PORT = 8788
BASE = f"http://127.0.0.1:{PORT}"

results = []


def check(name, ok, detail=""):
    results.append({"name": name, "ok": bool(ok), "detail": str(detail)})
    print(("  ✓ " if ok else "  ✗ ") + name + (f" — {detail}" if detail and not ok else ""))


def start_server():
    proc = subprocess.Popen(
        [sys.executable.replace("python3", "node") if False else "node", "server/server.mjs", "--port", str(PORT)],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        env={"PATH": "/workspace/.node/node-v22.23.5-linux-x64/bin:/usr/local/bin:/usr/bin:/bin", "LECPAGE_DATA": str(ROOT / "tests/tmp/relay-data")},
    )
    for _ in range(80):
        try:
            import urllib.request
            with urllib.request.urlopen(f"{BASE}/api/health", timeout=1) as r:
                if r.status == 200:
                    return proc
        except Exception:
            time.sleep(0.25)
    raise RuntimeError("relay server did not start")


def convert(page, sample, label, shot):
    page.goto(f"{BASE}/index.html")
    page.set_input_files("#fileInput", str(ROOT / "samples" / sample))
    page.wait_for_selector("#result.is-on", timeout=120000)
    page.wait_for_timeout(400)
    slides = int(page.inner_text("#metricSlides"))
    size = page.inner_text("#metricSize")
    meta = page.inner_text("#deckMeta")
    page.screenshot(path=str(SHOTS / shot), full_page=False)
    check(f"{label} 변환 — {slides}장 ({size})", slides >= 2, meta)
    return slides


def main():
    server = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--no-sandbox"])
            # ---- 발표자 PC (16:9 데스크톱)
            presenter_ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
            presenter = presenter_ctx.new_page()
            errors = []
            presenter.on("pageerror", lambda e: errors.append(str(e)))

            counts = {}
            for sample, label, shot in [
                ("sample.pdf", "PDF(교재 쪽 렌더링)", "01-convert-pdf.png"),
                ("sample.pptx", "PPTX(배치 유지)", "02-convert-pptx.png"),
                ("sample.hwp", "HWP(한글 바이너리)", "03-convert-hwp.png"),
                ("sample.hwpx", "HWPX(한글 XML)", "04-convert-hwpx.png"),
                ("sample.docx", "DOCX(워드)", "05-convert-docx.png"),
            ]:
                counts[sample] = convert(presenter, sample, label, shot)

            check("브라우저 콘솔 오류 없음(변환 단계)", not errors, "; ".join(errors[:3]))

            # ---- 마지막 교재(PDF)로 발표 시작
            presenter.set_input_files("#fileInput", str(ROOT / "samples" / "sample.pdf"))
            presenter.wait_for_selector("#result.is-on", timeout=120000)
            presenter.wait_for_timeout(300)
            presenter.screenshot(path=str(SHOTS / "06-join-card.png"))

            presenter.click("#startBtn")
            presenter.wait_for_url("**/presenter.html*", timeout=30000)
            presenter.wait_for_selector(".pres-canvas__inner .slide-pdf, .pres-canvas__inner .slide-outline", timeout=60000)
            presenter.wait_for_timeout(1200)
            room = presenter.inner_text("#roomCode").strip()
            join_url = presenter.inner_text("#joinUrl").strip()
            total = presenter.inner_text("#pagePill").strip()
            check(f"발표자 화면 열림 · 방 코드 {room}", len(room) == 4 and "/" in total, total)

            qr = presenter.evaluate(
                """() => { const c = document.querySelector('#qr'); const ctx = c.getContext('2d');
                   const d = ctx.getImageData(0,0,c.width,c.height).data; let dark=0;
                   for (let i=0;i<d.length;i+=4) if (d[i] < 100) dark++;
                   return {w:c.width,h:c.height,dark}; }"""
            )
            check(f"QR 캔버스에 실제 코드가 그려짐 ({qr['w']}px, 검은 모듈 {qr['dark']}px)", qr["dark"] > 5000, qr)
            check("QR 링크가 청중 주소를 가리킴", f"r={room}" in join_url, join_url)

            status = presenter.inner_text("#statusText")
            check(f"발표자 상태 표시: {status}", "릴레이" in status or "실시간" in status, status)
            presenter.screenshot(path=str(SHOTS / "07-presenter.png"))

            # ---- 청중 휴대폰 (390x844 iPhone 크기)
            phone_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
            phone = phone_ctx.new_page()
            phone_errors = []
            phone.on("pageerror", lambda e: phone_errors.append(str(e)))

            # QR에 담긴 주소로 들어가는 것과 같은 경로
            phone.goto(join_url)
            phone.wait_for_function("() => document.querySelector('#deckTitle')?.textContent?.length > 3", timeout=60000)
            phone.wait_for_selector(".aud-slide .slide-pdf, .aud-slide .slide-outline", timeout=60000)
            phone.wait_for_timeout(600)
            title = phone.inner_text("#deckTitle")
            check(f"청중이 QR 주소로 접속해 교재를 받음: “{title}”", len(title) > 3, title)
            phone.screenshot(path=str(SHOTS / "08-audience.png"))

            before = phone.inner_text("#pagePill")

            # ---- 발표자가 페이지를 넘기면 청중도 따라오는가 (핵심)
            presenter.keyboard.press("ArrowRight")
            t0 = time.time()
            phone.wait_for_function(
                f"() => document.querySelector('#pagePill').textContent.trim().split('/')[0].trim() === '2'",
                timeout=8000,
            )
            sync_ms = (time.time() - t0) * 1000
            after = phone.inner_text("#pagePill")
            check(f"발표자 → 청중 페이지 동기화 {before} → {after} ({sync_ms:.0f}ms)", after != before and sync_ms < 4000, after)
            phone.screenshot(path=str(SHOTS / "09-audience-synced.png"))

            # ---- 청중 반응이 발표자에게 보이는가
            phone.click('.react-btn[data-k="like"]')
            phone.click('.react-btn[data-k="like"]')
            presenter.wait_for_function("() => document.querySelector('[data-k=\"like\"]').textContent.trim() === '2'", timeout=8000)
            check("청중 반응(이해) 2회가 발표자 화면에 집계됨", True)

            # ---- 따라왔어요 체크
            phone.click("#checkBtn")
            presenter.wait_for_function("() => document.querySelector('#checkCount').textContent.trim() === '1'", timeout=8000)
            check("청중 ‘따라왔어요’ 체크가 발표자에게 표시됨", True)

            # ---- 질문
            phone.click("#questionBtn")
            phone.fill(".q-sheet textarea", "보존기간 판정 근거는 어디서 확인하나요?")
            phone.click("#qSend")
            presenter.wait_for_function(
                "() => document.querySelector('#questionList')?.textContent?.includes('보존기간')", timeout=8000
            )
            check("익명 질문이 발표자 화면에 도착", True)
            presenter.screenshot(path=str(SHOTS / "10-presenter-live.png"))
            phone.screenshot(path=str(SHOTS / "11-audience-question.png"))

            # ---- 자유 열람 모드
            presenter.click("#lockBtn")
            phone.wait_for_timeout(500)
            pill = phone.inner_text("#followPill")
            check(f"발표자가 잠금을 풀면 청중은 자유 열람({pill})", "자유" in pill, pill)
            presenter.click("#lockBtn")

            # ---- QR 크게 보기 오버레이
            presenter.click("#qrBtn")
            presenter.wait_for_selector(".qr-overlay", timeout=5000)
            presenter.wait_for_timeout(400)
            presenter.screenshot(path=str(SHOTS / "12-qr-overlay.png"))
            check("QR 확대 오버레이가 뜬다", presenter.is_visible(".qr-overlay"))
            presenter.keyboard.press("Escape")

            # ---- 청중 화면 오류
            check("청중 화면 콘솔 오류 없음", not phone_errors, "; ".join(phone_errors[:3]))

            # ---- 늦게 들어온 청중은 현재 장부터 본다
            late_ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            late = late_ctx.new_page()
            late.goto(join_url)
            late.wait_for_selector(".aud-slide .slide-pdf, .aud-slide .slide-outline", timeout=60000)
            late.wait_for_timeout(800)
            late_pill = late.inner_text("#pagePill")
            check(f"늦게 접속한 청중도 현재 장부터({late_pill})", late_pill.startswith("2"), late_pill)

            # ---- 발표자 화면을 나중에 다시 열어도 방이 살아 있는가
            presenter.reload()
            presenter.wait_for_selector(".pres-canvas__inner .slide-pdf, .pres-canvas__inner .slide-outline", timeout=60000)
            presenter.wait_for_timeout(800)
            check("발표자 화면 새로고침 후에도 교재가 복원됨", presenter.inner_text("#roomCode").strip() == room)

            browser.close()
    finally:
        server.terminate()

    total = len(results)
    passed = sum(1 for r in results if r["ok"])
    (ROOT / "tests" / "e2e-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n{passed}/{total} 통과")
    print("스크린샷:", SHOTS)
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
