"""Compress Unity scene GLBs with Draco and their textures with WebP."""
from __future__ import annotations

import json
import os
from pathlib import Path
import struct
import subprocess
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "public" / "assets" / "unity-levels"


def main() -> None:
    if "--uris-only" not in sys.argv:
        blender = os.environ.get("ART_BLENDER", r"H:\Program Files\Blender Foundation\Blender 5.2\blender.exe")
        subprocess.run([
            blender, "-b", "--factory-startup", "--python-exit-code", "1", "--python",
            str(ROOT / "scripts" / "unity" / "bl_optimize_web_export.py"),
        ], check=True, cwd=ROOT)
    for path in ASSETS.rglob("*.png"):
        image = Image.open(path)
        image.save(path.with_suffix(".webp"), "WEBP", quality=88, method=4)
        path.unlink()
    for path in (ASSETS / "meshes").glob("*.glb"): 
        raw = path.read_bytes()
        length = struct.unpack_from("<I", raw, 12)[0]
        document = json.loads(raw[20:20 + length])
        for image in document.get("images", []):
            if "uri" in image:
                image["uri"] = f"../textures/{Path(image['uri']).stem}.webp"
        encoded = json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        while len(encoded) % 4:
            encoded += b" "
        body = raw[28 + length:]
        if len(body) < 8 or struct.unpack_from("<I", body, 4)[0] != 0x004E4942:
            body = struct.pack("<II", len(body), 0x004E4942) + body
        with path.open("wb") as stream:
            stream.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(encoded) + len(body)))
            stream.write(struct.pack("<II", len(encoded), 0x4E4F534A))
            stream.write(encoded)
            stream.write(body)
    print(f"Optimized {len(list((ASSETS / 'meshes').glob('*.glb')))} meshes; total {sum(p.stat().st_size for p in ASSETS.rglob('*') if p.is_file()) / 1024 / 1024:.1f} MiB")


if __name__ == "__main__":
    main()
