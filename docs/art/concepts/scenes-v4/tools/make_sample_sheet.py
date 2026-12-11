"""实机样片的对照页：sample/raw/*.png（sample-lab.html 拍的实机画面）→ sample/<图>_compare.jpg、sample/<图>_views.jpg。

  <图>_compare.jpg   概念图 | 实机（同机位）| 实机（这张图的规则那一刻），下面是实机主视觉原尺寸
  <图>_views.jpg     实机六个机位，每张一句说明

用法（仓库根目录）：python docs/art/concepts/scenes-v4/tools/make_sample_sheet.py 4-A 2-1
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

# 图 → 标题、一句话（含实测的显卡耗时）、对照行的第三格（实机截图名、标题、说明）、六个机位
SHEETS: dict[str, dict] = {
    '4-A': {
        'title': '4-A 虎座 · 实机样片',
        'line': '只搭那一个画面，不接玩法。程序化几何 + 画布贴图，没有新模型；集成显卡上 1080p 每帧显卡耗时约 11.7 ms。',
        'third': ('4-A_key_bolt', '实机 · 劈雷那一帧', '紫雷劈在鼓外的缺口里，倒影里也有。'),
        'views': [
            ('4-A_key_countdown', '倒数', '鼓沿那一圈铜钉一颗颗亮过去（紫色的点），亮满一圈就落雷。'),
            ('4-A_key_ring', '水环', '雷打在鼓上，电顺着四条虎腿下来，从爪底下推出一圈圈贴着水面的电光。'),
            ('4-A_paw', '左前爪 · 趾缝', '四根拱起来的趾，趾尖扣着包铜的趾甲；钉帽是能站的掩体。'),
            ('4-A_hole', '鼓脐 · 音孔光柱', '鼓肚子正中的音孔漏下一根暖光，落在水上一块亮斑。'),
            ('4-A_up', '抬头', '整片天是鼓的肚子：朱漆、描金的同心环和如意云。'),
            ('4-A_chain', '后爪 · 虎尾', '虎尾在两条后腿之间拱出水面，后面是雷暴的缺口。'),
        ],
    },
    '2-1': {
        'title': '2-1 浪谷 · 实机样片',
        'line': '只搭那一个画面，不接玩法。冰是两层：外层半透明、里层不透明的冰芯；没有新模型（船是程序化放样的）；集成显卡上 1080p 每帧显卡耗时约 12.7 ms。',
        'third': ('2-1_shadow', '实机 · 冰里有影', '怪出来之前，冰里先有一团影子游过来（左边那团深影）。'),
        'views': [
            ('2-1_ship', '冰里的船', '一整条帆船斜着悬在浪里，鱼群、泼出来的货箱冻在它周围。'),
            ('2-1_shadow', '冰里有影', '鲛人的影子在冰面里头游过来，越来越大、越来越近。'),
            ('2-1_trough', '顺着谷底看', '两道冻浪夹着谷底；北面那道卷过来，南面那道矮一些。'),
            ('2-1_rain', '冻住的雨、冻住的闪电', '半空里一根根冰针；西边一道闪电冻成通天的白树。'),
            ('2-1_lip', '浪唇底下抬头', '浪唇冻成白色的碎花，底下垂着冰溜子。'),
            ('2-1_key_nopost', '主视觉 · 后期关', '同一帧，不开出图后期：看光和颜色有多少是后期给的。'),
        ],
    },
}


def make(m: str) -> None:
    cfg = SHEETS[m]
    W = 1536
    concept = Image.open(HERE / 'raw' / f'{m}_v1.png')
    key = Image.open(RAW / f'{m}_key.png')
    third, third_title, third_line = cfg['third']
    cols = columns(W, [
        [('概念图', 28, True, TITLE), ('出图模型画的，不是实机。', 22, False, INK_TEXT)],
        [('实机 · 同机位', 28, True, TITLE), ('sample-lab.html，和第四章进游戏同一套光、出图后期。', 22, False, INK_TEXT)],
        [(third_title, 28, True, TITLE), (third_line, 22, False, INK_TEXT)],
    ])
    w3 = W // 3
    row = Image.new('RGB', (W, round(w3 * 1024 / 1536)), BG)
    for i, im in enumerate([concept, key, Image.open(RAW / f'{third}.png')]):
        row.paste(fit(im, w3), (i * w3, 0))
    head = bar(W, [(cfg['title'], 40, True, TITLE), (cfg['line'], 24, False, INK_TEXT)])
    stack([head, row, cols, fit(key, W), bar(W, [('实机 · 主视觉（原尺寸）', 26, True, TITLE)])], W).save(OUT / f'{m}_compare.jpg', quality=88)
    print(f'sample/{m}_compare.jpg')

    tw = W // 2
    tiles = []
    for name, title, line in cfg['views']:
        tiles.append(stack([fit(Image.open(RAW / f'{name}.png'), tw), bar(tw, [(title, 26, True, TITLE), (line, 20, False, DIM)], 18)], tw))
    th = max(t.height for t in tiles)
    sheet = Image.new('RGB', (W, th * 3), BG)
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % 2) * tw, (i // 2) * th))
    stack([bar(W, [(f'{cfg["title"]} · 六个机位', 34, True, TITLE)]), sheet], W).save(OUT / f'{m}_views.jpg', quality=88)
    print(f'sample/{m}_views.jpg')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    for m in sys.argv[1:] or list(SHEETS):
        make(m)
