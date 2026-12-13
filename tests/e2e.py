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
# 보고용 증빙(v2) — 저장소 밖 deliverables 폴더에도 같은 화면을 남긴다.
V2 = ROOT.parent / "lecpage-qr-sync-v2" / "screenshots"
V2.mkdir(parents=True, exist_ok=True)
# v3 증빙 — brief가 지정한 폴더(deliverables/lecpage-qr-sync-v3/evidence/)
V3 = ROOT.parent / "lecpage-qr-sync-v3" / "evidence"
V3.mkdir(parents=True, exist_ok=True)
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


def shot(page, name):
    """같은 화면을 저장소와 보고용 폴더 세 곳에 남긴다."""
    page.screenshot(path=str(SHOTS / name))
    for folder in (V2, V3):
        try:
            page.screenshot(path=str(folder / name))
        except Exception:
            pass


def convert(page, sample, label, shot_name):
    page.goto(f"{BASE}/index.html")
    page.set_input_files("#fileInput", str(ROOT / "samples" / sample))
    page.wait_for_selector("#result.is-on", timeout=120000)
    page.wait_for_timeout(400)
    slides = int(page.inner_text("#metricSlides"))
    size = page.inner_text("#metricSize")
    meta = page.inner_text("#deckMeta")
    shot(page, shot_name)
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
            for sample, label, shot_name in [
                ("sample.pdf", "PDF(교재 쪽 렌더링)", "01-convert-pdf.png"),
                ("sample.pptx", "PPTX(배치 유지)", "02-convert-pptx.png"),
                ("sample.hwp", "HWP(한글 바이너리)", "03-convert-hwp.png"),
                ("sample.hwpx", "HWPX(한글 XML)", "04-convert-hwpx.png"),
                ("sample.docx", "DOCX(워드)", "05-convert-docx.png"),
            ]:
                counts[sample] = convert(presenter, sample, label, shot_name)

            check("브라우저 콘솔 오류 없음(변환 단계)", not errors, "; ".join(errors[:3]))
            check(
                f"서식(HWPX) 문서가 강의 분량으로 접힘 — {counts['sample.hwpx']}장 (기존 43장)",
                counts["sample.hwpx"] <= 15,
                f"{counts['sample.hwpx']}장",
            )

            # ---- 분량 옵션: 촘촘히 나누기가 접기보다 장이 많다
            presenter.click('.chip-btn[data-density="detail"]')
            presenter.set_input_files("#fileInput", str(ROOT / "samples" / "sample.hwpx"))
            presenter.wait_for_selector("#result.is-on", timeout=120000)
            presenter.wait_for_timeout(1200)
            detail_slides = int(presenter.inner_text("#metricSlides"))
            presenter.click('.chip-btn[data-density="compact"]')
            presenter.set_input_files("#fileInput", str(ROOT / "samples" / "sample.hwpx"))
            presenter.wait_for_selector("#result.is-on", timeout=120000)
            presenter.wait_for_timeout(1200)
            compact_slides = int(presenter.inner_text("#metricSlides"))
            check(
                f"‘8~14장으로 접기’가 ‘촘촘히’보다 장이 적다 ({compact_slides}장 < {detail_slides}장)",
                compact_slides <= 14 and compact_slides <= detail_slides,
                f"{compact_slides} / {detail_slides}",
            )
            presenter.click('.chip-btn[data-density="auto"]')

            # ---- 마지막 교재(PDF)로 발표 시작
            presenter.set_input_files("#fileInput", str(ROOT / "samples" / "sample.pdf"))
            presenter.wait_for_selector("#result.is-on", timeout=120000)
            presenter.wait_for_timeout(300)
            shot(presenter, "06-join-card.png")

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
            shot(presenter, "07-presenter.png")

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
            shot(phone, "08-audience.png")

            react_labels = phone.inner_text(".react-bar")
            check("청중 반응 버튼 오타 수정 — ‘빨라요’", "빨라요" in react_labels and "빠라요" not in react_labels, react_labels.replace("\n", " "))

            # ---- 390px 화면에 가로 넘침이 없어야 한다
            overflow = phone.evaluate("() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })")
            check(f"청중 화면(390px) 가로 넘침 없음 ({overflow['sw']}/{overflow['cw']})", overflow["sw"] <= overflow["cw"] + 1, overflow)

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
            shot(phone, "09-audience-synced.png")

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
            shot(presenter, "10-presenter-live.png")
            shot(phone, "11-audience-question.png")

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
            shot(presenter, "12-qr-overlay.png")
            check("QR 확대 오버레이가 뜬다", presenter.is_visible(".qr-overlay"))
            presenter.keyboard.press("Escape")

            # ---- 한 줄 소감 → 발표자 사이드 목록
            phone.click("#noteBtn")
            phone.fill("#nText", "예시가 이해에 큰 도움이 됐어요 #유익해요")
            phone.click("#nSend")
            presenter.wait_for_function(
                "() => document.querySelector('#noteList')?.textContent?.includes('도움이 됐어요')", timeout=8000
            )
            check("한 줄 소감이 발표자 화면 소감 목록에 도착", True)

            # ---- 라이브 보드 (질문·소감·키워드 월)
            presenter.click("#boardBtn")
            presenter.wait_for_selector(".live-board", timeout=5000)
            presenter.wait_for_timeout(700)
            board_text = presenter.inner_text(".live-board")
            check("라이브 보드가 열리고 질문·소감이 카드로 뜬다", "보존기간" in board_text and "도움이 됐어요" in board_text, board_text[:160])
            cloud = presenter.eval_on_selector(".lb-cloud", "el => el.innerText")
            check(f"키워드 월에 단어가 뜬다: {cloud.splitlines()[:4]}", len(cloud.strip()) > 0, cloud)
            shot(presenter, "13-live-board.png")
            presenter.keyboard.press("Escape")
            presenter.wait_for_selector(".live-board", state="detached", timeout=5000)
            check("Esc로 라이브 보드가 닫힌다", True)

            # ---- 인트로 카운트다운 (발표자·청중 동시)
            presenter.click("#introBtn")
            presenter.wait_for_selector(".intro-overlay", timeout=5000)
            phone.wait_for_selector(".intro-overlay", timeout=8000)
            presenter.wait_for_timeout(900)
            count = presenter.inner_text(".intro-count")
            check(f"발표자 인트로 카운트다운 표시({count})", count.strip().isdigit(), count)
            check("청중 휴대폰에도 같은 인트로가 뜬다", phone.is_visible(".intro-overlay"))
            # v3 키네틱 5비트 — 반전 플래시·배지·유령번호·슬램 잔상·강연 카드
            check("인트로 v3: 반전 플래시·배지 알약이 있다",
                  presenter.is_visible(".intro-flashbeat") and presenter.is_visible(".intro-kicker-pill"))
            afterimages = presenter.eval_on_selector_all(".intro-overlay .intro-afterimage", "els => els.length")
            check(f"인트로 v3: 슬램 잔상 3장 ({afterimages})", afterimages == 3, afterimages)
            ghost = presenter.inner_text(".intro-ghost")
            check(f"인트로 v3: 유령 번호·세로 라벨 ({ghost})", ghost.strip().isdigit(), ghost)
            card_text = presenter.inner_text(".intro-card")
            check("인트로 v3: 강연 카드에 방 코드가 찍힌다", room in card_text, card_text.replace("\n", " ")[:90])
            check("인트로 v3: 손글씨 밑줄이 그려진다", presenter.eval_on_selector(
                ".intro-underline", "el => getComputedStyle(el).strokeDashoffset") != "")
            shot(presenter, "14-intro-countdown.png")
            shot(phone, "15-intro-audience.png")
            presenter.wait_for_selector(".intro-overlay", state="detached", timeout=15000)
            check("인트로가 끝나면 자동으로 사라진다", presenter.query_selector(".intro-overlay") is None)

            # ---- 리포트 내려받기 (Markdown)
            with presenter.expect_download(timeout=15000) as dl_info:
                presenter.click("#reportMdBtn")
            download = dl_info.value
            path = download.path()
            report_text = pathlib.Path(path).read_text(encoding="utf-8")
            check(
                "리포트(Markdown) 1클릭 다운로드",
                "강의 리포트" in report_text and "## 질문" in report_text and "보존기간" in report_text,
                report_text[:120],
            )
            check("리포트에 소감·키워드가 들어간다", "도움이 됐어요" in report_text and "## 키워드" in report_text)
            check(
                "리포트의 최대 참여 인원이 실제 접속(1명)과 맞는다",
                "최대 1명" in report_text,
                [l for l in report_text.splitlines() if "참여:" in l][:1],
            )
            (SHOTS / "lecture-report-sample.md").write_text(report_text, encoding="utf-8")
            (V2 / "lecture-report-sample.md").write_text(report_text, encoding="utf-8")

            with presenter.expect_download(timeout=15000) as dl_info2:
                presenter.click("#reportHtmlBtn")
            html_path = dl_info2.value.path()
            report_html = pathlib.Path(html_path).read_text(encoding="utf-8")
            check("리포트(HTML)도 1클릭 다운로드", "<!DOCTYPE html>" in report_html and "강의 리포트" in report_html)
            (V2 / "lecture-report-sample.html").write_text(report_html, encoding="utf-8")
            (V3 / "lecture-report-sample.html").write_text(report_html, encoding="utf-8")

            # ---- v3: 독립 HTML 아카이브 — 교재 + 기록이 한 파일에, 인터넷 없이 열린다
            with presenter.expect_download(timeout=20000) as dl_arch:
                presenter.click("#archiveBtn")
            archive_path = pathlib.Path(dl_arch.value.path())
            archive_html = archive_path.read_text(encoding="utf-8")
            (V3 / "lecpage-archive-sample.html").write_text(archive_html, encoding="utf-8")
            archive_copy = V3 / "lecpage-archive-sample.html"
            check("아카이브 HTML 1클릭 다운로드", archive_html.startswith("<!DOCTYPE html>") and "lecpage-export" in archive_html)
            external = [m for m in ("src=\"http", "href=\"http", "url(http", "@import url(http") if m in archive_html]
            check(f"아카이브가 바깥 자원을 부르지 않음 ({len(archive_html)//1024}KB)", not external, external)
            check("아카이브에 강의 기록(질문·소감)이 함께 들어간다",
                  'id="recap"' in archive_html and "보존기간" in archive_html and "도움이 됐어요" in archive_html)

            offline = browser.new_context(viewport={"width": 1280, "height": 900})
            offline_page = offline.new_page()
            offline_requests = []
            offline_page.on("request", lambda r: offline_requests.append(r.url) if not r.url.startswith("file:") else None)
            offline_page.goto(archive_copy.as_uri())
            offline_page.wait_for_selector("main section", timeout=20000)
            offline_page.wait_for_timeout(600)
            offline_title = offline_page.inner_text("main section h2") if offline_page.query_selector("main section h2") else offline_page.title()
            offline_ok = offline_page.query_selector("#recap") is not None
            check(f"아카이브를 file://로 열면 그대로 보인다 (“{offline_title[:24]}”)", bool(offline_title) and offline_ok)
            check("아카이브를 여는 동안 바깥 요청 0건", not offline_requests, offline_requests[:3])
            offline_page.screenshot(path=str(SHOTS / "17-archive-offline.png"))
            offline_page.screenshot(path=str(V3 / "17-archive-offline.png"))
            offline.close()

            # ---- 390px 발표자 화면
            narrow = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            narrow_page = narrow.new_page()
            narrow_errors = []
            narrow_page.on("pageerror", lambda e: narrow_errors.append(str(e)))
            narrow_page.goto(presenter.url)
            narrow_page.wait_for_selector(".pres-canvas__inner .slide-pdf, .pres-canvas__inner .slide-outline", timeout=60000)
            narrow_page.wait_for_timeout(900)
            n_overflow = narrow_page.evaluate("() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })")
            check(f"발표자 화면(390px) 가로 넘침 없음 ({n_overflow['sw']}/{n_overflow['cw']})", n_overflow["sw"] <= n_overflow["cw"] + 1, n_overflow)
            check("발표자 화면(390px) 콘솔 오류 없음", not narrow_errors, "; ".join(narrow_errors[:3]))
            narrow_page.screenshot(path=str(SHOTS / "16-presenter-390.png"))
            narrow_page.screenshot(path=str(V2 / "16-presenter-390.png"))
            narrow.close()

            # ---- 청중 화면 오류
            check("청중 화면 콘솔 오류 없음", not phone_errors, "; ".join(phone_errors[:3]))

            # ---- 늦게 들어온 청중은 현재 장부터 본다
            late_ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            late = late_ctx.new_page()
            late.goto(join_url)
            late.wait_for_selector(".aud-slide .slide-pdf, .aud-slide .slide-outline", timeout=60000)
            try:
                late.wait_for_function(
                    "() => document.querySelector('#pagePill').textContent.trim().startsWith('2')", timeout=8000
                )
            except Exception:
                pass
            late_pill = late.inner_text("#pagePill")
            check(f"늦게 접속한 청중도 현재 장부터({late_pill})", late_pill.startswith("2"), late_pill)

            # ---- 발표자 화면을 나중에 다시 열어도 방이 살아 있는가
            presenter.reload()
            presenter.wait_for_selector(".pres-canvas__inner .slide-pdf, .pres-canvas__inner .slide-outline", timeout=60000)
            presenter.wait_for_timeout(800)
            check("발표자 화면 새로고침 후에도 교재가 복원됨", presenter.inner_text("#roomCode").strip() == room)

            # ================================================================
            # v3 — 실시간 퀴즈 막대그래프 · 발표자 하이라이트 동기화 (데모 교재)
            # ================================================================
            qctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
            qpres = qctx.new_page()
            qerrs = []
            qpres.on("pageerror", lambda e: qerrs.append(str(e)))
            qroom = "Q" + str(int(time.time() * 1000))[-3:]
            qpres.goto(f"{BASE}/presenter.html?demo=1&room={qroom}")
            qpres.wait_for_selector(".pres-canvas__inner .slide-outline", timeout=60000)
            qpres.wait_for_timeout(900)
            qjoin = qpres.inner_text("#joinUrl").strip()

            qphone_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
            qphone = qphone_ctx.new_page()
            qphone_errors = []
            qphone.on("pageerror", lambda e: qphone_errors.append(str(e)))
            qphone.goto(qjoin)
            qphone.wait_for_selector(".aud-slide .slide-outline", timeout=60000)
            qpres.wait_for_function(
                "() => Number(document.querySelector('#audienceCount').textContent.trim()) >= 1", timeout=20000
            )
            qpres.wait_for_timeout(400)

            # 데모 6장이 퀴즈 — 끝으로 간 뒤 두 번 되돌아간다
            qpres.keyboard.press("End")
            qpres.wait_for_timeout(350)
            qpres.keyboard.press("ArrowLeft")
            qpres.keyboard.press("ArrowLeft")
            qpres.wait_for_timeout(600)
            quiz_pill = qpres.inner_text("#pagePill")
            check(f"데모 퀴즈 장으로 이동 ({quiz_pill})", quiz_pill.startswith("6"), quiz_pill)
            check("발표자 화면에 실시간 퀴즈 그래프가 뜬다", qpres.is_visible("#quizLive"))
            segs = qpres.eval_on_selector_all(".quiz-live__seg", "els => els.length")
            check(f"퀴즈 그래프가 한 줄 분포 바로 접혀 있다 ({segs}칸)", segs == 4, segs)
            check("퀴즈 그래프에 질문과 선택지 4개",
                  "보존기간" in qpres.inner_text("#quizLiveQ") and
                  qpres.eval_on_selector_all(".quiz-live__row", "els => els.length") == 4)
            shot(qpres, "18-quiz-live-empty.png")

            qphone.wait_for_selector(".quiz-option", timeout=15000)
            qphone.click(".quiz-option:nth-of-type(2)")  # B — 데모의 정답
            qpres.wait_for_timeout(900)
            seg_b = qpres.inner_text('.quiz-live__seg:nth-child(2)')
            check(f"접힌 분포 바에도 정답 비율이 보인다 ({seg_b})", "100%" in seg_b, seg_b)
            shot(qpres, "19-quiz-live-result.png")
            qpres.click("#quizLiveToggle")
            qpres.wait_for_timeout(300)
            check("‘자세히’로 응답 분포를 펼친다", qpres.is_visible(".quiz-live__bars"))
            shot(qpres, "19b-quiz-live-open.png")
            pct_b = qpres.inner_text('.quiz-live__row[data-opt="B"] .quiz-live__pct')
            check(f"참여자 응답이 발표자 그래프에 집계된다 (B {pct_b})", pct_b.strip() == "100%", pct_b)
            check("정답 선택지가 퀴즈 그래프에서 구분된다",
                  qpres.eval_on_selector_all(".quiz-live__row.is-correct", "els => els.length") == 1)
            qres_bars = qphone.eval_on_selector_all(".quiz-option__result", "els => els.length")
            check(f"청중 화면에도 응답 분포가 막대로 보인다 ({qres_bars}개)", qres_bars == 4, qres_bars)
            qphone.screenshot(path=str(V3 / "19-audience-quiz-result.png"))
            shot(qpres, "19c-quiz-live-expanded.png")

            qpres.click("#boardBtn")
            qpres.wait_for_selector(".live-board", timeout=5000)
            qpres.wait_for_timeout(700)
            board_quiz_rows = qpres.eval_on_selector_all(".lb-quiz__row", "els => els.length")
            board_quiz_text = qpres.inner_text("#lbQuizPanel")
            check(f"라이브 보드에 퀴즈 응답 패널이 뜬다 ({board_quiz_rows}선택지)",
                  board_quiz_rows == 4 and "보존기간" in board_quiz_text, board_quiz_text[:80])
            shot(qpres, "20-live-board-quiz.png")
            qpres.keyboard.press("Escape")
            qpres.wait_for_timeout(400)

            # ---- 발표자 하이라이트 — 짚은 줄이 청중 화면에 그대로 표시된다
            qpres.keyboard.press("p")
            qpres.wait_for_timeout(300)
            check("발표자 하이라이트 모드가 켜진다", qpres.is_visible("#spotHint"))
            qpres.click('#stage [data-spot="1"]')
            qphone.wait_for_function(
                "() => document.querySelectorAll('.aud-slide [data-spot].is-spot').length === 1", timeout=8000
            )
            spot_text = qphone.inner_text(".aud-slide [data-spot].is-spot")
            check(f"발표자가 짚은 줄이 청중 화면에 강조된다 (“{spot_text[:26]}”)", len(spot_text.strip()) > 0)
            check("청중 화면에 발표자 강조 안내가 뜬다", qphone.is_visible("#spotNote"))
            check("발표자 화면에도 강조 표시와 해제 칩",
                  qpres.eval_on_selector_all(".pres-canvas__inner [data-spot].is-spot", "els => els.length") == 1
                  and qpres.is_visible("#spotChip"))
            shot(qphone, "21-audience-highlight.png")
            shot(qpres, "21-presenter-highlight.png")

            qpres.keyboard.press("ArrowRight")
            qphone.wait_for_function(
                "() => document.querySelectorAll('.aud-slide [data-spot].is-spot').length === 0", timeout=8000
            )
            check("장을 넘기면 강조가 풀린다", True)
            qpres.keyboard.press("p")

            check("데모 발표자 콘솔 오류 없음", not qerrs, "; ".join(qerrs[:3]))
            check("데모 청중 콘솔 오류 없음", not qphone_errors, "; ".join(qphone_errors[:3]))
            qctx.close()
            qphone_ctx.close()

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
