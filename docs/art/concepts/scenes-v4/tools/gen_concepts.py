"""后三章场景重做 v4 的概念图出图：OpenAI 图像接口（gpt-image-2.6-sunburst）。

每张图 = 一段统一画法（prompts/_style_<类>.txt）+ 这张图自己的一段（prompts/ch2.txt / ch3.txt / ch4.txt 里的「=== 名字 ===」块）。
四类图按名字分：
  ch2_world            全章剖面（竖幅 1024x1536）        → _style_world.txt
  2-1                  一张图的主视觉                     → _style_key.txt
  2-1z                 三联：这张图的三个区（首领图是「打的时候 / 打完」）→ _style_zones.txt
  ch2_micro            全章八处小景                       → _style_micro.txt

用法（仓库根目录）：
  python docs/art/concepts/scenes-v4/tools/gen_concepts.py v1 all
  python docs/art/concepts/scenes-v4/tools/gen_concepts.py v1 2-1 2-1z ch2_world
  python docs/art/concepts/scenes-v4/tools/gen_concepts.py v2 3-2 --ref raw/3-2_v1.png --extra prompts/3-2_v2_changes.txt
输出 raw/<名字>_<版本>.png（不入库，定稿转 jpg 放 final/），每张的记录写在 raw/records/<名字>_<版本>.json，
跑完合并成 raw/records.json（模型、尺寸、耗时、请求号；不含密钥）。密钥只从 art/pipeline/.env 读。
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
ROOT = HERE.parents[3]
MODEL = "gpt-image-2.6-sunburst"


def api_key() -> str:
    for line in (ROOT / "art/pipeline/.env").read_text(encoding="utf-8").splitlines():
        if line.startswith("OPENAI_API_KEY="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("art/pipeline/.env 里没有 OPENAI_API_KEY")


def call(prompt: str, size: str, quality: str, ref: Path | None) -> tuple[bytes, dict]:
    key = api_key()
    t0 = time.time()
    if ref is None:
        body = json.dumps({"model": MODEL, "prompt": prompt, "size": size, "quality": quality, "n": 1}).encode("utf-8")
        req = urllib.request.Request("https://api.openai.com/v1/images/generations", data=body,
                                     headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        endpoint = "images/generations"
    else:
        boundary = uuid.uuid4().hex
        out = bytearray()
        for k, v in {"model": MODEL, "prompt": prompt, "size": size, "quality": quality, "n": "1"}.items():
            out += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode()
        out += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"image[]\"; filename=\"{ref.name}\"\r\n"
                f"Content-Type: image/png\r\n\r\n").encode() + ref.read_bytes() + b"\r\n"
        out += f"--{boundary}--\r\n".encode()
        req = urllib.request.Request("https://api.openai.com/v1/images/edits", data=bytes(out), method="POST",
                                     headers={"Authorization": f"Bearer {key}", "Content-Type": f"multipart/form-data; boundary={boundary}"})
        endpoint = "images/edits"
    last = ""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=600) as r:
                data = json.loads(r.read())
                rid = r.headers.get("x-request-id")
            return base64.b64decode(data["data"][0]["b64_json"]), {
                "endpoint": endpoint, "model": MODEL, "size": size, "quality": quality, "request_id": rid,
                "seconds": round(time.time() - t0, 1), "usage": data.get("usage")}
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:600]}"
            if e.code in (400, 401, 403, 404):
                break
        except Exception as e:  # 网络抖动重试
            last = f"{type(e).__name__}: {e}"
        time.sleep(6 * (attempt + 1))
    raise RuntimeError(last)


def blocks() -> dict[str, str]:
    """prompts/ch*.txt 里的「=== 名字 ===」块"""
    out: dict[str, str] = {}
    for f in sorted((HERE / "prompts").glob("ch*.txt")):
        name = None
        for line in f.read_text(encoding="utf-8").splitlines():
            m = re.match(r"^=== (\S+) ===$", line)
            if m:
                name = m.group(1)
                out[name] = ""
            elif name:
                out[name] += line + "\n"
    return {k: v.strip() for k, v in out.items()}


def kind_of(name: str) -> str:
    if name.endswith("_world"):
        return "world"
    if name.endswith("_micro"):
        return "micro"
    return "zones" if name.endswith("z") else "key"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("version")
    ap.add_argument("maps", nargs="+")
    ap.add_argument("--quality", default="high")
    ap.add_argument("--ref", help="参考图（相对 scenes-v4/），给了就走 images/edits；{m} 换成名字")
    ap.add_argument("--extra", help="追加在提示词最前面的改稿清单（相对 scenes-v4/）；{m} 换成名字")
    a = ap.parse_args()
    prompts = blocks()
    names = list(prompts) if a.maps == ["all"] else a.maps
    raw = HERE / "raw"
    (raw / "records").mkdir(parents=True, exist_ok=True)

    def one(m: str) -> str:
        if m not in prompts:
            return f"{m}: prompts/ch*.txt 里没有这一块"
        kind = kind_of(m)
        style_file = f"prompts/_style_{kind}.txt"
        prompt = (HERE / style_file).read_text(encoding="utf-8") + "\n\n" + prompts[m]
        size = "1024x1536" if kind == "world" else "1536x1024"
        ref = HERE / a.ref.format(m=m) if a.ref else None
        extra = a.extra.format(m=m) if a.extra else None
        if extra:
            prompt = (HERE / extra).read_text(encoding="utf-8") + "\n\n" + prompt
        try:
            png, info = call(prompt, size, a.quality, ref)
        except Exception as e:
            return f"{m}: 失败 {e}"
        out = raw / f"{m}_{a.version}.png"
        out.write_bytes(png)
        info.update({"prompt_files": [style_file, f"prompts/ch*.txt#{m}"] + ([extra] if extra else []),
                     "ref": a.ref.format(m=m) if a.ref else None, "chars": len(prompt)})
        (raw / "records" / f"{m}_{a.version}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
        return f"{m}: {out.name} {len(png) // 1024} KB {info['seconds']} s"

    with ThreadPoolExecutor(max_workers=6) as ex:
        for line in ex.map(one, names):
            print(line, flush=True)
    merged = {f.stem: json.loads(f.read_text(encoding="utf-8")) for f in sorted((raw / "records").glob("*.json"))}
    (raw / "records.json").write_text(json.dumps(merged, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
