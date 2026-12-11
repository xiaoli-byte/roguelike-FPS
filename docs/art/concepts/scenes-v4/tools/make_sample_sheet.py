"""实机样片的对照页：sample/raw/*.png（drum-lab.html 拍的实机画面）→ sample/*.jpg。

  sample/4-A_compare.jpg   概念图 | 实机（同机位）| 实机（劈雷那一帧）
  sample/4-A_views.jpg     实机六个机位，每张一句说明

用法（仓库根目录）：python docs/art/concepts/scenes-v4/tools/make_sample_sheet.py
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_sheets import BG, DIM, TEXT as INK_TEXT, TITLE, bar, columns, fit, stack  # noqa: E402

HERE = Path(__file__).resolve().parent.parent
RAW = HERE / 'sample' / 'raw'
OUT = HERE / 'sample'

VIEWS = [
    ('4-A_key_countdown', '倒数', '鼓沿那一圈铜钉一颗颗亮过去（紫色的点），亮满一圈就落雷。'),
    ('4-A_key_ring', '水环', '雷打在鼓上，电顺着四条虎腿下来，从爪底下推出一圈圈贴着水面的电光。'),
    ('4-A_paw', '左前爪 · 趾缝', '四根拱起来的趾，趾尖扣着包铜的趾甲；钉帽是能站的掩体。'),
    ('4-A_hole', '鼓脐 · 音孔光柱', '鼓肚子正中的音孔漏下一根暖光，落在水上一块亮斑。'),
    ('4-A_up', '抬头', '整片天是鼓的肚子：朱漆、描金的同心环和如意云。'),
    ('4-A_chain', '后爪 · 虎尾', '虎尾在两条后腿之间拱出水面，后面是雷暴的缺口。'),
]


def main() -> None:
    W = 1536
    concept = Image.open(HERE / 'raw' / '4-A_v1.png')
    key, bolt = Image.open(RAW / '4-A_key.png'), Image.open(RAW / '4-A_key_bolt.png')
    cols = columns(W, [
        [('概念图', 28, True, TITLE), ('出图模型画的，不是实机。', 22, False, INK_TEXT)],
        [('实机 · 同机位', 28, True, TITLE), ('drum-lab.html，和第四章进游戏同一套光、雷暴、出图后期。', 22, False, INK_TEXT)],
        [('实机 · 劈雷那一帧', 28, True, TITLE), ('紫雷劈在鼓外的缺口里，倒影里也有。', 22, False, INK_TEXT)],
    ])
    w3 = W // 3
    row = Image.new('RGB', (W, round(w3 * 1024 / 1536)), BG)
    for i, im in enumerate([concept, key, bolt]):
        row.paste(fit(im, w3), (i * w3, 0))
    head = bar(W, [('4-A 虎座 · 实机样片', 40, True, TITLE),
                   ('只搭那一个画面，不接玩法。程序化几何 + 画布贴图，没有新模型；集成显卡上 1080p 每帧显卡耗时约 11.7 ms。', 24, False, INK_TEXT)])
    big = fit(key, W)
    stack([head, row, cols, big, bar(W, [('实机 · 主视觉（原尺寸）', 26, True, TITLE)])], W).save(OUT / '4-A_compare.jpg', quality=88)
    print('sample/4-A_compare.jpg')

    tw = W // 2
    tiles = []
    for name, title, line in VIEWS:
        tiles.append(stack([fit(Image.open(RAW / f'{name}.png'), tw), bar(tw, [(title, 26, True, TITLE), (line, 20, False, DIM)], 18)], tw))
    th = max(t.height for t in tiles)
    sheet = Image.new('RGB', (W, th * 3), BG)
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % 2) * tw, (i // 2) * th))
    stack([bar(W, [('4-A 虎座 · 实机样片 · 六个机位', 34, True, TITLE)]), sheet], W).save(OUT / '4-A_views.jpg', quality=88)
    print('sample/4-A_views.jpg')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
