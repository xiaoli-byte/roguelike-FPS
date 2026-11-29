# 地编验收清单第 10 条（docs/art/level-art.md「配色」）：量游戏截图里底色 / 辅色 / 点缀色各占多少、点缀色落在什么颜色的东西上，
# 并和同机位的构图概念图（views/<图>_<机位>.jpg）对比。
#
#   python docs/art/concepts/ch1-routes/tools/palette_audit.py [输出目录] [轮次，如 v63]
#
# 每张图取 game/ 下最新一轮带 <图>-sheet.jpg 的截图（玩家机位，不含斜俯瞰）；给了轮次就只量那一轮。
# 分档按 Lab 彩度 C*：底色 < 22，辅色 22–40，点缀 ≥ 40；天（上半幅里偏蓝或又亮又淡的像素）不算。
# 输出 palette.json（每个机位的占比、平均彩度、明度、点缀色的色相分布）和 palette.txt（一行一个机位：游戏 | 概念图）。
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
GAME = HERE / 'game'
VIEWS = HERE / 'views'
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else GAME
MAPS = ['1-1', '1-2', '1-3', '1-4', '1-A']
LO, HI = 22.0, 40.0


def to_lab(rgb):
    c = rgb.astype(np.float64) / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    m = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def hue_name(h):
    """Lab 色相角粗分成这一章会出现的几种高彩度东西"""
    if h < 20 or h >= 340:
        return '朱红'      # 幡、朱柱、木门框
    if h < 62:
        return '橙红'      # 红砂岩、橙沙
    if h < 105:
        return '金黄'      # 金叶、枯草、亮沙
    if h < 200:
        return '绿青'      # 绿叶、泉水
    if h < 300:
        return '蓝'
    return '紫品'


def measure(path):
    im = Image.open(path).convert('RGB').resize((320, 180), Image.BILINEAR)
    lab = to_lab(np.asarray(im))
    L, C = lab[..., 0], np.hypot(lab[..., 1], lab[..., 2])
    H = np.degrees(np.arctan2(lab[..., 2], lab[..., 1])) % 360
    yy = np.linspace(0, 1, L.shape[0])[:, None]
    sky = (yy < 0.62) & (((H > 200) & (H < 300) & (C > 6)) | ((L > 78) & (C < 26)))
    scene = ~sky
    n = scene.sum()
    acc = scene & (C >= HI)
    hues = {}
    for h in H[acc]:
        k = hue_name(h)
        hues[k] = hues.get(k, 0) + 1
    return {
        'base': round(float((scene & (C < LO)).sum() / n), 3),
        'mid': round(float((scene & (C >= LO) & (C < HI)).sum() / n), 3),
        'accent': round(float(acc.sum() / n), 3),
        'accentHue': {k: round(v / n, 3) for k, v in sorted(hues.items(), key=lambda kv: -kv[1])},
        'meanC': round(float(C[scene].mean()), 1),
        'meanL': round(float(L[scene].mean()), 1),
    }


def latest_round(m):
    if len(sys.argv) > 2:
        d = GAME / sys.argv[2]
        return d if (d / f'{m}-sheet.jpg').exists() else None
    rounds = [d for d in GAME.iterdir() if d.is_dir() and (d / f'{m}-sheet.jpg').exists()]
    return max(rounds, key=lambda d: (d / f'{m}-sheet.jpg').stat().st_mtime) if rounds else None


def fmt(d):
    hue = ' '.join(f'{k}{v * 100:.0f}' for k, v in d['accentHue'].items() if v >= 0.005)
    return f"{d['base'] * 100:3.0f}/{d['mid'] * 100:3.0f}/{d['accent'] * 100:3.0f} 彩{d['meanC']:5.1f} 明{d['meanL']:5.1f} [{hue}]"


rows, lines = [], []
for m in MAPS:
    rd = latest_round(m)
    if not rd:
        continue
    for f in sorted(rd.glob(f'{m}-*.jpg')):
        if any(s in f.name for s in ('gray', 'sheet', 'concept', 'nofog', 'foes')):
            continue
        pose = f.stem.split('-')[3]
        row = {'map': m, 'round': rd.name, 'pose': pose, 'game': measure(f)}
        c = VIEWS / f'{m}_{pose}.jpg'
        if c.exists():
            row['concept'] = measure(c)
        rows.append(row)
        lines.append(f"{m} {rd.name:4} {pose:6} 游戏 {fmt(row['game'])} | 概念 {fmt(row['concept']) if 'concept' in row else '—'}")

OUT.mkdir(parents=True, exist_ok=True)
(OUT / 'palette.json').write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding='utf-8')
(OUT / 'palette.txt').write_text('底 / 辅 / 点缀（占场景像素 %）、平均彩度、平均明度、[点缀色按色相]\n' + '\n'.join(lines) + '\n', encoding='utf-8')
print(f'{len(rows)} poses -> {OUT / "palette.txt"}')
