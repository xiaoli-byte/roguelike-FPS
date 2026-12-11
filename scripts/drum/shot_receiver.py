"""检视页截图的接收端：只监听本机，收 POST /save?name=<文件名> 的 PNG / JPEG，写进指定目录。

用在无头 Chromium 起不来的机器上（scripts/plateau/cdp.mjs 拉不起浏览器时）：页面在随便哪个浏览器里渲染，
自己把画面 POST 过来（sample-lab.html 的 sample.shots()，网址带 shots=http://127.0.0.1:<端口>）。

用法（仓库根目录）：
  python scripts/drum/shot_receiver.py 5301 docs/art/concepts/scenes-v4/sample/raw
只认 [字母数字_-.] 组成、.png / .jpg 结尾的文件名；单张上限 40 MB。
"""
from __future__ import annotations

import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5301
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "shots").resolve()
OUT.mkdir(parents=True, exist_ok=True)
NAME = re.compile(r"^[\w.-]+\.(png|jpg)$")


class Handler(BaseHTTPRequestHandler):
    def cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_POST(self) -> None:  # noqa: N802
        q = parse_qs(urlparse(self.path).query)
        name = (q.get("name") or [""])[0]
        n = int(self.headers.get("Content-Length") or 0)
        if not NAME.match(name) or not 0 < n <= 40 * 1024 * 1024:
            self.send_response(400)
            self.cors()
            self.end_headers()
            return
        (OUT / name).write_bytes(self.rfile.read(n))
        print(f"[shot] {OUT / name} {n // 1024} KB", flush=True)
        self.send_response(200)
        self.cors()
        self.end_headers()

    def log_message(self, *_: object) -> None:
        pass


if __name__ == "__main__":
    print(f"[shot] 127.0.0.1:{PORT} → {OUT}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
