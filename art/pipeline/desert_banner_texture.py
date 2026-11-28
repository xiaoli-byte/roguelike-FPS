"""第一章旗幡贴图：图像接口出一条朱红底金莲纹、下摆撕破的长幡（透明底）→ 拆成通道图 public/assets/desert/banner.png。

用户 2026-11-27：「该用贴图就用贴图」——概念图里的幡是褪色朱红底、金色莲花团纹、下摆撕成一条条的，游戏里是一块纯色布。
通道：R = 布面的明暗（褶皱、污渍，乘到布色上），G = 金纹的份额（往金色里混），A = 轮廓（撕破的下摆靠它镂空）。
布色还是游戏里按幡给（朱红 / 土黄 / 靛蓝），所以贴图不带底色。

  python art/pipeline/desert_banner_texture.py gen     出图（原图 + 调用记录存 art/source/textures/desert_banner/）
  python art/pipeline/desert_banner_texture.py bake    原图 → 通道图
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "art" / "source" / "textures" / "desert_banner"
OUT = ROOT / "public" / "assets" / "desert" / "banner.png"
MODEL = "gpt-image-2.6-sunburst"
PROMPT = (
    "One tall narrow vertical cloth banner seen flat from the front (orthographic, no perspective, no folds in depth), filling the "
    "image height, on a fully transparent background. Faded vermilion-red woven cloth with slightly darker stained and sun-bleached "
    "patches and a few vertical crease lines. In the upper third one large round medallion of a stylized lotus flower with swirling "
    "cloud scrolls around it, and below it one smaller cloud scroll, all painted in flat dull gold. A thin gold border line along "
    "the two long edges. The top edge is straight. The bottom third is badly torn by wind: it ends in four or five ragged uneven "
    "strips of different lengths with frayed edges and one hole. Stylized hand-painted game texture, flat even lighting, no "
    "shadows, no pole, no rope, no text, nothing else in the image."
)


def gen() -> None:
    for line in (ROOT / "art" / "pipeline" / ".env").read_text(encoding="utf-8").splitlines():
        if line.startswith("OPENAI_API_KEY="):
            os.environ["OPENAI_API_KEY"] = line.split("=", 1)[1].strip().strip('"')
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    sys.path.insert(0, str(ROOT / "art" / "pipeline"))
    from lib import openai_image
    SRC.mkdir(parents=True, exist_ok=True)
    png, info = openai_image.generate(PROMPT, model=MODEL, size="1024x1536", quality="high", background="transparent")
    (SRC / "banner.png").write_bytes(png)
    (SRC / "banner.txt").write_text(PROMPT, encoding="utf-8")
    (SRC / "banner.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    print(info.get("seconds"), "s", info.get("request_id"))


def bake() -> None:
    im = Image.open(SRC / "banner.png").convert("RGBA")
    a = np.asarray(im, dtype=np.float32) / 255
    alpha = a[..., 3]
    ys, xs = np.where(alpha > 0.5)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    a = a[y0:y1, x0:x1]
    r, g, b, alpha = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    # 金纹：绿通道相对红通道高（朱红布 g/r ≈ 0.25–0.4，金 ≈ 0.7–0.85）
    ratio = g / np.maximum(r, 1e-3)
    gold = np.clip((ratio - 0.5) / 0.2, 0, 1) * (alpha > 0.5)
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    cloth = lum[(gold < 0.1) & (alpha > 0.9)]
    shade = np.clip(lum / max(1e-3, float(np.median(cloth))) * 0.78, 0, 1)   # 布面中位明度 → 0.78
    shade = np.where(gold > 0.5, 0.78, shade)
    out = np.stack([shade, gold, np.zeros_like(shade), alpha], axis=-1)
    res = Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), "RGBA").resize((512, 1024), Image.LANCZOS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    res.save(OUT)
    print(OUT.relative_to(ROOT), res.size, OUT.stat().st_size, "裁框", (x0, y0, x1, y1), "金纹占", round(float(gold.mean()), 3))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    {"gen": gen, "bake": bake}[sys.argv[1]]()
