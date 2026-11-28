"""白模回补用的对照页：每张图一页，每个机位一行——左边现在的白模（同机位、不带标注），右边构图概念图。
用户 2026-11-27：「你的白模都没建完善好」——构图概念图是白模渲染图生图出来的，图里多出的体块（墙、楼、塔、台地、树、摊棚）
要回补进白模；概念图里每一个体块都要在白模的同一屏幕位置上对上，白模对齐了才往下做光影 / 特效 / 细节 / 换件。

用法（仓库根目录；开发服务器要开着）：
  node scripts/desert/whitebox-shots.mjs 5199 <截图目录> <图>          出 <图>_<机位>_plain.jpg
  python docs/art/concepts/ch1-routes/tools/make_whitebox_pairs.py <截图目录> [图...]
输出 <截图目录>/<图>_wb_vs_concept.jpg（每行 640 × 427 两张）。
"""
import os
import sys

from PIL import Image

V = "docs/art/concepts/ch1-routes/views"
VIEWS = {
    '1-1': ['spawn', 's1', 's2', 's3', 's4', 'exit'], '1-2': ['spawn', 's1', 's2', 's3', 's4', 'exit'],
    '1-3': ['spawn', 's1', 's2', 's3', 's4', 'exit'], '1-4': ['spawn', 'sB', 'exit'], '1-A': ['spawn', 's1', 's2', 's3', 's4', 'exit'],
}


def main() -> None:
    src = sys.argv[1]
    only = sys.argv[2:]
    for m, vs in VIEWS.items():
        if only and m not in only:
            continue
        o = Image.new('RGB', (1290, 436 * len(vs)), (20, 20, 20))
        for i, v in enumerate(vs):
            a, b = os.path.join(src, f"{m}_{v}_plain.jpg"), f"{V}/{m}_{v}.jpg"
            if os.path.exists(a):
                o.paste(Image.open(a).convert('RGB').resize((640, 427)), (0, i * 436))
            o.paste(Image.open(b).convert('RGB').resize((640, 427)), (650, i * 436))
        o.save(os.path.join(src, f"{m}_wb_vs_concept.jpg"), quality=84)
        print(m)


if __name__ == "__main__":
    main()
