"""放大对比页：同一机位的构图概念图和游戏画面各裁一块（分数坐标 x0, y0, x1, y1），放大并排——看细节用（造型、材质贴图、颜色、细节件）。
用户 2026-11-27：「该放大对比就进行放大对比，细节很重要」。缩略拼图（make_game_sheets.py）只能看大块面和明度。

用法（仓库根目录）：
  python docs/art/concepts/ch1-routes/tools/make_zoom_sheets.py <游戏截图目录，如 game/v11> <输出目录> [图...]
裁哪几块写在下面的 ZOOMS 里：(机位, 说明, 概念图裁框, 游戏画面裁框)。输出 <输出目录>/<图>_zoom.jpg。
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_whitebox_sheets import BG, DIM, INK, font  # noqa: E402

HERE = Path(__file__).resolve().parent.parent
Box = tuple[float, float, float, float]

ZOOMS: dict[str, list[tuple[str, str, Box, Box]]] = {
    "1-1": [
        ("spawn", "门框 + 墙 + 营地", (0.0, 0.1, 0.62, 0.62), (0.3, 0.05, 0.75, 0.55)),
        ("s1", "近景地面", (0.0, 0.55, 0.5, 1.0), (0.0, 0.5, 0.5, 1.0)),
        ("s3", "烽燧", (0.05, 0.0, 0.5, 0.6), (0.3, 0.3, 0.75, 0.85)),
        ("s4", "营地", (0.1, 0.3, 0.9, 0.75), (0.2, 0.35, 1.0, 0.8)),
    ],
    "1-2": [
        ("spawn", "左侧岩壁 + 远处", (0.0, 0.0, 0.6, 0.6), (0.0, 0.0, 0.6, 0.6)),
        ("s1", "岩岛 + 土坯残墩", (0.3, 0.25, 1.0, 0.75), (0.4, 0.3, 1.0, 0.8)),
        ("s3", "白塔 + 广场", (0.2, 0.15, 0.9, 0.7), (0.2, 0.2, 0.9, 0.75)),
        ("s4", "岩拱 + 残墩", (0.3, 0.2, 1.0, 0.8), (0.3, 0.2, 1.0, 0.8)),
    ],
    "1-3": [
        ("s1", "残门楼 + 城", (0.0, 0.1, 1.0, 0.65), (0.0, 0.2, 1.0, 0.75)),
        ("s2", "街两侧的楼", (0.05, 0.05, 0.95, 0.6), (0.1, 0.1, 0.9, 0.6)),
        ("s3", "井亭 + 集市", (0.15, 0.3, 0.85, 0.75), (0.2, 0.25, 0.8, 0.65)),
        ("s4", "坐像殿 + 前庭", (0.3, 0.1, 1.0, 0.75), (0.4, 0.2, 1.0, 0.8)),
    ],
    "1-4": [
        ("spawn", "泉 + 阁 + 沙山", (0.1, 0.15, 0.9, 0.75), (0.2, 0.15, 0.95, 0.75)),
        ("sB", "月泉阁 + 白杨", (0.3, 0.15, 1.0, 0.75), (0.4, 0.2, 1.0, 0.75)),
        ("exit", "长廊", (0.2, 0.0, 1.0, 0.8), (0.2, 0.0, 1.0, 0.8)),
    ],
    "1-A": [
        ("spawn", "门框里的千佛崖", (0.0, 0.1, 1.0, 0.65), (0.0, 0.1, 1.0, 0.6)),
        ("s1", "崖 + 九层楼 + 驼队", (0.0, 0.2, 0.8, 0.75), (0.0, 0.2, 0.8, 0.7)),
        ("s2", "九层楼立面", (0.35, 0.15, 1.0, 0.75), (0.4, 0.2, 1.0, 0.75)),
        ("s3", "窟檐 + 崖面佛龛", (0.2, 0.1, 1.0, 0.75), (0.2, 0.1, 1.0, 0.8)),
        ("s4", "塔院", (0.0, 0.1, 1.0, 0.8), (0.0, 0.2, 1.0, 0.85)),
    ],
}


def shot(folder: Path, m: str, v: str) -> Path | None:
    for p in sorted(folder.glob(f"{m}-*.jpg")):
        if p.stem.endswith("-gray") or "sheet" in p.stem:
            continue
        key = re.match(rf"{re.escape(m)}-\d+-([A-Za-z0-9]+)", p.stem)
        if key and key.group(1) == v:
            return p
    return None


def crop(path: Path, box: Box, w: int, h: int) -> Image.Image:
    im = Image.open(path).convert("RGB")
    x0, y0, x1, y1 = box
    c = im.crop((int(x0 * im.width), int(y0 * im.height), int(x1 * im.width), int(y1 * im.height)))
    # 等比放到 w 宽，高不超过 h（超过就按高）
    s = min(w / c.width, h / c.height)
    c = c.resize((max(1, int(c.width * s)), max(1, int(c.height * s))), Image.LANCZOS)
    out = Image.new("RGB", (w, h), (12, 12, 14))
    out.paste(c, ((w - c.width) // 2, (h - c.height) // 2))
    return out


def main() -> None:
    game = HERE / sys.argv[1]
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    only = sys.argv[3:]
    W, H, PAD, HEAD = 760, 430, 10, 30
    for m, rows in ZOOMS.items():
        if only and m not in only:
            continue
        sheet = Image.new("RGB", (W * 2 + PAD * 3, (H + HEAD + PAD) * len(rows) + PAD), BG)
        d = ImageDraw.Draw(sheet)
        for i, (v, note, cb, gb) in enumerate(rows):
            y = PAD + i * (H + HEAD + PAD)
            concept, g = HERE / "views" / f"{m}_{v}.jpg", shot(game, m, v)
            d.text((PAD, y + 4), f"{m} {v} · {note} · 概念图", font=font(18), fill=INK)
            d.text((PAD * 2 + W, y + 4), f"游戏（{game.name}）", font=font(18), fill=DIM)
            if concept.exists():
                sheet.paste(crop(concept, cb, W, H), (PAD, y + HEAD))
            if g:
                sheet.paste(crop(g, gb, W, H), (PAD * 2 + W, y + HEAD))
        dst = out / f"{m}_zoom.jpg"
        sheet.save(dst, quality=88)
        print(dst.name, sheet.size)


if __name__ == "__main__":
    main()
