# 风格化地编的画风指标（docs/art/stylized-level-art.md 第一节）：同机位比概念图和游戏实拍，量「画风」差在哪。
#
#   python docs/art/stylized/style_metrics.py                      第一章：每张图取 game/ 下最新一轮，和 views/ 里同机位的概念图比
#   python docs/art/stylized/style_metrics.py <概念图> <实拍> ...    任意几对（成对给）
#
# 指标（都在 Lab 里算，图先缩到 640×360）：
#   明度跨度   全图 L 的 5–95% 分位差。太小 = 灰、平；太大 = 硬、脏
#   地面细笔触 下方 44%（地面）细尺度能量：σ0.8 高斯后拉普拉斯绝对值均值——碎石、笔触、颗粒
#   地面中笔触 同上，σ2 − σ8 带通：车辙、沙纹、斑块
#   冷暖分离   地面亮的三成 b* 均值 − 暗的三成 b* 均值：亮处比影子黄多少（暖主光、冷影子）
#   影子 b*    地面暗的三成 b* 均值：越小越冷（负数 = 偏蓝）
#   彩度       全图 Lab 彩度均值
# 目标（第一章构图概念图十个机位的均值，2026-11-29）：细笔触 ≥ 1.4、中笔触 ≥ 1.8、冷暖分离 ≥ 15、影子 b* ≤ 8。
import glob
import os
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
CH1 = ROOT / 'docs/art/concepts/ch1-routes'
TARGET = {'ground_hf': 1.4, 'ground_mf': 1.8, 'warm_split': 15.0, 'shadow_b': 8.0}


def lab(path):
    im = np.asarray(Image.open(path).convert('RGB').resize((640, 360), Image.BILINEAR))
    v = cv2.cvtColor(im, cv2.COLOR_RGB2LAB).astype(np.float32)
    return v[..., 0] * 100 / 255, v[..., 1] - 128, v[..., 2] - 128


def metrics(path):
    L, a, b = lab(path)
    g, gb = L[200:, :], b[200:, :]
    lit, sh = g > np.percentile(g, 70), g < np.percentile(g, 30)
    hf = cv2.Laplacian(cv2.GaussianBlur(g, (0, 0), 0.8), cv2.CV_32F)
    mf = cv2.GaussianBlur(g, (0, 0), 2) - cv2.GaussianBlur(g, (0, 0), 8)
    return {
        'L_span': float(np.percentile(L, 95) - np.percentile(L, 5)),
        'ground_hf': float(np.abs(hf).mean()),
        'ground_mf': float(np.abs(mf).mean()),
        'warm_split': float(gb[lit].mean() - gb[sh].mean()),
        'shadow_b': float(gb[sh].mean()),
        'chroma': float(np.hypot(a, b).mean()),
    }


def ch1_pairs():
    """第一章：每张图最新一轮的玩家机位截图 ↔ 同机位概念图"""
    out = []
    for m in ['1-1', '1-2', '1-3', '1-4', '1-A']:
        rounds = sorted((d for d in (CH1 / 'game').iterdir() if d.is_dir() and list(d.glob(f'{m}-*-spawn-*.jpg'))),
                        key=lambda d: d.stat().st_mtime)
        if not rounds:
            continue
        for f in sorted(rounds[-1].glob(f'{m}-*.jpg')):
            if f.name.endswith(('gray.jpg', 'foes.jpg', 'sheet.jpg')) or 'concept' in f.name:
                continue
            pose = f.stem.split('-')[3]
            c = CH1 / 'views' / f'{m}_{pose}.jpg'
            if c.exists():
                out.append((f'{m} {pose} ({rounds[-1].name})', c, f))
    return out


def main():
    args = sys.argv[1:]
    pairs = [(f'{Path(args[i + 1]).stem}', Path(args[i]), Path(args[i + 1])) for i in range(0, len(args) - 1, 2)] if args else ch1_pairs()
    keys = ['L_span', 'ground_hf', 'ground_mf', 'warm_split', 'shadow_b', 'chroma']
    names = ['明度跨度', '地面细笔触', '地面中笔触', '冷暖分离', '影子b*', '彩度']
    rows = [(n, metrics(c), metrics(g)) for n, c, g in pairs]
    print('概念图 / 游戏'.ljust(24) + ''.join(x.ljust(14) for x in names))
    for n, c, g in rows:
        print(n[:23].ljust(24) + ''.join(f'{c[k]:5.1f}/{g[k]:5.1f}'.ljust(14) for k in keys))
    if rows:
        avg = lambda i, k: float(np.mean([r[i][k] for r in rows]))
        print('均值'.ljust(24) + ''.join(f'{avg(1, k):5.1f}/{avg(2, k):5.1f}'.ljust(14) for k in keys))
        bad = []
        for k, t in TARGET.items():
            v = avg(2, k)
            if (k == 'shadow_b' and v > t) or (k != 'shadow_b' and v < t):
                bad.append(f'{names[keys.index(k)]} {v:.1f}（目标 {"≤" if k == "shadow_b" else "≥"} {t:g}）')
        print('未达标：' + ('；'.join(bad) if bad else '无'))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
