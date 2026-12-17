#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""relay_roundtrip.py — 릴레이 한 바퀴(발표자 → 청중)를 실제로 돌려 본다.

E2E 배포 관문(`scripts/e2e_gate.py`)의 `cli` check 가 부른다. 브라우저 없이 HTTP·SSE 만으로
제품의 핵심 한 줄 — **발표자가 장을 넘기면 청중 화면이 따라온다** — 을 확인한다.

  1) `node server/server.mjs --port <빈 포트>` 로 서버를 띄운다 (이미 쓰는 포트는 피한다)
  2) `/api/health` 가 ok 를 줄 때까지 기다린다
  3) 청중으로 SSE(`/api/rooms/<코드>/stream?role=audience`)를 연다
  4) 발표자로 덱을 올리고 POST `/emit` 으로 `goto` page=2 를 보낸다
  5) 청중 스트림에 `"page":2` 가 실제로 도착하는지, `GET /state` 도 같은 값을 답하는지 본다
  6) 서버를 내린다(자식 프로세스 정리)

종료코드 0 = 통과, 1 = 실패. 실패하면 어느 단계에서 어긋났는지 그대로 찍는다.
"""
from __future__ import annotations

import json
import os
import pathlib
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
ROOM = "E2E1"
results: list[dict] = []


def check(name: str, ok: bool, detail: str = "") -> bool:
    results.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("  ✓ " if ok else "  ✗ ") + name + (f" — {detail}" if detail else ""))
    return bool(ok)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def http(method: str, url: str, body=None, timeout: float = 10.0):
    data = None
    headers = {"User-Agent": "lecpage-e2e/1.0"}
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read().decode("utf-8", "replace")


def main() -> int:
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    import tempfile
    data_dir = tempfile.mkdtemp(prefix="lecpage-e2e-")
    env = {**os.environ, "PORT": str(port), "LECPAGE_DATA": data_dir}
    proc = subprocess.Popen(
        ["node", "server/server.mjs", "--port", str(port)],
        cwd=str(ROOT), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding="utf-8", errors="replace")
    try:
        # 2) 서버가 설 때까지
        health = None
        for _ in range(80):
            try:
                status, text = http("GET", base + "/api/health", timeout=1.0)
                if status == 200:
                    health = json.loads(text)
                    break
            except (urllib.error.URLError, ConnectionError, json.JSONDecodeError):
                time.sleep(0.25)
        if not check("서버가 뜨고 /api/health 가 ok", bool(health and health.get("ok")), str(health)):
            return 1

        # 3) 청중 SSE
        stream_lines: list[str] = []
        stop = threading.Event()

        def read_stream():
            try:
                req = urllib.request.Request(
                    base + f"/api/rooms/{ROOM}/stream?role=audience",
                    headers={"User-Agent": "lecpage-e2e/1.0"})
                with urllib.request.urlopen(req, timeout=20) as r:
                    for raw in r:
                        if stop.is_set():
                            return
                        line = raw.decode("utf-8", "replace").strip()
                        if line:
                            stream_lines.append(line)
            except Exception as exc:  # pragma: no cover — 연결 종료는 정상 종료 경로
                stream_lines.append(f"[stream closed] {exc}")

        th = threading.Thread(target=read_stream, daemon=True)
        th.start()
        time.sleep(0.6)

        # 4) 발표자 — 덱 올리고 장 넘김
        deck = {"title": "E2E", "slides": [
            {"id": "s1", "title": "첫 장"}, {"id": "s2", "title": "둘째 장"}, {"id": "s3", "title": "셋째 장"}]}
        status, text = http("POST", base + f"/api/rooms/{ROOM}/deck", {"deck": deck})
        ok_deck = check("발표자가 덱을 올린다(3장)", status == 200 and '"deckRev"' in text, text[:120])
        status, text = http("POST", base + f"/api/rooms/{ROOM}/emit",
                            {"t": "goto", "page": 2, "role": "presenter", "from": "presenter-e2e"})
        check("발표자가 2장으로 넘긴다", status == 200 and '"ok":true' in text.replace(" ", ""), text[:120])

        # 5) 청중에게 도착했는가
        deadline = time.time() + 8
        arrived = None
        while time.time() < deadline and arrived is None:
            for line in list(stream_lines):
                if not line.startswith("data:"):
                    continue
                try:
                    msg = json.loads(line[5:].strip())
                except json.JSONDecodeError:
                    continue
                if msg.get("t") == "state" and msg.get("page") == 2 and msg.get("hasDeck"):
                    arrived = msg
                    break
            time.sleep(0.2)
        check("청중 화면이 2장으로 따라온다(SSE)", arrived is not None,
              "" if arrived else f"받은 줄 {len(stream_lines)}개: {stream_lines[-3:]}")

        status, text = http("GET", base + f"/api/rooms/{ROOM}/state")
        state = json.loads(text).get("state") or {}
        check("서버 상태도 2장·덱 있음", state.get("page") == 2 and json.loads(text).get("hasDeck") is True, text[:160])

        status, text = http("GET", base + "/")
        check("앱 첫 화면이 열린다", status == 200 and "<html" in text.lower() and len(text) > 5000, f"{status} · {len(text)}자")

        stop.set()
        failed = [r for r in results if not r["ok"]]
        print(f"\n왕복 결과: 통과 {len(results) - len(failed)} · 실패 {len(failed)}")
        return 0 if not failed else 1
    except Exception as exc:
        print(f"  ✗ 왕복 중 예외 — {type(exc).__name__}: {exc}")
        return 1
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:  # pragma: no cover
            proc.kill()


if __name__ == "__main__":
    sys.exit(main())
