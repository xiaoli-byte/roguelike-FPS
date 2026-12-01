"""房间链的平面图（配合 scripts/desert/rooms-audit.mjs）。

    node scripts/desert/rooms-audit.mjs 1-1 --seeds 7          # 先出 docs/art/rooms-audit/1-1-7.json
    python scripts/desert/rooms_plan.py docs/art/rooms-audit   # 每份 json 画一张全图 + 每间战斗房一张放大图

图例：浅沙色 = 能走的地面，深褐 = 岩壁，中褐 = 房间里的岩墩 / 台子（地形）；
黑褐实心 = 全身掩体（≥ 1.9 m），橙色 = 半身掩体，浅灰 = 矮件；
绿色半透明 = 触发区（人站进去就开打），红线 = 入口结界，金线 = 出口结界，蓝虚线 = 主线；
品红点 = 开打点（从入口走最短路第一次踩进触发区的地方），十字 = 场地点（清场宝箱），
小圆点 = 刷怪站位（红 正面 / 橙 侧袭 / 蓝 远程 / 紫 狙击 / 青 炮手 / 绿 辅助），紫三角 = 怪的入场点，金星 = 金色裂缝，青方 = 补给站。
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROLE = {0: (120, 120, 120), 1: (214, 48, 49), 2: (230, 126, 34), 3: (41, 128, 185), 4: (142, 68, 173), 5: (22, 160, 133), 6: (39, 174, 96)}


def font(size: int) -> ImageFont.ImageFont:
    for name in ("C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"):
        if Path(name).exists():
            return ImageFont.truetype(name, size)
    return ImageFont.load_default()


def rect(at, size, rot_deg, kind):
    if kind == "cyl":
        r = size[0]
        return [(at[0] + math.cos(a) * r, at[1] + math.sin(a) * r) for a in [k * math.pi / 6 for k in range(12)]]
    a = math.radians(rot_deg)
    c, s = math.cos(a), math.sin(a)
    hx, hz = size[0] / 2, size[1] / 2
    # 体块本地 X = (cos, −sin)，本地 Z = (sin, cos)
    return [(at[0] + lx * c + lz * s, at[1] - lx * s + lz * c) for lx, lz in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz))]


def draw(data: dict, box, scale: float, title: str, notes: list[str] | None = None) -> Image.Image:
    x0, z0, x1, z1 = box
    W, H = int((x1 - x0) * scale), int((z1 - z0) * scale)
    pad = 0 if notes is None else 22 * (len(notes) + 2)
    im = Image.new("RGB", (W, H + pad), (40, 32, 26))
    cell = data["cell"]
    rows = data["rows"]
    px = im.load()
    for j in range(H):
        iz = int(round((z0 + j / scale) / cell))
        if iz < 0 or iz >= len(rows):
            continue
        row = rows[iz]
        for i in range(W):
            ix = int(round((x0 + i / scale) / cell))
            if ix < 0 or ix >= len(row):
                continue
            px[i, j] = (217, 199, 163) if row[ix] == "1" else (150, 118, 84) if row[ix] == "2" else (91, 70, 54)
    P = lambda p: ((p[0] - x0) * scale, (p[1] - z0) * scale)
    over = Image.new("RGBA", im.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(over)
    # 房间里走不上去的地形（岩墩、台子）涂中褐：轮廓里但不是地面也不是体块
    for f in data["fights"]:
        if f.get("zone"):
            od.polygon([P(p) for p in f["zone"]], fill=(46, 204, 113, 58), outline=(30, 160, 80, 255))
        else:
            c, r = P(f["center"]), f["trigger"] * scale
            od.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=(46, 204, 113, 40), outline=(30, 160, 80, 255))
    im = Image.alpha_composite(im.convert("RGBA"), over).convert("RGB")
    d = ImageDraw.Draw(im)
    for r in data["rooms"]:
        d.line([P(p) for p in r["outline"]] + [P(r["outline"][0])], fill=(60, 44, 32), width=1)
    for b in data["blocks"]:
        col = (61, 43, 31) if b["h"] >= 1.9 else (201, 122, 40) if b["h"] >= 0.8 else (176, 170, 160)
        d.polygon([P(p) for p in rect(b["at"], b["size"], b["rot"], b["kind"])], fill=col, outline=(30, 22, 16))
    lane = [data["spawn"]] + data["lane"] + [data["exit"]]
    for a, b in zip(lane, lane[1:]):
        n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 1.6))
        for k in range(0, n, 2):
            p, q = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n]
            d.line([P(p), P(q)], fill=(52, 120, 220), width=max(1, int(scale / 5)))
    for g in data["gates"]:
        if not any(r["index"] == g["room"] and r["title"] for r in data["rooms"]):
            continue
        nx, nz = -g["dir"][1], g["dir"][0]
        h = g["width"] / 2
        d.line([P([g["at"][0] - nx * h, g["at"][1] - nz * h]), P([g["at"][0] + nx * h, g["at"][1] + nz * h])],
               fill=(220, 40, 40) if g["side"] == "in" else (240, 190, 40), width=max(2, int(scale / 2.5)))
    s = max(2.0, scale * 0.45)
    for f in data["fights"]:
        c = P(f["center"])
        d.line([c[0] - s * 1.6, c[1], c[0] + s * 1.6, c[1]], fill=(0, 0, 0), width=2)
        d.line([c[0], c[1] - s * 1.6, c[0], c[1] + s * 1.6], fill=(0, 0, 0), width=2)
        for a in f["anchors"]:
            p = P(a["at"])
            d.ellipse([p[0] - s, p[1] - s, p[0] + s, p[1] + s], fill=ROLE.get(a["role"], ROLE[0]), outline=(255, 255, 255))
        for e in f["entries"]:
            p = P(e)
            d.polygon([(p[0], p[1] - s * 1.4), (p[0] - s * 1.2, p[1] + s), (p[0] + s * 1.2, p[1] + s)], fill=(155, 60, 200), outline=(255, 255, 255))
        p = P(f["first"])
        d.ellipse([p[0] - s * 1.3, p[1] - s * 1.3, p[0] + s * 1.3, p[1] + s * 1.3], fill=(255, 0, 170), outline=(255, 255, 255))
    if data.get("crack"):
        p = P(data["crack"]["at"])
        d.regular_polygon((p[0], p[1], s * 2.2), 5, fill=(255, 205, 60), outline=(120, 80, 0))
    if data.get("camp"):
        p = P(data["camp"]["at"])
        d.rectangle([p[0] - s * 1.5, p[1] - s * 1.5, p[0] + s * 1.5, p[1] + s * 1.5], fill=(40, 200, 220), outline=(0, 70, 90))
    for p0, col in ((data["spawn"], (60, 220, 90)), (data["exit"], (255, 255, 255))):
        p = P(p0)
        d.ellipse([p[0] - s * 1.5, p[1] - s * 1.5, p[0] + s * 1.5, p[1] + s * 1.5], fill=col, outline=(0, 0, 0))
    f14 = font(max(12, int(scale * 2.2)) if notes is None else 16)
    if notes is None:
        for r in data["rooms"]:
            p = P(r["center"])
            label = r["title"] or r["name"]
            d.text((p[0] - len(label) * 6, p[1] - 9), label, fill=(20, 12, 6), font=f14, stroke_width=2, stroke_fill=(255, 250, 235))
    # 比例尺 10 m
    d.line([(12, H - 14), (12 + 10 * scale, H - 14)], fill=(255, 255, 255), width=3)
    d.text((14 + 10 * scale, H - 24), "10 m", fill=(255, 255, 255), font=font(13))
    d.text((10, 6), title, fill=(255, 255, 255), font=font(17), stroke_width=2, stroke_fill=(0, 0, 0))
    if notes is not None:
        y = H + 8
        for line in notes:
            d.text((10, y), line, fill=(255, 220, 200) if line.startswith("!") else (235, 230, 220), font=font(15))
            y += 22
    return im


def main(folder: Path) -> None:
    for src in sorted(folder.glob("*.json")):
        data = json.loads(src.read_text(encoding="utf-8"))
        W, D = data["size"]
        name = f"{data['id']}-{data['seed']}"
        draw(data, (0, 0, W, D), 4, f"{data['id']} 种子 {data['seed']} · {W} × {D} m · {data['theme']}").save(folder / f"{name}.png")
        for k, f in enumerate(data["fights"], 1):
            x0, z0, x1, z1 = f["bbox"]
            notes = [
                f"{f['room']}「{f['title']}」 {f['area']} m² · 触发区 {round(f['triggerShare'] * 100)}% · 进门 {f['triggerDepth']} m 开打（入口结界在身后 {f['sealBehind']} m）",
                f"掩体 全身 {f['coverFull']} / 半身 {f['coverHalf']}（{f['areaPerCover']} m²/件）· 开打点最近掩体 {f['nearCover']} m、全身 {f['nearFull']} m · 最近刷怪站位 {f['nearAnchor']} m · 最近入场点 {f['nearEntry']} m",
                f"通视 {round(f['openSight'] * 100)}%（相隔 12 m 以上的点对里互相看得见的占比）· 最长视线 {f['longestSight']} m",
            ] + [f"! {t}" for t in f["issues"]]
            draw(data, (x0 - 4, z0 - 2, x1 + 4, z1 + 2), 13, f"{data['id']} 种子 {data['seed']} · 第 {k} 场", notes).save(folder / f"{name}-{k}.png")
        print(name, len(data["fights"]), "间")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "docs/art/rooms-audit"))
