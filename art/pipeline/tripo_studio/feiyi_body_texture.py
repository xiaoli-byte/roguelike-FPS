"""
肥遗身子的贴图（src/enemies/types/Feiyi.ts 的程序化蛇身用）：把身子四视图 docs/art/concepts/ch1-elites/肥遗-身子四视图.jpg
（ch1_elites.py 出的 sheets_raw/SK_Elite_FeiyiBody_views_v1.png 存的一份，sheets_raw 不入库）
（一段竖直的蛇身：正面 = 红鳞的背、背面 = 奶白腹甲、两张侧面）绕圆柱展开成一张能沿身子平铺的贴图。

- u（横向）绕身子一圈：u = 0 / 1 是背脊正中（正面那张的中线），0.5 是腹甲正中。按圆柱投影 x = R·sin(α) 采样（不然边上被压扁）。
  正面（背脊的云纹）和背面（腹甲）各取 ±68°，两张侧面只补中间那一条红鳞（±22°），接缝落在没有图案的鳞片上、两边 4° 渐变
  （各取 ±45° 的话背上那块云纹正好被接缝切开，两张图里云纹对不齐，接缝处出重影）。
- v（纵向）从一道金箍正中到下一道金箍正中（四视图里第二、第三道箍），沿身子平铺时箍在接缝处拼成整道。
- 身子半径 R = 75 像素，一段 244 像素：游戏里一段长 = 244 / 75 × 身子半径。

    python art/pipeline/tripo_studio/feiyi_body_texture.py
输出 public/assets/desert/feiyi_body.webp（1024 × 512）和同尺寸的 feiyi_body_mr.webp（金属度 / 粗糙度：three.js 读 G = 粗糙度、
B = 金属度；金箍和云纹的金边是金属，跟头的模型一样亮）。
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
SRC = ROOT / "docs/art/concepts/ch1-elites/肥遗-身子四视图.jpg"
OUT = ROOT / "public/assets/desert/feiyi_body.webp"
OUT_MR = ROOT / "public/assets/desert/feiyi_body_mr.webp"

# 四张视图的横向范围（像素）：正面（背脊）、左侧、背面（腹甲）、右侧；各自正对的圆周角 0° / 90° / 180° / 270°
VIEWS = [(103, 279), (489, 654), (871, 1048), (1265, 1430)]
HALF = [68.0, 22.0, 68.0, 22.0]   # 每张图取正对它的多少度（不含渐变）
BLEND = 4.0
RING_Y = 320          # 第二道金箍正中
PERIOD = 244          # 到第三道金箍正中
R = 75.0              # 身子半径（像素，不算鳞片翘出来的边）
W, H = 1024, 512


def bilinear(img: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    x0 = np.clip(np.floor(x).astype(int), 0, img.shape[1] - 2)
    y0 = np.clip(np.floor(y).astype(int), 0, img.shape[0] - 2)
    fx = (x - x0)[..., None]
    fy = (y - y0)[..., None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy


def main() -> None:
    img = np.asarray(Image.open(SRC).convert("RGB")).astype(np.float64)
    bg = np.array([194.0, 194.0, 194.0])
    fg = np.abs(img - bg).sum(2) > 40
    # 每张图的中线：取金箍那一行的前景中点（箍是一圈完整的圆柱，左右对称，比鳞片翘出来的轮廓准）
    centers = []
    for x0, x1 in VIEWS:
        xs = np.where(fg[RING_Y, x0:x1 + 1])[0]
        centers.append(x0 + (xs[0] + xs[-1]) / 2)
    u = (np.arange(W) + 0.5) / W
    v = (np.arange(H) + 0.5) / H
    U, V = np.meshgrid(u, v)
    phi = U * 360.0
    y = RING_Y + V * PERIOD
    acc = np.zeros((H, W, 3))
    wsum = np.zeros((H, W, 1))
    for k, cx in enumerate(centers):
        a = (phi - 90.0 * k + 180.0) % 360.0 - 180.0
        w = np.clip((HALF[k] + BLEND - np.abs(a)) / (2 * BLEND), 0, 1)[..., None]
        x = cx + R * np.sin(np.radians(np.clip(a, -75, 75)))
        acc += bilinear(img, x, y) * w
        wsum += w
    out = np.clip(acc / np.maximum(wsum, 1e-6), 0, 255).astype(np.uint8)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(out).save(OUT, "WEBP", quality=90, method=6)
    # 金：色相 30°–50°、饱和（金箍、云纹金边）；腹甲的褐边色相只有 24°–26°、红鳞的高光更红，都不算。边缘糊一像素免得锯齿
    c = out.astype(np.float64) / 255.0
    mx, mn = c.max(2), c.min(2)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    gold = ((hue >= 30) & (hue <= 50) & (sat > 0.6) & (mx > 0.6)).astype(np.float64)
    pad = np.pad(gold, 1, mode="wrap")
    gold = sum(pad[1 + dy:1 + dy + H, 1 + dx:1 + dx + W] for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9.0
    mr = np.zeros((H, W, 3), np.uint8)
    mr[..., 0] = 255
    mr[..., 1] = np.round((0.66 - 0.3 * gold) * 255).astype(np.uint8)
    mr[..., 2] = np.round(0.85 * gold * 255).astype(np.uint8)
    Image.fromarray(mr).save(OUT_MR, "WEBP", quality=90, method=6)
    print(f"[feiyi] {OUT.relative_to(ROOT)} {W}x{H} centers={[round(c, 1) for c in centers]}")


if __name__ == "__main__":
    main()
