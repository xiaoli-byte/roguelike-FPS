"""第一章地形分层贴图：用图像接口出俯视的地面贴图 → 做成四方连续 → public/assets/desert/terrain/<名>.webp。

用户 2026-11-27：「该用贴图就用贴图」——放大对比构图概念图，游戏里的砾石层是一片豹纹斑点、土路是龟裂地砖，
概念图的近景是细碎的灰褐砾石地和压实的土路。贴图照概念图近景的质感和颜色重出，不靠运行时调色去凑。

  python art/pipeline/desert_terrain_textures.py gen [名...]      出图（原图 + 调用记录存 art/source/textures/desert_terrain/）
  python art/pipeline/desert_terrain_textures.py bake [名...]     原图 → 四方连续 → webp（不调接口）
  python art/pipeline/desert_terrain_textures.py sheet            拼一张 2 × 2 平铺预览（查接缝）

四方连续：原图和它挪半张（上下左右循环）的副本按「中间用原图、四边用副本」的窗函数混合——副本的四边是原图的中间，循环无缝。
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "art" / "source" / "textures" / "desert_terrain"
OUT = ROOT / "public" / "assets" / "desert" / "terrain"
MODEL = "gpt-image-2.6-sunburst"

COMMON = ("Seamless tileable TOP-DOWN ground texture for a stylized hand-painted 3D game, viewed straight down (orthographic, "
          "no perspective, no horizon), filling the whole square edge to edge with uniform density. Painted under flat even "
          "overcast light: NO cast shadows, NO highlights, NO dark vignette, no lighting gradient across the image. Soft "
          "painterly look with clean readable shapes, not photorealistic, no noise grain. No plants, no footprints, no objects, "
          "no text, no border.")

TEXTURES = {
    # 层名: (说明, 提示词)
    "gravel": ("戈壁砾石滩（概念图近景的灰褐碎石地）",
               "SUBJECT: a Gobi desert gravel plain (desert pavement). A bed of muted grey-brown packed earth (#6f5f52) densely "
               "sprinkled with small flat pebbles and gravel chips of mixed sizes from pea-size to fist-size, in dark "
               "slate-grey, warm brown and a few pale tan stones, slightly sunk into the earth, with thin streaks of paler "
               "tan wind-blown sand lying between them. Overall tone: dark warm grey-brown, low saturation. About 3 metres "
               "of ground across the image."),
    # 2026-11-29 重出（docs/art/stylized-level-art.md 七.2「地面笔触」）：第一版是一片平涂（明暗标准差 0.015），游戏里土路、院子读成光溜的一片；
    # 概念图近景的土路有细碎砂砾、压进土里的小石子、一块块深浅斑——小、中两个尺度都要有
    "earth": ("压实的土路 / 夯土地面（概念图里古道和院子的地面）",
              "SUBJECT: a hard-packed dirt road surface of a desert caravan trail, painted with visible texture at two scales. "
              "Compacted muted tan-brown earth (#a3835f). Small scale: dense grit and many small pebbles pressed into the "
              "dirt (pea-size to thumb-size, darker brown-grey and a few pale tan ones, each with a soft darker contact edge), "
              "fine darker specks, a few short hairline cracks. Medium scale: clearly visible blotchy patches a hand to an arm "
              "wide, some darker and more compacted, some paler and dustier, and faint streaks of pale wind-blown sand. "
              "NO large cracks, NO polygon mud-crack pattern, NO wheel ruts, NO stones bigger than a walnut. Overall tone: "
              "muted tan-brown, low saturation, medium contrast. About 5 metres of ground across the image."),
    # 石板铺地：四层地形没有铺地层，月泉阁庭院 / 长廊底下另铺一张面片（redo/runtime.ts 的 paving）。概念图 1-4 出口：
    # 灰褐的大块不规则石板、缝里积沙、边角磨圆，日光下 (176, 137, 111) 左右
    "paving": ("石板铺地（月泉阁庭院、长廊底下）",
               "SUBJECT: an old courtyard pavement of large flat stone flags in a desert temple. Irregular rectangular slabs of "
               "warm grey-beige sandstone (#9c8a78, some slabs a little warmer #a8907a, a few cooler grey #8a8580), each about "
               "half a metre to one metre across, laid in rough staggered rows, edges worn and slightly rounded, a few cracked "
               "slabs and chipped corners; the joints between slabs are filled with pale tan wind-blown sand, a thin dusting of "
               "sand drifted across some slabs. Low saturation, warm grey overall. About 4 metres of pavement across the image."),
    # 沙层（2026-11-29 自查）：原来那张是 Unity 导出的老图（512²、明暗标准差 0.011，几乎一张纯色），游戏里近景的沙是平的一片；
    # 概念图近景的沙有细密的风纹、纹谷里积着一点砾石碎屑。贴图按 9 m 平铺，烘焙时平均色对齐老图（各图的沙层调色不用重调）
    "sand": ("风纹沙（沙扇、沙丘、沙盆）",
             "SUBJECT: wind-rippled desert dune sand seen from straight above. Warm golden-peach sand (#d9a873, slightly paler "
             "crests #e3b583, slightly darker troughs #c79563) covered edge to edge with dense, gently wavy parallel wind ripples "
             "running roughly left-to-right, about 40 ripple crests from the top edge to the bottom edge; the ripples fork and "
             "merge now and then and vary a little in spacing, never perfectly straight; a sparse dusting of tiny darker grains "
             "and a few small grey-brown pebbles collected in some ripple troughs; a couple of broad, very soft lighter and "
             "darker patches so it does not look uniform. Medium-low contrast between crest and trough. About 8 metres of "
             "ground across the image."),
    # 岩层：陡坡上三向投影（v = 世界高度），所以画的是正面看的直立崖面、层理水平。2026-11-28 游戏内复核：原来的程序岩层图
    # 层理又软又糊，雅丹陡壁、千佛崖在掠射角下读成沙包；概念图的岩面是红橙砂岩（色相 15–23°），一层层凸出 / 凹进、明暗起伏大
    "rock": ("红砂岩崖面（雅丹陡壁、千佛崖、塌坑坑壁）",
             "SUBJECT: the face of a desert sandstone cliff (yardang / Dunhuang cliff), made of horizontal sedimentary strata. "
             "Bands of rust-red and warm orange-ochre sandstone (#aa6446, paler bands #c98a64, darker recessed bands #7a4434) "
             "of irregular thickness from a hand's width to an arm's length; harder layers stick out as pale ledges with rounded "
             "eroded edges, softer layers are recessed and darker; a few shallow wind-scoured hollows and faint vertical "
             "weathering streaks; a little pale sand lying on a couple of ledges. The strata run perfectly horizontally from the "
             "left edge to the right edge. Medium saturation, warm red-orange overall. About 4 metres of cliff across the image.",
             "Seamless tileable texture of a VERTICAL rock face for a stylized hand-painted 3D game, seen straight-on from the "
             "front (orthographic, no perspective, no sky, no ground), filling the whole square edge to edge with uniform density. "
             "Painted under flat even overcast light: NO cast shadows, NO highlights, NO dark vignette, no lighting gradient across "
             "the image. Soft painterly look with clean readable shapes, not photorealistic, no noise grain. No plants, no "
             "objects, no text, no border."),
}


def _key() -> None:
    for line in (ROOT / "art" / "pipeline" / ".env").read_text(encoding="utf-8").splitlines():
        if line.startswith("OPENAI_API_KEY="):
            os.environ["OPENAI_API_KEY"] = line.split("=", 1)[1].strip().strip('"')
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"


def gen(names: list[str]) -> None:
    _key()
    sys.path.insert(0, str(ROOT / "art" / "pipeline"))
    from lib import openai_image
    SRC.mkdir(parents=True, exist_ok=True)
    for n in names:
        prompt = (TEXTURES[n][2] if len(TEXTURES[n]) > 2 else COMMON) + "\n\n" + TEXTURES[n][1]
        png, info = openai_image.generate(prompt, model=MODEL, size="1024x1024", quality="high")
        (SRC / f"{n}.png").write_bytes(png)
        (SRC / f"{n}.txt").write_text(prompt, encoding="utf-8")
        (SRC / f"{n}.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
        print(n, info.get("seconds"), "s", info.get("request_id"))


def tileable(im: Image.Image) -> Image.Image:
    a = np.asarray(im.convert("RGB"), dtype=np.float32)
    h, w, _ = a.shape
    b = np.roll(a, (h // 2, w // 2), axis=(0, 1))
    # 先把大尺度的明暗不均抹平（接口出的图常常中间亮四周暗）：减掉低频、加回均值
    small = np.asarray(im.convert("RGB").resize((8, 8), Image.BOX).resize((w, h), Image.BICUBIC), dtype=np.float32)
    a2 = a - small + small.mean(axis=(0, 1))
    b2 = np.roll(a2, (h // 2, w // 2), axis=(0, 1))
    y = np.abs(np.linspace(-1, 1, h))[:, None]
    x = np.abs(np.linspace(-1, 1, w))[None, :]
    win = lambda t: np.clip((1 - t) / 0.35, 0, 1) ** 2 * (3 - 2 * np.clip((1 - t) / 0.35, 0, 1))  # 离边 17.5% 内过渡
    wgt = (win(y) * win(x))[:, :, None]
    out = a2 * wgt + b2 * (1 - wgt)
    del b
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def bake(names: list[str]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for n in names:
        im = tileable(Image.open(SRC / f"{n}.png")).resize((1024, 1024), Image.LANCZOS)
        if n in ("gravel", "earth"):
            # 地面笔触（2026-11-29，stylized-level-art.md 七.2）：细节对比按局部均值放大（砾石 × 1.5、土路 × 1.6），
            # 宏观斑块（48 px 以上）再 × 1.3；平均色对齐上一版（各图 layerTone / layerTint 照它调的）
            from PIL import ImageFilter
            arr = np.asarray(im.convert("RGB"), dtype=np.float32)
            base = np.asarray(im.convert("RGB").filter(ImageFilter.GaussianBlur(12)), dtype=np.float32)
            macro = np.asarray(im.convert("RGB").filter(ImageFilter.GaussianBlur(48)), dtype=np.float32)
            mean = arr.reshape(-1, 3).mean(0)
            k = 1.5 if n == "gravel" else 1.6
            arr = mean + (macro - mean) * 1.3 + (base - macro) + (arr - base) * k
            ref = {"gravel": [114.6, 93.3, 78.2], "earth": [164.3, 122.2, 85.0]}[n]
            arr *= np.array(ref, dtype=np.float32) / arr.reshape(-1, 3).mean(0)
            im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
        if n == "sand":
            # 平均色对齐老沙图（Unity 导出那张，均值 (219.1, 170.5, 114.6)）：各图 layerTone / LAYER_TINT 是照它调的
            # 风纹对比压到七成（按 12 px 的局部均值压，大块的深浅留着）：原样进游戏脚边像搓衣板，概念图的风纹是柔的
            from PIL import ImageFilter
            arr = np.asarray(im.convert("RGB"), dtype=np.float32)
            base = np.asarray(im.convert("RGB").filter(ImageFilter.GaussianBlur(12)), dtype=np.float32)
            arr = base + (arr - base) * 0.7
            arr *= np.array([219.1, 170.5, 114.6], dtype=np.float32) / arr.reshape(-1, 3).mean(0)
            im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
        if n == "rock":
            # 地形着色器拿 alpha 当高度做层间混合：凸出的浅色层高、凹进的深色层低（明度拉开到 0..1）
            lum = np.asarray(im.convert("L"), dtype=np.float32)
            lo, hi = np.percentile(lum, 2), np.percentile(lum, 98)
            alpha = Image.fromarray((np.clip((lum - lo) / max(1.0, hi - lo), 0, 1) * 255).astype(np.uint8))
            im = im.convert("RGB")
            im.putalpha(alpha)
        im.save(OUT / f"{n}.webp", quality=88, method=6)
        print(n, "→", (OUT / f"{n}.webp").relative_to(ROOT), (OUT / f"{n}.webp").stat().st_size)


def sheet() -> None:
    tiles = [Image.open(OUT / f"{n}.webp").convert("RGB").resize((256, 256)) for n in TEXTURES]
    o = Image.new("RGB", (512 * len(tiles) + 10 * (len(tiles) - 1), 512), (20, 20, 20))
    for k, t in enumerate(tiles):
        for i in range(2):
            for j in range(2):
                o.paste(t, (k * 522 + i * 256, j * 256))
    o.save(SRC / "_tiled_preview.jpg", quality=88)
    print(SRC / "_tiled_preview.jpg")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    cmd, names = sys.argv[1], sys.argv[2:] or list(TEXTURES)
    {"gen": gen, "bake": bake}.get(cmd, lambda _n: sheet())(names)
