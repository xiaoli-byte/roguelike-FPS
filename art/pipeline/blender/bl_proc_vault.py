"""Procedural chapter-1 room-chain props (headless Blender): 鎏金瓮 and 长明灯 for the gold-crack challenge rooms, and the
坎儿井竖井口 for the karez room (karez_shaft, see its section below).

2026-12-08: first made with Hunyuan3D-Omni + four-view projection texturing, but every vertical detail (hanging rings,
beast-mask lugs, lotus petals, octagon edges) ghosted — the four AI-drawn views never place them at the same angle, so
two projections blended at 45° doubled them (user: 「有穿帮」). Both props are solids of revolution / prisms, which is
exactly what a code recipe models cleanly, so they are lathed here and their atlas is painted in UV space.

  gilded_urn  1.05 m wide, 1.3 m tall: hammered gilt-bronze jar, two raised ribs on the shoulder and one round the belly,
              rolled lip, domed lid, pearl knob; verdigris near the foot and in the grooves.
  tomb_lamp   1.15 m wide, 1.85 m tall: square sandstone plinth with a chamfer, octagonal column with mouldings, round
              dark-bronze oil bowl with two raised rings, rolled rim and a soot-stained inside (the flame is a game effect).

Lathe: a profile of (radius, z, hard) points from the bottom axis to the top axis, revolved in `sides` steps. Smooth lathes
use per-vertex normals round the axis; prisms (sides 4 / 8) use the profile as the apothem and flat normals per face.
UV: u round the axis, v along the profile's arc length inside the part's atlas rect.
"""
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from bl_common import args  # noqa: E402
from bl_proc_common import Atlas, Geo, export_asset, hexc  # noqa: E402

P = args()


# ───────────────────────────── lathe ─────────────────────────────

def arc_fractions(prof) -> np.ndarray:
    pts = np.array([(r, z) for r, z, _ in prof])
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    acc = np.r_[0, np.cumsum(seg)]
    return acc / acc[-1]


def lathe(g: Geo, prof, sides: int, rect, prism: bool = False, offset: float = 0.0, R=None, T=(0.0, 0.0, 0.0),
          wob=None) -> None:
    """Revolve prof [(r or apothem, z, hard)] about z. Faces wind CCW seen from outside (normal = around × profile).
    R / T place the result (rotation matrix, translation); wob(theta, z) scales the radius (irregular mounds, rocks)."""
    Rm = np.eye(3) if R is None else np.asarray(R, float)
    Tv = np.asarray(T, float)
    gv, gface = g.v, g.face

    class _G:  # place every vertex / normal through R, T
        @staticmethod
        def v(p):
            return gv(Rm @ np.asarray(p, float) + Tv)

        @staticmethod
        def face(idx, uvs, normals):
            gface(idx, uvs, [Rm @ np.asarray(n, float) for n in normals])

    g = _G
    u0, v0, u1, v1 = rect
    vs = arc_fractions(prof)
    n = len(prof)
    k_r = 1.0 / math.cos(math.pi / sides) if prism else 1.0  # apothem → vertex radius
    # outward 2D normal of each profile segment: (dz, -dr)
    seg_n = []
    for i in range(n - 1):
        dr, dz = prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]
        L = math.hypot(dr, dz) or 1.0
        seg_n.append((dz / L, -dr / L))

    def pnorm(i: int, seg: int):
        """2D normal at profile point i used by segment seg (hard points keep the segment's own normal)."""
        if prof[i][2] or i == 0 or i == n - 1:
            return seg_n[seg]
        a, b = seg_n[i - 1], seg_n[i]
        x, y = a[0] + b[0], a[1] + b[1]
        L = math.hypot(x, y) or 1.0
        return (x / L, y / L)

    ang = [offset + 2 * math.pi * k / sides for k in range(sides + 1)]
    rings = []
    for i, (r, z, _) in enumerate(prof):
        if r <= 1e-6:
            c = g.v((0.0, 0.0, z))
            rings.append([c] * (sides + 1))
        else:
            ring = [g.v((r * k_r * (wob(a, z) if wob else 1) * math.cos(a), r * k_r * (wob(a, z) if wob else 1) * math.sin(a), z))
                    for a in ang[:sides]]
            rings.append(ring + [ring[0]])
    for i in range(n - 1):
        va, vb = v0 + (v1 - v0) * vs[i], v0 + (v1 - v0) * vs[i + 1]
        na, nb = pnorm(i, i), pnorm(i + 1, i)
        for k in range(sides):
            ua, ub = u0 + (u1 - u0) * k / sides, u0 + (u1 - u0) * (k + 1) / sides
            a, b = rings[i][k], rings[i][k + 1]
            c, d = rings[i + 1][k + 1], rings[i + 1][k]
            if prism:
                th = (ang[k] + ang[k + 1]) / 2
                nn = [(na[0] * math.cos(th), na[0] * math.sin(th), na[1]), (na[0] * math.cos(th), na[0] * math.sin(th), na[1]),
                      (nb[0] * math.cos(th), nb[0] * math.sin(th), nb[1]), (nb[0] * math.cos(th), nb[0] * math.sin(th), nb[1])]
            else:
                ta, tb = ang[k], ang[k + 1]
                nn = [(na[0] * math.cos(ta), na[0] * math.sin(ta), na[1]), (na[0] * math.cos(tb), na[0] * math.sin(tb), na[1]),
                      (nb[0] * math.cos(tb), nb[0] * math.sin(tb), nb[1]), (nb[0] * math.cos(ta), nb[0] * math.sin(ta), nb[1])]
            uv = [(ua, va), (ub, va), (ub, vb), (ua, vb)]
            if a == b:  # bottom axis: triangle
                g.face((a, c, d), [uv[0], uv[2], uv[3]], [nn[0], nn[2], nn[3]])
            elif c == d:  # top axis
                g.face((a, b, c), [uv[0], uv[1], uv[2]], [nn[0], nn[1], nn[2]])
            else:
                g.face((a, b, c, d), uv, nn)


def curve(f, z0: float, z1: float, steps: int):
    return [(f(z0 + (z1 - z0) * i / steps), z0 + (z1 - z0) * i / steps, False) for i in range(steps + 1)]


def bump(z: float, at: float, w: float, h: float) -> float:
    return h * math.exp(-((z - at) / w) ** 2)


# ───────────────────────────── 鎏金瓮 ─────────────────────────────

URN_RIBS = (0.80, 0.85, 0.50)  # two shoulder ribs, one belly rib (z, m)


def urn_profile(fine: int):
    def belly(z: float) -> float:
        zc, a, rmax, p = 0.50, 0.46, 0.505, 2.3
        q = min(1.0, abs((z - zc) / a))
        r = rmax * (1 - q ** p) ** (1 / p)
        r = max(r, 0.255)
        return r + sum(bump(z, rz, 0.012, 0.016) for rz in URN_RIBS)

    prof = [(0.0, 0.0, True), (0.33, 0.0, True), (0.345, 0.012, False), (0.35, 0.03, False), (0.35, 0.085, True),
            (0.33, 0.1, True), (0.3, 0.11, True)]
    prof += curve(belly, 0.12, 0.93, fine)[1:]
    prof += [(0.255, 0.97, True), (0.255, 1.02, True), (0.272, 1.03, False), (0.29, 1.05, False), (0.292, 1.075, False),
             (0.275, 1.095, True), (0.265, 1.1, True)]
    # domed lid (0.1 m high), then a pearl knob (r 0.055) whose top is the 1.3 m mark
    prof += [(0.265 * math.cos(t), 1.1 + 0.1 * math.sin(t), False) for t in np.linspace(0.05, 1.22, 7)]
    knob_c, kr = 1.245, 0.055
    prof += [(0.03, 1.197, True)]
    for t in np.linspace(math.asin((1.197 - knob_c) / kr), math.pi / 2, 9):
        prof.append((max(0.0, kr * math.cos(t)), knob_c + kr * math.sin(t), False))
    prof[-1] = (0.0, prof[-1][1], True)
    return prof


URN_PROF = urn_profile(46)
URN_V = arc_fractions(URN_PROF)
URN_RECT = (0.0, 0.0, 1.0, 1.0)


def gilded_urn(lod: int, rng) -> Geo:
    g = Geo()
    lathe(g, URN_PROF, 48, URN_RECT)
    return g


def tile_noise(h: int, w: int, cy: int, cx: int, rng) -> np.ndarray:
    """Value noise that wraps in u (the lathe seam)."""
    grid = rng.uniform(0, 1, (cy + 1, cx + 1))
    grid[:, cx] = grid[:, 0]
    ys, xs = np.linspace(0, cy, h, endpoint=False), np.linspace(0, cx, w, endpoint=False)
    y0, x0 = ys.astype(int), xs.astype(int)
    fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a, b = grid[y0][:, x0], grid[y0][:, x0 + 1]
    c, d = grid[y0 + 1][:, x0], grid[y0 + 1][:, x0 + 1]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy


def z_of_v(prof, vs, t: np.ndarray) -> np.ndarray:
    return np.interp(t, vs, np.array([p[1] for p in prof]))


def r_of_v(prof, vs, t: np.ndarray) -> np.ndarray:
    return np.interp(t, vs, np.array([p[0] for p in prof]))


def profile_nz(prof, vs, t: np.ndarray) -> np.ndarray:
    """Vertical component of the outward surface normal along the profile (+1 faces the sky, −1 the ground)."""
    pts = np.array([(p[0], p[1]) for p in prof])
    d = np.diff(pts, axis=0)
    nz = -d[:, 0] / np.maximum(np.linalg.norm(d, axis=1), 1e-9)
    return np.interp(t, (vs[:-1] + vs[1:]) / 2, nz)


def paint_urn(atlas: Atlas, rng) -> None:
    atlas.rough = np.full_like(atlas.ao, 0.4)
    atlas.metal = np.full_like(atlas.ao, 1.0)
    sl, s, t, (w, h) = atlas.region(URN_RECT)
    z = z_of_v(URN_PROF, URN_V, t)
    # hammered gilt: big soft facets + fine dents, brighter on the ribs, darker in the grooves beside them
    ham = tile_noise(h, w, 36, 64, rng) * 0.55 + tile_noise(h, w, 110, 200, rng) * 0.45
    big = tile_noise(h, w, 6, 10, rng)
    rib = sum(np.exp(-((z - rz) / 0.01) ** 2) for rz in URN_RIBS)
    groove = sum(np.exp(-((np.abs(z - rz) - 0.02) / 0.008) ** 2) for rz in URN_RIBS)
    lip = np.exp(-((z - 1.062) / 0.018) ** 2) + np.exp(-((z - 0.06) / 0.03) ** 2)
    gold_dk, gold, gold_hi = hexc("#8a5f1c"), hexc("#c99a3c"), hexc("#f1d07a")
    k = np.clip(0.5 + (ham - 0.5) * 0.3 + (big - 0.5) * 0.3 + rib * 0.4 + lip * 0.25 - groove * 0.3, 0, 1)
    col = np.where((k < 0.5)[..., None], gold_dk + (gold - gold_dk) * (k / 0.5)[..., None],
                   gold + (gold_hi - gold) * ((k - 0.5) / 0.5)[..., None])
    # verdigris: patches climbing from the foot, and in the rib grooves
    # 铜绿只在瓮脚往上二三十厘米、零星几点在箍边的槽里（量多了像整只锈穿，竖着连成条像流痕）
    vn = tile_noise(h, w, 10, 24, rng) * 0.6 + tile_noise(h, w, 36, 80, rng) * 0.4
    foot = np.clip((0.3 - z) / 0.22, 0, 1)
    ver = np.clip((vn - 0.7 + foot * 0.32) * 5.0, 0, 1) * (z < 0.42) + np.clip((vn - 0.72) * 6.0, 0, 1) * np.clip(groove, 0, 1) * 0.8
    ver = np.clip(ver, 0, 1)
    ver_col = hexc("#3f7a66") + (hexc("#6fa58c") - hexc("#3f7a66")) * tile_noise(h, w, 40, 80, rng)[..., None]
    col = col * (1 - ver[..., None]) + ver_col * ver[..., None]
    # dirt in the neck crease
    neck = np.exp(-((z - 0.99) / 0.03) ** 2)
    col = col * (1 - 0.25 * neck[..., None])
    # 烘进底色的天光明暗（只看面朝上还是朝下，和视角、朝向无关）：游戏的风格化光照里金属没有高光，
    # 不烘的话整只瓮是一块平的橘黄；肩、盖顶朝天亮，下腹朝地暗，箍的上沿受光
    nz = profile_nz(URN_PROF, URN_V, t)
    sky = 0.78 + 0.42 * np.clip(nz, 0, 1) - 0.3 * np.clip(-nz, 0, 1)
    col = col * sky[..., None]
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.1 * ham + 0.25 * rib - 0.1 * ver
    atlas.ao[sl] = np.clip(1 - 0.35 * groove - 0.3 * neck - 0.15 * foot, 0.4, 1)
    atlas.rough[sl] = 0.32 + 0.18 * (1 - k) + 0.45 * ver
    atlas.metal[sl] = 1.0 - 0.95 * ver


# ───────────────────────────── 长明灯 ─────────────────────────────

LAMP_PLINTH = [(0.0, 0.0, True), (0.52, 0.0, True), (0.52, 0.2, True), (0.47, 0.255, True), (0.0, 0.255, True)]
LAMP_COLUMN = [(0.0, 0.255, True), (0.3, 0.255, True), (0.3, 0.33, True), (0.275, 0.345, True), (0.275, 0.375, True),
               (0.235, 0.395, True), (0.225, 0.41, True), (0.215, 1.26, True), (0.235, 1.28, True), (0.27, 1.3, True),
               (0.27, 1.34, True), (0.29, 1.36, True), (0.29, 1.42, True), (0.0, 1.42, True)]


def bowl_outer(z: float) -> float:
    t = (z - 1.47) / (1.79 - 1.47)
    r = 0.17 + (0.555 - 0.17) * math.sin(min(1.0, max(0.0, t)) * math.pi / 2) ** 0.85
    return r + bump(z, 1.66, 0.008, 0.012) + bump(z, 1.725, 0.008, 0.012)


LAMP_BOWL = ([(0.0, 1.42, True), (0.2, 1.42, True), (0.2, 1.45, True), (0.17, 1.47, True)]
             + curve(bowl_outer, 1.475, 1.79, 22)[1:]
             + [(0.565, 1.80, False), (0.57, 1.82, False), (0.56, 1.838, False), (0.54, 1.84, True), (0.525, 1.83, True)]
             + [(0.525 * math.cos(t), 1.83 - 0.17 * math.sin(t), False) for t in np.linspace(0.12, math.pi / 2 - 0.3, 9)]
             + [(0.0, 1.66, True)])
STONE_A, STONE_B, BRONZE = (0.0, 0.0, 1.0, 0.22), (0.0, 0.22, 1.0, 0.62), (0.0, 0.62, 1.0, 1.0)
PLINTH_V, COLUMN_V, BOWL_V = arc_fractions(LAMP_PLINTH), arc_fractions(LAMP_COLUMN), arc_fractions(LAMP_BOWL)


def tomb_lamp(lod: int, rng) -> Geo:
    g = Geo()
    lathe(g, LAMP_PLINTH, 4, STONE_A, prism=True, offset=math.pi / 4)
    lathe(g, LAMP_COLUMN, 8, STONE_B, prism=True, offset=math.pi / 8)
    lathe(g, LAMP_BOWL, 48, BRONZE)
    return g


def stone_fill(atlas: Atlas, rect, prof, vs, rng, faces: int) -> None:
    sl, s, t, (w, h) = atlas.region(rect)
    z = z_of_v(prof, vs, t)
    r = r_of_v(prof, vs, t)
    # 噪声格子按真实尺寸取方：u 方向是一圈周长，v 方向是轮廓弧长（不取方，石纹会被拉成竖条，像木纹）
    pts = np.array([(p[0], p[1]) for p in prof])
    arc = float(np.linalg.norm(np.diff(pts, axis=0), axis=1).sum())
    perim = 2 * faces * max(p[0] for p in prof) * math.tan(math.pi / faces)
    asp = perim / arc

    def nz(cy: int) -> np.ndarray:
        return tile_noise(h, w, cy, max(faces, int(round(cy * asp / faces)) * faces), rng)

    grain = nz(8) * 0.5 + nz(30) * 0.3 + nz(90) * 0.2
    stain = nz(4)
    # 只有竖直的面（台座四周、柱身）才有棱边提亮；顶面、斜面上 u = k/faces 是对角线，提亮会画出四条斜线
    slope = np.abs(np.diff(pts[:, 1])) / np.maximum(np.linalg.norm(np.diff(pts, axis=0), axis=1), 1e-9)
    vertical = np.interp(t, (vs[:-1] + vs[1:]) / 2, slope) > 0.8
    base, light, dark = hexc("#c4a57c"), hexc("#dcc39c"), hexc("#8d7151")
    k = np.clip(0.5 + (grain - 0.5) * 0.8 + (stain - 0.5) * 0.4, 0, 1)
    col = np.where((k < 0.5)[..., None], dark + (base - dark) * (k / 0.5)[..., None], base + (light - base) * ((k - 0.5) / 0.5)[..., None])
    # face edges a touch lighter (worn arrises), ground dirt up to 15 cm, a faint ochre wash
    edge = (np.exp(-(((s * faces) % 1 - 0.0) / 0.03) ** 2) + np.exp(-((((s * faces) % 1) - 1.0) / 0.03) ** 2)) * vertical
    dirt = np.clip((0.15 - z) / 0.15, 0, 1)
    col = col * (1 + 0.12 * edge[..., None]) * (1 - 0.3 * dirt[..., None])
    col = col * (1 - 0.06 * (r < 0.24)[..., None])  # the shaft sits in the bowl's shadow
    nz = profile_nz(prof, vs, t)  # 同瓮：烘进底色的天光明暗，顶面亮、朝下的面暗
    col = col * (0.88 + 0.22 * np.clip(nz, 0, 1) - 0.2 * np.clip(-nz, 0, 1))[..., None]
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.4 * grain + 0.2 * stain
    atlas.ao[sl] = np.clip(1 - 0.25 * dirt, 0.6, 1)
    atlas.rough[sl], atlas.metal[sl] = 0.9, 0.0


def paint_lamp(atlas: Atlas, rng) -> None:
    atlas.rough = np.full_like(atlas.ao, 0.9)
    atlas.metal = np.zeros_like(atlas.ao)
    stone_fill(atlas, STONE_A, LAMP_PLINTH, PLINTH_V, rng, 4)
    stone_fill(atlas, STONE_B, LAMP_COLUMN, COLUMN_V, rng, 8)
    # bronze bowl: dark bronze with green-brown patina, worn gold on the rings and the rolled rim, soot inside
    sl, s, t, (w, h) = atlas.region(BRONZE)
    z = z_of_v(LAMP_BOWL, BOWL_V, t)
    inner = t > BOWL_V[[i for i, p in enumerate(LAMP_BOWL) if p[1] >= 1.84][0]]
    n1 = tile_noise(h, w, 10, 30, rng) * 0.6 + tile_noise(h, w, 40, 120, rng) * 0.4
    rings = np.exp(-((z - 1.66) / 0.008) ** 2) + np.exp(-((z - 1.725) / 0.008) ** 2)
    rim = np.exp(-((z - 1.82) / 0.02) ** 2) * (~inner) + np.exp(-((z - 1.835) / 0.012) ** 2) * inner
    collar = (z < 1.47) & ~inner
    bronze, patina, worn = hexc("#4b3f31"), hexc("#4f6a58"), hexc("#b89048")
    col = bronze + (patina - bronze) * np.clip((n1 - 0.45) * 2.2, 0, 1)[..., None]
    wear = np.clip(rings * 0.9 + rim * 0.9 + collar * (0.3 + 0.2 * n1), 0, 1)  # 托口均匀磨亮（按噪声阈值会出一圈齿轮似的条纹）
    col = col * (1 - wear[..., None]) + worn * wear[..., None]
    soot = inner & (z < 1.8)
    depth = np.clip((1.8 - z) / 0.14, 0, 1)
    col = np.where(soot[..., None], col * (1 - 0.55 * depth[..., None]) + hexc("#1c1612") * 0.55 * depth[..., None], col)
    nz = profile_nz(LAMP_BOWL, BOWL_V, t)
    col = col * (0.85 + 0.35 * np.clip(nz, 0, 1) - 0.25 * np.clip(-nz, 0, 1))[..., None]
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.3 * n1 + 0.3 * rings
    atlas.ao[sl] = np.clip(1 - 0.35 * soot * depth, 0.5, 1)
    atlas.rough[sl] = np.where(soot, 0.85, 0.5 - 0.15 * wear)
    atlas.metal[sl] = np.where(soot, 0.2, 0.65 + 0.25 * wear)


# ───────────────────────────── 坎儿井竖井口 ─────────────────────────────
# 2026-12-08：Omni + 投影上色那版（v003）木柱上有发白的竖条、夯土堆上的芦席 45° 叠影，同一个毛病，改成配方。
# 尺寸沿用房间链摆件的包围盒（约 2.6 × 2.2 × 2.5 m）：膝盖高的夯土堆、井口方木框、两根立柱加顶梁、辘轳（绳圈、摇把）、
# 吊绳、皮桶、土堆脚下几块石头和一卷芦席。

def box(g: Geo, c, half, rect, rotz: float = 0.0) -> None:
    """Axis-aligned box (turned rotz about z) with flat normals; every face maps the whole rect, u along the box's longest
    in-face axis (wood grain runs along beams and posts)."""
    c = np.asarray(c, float)
    hs = np.asarray(half, float)
    cz, sz = math.cos(rotz), math.sin(rotz)
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1.0]])
    long_axis = int(np.argmax(hs))
    u0, v0, u1, v1 = rect
    for i, j, k in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):
        for s in (1.0, -1.0):
            corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)] if s > 0 else [(-1, -1), (-1, 1), (1, 1), (1, -1)]
            idx, uvs = [], []
            for a, b in corners:
                p = np.zeros(3)
                p[i], p[j], p[k] = s * hs[i], a * hs[j], b * hs[k]
                idx.append(g.v(c + Rz @ p))
                ua, vb = (a + 1) / 2, (b + 1) / 2
                if long_axis == k:
                    ua, vb = vb, ua
                uvs.append((u0 + (u1 - u0) * ua, v0 + (v1 - v0) * vb))
            nrm = np.zeros(3)
            nrm[i] = s
            g.face(idx, uvs, [Rz @ nrm] * 4)


ROT_Z_TO_X = np.array([[0, 0, 1.0], [0, 1.0, 0], [-1.0, 0, 0]])  # lathe axis (local z) → world x


def rot_z(a: float) -> np.ndarray:
    return np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1.0]])


K_EARTH, K_WOOD, K_DRUM, K_HOLE = (0.0, 0.0, 1.0, 0.45), (0.0, 0.45, 0.5, 0.75), (0.5, 0.45, 0.94, 0.6), (0.94, 0.45, 1.0, 0.6)
K_ROPE, K_BUCKET, K_STONE, K_REED = (0.5, 0.6, 0.75, 0.75), (0.75, 0.6, 1.0, 0.75), (0.0, 0.75, 0.5, 1.0), (0.5, 0.75, 1.0, 1.0)
MOUND = [(0.0, 0.0, True), (1.16, 0.0, True), (1.14, 0.08, False), (1.08, 0.24, False), (1.0, 0.4, False), (0.93, 0.52, False),
         (0.86, 0.6, False), (0.78, 0.63, False), (0.66, 0.63, True), (0.6, 0.6, True), (0.0, 0.6, True)]
MOUND_V = arc_fractions(MOUND)
MOUND_HOLE_T = MOUND_V[-2]  # 井口（方木框里那一圈）从这里往里涂黑
DRUM = [(0.0, -0.93, True), (0.04, -0.93, True), (0.04, -0.7, True), (0.11, -0.7, True), (0.11, -0.3, True), (0.135, -0.28, False),
        (0.135, 0.28, False), (0.11, 0.3, True), (0.11, 0.7, True), (0.04, 0.7, True), (0.04, 0.93, True), (0.0, 0.93, True)]
DRUM_V = arc_fractions(DRUM)
BUCKET = [(0.0, 0.7, True), (0.12, 0.7, True), (0.16, 0.98, True), (0.172, 1.0, True), (0.14, 1.0, True), (0.0, 0.97, True)]
REED = [(0.0, -0.38, True), (0.1, -0.38, True), (0.1, 0.38, True), (0.0, 0.38, True)]
ROCK = [(0.0, 0.0, True), (1.0, 0.0, True), (0.92, 0.45, True), (0.55, 0.85, True), (0.0, 0.92, True)]


def mound_wob(a: float, z: float) -> float:
    k = 1 - 0.45 * min(1.0, z / 0.63)  # 底边起伏大、顶沿规整（方木框要压得住）
    return 1 + k * (0.045 * math.sin(3 * a + 1.3) + 0.03 * math.sin(5 * a + 0.4) + 0.02 * math.sin(8 * a + 2.1))


def karez_shaft(lod: int, rng) -> Geo:
    g = Geo()
    lathe(g, MOUND, 40, K_EARTH, wob=mound_wob)
    # 井口方木框：四根方木压在土堆顶上
    for c, h in (((0, 0.53, 0.68), (0.62, 0.09, 0.08)), ((0, -0.53, 0.68), (0.62, 0.09, 0.08)),
                 ((0.53, 0, 0.68), (0.09, 0.44, 0.08)), ((-0.53, 0, 0.68), (0.09, 0.44, 0.08))):
        box(g, c, h, K_WOOD)
    # 井口：一块黑板正好填满方木框里的方口（土堆顶是圆的，涂黑的圆和方口对不齐）
    box(g, (0, 0, 0.605), (0.46, 0.46, 0.004), K_HOLE)
    # 立柱 + 顶梁
    for x in (-0.8, 0.8):
        box(g, (x, 0, 1.32), (0.085, 0.085, 0.78), K_WOOD)
    box(g, (0, 0, 2.135), (0.96, 0.09, 0.075), K_WOOD)
    # 辘轳：轴穿过两根立柱，中段一圈绳；外侧摇把
    lathe(g, DRUM, 16, K_DRUM, R=ROT_Z_TO_X, T=(0, 0, 1.62))
    box(g, (0.96, 0, 1.47), (0.025, 0.04, 0.18), K_WOOD)
    box(g, (1.03, 0, 1.31), (0.07, 0.03, 0.03), K_WOOD)
    # 吊绳和皮桶
    box(g, (0, 0, 1.24), (0.014, 0.014, 0.25), K_ROPE)
    lathe(g, BUCKET, 14, K_BUCKET)
    # 土堆脚下的石头、一卷芦席
    for ang, rad, s, h in ((0.6, 1.08, 0.2, 0.17), (2.3, 1.1, 0.16, 0.13), (3.6, 1.05, 0.22, 0.15), (5.2, 1.1, 0.14, 0.11)):
        prof = [(p[0] * s, p[1] * h, True) for p in ROCK]
        lathe(g, prof, 6, K_STONE, prism=True, offset=ang, T=(rad * math.cos(ang), rad * math.sin(ang), 0.0),
              wob=lambda a, z, ph=ang: 1 + 0.18 * math.sin(2 * a + ph) + 0.1 * math.sin(3 * a + 2 * ph))
    phi = 4.3
    lathe(g, REED, 14, K_REED, R=rot_z(phi + math.pi / 2) @ ROT_Z_TO_X, T=(1.18 * math.cos(phi), 1.18 * math.sin(phi), 0.1))
    return g


def paint_karez(atlas: Atlas, rng) -> None:
    atlas.rough = np.full_like(atlas.ao, 0.92)
    atlas.metal = np.zeros_like(atlas.ao)
    # 夯土：沙黄、一层层水平夯层、碎石点；朝天的面亮，井口里一圈黑
    sl, s, t, (w, h) = atlas.region(K_EARTH)
    z = z_of_v(MOUND, MOUND_V, t)
    grain = tile_noise(h, w, 12, 60, rng) * 0.6 + tile_noise(h, w, 50, 220, rng) * 0.4
    layers = np.abs(np.sin(z * math.pi / 0.11)) ** 6 * (z > 0.03) * (z < 0.58)
    pebble = (tile_noise(h, w, 70, 300, rng) > 0.86).astype(float)
    base, light, dark = hexc("#c9a46a"), hexc("#ddc08a"), hexc("#94713f")
    k = np.clip(0.5 + (grain - 0.5) * 0.7 - layers * 0.25, 0, 1)
    col = np.where((k < 0.5)[..., None], dark + (base - dark) * (k / 0.5)[..., None], base + (light - base) * ((k - 0.5) / 0.5)[..., None])
    col = col * (1 - 0.12 * pebble[..., None]) + hexc("#8a7f72") * 0.12 * pebble[..., None]
    nz = profile_nz(MOUND, MOUND_V, t)
    col = col * (0.86 + 0.24 * np.clip(nz, 0, 1))[..., None]
    hole = np.clip((t - MOUND_HOLE_T) / 0.02, 0, 1)
    col = col * (1 - hole[..., None]) + hexc("#140e0a") * hole[..., None]
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.15 * grain - 0.25 * layers + 0.08 * pebble  # 碎石凸起太强会像海绵
    atlas.ao[sl] = np.clip(1 - 0.2 * np.clip((0.12 - z) / 0.12, 0, 1) - 0.5 * hole, 0.3, 1)
    # 木头：灰褐旧木，纹理顺着长边（u），面边缘磨得浅一点
    sl, s, t, (w, h) = atlas.region(K_WOOD)
    streak = tile_noise(h, w, 40, 4, rng) * 0.6 + tile_noise(h, w, 120, 10, rng) * 0.4
    knots = tile_noise(h, w, 6, 3, rng)
    edge = np.clip(1 - np.minimum(np.minimum(s, 1 - s), np.minimum(t, 1 - t)) / 0.06, 0, 1)
    wd, wb, wl = hexc("#4e4033"), hexc("#7a6a58"), hexc("#9c8c78")
    k = np.clip(0.5 + (streak - 0.5) * 0.9 + (knots - 0.5) * 0.3 + edge * 0.25, 0, 1)
    col = np.where((k < 0.5)[..., None], wd + (wb - wd) * (k / 0.5)[..., None], wb + (wl - wb) * ((k - 0.5) / 0.5)[..., None])
    atlas.rgb[sl], atlas.a[sl], atlas.h[sl], atlas.ao[sl] = col, 1.0, 0.5 * streak, 1.0
    # 辘轳：同样的木头，中段绳圈（斜纹）
    sl, s, t, (w, h) = atlas.region(K_DRUM)
    zl = z_of_v(DRUM, DRUM_V, t)
    rope = (np.abs(zl) < 0.29) & (r_of_v(DRUM, DRUM_V, t) > 0.1)
    twist = (np.sin((s * 40 + zl * 60) * math.pi) > 0).astype(float)
    wood = wd + (wb - wd) * (0.55 + 0.45 * tile_noise(h, w, 4, 30, rng))[..., None]  # 和立柱同一个旧木色
    rope_col = hexc("#a88a5c") * (0.85 + 0.2 * twist)[..., None]
    col = np.where(rope[..., None], rope_col, wood)
    atlas.rgb[sl], atlas.a[sl], atlas.h[sl], atlas.ao[sl] = col, 1.0, 0.4 * twist * rope, 1.0
    # 井口
    sl, s, t, (w, h) = atlas.region(K_HOLE)
    atlas.rgb[sl], atlas.a[sl], atlas.h[sl], atlas.ao[sl] = hexc("#120c08"), 1.0, 0.0, 0.3
    # 吊绳
    sl, s, t, (w, h) = atlas.region(K_ROPE)
    twist = (np.sin((s * 6 + t * 30) * math.pi) > 0).astype(float)
    atlas.rgb[sl], atlas.a[sl], atlas.h[sl], atlas.ao[sl] = hexc("#a88a5c") * (0.85 + 0.2 * twist)[..., None], 1.0, 0.4 * twist, 1.0
    # 皮桶：深褐皮子，桶口一道缝线
    sl, s, t, (w, h) = atlas.region(K_BUCKET)
    leather = hexc("#5a3a26") * (0.85 + 0.3 * tile_noise(h, w, 6, 18, rng))[..., None]
    stitch = (np.abs(t - 0.72) < 0.015) & ((s * 60) % 1 < 0.5)
    col = np.where(stitch[..., None], hexc("#c8b08a"), leather)
    atlas.rgb[sl], atlas.a[sl], atlas.h[sl], atlas.ao[sl] = col, 1.0, 0.2, 1.0
    # 石头
    sl, s, t, (w, h) = atlas.region(K_STONE)
    n = tile_noise(h, w, 10, 20, rng) * 0.6 + tile_noise(h, w, 40, 80, rng) * 0.4
    col = hexc("#6e665c") + (hexc("#a49a8a") - hexc("#6e665c")) * n[..., None]
    atlas.rgb[sl], atlas.a[sl], atlas.h[sl], atlas.ao[sl] = col, 1.0, 0.5 * n, 1.0
    # 芦席卷：草黄，沿卷轴的芦苇条，两道捆绳
    sl, s, t, (w, h) = atlas.region(K_REED)
    reed = (np.sin(s * 90 * math.pi) * 0.5 + 0.5) ** 2
    band = (np.abs(t - 0.3) < 0.03) | (np.abs(t - 0.7) < 0.03)
    col = hexc("#b89a62") * (0.8 + 0.3 * reed + 0.1 * tile_noise(h, w, 8, 8, rng))[..., None]
    col = np.where(band[..., None], hexc("#6a5032"), col)
    atlas.rgb[sl], atlas.a[sl], atlas.h[sl], atlas.ao[sl] = np.clip(col, 0, 1), 1.0, 0.4 * reed, 1.0


RECIPES = {
    "gilded_urn": (gilded_urn, paint_urn, {"roughness": 0.4, "alpha": False, "ground": (0.30, 0.24, 0.20)}),
    "tomb_lamp": (tomb_lamp, paint_lamp, {"roughness": 0.9, "alpha": False, "ground": (0.30, 0.24, 0.20)}),
    "karez_shaft": (karez_shaft, paint_karez, {"roughness": 0.92, "alpha": False}),
}
build, painter, opts = RECIPES[P["recipe"]]
export_asset(P, build, painter, opts)
