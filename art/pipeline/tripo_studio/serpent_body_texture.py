"""蛇身贴图（通用版，烛龙起用；肥遗那张是 feiyi_body_texture.py 定死参数的老版本）：
把一段竖直蛇身的四视图（正面 = 背、两侧、背面 = 腹，一行四个，身上几道金箍）绕圆柱展开成一张沿身子平铺的贴图 + 金属度 / 粗糙度图。
视图的横向范围、金箍的行、身子半径都从图上自己找：
  · 四个视图 = 背景色以外的四段连续列；
  · 金箍 = 正面那个视图中间几列里「金色」（色相 30°–50°、饱和）占一半以上的连续行（箍上画着卷云时上下两条金边并成一道），
    取中间相邻两道的正中当一段（沿身子平铺时箍在接缝处拼成整道）；
  · 半径 = 两道箍之间那段正面视图的半宽（中位数）。
u 绕身子一圈（0 / 1 = 背脊正中、0.5 = 腹甲正中），正面、背面各取 ±68°，两侧补中间 ±22°，接缝 4° 渐变（同 feiyi_body_texture.py）。

    python art/pipeline/tripo_studio/serpent_body_texture.py <四视图.png/jpg> <输出 _body.webp> [边长 1024]
同目录写 <名>_mr.webp（three.js 读 G = 粗糙度、B = 金属度）和 <名>_glow.webp（金色部分白、其余黑：当自发光贴图）。
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HALF = [68.0, 22.0, 68.0, 22.0]
BLEND = 4.0


def bilinear(img: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    x0 = np.clip(np.floor(x).astype(int), 0, img.shape[1] - 2)
    y0 = np.clip(np.floor(y).astype(int), 0, img.shape[0] - 2)
    fx = (x - x0)[..., None]
    fy = (y - y0)[..., None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy


def gold_mask(c: np.ndarray) -> np.ndarray:
    """c: 0..1 RGB"""
    mx, mn = c.max(-1), c.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    return (hue >= 30) & (hue <= 50) & (sat > 0.55) & (mx > 0.55)


def runs(flags: np.ndarray, min_len: int) -> list[tuple[int, int]]:
    out, s = [], None
    for i, f in enumerate(flags):
        if f and s is None:
            s = i
        if not f and s is not None:
            if i - s >= min_len:
                out.append((s, i - 1))
            s = None
    if s is not None and len(flags) - s >= min_len:
        out.append((s, len(flags) - 1))
    return out


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    size = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
    img = np.asarray(Image.open(src).convert("RGB")).astype(np.float64)
    h, w = img.shape[:2]
    bg = np.median(np.concatenate([img[0], img[-1], img[:, 0], img[:, -1]]), axis=0)
    fg = np.abs(img - bg).sum(2) > 40
    views = runs(fg.any(0), 20)
    assert len(views) == 4, f"找到 {len(views)} 个视图，不是 4 个"
    x0, x1 = views[0]
    cx = (x0 + x1) // 2
    gold_rows = gold_mask(img[:, cx - 25:cx + 25] / 255).mean(1) > 0.5
    bands = runs(gold_rows, 6)
    # 一道金箍中间画着卷云（不是金色）：上下两条金边要并成一道——相邻两条隔得比「最大间隔的一半」近就算同一道
    if len(bands) > 1:
        gaps = [bands[i + 1][0] - bands[i][1] for i in range(len(bands) - 1)]
        lim = max(gaps) * 0.5
        merged = [list(bands[0])]
        for (a, b), g in zip(bands[1:], gaps):
            if g < lim:
                merged[-1][1] = b
            else:
                merged.append([a, b])
        bands = [tuple(m) for m in merged]
    rings = [((a + b) / 2, b - a) for a, b in bands]
    assert len(rings) >= 2, f"找到 {len(rings)} 道金箍"
    mid = len(rings) // 2
    ring_y, period = rings[mid - 1][0], rings[mid][0] - rings[mid - 1][0]
    # 半径：两道箍之间那段正面视图的半宽
    ys = np.arange(int(ring_y + period * 0.3), int(ring_y + period * 0.7))
    half = np.median([fg[y, x0:x1 + 1].sum() for y in ys]) / 2
    R = half * 0.93
    centers = []
    for a, b in views:
        xs = np.where(fg[int(ring_y), a:b + 1])[0]
        centers.append(a + (xs[0] + xs[-1]) / 2)
    W, H = size, size // 2
    U, V = np.meshgrid((np.arange(W) + 0.5) / W, (np.arange(H) + 0.5) / H)
    phi = U * 360.0
    y = ring_y + V * period
    acc = np.zeros((H, W, 3))
    wsum = np.zeros((H, W, 1))
    for k, c in enumerate(centers):
        a = (phi - 90.0 * k + 180.0) % 360.0 - 180.0
        wt = np.clip((HALF[k] + BLEND - np.abs(a)) / (2 * BLEND), 0, 1)[..., None]
        x = c + R * np.sin(np.radians(np.clip(a, -75, 75)))
        acc += bilinear(img, x, y) * wt
        wsum += wt
    tex = np.clip(acc / np.maximum(wsum, 1e-6), 0, 255).astype(np.uint8)
    out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(tex).save(out, "WEBP", quality=90, method=6)
    gold = gold_mask(tex.astype(np.float64) / 255).astype(np.float64)
    pad = np.pad(gold, 1, mode="wrap")
    gold = sum(pad[1 + dy:1 + dy + H, 1 + dx:1 + dx + W] for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9.0
    mr = np.zeros((H, W, 3), np.uint8)
    mr[..., 0] = 255
    mr[..., 1] = np.round((0.62 - 0.28 * gold) * 255).astype(np.uint8)
    mr[..., 2] = np.round(0.85 * gold * 255).astype(np.uint8)
    out_mr = out.with_name(out.stem + "_mr.webp")
    Image.fromarray(mr).save(out_mr, "WEBP", quality=90, method=6)
    # 发光遮罩：金箍、金边是白的（游戏里当自发光贴图：烛龙闭眼天黑时身上的金箍亮起来）
    glow = np.clip(gold * 255, 0, 255).astype(np.uint8)
    Image.fromarray(np.dstack([glow, glow, glow])).save(out.with_name(out.stem + "_glow.webp"), "WEBP", quality=85, method=6)
    print(f"[body] {out.name} {W}x{H}：视图 {views}，金箍 {[round(r[0]) for r in rings]}，一段 {period:.0f} 像素，半径 {R:.1f} 像素（一段 = {period / R:.3f} 个半径）")


if __name__ == "__main__":
    main()
