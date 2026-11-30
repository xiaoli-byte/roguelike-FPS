"""火神殿（3-3 首领场）程序几何用的砌石贴图：可平铺 512²，一铺 6 m（大块素面砌石，块高约 1.5 m、长 2–3 m），暖灰底、细灰缝、上沿一道亮边。

    python art/tools/gen_temple_ashlar.py [输出路径]      # 默认 art/source/textures/T_TempleAshlar.png

给火神殿的高台石壁、丹陛大阶、石栏、拜石用（UV = 世界坐标 / 6 m，底色再压暗着色）。原来喂给 Unity 的 3-3 构建器，
Unity 工程 2026-11-28 已删；网页版做火神殿时可以直接拿它出贴图。固定随机种子，重跑结果不变。docs/art/fire-temple-33.md
"""
import os
import random
import sys

import numpy as np
from PIL import Image, ImageFilter

N = 512


def noise(scale):
    small = np.random.rand(N // scale + 2, N // scale + 2)
    im = Image.fromarray((small * 255).astype(np.uint8)).resize((N + scale * 2, N + scale * 2), Image.BICUBIC)
    return np.asarray(im.crop((scale, scale, N + scale, N + scale)), np.float32) / 255.0


def main(out):
    random.seed(7)
    np.random.seed(7)
    img = np.zeros((N, N, 3), np.float32)
    base = np.array([0.56, 0.53, 0.49])
    rows = [0, 128, 256, 384, 512]
    low = noise(64) * 0.5 + noise(16) * 0.3 + noise(4) * 0.2
    for r in range(4):
        y0, y1 = rows[r], rows[r + 1]
        xs = [0]
        off = random.randint(0, 180)
        while True:
            w = random.randint(150, 260)
            if xs[-1] + w > N - 120:
                break
            xs.append(xs[-1] + w)
        xs = sorted({(x + off) % N for x in xs})
        bounds = xs + [xs[0] + N]
        for i in range(len(bounds) - 1):
            a, b = bounds[i], bounds[i + 1]
            v = random.uniform(-0.07, 0.07)
            hue = np.array([random.uniform(-0.015, 0.02), 0, random.uniform(-0.02, 0.01)])
            g = np.linspace(0.06, -0.05, y1 - y0)[:, None]
            for x in range(a, b):
                img[y0:y1, x % N] = base * (1 + v) + hue + g
            for x in range(a - 2, a + 2):
                img[y0:y1, x % N] *= 0.55
            for x in range(a + 2, a + 4):
                img[y0:y1, x % N] *= 1.06
        img[y0:y0 + 3, :] *= 0.55
        img[y0 + 3:y0 + 6, :] *= 1.07
    img *= (0.88 + 0.24 * low)[:, :, None]
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out)
    print(out, im.size)


if __name__ == "__main__":
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, "art", "source", "textures", "T_TempleAshlar.png"))
