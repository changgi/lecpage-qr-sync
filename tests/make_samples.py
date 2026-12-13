#!/usr/bin/env python3
"""테스트용 교재 샘플을 만든다 (DOCX는 python-docx, PDF는 브라우저 인쇄)."""
import subprocess, sys, pathlib
from docx import Document
from docx.shared import Pt

ROOT = pathlib.Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "samples"
SAMPLES.mkdir(exist_ok=True)

# --- DOCX ---------------------------------------------------------------
doc = Document()
doc.add_heading("공공기관 생성형 AI 활용 교육", level=0)
doc.add_paragraph("2026년 기록관리교육센터 · 강사 송창기")

doc.add_heading("1. 왜 지금 AI인가", level=1)
doc.add_paragraph("행정정보데이터세트는 18,000여 개 규모로, 사람이 전수 검토하기 어렵다.", style="List Bullet")
doc.add_paragraph("평가·분류·기술 업무는 여전히 수작업 중심이다.", style="List Bullet")
doc.add_paragraph("AI는 판단을 대신하지 않고, 판단할 수 있게 정리한다.", style="List Bullet")

doc.add_heading("2. 활용 장면 세 가지", level=1)
doc.add_paragraph("보존기간 판정 보조 — 처분 기준 12종을 규칙으로 고정", style="List Bullet")
doc.add_paragraph("고문서 빈칸 추정 — 근거와 신뢰도를 함께 제시", style="List Bullet")
doc.add_paragraph("교육 자료 제작 — 교재를 참여형 강의 페이지로 변환", style="List Bullet")

doc.add_heading("3. 지켜야 할 선", level=1)
doc.add_paragraph("개인정보·민감정보는 외부 모델로 보내지 않는다.", style="List Bullet")
doc.add_paragraph("결과물에는 출처와 검토자를 남긴다.", style="List Bullet")
doc.add_paragraph("자동화의 마지막 칸은 사람의 결재다.", style="List Bullet")

doc.save(SAMPLES / "sample.docx")

# --- PDF (브라우저 인쇄로 한글 폰트가 들어간 실제 PDF 생성) ---------------
html = SAMPLES / "_pdf_source.html"
html.write_text(
    """<!doctype html><html lang="ko"><meta charset="utf-8">
<style>
 @page { size: A4 landscape; margin: 0; }
 body { margin:0; font-family:"Noto Sans KR","NanumGothic",sans-serif; }
 .slide { width:297mm; height:209mm; padding:22mm; box-sizing:border-box; page-break-after:always;
          background:#faf6ef; }
 .slide.dark { background:#191410; color:#faf6ef; }
 h1 { font-size:34pt; margin:0 0 10mm; letter-spacing:-1px; }
 h2 { font-size:24pt; margin:0 0 8mm; border-bottom:2px solid #c8452b; padding-bottom:4mm; }
 li { font-size:15pt; line-height:1.9; color:#4b4239; }
 .slide.dark li { color:#ded4c6; }
 .kicker { font-size:10pt; letter-spacing:3px; color:#c8452b; }
</style>
<div class="slide dark"><p class="kicker">LECTURE 01</p><h1>기록관리 AI, 어디까지<br>쓸 수 있나</h1>
 <p style="font-size:13pt;color:#cdc3b5">공공기록 업무에 생성형 AI를 붙이는 6가지 장면</p></div>
<div class="slide"><h2>왜 지금, 기록관리에 AI인가</h2><ul>
 <li>행정정보데이터세트 18,000여 개 — 사람이 다 읽을 수 없는 규모</li>
 <li>평가·분류·기술 업무가 여전히 수작업 중심</li>
 <li>검색은 되지만, 맥락을 읽고 판단하는 단계는 비어 있다</li></ul></div>
<div class="slide"><h2>장면 1 — 보존기간 판정 보조</h2><ul>
 <li>처분 기준 12종을 규칙으로 고정하고, 문서는 근거와 함께 분류</li>
 <li>판정 결과에는 항상 근거 문장·조항을 붙인다</li>
 <li>사람은 검토자, AI는 초안 작성자</li></ul></div>
<div class="slide"><h2>주의할 선</h2><ul>
 <li>개인정보·민감정보는 외부 모델로 보내지 않는다</li>
 <li>폐쇄망 모델 또는 브라우저 안에서 끝나는 처리</li>
 <li>자동화의 마지막 칸은 언제나 사람의 결재</li></ul></div>
</html>""",
    encoding="utf-8",
)

code = f"""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page()
    pg.goto("file://{html}")
    pg.pdf(path=r"{SAMPLES / 'sample.pdf'}", format="A4", landscape=True, print_background=True)
    b.close()
"""
subprocess.run([sys.executable, "-c", code], check=True)
html.unlink()
print("samples:", *[p.name for p in sorted(SAMPLES.iterdir())])
