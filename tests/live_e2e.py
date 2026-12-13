#!/usr/bin/env python3
"""live_e2e.py — 배포된 실제 주소(GitHub Pages 앱 + Render 릴레이)로 동기화를 검증한다."""
import pathlib, sys, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
APP = "https://changgi.github.io/lecpage-qr-sync/app/"
RELAY = "https://lecpage-relay.onrender.com"
results = []


def relay_version():
    import json, urllib.request
    try:
        with urllib.request.urlopen(RELAY + "/api/health", timeout=60) as r:
            return json.load(r).get("version")
    except Exception:
        return None


def check(name, ok, detail=""):
    results.append(ok)
    print(("  ✓ " if ok else "  ✗ ") + name + (f" — {detail}" if detail and not ok else ""))


with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    desk = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
    page = desk.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))

    t0 = time.time()
    page.goto(APP + "index.html", wait_until="domcontentloaded", timeout=120000)
    page.wait_for_function(
        "() => { const t = document.querySelector('#relayBadge')?.textContent || '';"
        " return /연결됨|없음|로컬/.test(t); }",
        timeout=180000,
    )
    badge = page.inner_text("#relayBadge")
    check(f"Pages 앱이 Render 릴레이를 인식: “{badge}” ({(time.time()-t0):.1f}s)", True)
    check("릴레이 연결됨 표시", "연결" in badge, badge)

    version_meta = page.get_attribute('meta[name="lecpage-version"]', "content")
    check(f"배포판 버전 표식 = v3 ({version_meta})", version_meta == "3.0.0", version_meta)

    page.set_input_files("#fileInput", str(ROOT / "samples" / "sample.pdf"))
    page.wait_for_selector("#result.is-on", timeout=120000)
    slides = page.inner_text("#metricSlides")
    check(f"배포판에서 PDF 변환: {slides}장", int(slides) >= 2, slides)

    page.click("#startBtn")
    page.wait_for_url("**/presenter.html*", timeout=120000)
    page.wait_for_selector(".pres-canvas__inner .slide-pdf", timeout=120000)
    page.wait_for_timeout(1500)
    room = page.inner_text("#roomCode").strip()
    join = page.inner_text("#joinUrl").strip()
    status = page.inner_text("#statusText")
    check(f"발표자 화면 · 방 {room}", len(room) == 4, room)
    check(f"릴레이 경유 표시: {status}", "릴레이" in status or "실시간" in status, status)
    check(f"QR 링크가 짧고 올바름 ({len(join)}자)", join.startswith(APP) and "r=" in join, join)
    page.screenshot(path=str(SHOTS / "live-presenter.png"))

    phone_ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
    phone = phone_ctx.new_page()
    phone.goto(join, wait_until="domcontentloaded", timeout=120000)
    phone.wait_for_selector(".aud-slide .slide-pdf", timeout=120000)
    phone.wait_for_timeout(800)
    title = phone.inner_text("#deckTitle")
    check(f"청중이 공개 릴레이로 교재를 받음: “{title}”", len(title) > 2, title)

    before = phone.inner_text("#pagePill")
    page.keyboard.press("ArrowRight")
    t1 = time.time()
    phone.wait_for_function(
        "() => document.querySelector('#pagePill').textContent.trim().split('/')[0].trim() === '2'", timeout=15000
    )
    ms = (time.time() - t1) * 1000
    after = phone.inner_text("#pagePill")
    check(f"공개 주소에서 발표자→청중 동기화 {before} → {after} ({ms:.0f}ms, 콜드스타트 제외)", after != before, after)
    phone.screenshot(path=str(SHOTS / "live-audience.png"))

    phone.click('.react-btn[data-k="like"]')
    page.wait_for_function("() => document.querySelector('[data-k=\"like\"]').textContent.trim() !== '0'", timeout=15000)
    check("반응이 발표자 화면에 집계됨", True)

    # v2 기능 — 아직 v1이 배포돼 있으면 SKIP(재인증 후 푸시하면 자동으로 검사 대상이 된다).
    has_board = page.query_selector("#boardBtn") is not None
    if has_board:
        page.click("#boardBtn")
        page.wait_for_selector(".live-board", timeout=8000)
        page.wait_for_timeout(600)
        board = page.inner_text(".live-board")
        check("배포판 라이브 보드가 열린다", "지금 올라온 이야기" in board, board[:80])
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)

        page.click("#introBtn")
        page.wait_for_selector(".intro-overlay", timeout=8000)
        check("배포판 5초 인트로가 뜬다", page.is_visible(".intro-overlay"))
        page.wait_for_timeout(1200)
        page.keyboard.press("Escape")
        page.wait_for_selector(".intro-overlay", state="detached", timeout=15000)

        with page.expect_download(timeout=20000) as dl:
            page.click("#reportMdBtn")
        import pathlib as _p
        text = _p.Path(dl.value.path()).read_text(encoding="utf-8")
        check("배포판 리포트(MD) 다운로드", "강의 리포트" in text, text[:80])
        page.screenshot(path=str(SHOTS / "live-v2-board.png"))

        # v3 — 아카이브 HTML(오프라인)도 배포판에서 만들어진다
        with page.expect_download(timeout=30000) as dl2:
            page.click("#archiveBtn")
        archive = _p.Path(dl2.value.path()).read_text(encoding="utf-8")
        check("배포판 아카이브 HTML 다운로드", "lecpage-export" in archive and "href=\"http" not in archive)

        # v3 — 하이라이트: 릴레이가 3.0 이상이면 정식 `spot`, 아니면 공지 통로 호환 신호로 간다
        rv = relay_version()
        page.keyboard.press("p")
        page.wait_for_timeout(300)
        page.locator("#stage [data-spot]").first.click()
        phone.wait_for_function(
            "() => document.querySelectorAll('.aud-slide [data-spot].is-spot').length === 1", timeout=12000
        )
        via = "정식 spot" if rv and int(str(rv).split(".")[0]) >= 3 else f"옛 릴레이(v{rv}) 호환 경로"
        check(f"배포판 발표자 하이라이트 → 청중 화면 ({via})", phone.is_visible("#spotNote"))
        page.screenshot(path=str(SHOTS / "live-v3-highlight.png"))
        phone.screenshot(path=str(SHOTS / "live-v3-highlight-phone.png"))
        page.keyboard.press("p")

        # v3 — 인트로도 청중 휴대폰에 뜨는가(같은 호환 경로 포함)
        page.click("#introBtn")
        page.wait_for_selector(".intro-overlay", timeout=8000)
        phone.wait_for_selector(".intro-overlay", timeout=12000)
        check("배포판 인트로가 청중 휴대폰에도 뜬다", phone.is_visible(".intro-overlay"))
        page.wait_for_timeout(800)
        page.keyboard.press("Escape")
        page.wait_for_selector(".intro-overlay", state="detached", timeout=15000)
    else:
        print("  · 배포판은 아직 v2 미만 — 라이브 보드·인트로·리포트 검사는 SKIP")

    check("브라우저 오류 없음", not errs, "; ".join(errs[:3]))
    b.close()

print(f"\n{sum(results)}/{len(results)} 통과")
sys.exit(0 if all(results) else 1)
