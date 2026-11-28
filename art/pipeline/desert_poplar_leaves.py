"""第一章白杨叶簇贴图：图像接口出四簇羽状叶簇（透明底）→ 拼成叶片卡图集 public/assets/desert/poplar_leaves.png。

用户 2026-11-27：「该用贴图就用贴图」「时刻和概念图进行对比」——构图概念图（docs/art/concepts/ch1-routes/views/）里的白杨
是瘦高的柱状树冠，由许多细碎、羽状、朝上的叶簇组成，叶簇之间漏天、透出灰白的干和枝；游戏里原来是一团团圆球。
树冠改成叶片卡（src/world/desert/pieces/flora.ts），这张图集给叶片卡用：

  图集 1024×1024 = 2×2 四格叶簇（每格 512×512，叶簇等比缩进格子、底边贴格子底边，细枝从底边进来、叶簇朝上）。
  每格叶簇的紧外接框（UV）和细枝根部的横向位置写在 poplar_leaves.json，flora.ts 的 POPLAR_CARD_CELLS 照抄：
  叶片卡按这个框的宽高比建、根部挂在枝上。
  RGB = 相对明暗（叶簇按中位色归一，留一点冷暖差；叶色在游戏里按顶点色给 gold / green），A = 叶形（alpha test 镂空）。
  透明处的 RGB 按邻近叶色外扩，mip 缩小时叶缘不发黑。

  python art/pipeline/desert_poplar_leaves.py gen     出图（原图 + 调用记录存 art/source/textures/desert_poplar/）
  python art/pipeline/desert_poplar_leaves.py bake    原图 → 图集
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "art" / "source" / "textures" / "desert_poplar"
OUT = ROOT / "public" / "assets" / "desert" / "poplar_leaves.png"
CONCEPT = ROOT / "docs" / "art" / "concepts" / "ch1-routes" / "views"
MODEL = "gpt-image-2.6-sunburst"
PROMPT = (
    "Use the attached concept paintings only as a style reference for the poplar foliage (brushwork, leaf dabs, colours). "
    "Make a 2x2 sprite sheet of four separate foliage sprays for a stylized game tree, on a fully transparent background. "
    "Each spray sits alone in its own quadrant, centred horizontally, with generous empty transparent space around it, "
    "never touching the quadrant edges or the other sprays. Each spray is a loose, tall, upward-pointing feathery tuft "
    "of many small poplar leaves on a thin pale grey twig: the twig enters exactly at the bottom centre of its quadrant and "
    "forks upward into two or three thin twiglets; the leaves are small painted dabs grouped in little clumps along the "
    "twiglets, with clear gaps of transparent background between the clumps so that sky would show through. Ragged, "
    "irregular, jagged outline that tapers to a point at the top like a flame or a feather; each of the four sprays has "
    "a different silhouette (one slim, one forked into two tips, one leaning slightly left, one wider and bushier). "
    "Hand-painted digital painting style with visible brush dabs exactly like the reference paintings. Leaves are golden "
    "yellow with gentle variation in value and hue: lighter lemon-yellow dabs mixed with darker ochre and amber dabs, "
    "soft and even lighting, no strong directional light, no cast shadows. Orthographic, seen flat from the side. "
    "No ground, no trunk, no grid lines, no text, nothing else in the image."
)
REFS = [("1-A_s1.jpg", (1380, 200, 1536, 560)), ("1-4_sB.jpg", (1210, 170, 1536, 530)), ("1-A_s4.jpg", (0, 0, 400, 480))]

ATLAS = 1024
CELL = ATLAS // 2


def gen() -> None:
    for line in (ROOT / "art" / "pipeline" / ".env").read_text(encoding="utf-8").splitlines():
        if line.startswith("OPENAI_API_KEY="):
            os.environ["OPENAI_API_KEY"] = line.split("=", 1)[1].strip().strip('"')
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    sys.path.insert(0, str(ROOT / "art" / "pipeline"))
    from lib import openai_image
    SRC.mkdir(parents=True, exist_ok=True)
    refs = []
    for name, box in REFS:
        p = SRC / f"ref_{Path(name).stem}.png"
        Image.open(CONCEPT / name).convert("RGB").crop(box).save(p)
        refs.append(p)
    tag = sys.argv[2] if len(sys.argv) > 2 else "sprays"
    png, info = openai_image.edit(PROMPT, refs, model=MODEL, size="1024x1024", quality="high", background="transparent")
    (SRC / f"{tag}.png").write_bytes(png)
    (SRC / f"{tag}.txt").write_text(PROMPT, encoding="utf-8")
    info["references"] = [f"{n} crop {b}" for n, b in REFS]
    (SRC / f"{tag}.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    print(info.get("seconds"), "s", info.get("request_id"))


def dilate_rgb(rgb: np.ndarray, alpha: np.ndarray, steps: int = 48) -> np.ndarray:
    """透明处的颜色按邻近不透明像素外扩（mip / 双线性取样时叶缘不混进黑色）"""
    known = alpha > 0.5
    out = rgb.copy()
    out[~known] = 0
    acc_mask = known.astype(np.float32)
    for _ in range(steps):
        if acc_mask.min() > 0:
            break
        s = np.zeros_like(out)
        n = np.zeros(acc_mask.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            s += np.roll(np.roll(out * acc_mask[..., None], dy, 0), dx, 1)
            n += np.roll(np.roll(acc_mask, dy, 0), dx, 1)
        grow = (acc_mask == 0) & (n > 0)
        out[grow] = s[grow] / n[grow][:, None]
        acc_mask = np.where(grow, 1.0, acc_mask)
    fill = rgb[known].mean(axis=0) if known.any() else np.array([0.8, 0.8, 0.8])
    out[acc_mask == 0] = fill
    return out


def split_sprays(im: Image.Image) -> list[Image.Image]:
    """原图的四个象限各一簇：按 alpha 裁到外接框"""
    w, h = im.size
    out = []
    for qy in range(2):
        for qx in range(2):
            q = im.crop((qx * w // 2, qy * h // 2, (qx + 1) * w // 2, (qy + 1) * h // 2))
            a = np.asarray(q)[..., 3]
            ys, xs = np.where(a > 24)
            if len(xs) == 0:
                raise SystemExit(f"象限 {qx},{qy} 是空的")
            out.append(q.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)))
    return out


def bake() -> None:
    tag = sys.argv[2] if len(sys.argv) > 2 else "sprays"
    im = Image.open(SRC / f"{tag}.png").convert("RGBA")
    sprays = split_sprays(im)
    atlas = np.zeros((ATLAS, ATLAS, 4), np.float32)
    # 叶色中位数（四簇一起算）：按它归一，游戏里乘顶点色
    allpx = np.concatenate([np.asarray(s, np.float32).reshape(-1, 4) / 255 for s in sprays])
    leaf = allpx[allpx[:, 3] > 0.8, :3]
    med = np.median(leaf, axis=0)
    med_lum = float(0.299 * med[0] + 0.587 * med[1] + 0.114 * med[2])
    cells = []
    for i, s in enumerate(sprays):
        # 等比缩进格子：底边贴格子底边（细枝从底边进来），上、左、右留边
        k = min((CELL - 12) / s.width, (CELL - 8) / s.height)
        sw, sh = max(1, round(s.width * k)), max(1, round(s.height * k))
        r = s.resize((sw, sh), Image.LANCZOS)
        a = np.asarray(r, np.float32) / 255
        qx, qy = i % 2, i // 2
        x0 = qx * CELL + (CELL - sw) // 2
        y0 = qy * CELL + CELL - sh
        atlas[y0:y0 + sh, x0:x0 + sw] = a
        # 细枝根部：最底下 3% 行里不透明像素的平均横坐标（占外接框宽的比例）
        rows = a[int(sh * 0.97):, :, 3]
        ys, xs = np.where(rows > 0.5)
        pivot = float(xs.mean() + 0.5) / sw if len(xs) else 0.5
        # UV（Three 的贴图上下翻转：v = 1 − 行 / 高）
        cells.append({"u0": round(x0 / ATLAS, 5), "v0": round(1 - (y0 + sh) / ATLAS, 5), "u1": round((x0 + sw) / ATLAS, 5),
                      "v1": round(1 - y0 / ATLAS, 5), "pivot": round(pivot, 3), "aspect": round(sw / sh, 3)})
    rgb, alpha = atlas[..., :3], atlas[..., 3]
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    # 相对明暗：中位叶色 → 0.9；色相只留四成偏差（叶色由顶点色给，绿 / 金两种都用这张）
    rel = lum / max(1e-3, med_lum) * 0.9
    chroma = rgb / np.maximum(med, 1e-3) / np.maximum(lum / max(1e-3, med_lum), 1e-3)[..., None]
    # 偏差夹在 0.7–1.4：细枝是灰的，相对金黄的中位色蓝通道会翻好几倍
    rgb_rel = np.clip(rel[..., None] * (1 + (np.clip(chroma, 0.7, 1.4) - 1) * 0.4), 0, 1)
    rgb_rel = dilate_rgb(rgb_rel, alpha)
    # 透明处 alpha 留 1/255：有的浏览器按预乘解码时 alpha = 0 的 RGB 会丢
    alpha = np.maximum(alpha, 1 / 255)
    out = np.concatenate([rgb_rel, alpha[..., None]], axis=-1)
    res = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    res.save(OUT, optimize=True)
    (SRC / "poplar_leaves.json").write_text(json.dumps(cells, indent=1), encoding="utf-8")
    cover = float((alpha > 0.5).mean())
    print(OUT.relative_to(ROOT), res.size, OUT.stat().st_size, "中位叶色", np.round(med, 3).tolist(), "覆盖", round(cover, 3))
    print(json.dumps(cells))
    # 预览：图集叠在天蓝底上
    prev = Image.new("RGBA", res.size, (150, 185, 225, 255))
    prev.alpha_composite(res)
    prev.convert("RGB").save(SRC / f"{tag}_atlas_preview.jpg", quality=90)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    {"gen": gen, "bake": bake}[sys.argv[1]]()
