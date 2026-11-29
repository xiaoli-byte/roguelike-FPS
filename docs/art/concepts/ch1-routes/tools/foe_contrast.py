# 地编验收清单第 7、10 条：敌人能不能从背景里跳出来。拿 ch1-shots.mjs 同一机位的两张图（空场 / 刷了 4 只怪的 -foes）逐像素相减，
# 变了的像素就是怪；量怪身上的颜色和它挡住的那块背景差多少。
#
#   python docs/art/concepts/ch1-routes/tools/foe_contrast.py <轮次，如 v63-foes> [输出目录]
#
# 每个遭遇机位一行：怪占画面多少、怪和背景的色差 ΔE（Lab）、明度差、彩度（怪 / 背景）。
# 判读：ΔE 中位数 < 25 或明度差 < 12 的机位标「弱」——怪和身后的东西太像。风里的草、扬沙也会变，面积阈值以下的碎点不算。
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent.parent
ROUND = HERE / 'game' / sys.argv[1]
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROUND


def to_lab(rgb):
    c = rgb.astype(np.float64) / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    m = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


lines = []
for foes in sorted(ROUND.glob('*-foes.jpg')):
    empty = foes.with_name(foes.name.replace('-foes', ''))
    if not empty.exists():
        continue
    a = to_lab(np.asarray(Image.open(empty).convert('RGB').resize((640, 360), Image.BILINEAR)))
    b = to_lab(np.asarray(Image.open(foes).convert('RGB').resize((640, 360), Image.BILINEAR)))
    de = np.sqrt(((a - b) ** 2).sum(-1))
    # 变了的像素（ΔE > 14），开运算去掉草、扬沙的碎点；右下角的枪不算
    mask = Image.fromarray(((de > 14) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))
    mask = np.asarray(mask) > 0
    mask[230:, 380:] = False
    n = int(mask.sum())
    name = foes.stem.replace('-foes', '')
    if n < 60:
        lines.append(f'{name:32} 没认出怪（变了的像素 {n}）')
        continue
    dL = float(np.abs(a[..., 0] - b[..., 0])[mask].mean())
    cf = float(np.hypot(b[..., 1], b[..., 2])[mask].mean())
    cb = float(np.hypot(a[..., 1], a[..., 2])[mask].mean())
    med = float(np.median(de[mask]))
    weak = '【弱】' if med < 25 or dL < 12 else ''
    lines.append(f'{name:32} 怪占 {n / mask.size * 100:4.1f}%  ΔE 中位 {med:5.1f}  明度差 {dL:5.1f}  彩度 怪 {cf:5.1f} / 背景 {cb:5.1f} {weak}')

OUT.mkdir(parents=True, exist_ok=True)
(OUT / 'foes.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')
print(f'{len(lines)} poses -> {OUT / "foes.txt"}')
