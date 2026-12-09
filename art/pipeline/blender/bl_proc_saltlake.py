"""Procedural props for the chapter-1 salt-lake boss arena (headless Blender): the salt pillars shared by 蜃 / 烛龙 and
烛龙's central sandstone column. Both replace in-code placeholders that read as untextured blocks in the boss fight
(2026-12-09 release pass: a grey octagon with flat-coloured bands, pale grey hexagonal boxes).

  salt_pillar     nominal 8 m tall, 1.8 m base radius (the game scales each instance to its own height / width):
                  a lumpy hexagonal column built up in four salt-crust ledges (lip, undercut, sloping top), a shoulder and a
                  crown of hexagonal crystals; a low sand skirt and seven leaning crystals round the foot. Sand-stained at the
                  foot, fading to white; ledge tops fresh white, undersides cool blue-grey; fine strata and glints.
  zhulong_pillar  烛龙 coils 1.3 turns round it, so the shaft keeps the old placeholder's exact size (8 faces, corner radius
                  2.484 m at the foot → 2.116 m at 12 m): two-step octagonal plinth, sandstone shaft with horizontal strata,
                  wind-scoured lower metre and a carved upturned-lotus band, a raised mural band (5.35–7.45 m) painted with
                  Dunhuang cloud scrolls on blue-green between two vermilion mouldings, an octagonal abacus and a square cap.

The lathe helpers are the ones in bl_proc_vault.py (that script runs its export on import, so they are repeated here), with
one addition: `face_tile` maps every face of a prism to the whole atlas rect (the mural band repeats one cloud motif per
face at eight times the texel density).
"""
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from bl_common import args  # noqa: E402
from bl_proc_common import Atlas, Geo, export_asset, hexc  # noqa: E402

P = args()


# ───────────────────────────── lathe (from bl_proc_vault.py, + face_tile) ─────────────────────────────

def arc_fractions(prof) -> np.ndarray:
    pts = np.array([(p[0], p[1]) for p in prof])
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    acc = np.concatenate([[0.0], np.cumsum(seg)])
    return acc / max(acc[-1], 1e-9)


def lathe(g: Geo, prof, sides: int, rect, prism: bool = False, offset: float = 0.0, R=None, T=(0.0, 0.0, 0.0),
          wob=None, face_tile: bool = False) -> None:
    """Revolve prof [(r or apothem, z, hard)] about z (faces CCW seen from outside). R / T place the result;
    wob(theta, z) scales the radius; face_tile maps each of the `sides` faces to the whole u range of rect."""
    Rm = np.eye(3) if R is None else np.asarray(R, float)
    Tv = np.asarray(T, float)
    u0, v0, u1, v1 = rect
    vs = arc_fractions(prof)
    n = len(prof)
    k_r = 1.0 / math.cos(math.pi / sides) if prism else 1.0
    seg_n = []
    for i in range(n - 1):
        dr, dz = prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]
        L = math.hypot(dr, dz) or 1.0
        seg_n.append((dz / L, -dr / L))

    def pnorm(i: int, seg: int):
        if prof[i][2] or i == 0 or i == n - 1:
            return seg_n[seg]
        a, b = seg_n[i - 1], seg_n[i]
        x, y = a[0] + b[0], a[1] + b[1]
        L = math.hypot(x, y) or 1.0
        return (x / L, y / L)

    def V(p):
        return g.v(Rm @ np.asarray(p, float) + Tv)

    ang = [offset + 2 * math.pi * k / sides for k in range(sides + 1)]
    rings = []
    for r, z, _ in prof:
        if r <= 1e-6:
            c = V((0.0, 0.0, z))
            rings.append([c] * (sides + 1))
        else:
            ring = [V((r * k_r * (wob(a, z) if wob else 1) * math.cos(a), r * k_r * (wob(a, z) if wob else 1) * math.sin(a), z))
                    for a in ang[:sides]]
            rings.append(ring + [ring[0]])
    for i in range(n - 1):
        va, vb = v0 + (v1 - v0) * vs[i], v0 + (v1 - v0) * vs[i + 1]
        na, nb = pnorm(i, i), pnorm(i + 1, i)
        for k in range(sides):
            if face_tile:
                ua, ub = u0, u1
            else:
                ua, ub = u0 + (u1 - u0) * k / sides, u0 + (u1 - u0) * (k + 1) / sides
            a, b = rings[i][k], rings[i][k + 1]
            c, d = rings[i + 1][k + 1], rings[i + 1][k]
            if prism:
                th = (ang[k] + ang[k + 1]) / 2
                ns = [(na[0] * math.cos(th), na[0] * math.sin(th), na[1])] * 2 + [(nb[0] * math.cos(th), nb[0] * math.sin(th), nb[1])] * 2
            else:
                ta, tb = ang[k], ang[k + 1]
                ns = [(na[0] * math.cos(ta), na[0] * math.sin(ta), na[1]), (na[0] * math.cos(tb), na[0] * math.sin(tb), na[1]),
                      (nb[0] * math.cos(tb), nb[0] * math.sin(tb), nb[1]), (nb[0] * math.cos(ta), nb[0] * math.sin(ta), nb[1])]
            nn = [Rm @ np.asarray(x, float) for x in ns]
            uv = [(ua, va), (ub, va), (ub, vb), (ua, vb)]
            if a == b:
                g.face((a, c, d), [uv[0], uv[2], uv[3]], [nn[0], nn[2], nn[3]])
            elif c == d:
                g.face((a, b, c), [uv[0], uv[1], uv[2]], [nn[0], nn[1], nn[2]])
            else:
                g.face((a, b, c, d), uv, nn)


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


def z_of_v(prof, vs, t):
    return np.interp(t, vs, np.array([p[1] for p in prof]))


def profile_nz(prof, vs, t):
    """Vertical component of the outward surface normal along the profile (+1 faces the sky, −1 the ground)."""
    pts = np.array([(p[0], p[1]) for p in prof])
    d = np.diff(pts, axis=0)
    nz = -d[:, 0] / np.maximum(np.linalg.norm(d, axis=1), 1e-9)
    return np.interp(t, (vs[:-1] + vs[1:]) / 2, nz)


def ramp(k, *cols):
    """k in 0..1 through the colour stops (even spacing)."""
    cols = [np.asarray(c, float) for c in cols]
    n = len(cols) - 1
    x = np.clip(k, 0, 1) * n
    i = np.minimum(x.astype(int), n - 1)
    f = (x - i)[..., None]
    lo = np.stack(cols)[i]
    hi = np.stack(cols)[i + 1]
    return lo + (hi - lo) * f


def rot_axis(axis, ang: float) -> np.ndarray:
    x, y, z = np.asarray(axis, float) / np.linalg.norm(axis)
    c, s = math.cos(ang), math.sin(ang)
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])


# ───────────────────────────── 盐柱 ─────────────────────────────

# radius, z, hard. Four crust ledges at uneven heights (lip out, sloping top, undercut below), rounded between them.
SALT = [(0.0, 0.0, True), (1.85, 0.0, True), (1.9, 0.35, False), (1.78, 0.9, False), (1.72, 1.5, False), (1.86, 1.9, False),
        (1.7, 2.3, False), (1.52, 2.7, False), (1.56, 3.2, False), (1.64, 3.48, True), (1.45, 3.62, False), (1.36, 4.2, False),
        (1.28, 4.9, False), (1.35, 5.3, False), (1.22, 5.7, False), (1.05, 6.3, False), (1.1, 6.6, True), (0.95, 6.72, False),
        (0.82, 7.2, False), (0.62, 7.6, False), (0.38, 7.88, False), (0.15, 7.98, False), (0.0, 8.0, True)]
SALT_V = arc_fractions(SALT)
SKIRT = [(0.0, 0.0, True), (2.75, 0.0, True), (2.55, 0.06, False), (2.25, 0.17, False), (1.95, 0.32, False),
         (1.66, 0.46, False), (1.45, 0.52, True), (0.0, 0.52, True)]
SKIRT_V = arc_fractions(SKIRT)
S_COL, S_SKIRT, S_XTAL = (0.0, 0.0, 0.68, 1.0), (0.68, 0.0, 1.0, 0.3), (0.68, 0.3, 1.0, 1.0)
LEDGES = (3.48, 6.6)
LEAN = (0.22, 0.12)  # 顶上往一边歪出去多少（米，x / y）：盐是被风从一侧吹着长的


def xtal_prof(r: float, L: float):
    return [(0.0, 0.0, True), (r, 0.0, True), (r * 1.05, L * 0.72, True), (0.0, L, True)]


def salt_wob(a: float, z: float) -> float:
    """Lumpy, twisting cross-section (smooth lathe: rounded knobs, not a cut prism)."""
    return (1 + 0.13 * math.sin(2 * a + 0.9 * z + 0.4) + 0.09 * math.sin(3 * a - 0.6 * z + 1.3)
            + 0.055 * math.sin(5 * a + 1.7 * z) + 0.035 * math.sin(7 * a + 2.3 * z + 0.8))


def salt_pillar(lod: int, rng) -> Geo:
    g = Geo()
    n0 = len(g.V)
    lathe(g, SALT, 14, S_COL, wob=salt_wob)
    # 整根往一边歪一点（越高越歪）
    for i in range(n0, len(g.V)):
        zf = min(1.0, max(0.0, g.V[i][2] / 8.0)) ** 2
        g.V[i] = g.V[i] + np.array([LEAN[0] * zf, LEAN[1] * zf, 0.0])
    lathe(g, SKIRT, 28, S_SKIRT, wob=lambda a, z: 1 + (1 - z / 0.52) * (0.08 * math.sin(3 * a + 0.8) + 0.05 * math.sin(7 * a)))
    # 顶上一簇盐晶：从肩上斜着长出来
    for ang, rad, tilt, r, L in ((0.4, 0.2, 0.25, 0.24, 1.35), (2.2, 0.28, 0.5, 0.18, 1.0), (3.9, 0.24, 0.38, 0.2, 1.15),
                                  (5.1, 0.12, 0.12, 0.15, 0.85)):
        R = rot_axis((-math.sin(ang), math.cos(ang), 0.0), tilt)
        lathe(g, xtal_prof(r, L), 6, S_XTAL, prism=True, offset=ang, R=R,
              T=(rad * math.cos(ang) + LEAN[0], rad * math.sin(ang) + LEAN[1], 7.55))
    # 柱脚一圈斜插的盐晶（根埋在沙裙里）
    for k in range(9):
        ang = 0.5 + k * 2 * math.pi / 9 + (0.25 if k % 2 else -0.15)
        rad, r, L, tilt = 1.95 + (k % 3) * 0.22, 0.14 + (k % 3) * 0.06, 0.7 + ((k * 5) % 4) * 0.25, 0.5 + (k % 2) * 0.3
        R = rot_axis((-math.sin(ang), math.cos(ang), 0.0), tilt)
        lathe(g, xtal_prof(r, L), 6, S_XTAL, prism=True, offset=ang + k, R=R, T=(rad * math.cos(ang), rad * math.sin(ang), 0.05))
    return g


def paint_salt(atlas: Atlas, rng) -> None:
    atlas.rough = np.full_like(atlas.ao, 0.55)
    atlas.metal = np.zeros_like(atlas.ao)
    # 柱身：菜花状的盐壳颗粒、往下越来越重的沙渍（渗痕往上蔓），檐顶新盐、檐下冷影
    sl, s, t, (w, h) = atlas.region(S_COL)
    z = z_of_v(SALT, SALT_V, t)
    nz = profile_nz(SALT, SALT_V, t)
    # 噪声格子按真实尺寸取方（一圈约 9.5 m、轮廓弧长约 10 m）：不取方会被拉成竖条，像毛
    crust = tile_noise(h, w, 34, 32, rng) * 0.5 + tile_noise(h, w, 100, 96, rng) * 0.3 + tile_noise(h, w, 10, 10, rng) * 0.2
    knob = np.clip((crust - 0.5) * 3, -1, 1)
    side = tile_noise(h, w, 2, 4, rng)
    seep = tile_noise(h, w, 4, 24, rng)  # 竖着的渗痕：沙渍沿着它往上爬得更高
    blot = tile_noise(h, w, 8, 8, rng)
    stain_top = 0.9 + 1.2 * side + 1.4 * np.clip((seep - 0.5) * 3, 0, 1) + 0.6 * (blot - 0.5)
    stain = np.clip((stain_top - z) / 1.8, 0, 1) ** 1.3
    # 主体压到暖米白（游戏里暖光一照，近乎纯白的一根像张白纸、和场景不融）
    sand, tan, cream, white = hexc("#b9986a"), hexc("#d2bb94"), hexc("#e2d8c4"), hexc("#ebe4d6")
    col = ramp(np.clip(1 - stain, 0, 1), sand, tan, cream, white)
    col = col * (0.94 + 0.1 * knob)[..., None]
    top = np.clip(nz * 2.0, 0, 1)
    under = np.clip(-nz * 2.0, 0, 1)
    col = col * (1 - top[..., None] * 0.45) + hexc("#f4efe5") * top[..., None] * 0.45
    col = col * (1 - under[..., None] * 0.5) + hexc("#a3afc0") * under[..., None] * 0.5
    glint = (tile_noise(h, w, 170, 320, rng) > 0.85).astype(float) * (1 - stain)
    col = col * (1 - glint[..., None] * 0.3) + hexc("#ffffff") * glint[..., None] * 0.3
    lip = sum(np.exp(-((z - lz) / 0.06) ** 2) for lz in LEDGES)
    col = col + (hexc("#f4efe5") - col) * np.clip(lip * 0.4, 0, 1)[..., None]
    sky = 0.86 + 0.18 * np.clip(nz, 0, 1) - 0.16 * np.clip(-nz, 0, 1)
    col = col * sky[..., None]
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.45 * crust + 0.15 * glint
    atlas.ao[sl] = np.clip(1 - 0.35 * under - 0.25 * np.clip((0.6 - z) / 0.6, 0, 1) - 0.12 * np.clip(-knob, 0, 1), 0.45, 1)
    atlas.rough[sl] = 0.62 - 0.2 * top - 0.25 * glint
    # 沙裙：沙黄、一圈圈被风吹的波纹，贴柱子那一圈潮一点（暗）
    sl, s, t, (w, h) = atlas.region(S_SKIRT)
    zr = z_of_v(SKIRT, SKIRT_V, t)
    rip = np.sin(t * 46 + tile_noise(h, w, 6, 24, rng) * 4) * 0.5 + 0.5
    n = tile_noise(h, w, 12, 60, rng)
    col = ramp(np.clip(0.45 + (n - 0.5) * 0.5 + (rip - 0.5) * 0.25, 0, 1), hexc("#a98d64"), hexc("#ccb084"), hexc("#e1cba0"))
    damp = np.clip((zr - 0.38) / 0.14, 0, 1)
    col = col * (1 - 0.22 * damp[..., None])
    salt_crust = np.clip((tile_noise(h, w, 20, 80, rng) - 0.62) * 5, 0, 1) * np.clip(1 - zr / 0.2, 0, 1)
    col = col * (1 - salt_crust[..., None] * 0.7) + hexc("#eeebe4") * salt_crust[..., None] * 0.7
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.4 * rip + 0.2 * n
    atlas.ao[sl] = np.clip(1 - 0.3 * damp, 0.6, 1)
    atlas.rough[sl] = 0.9
    # 盐晶：根部带沙灰，往尖褪成清冷的蓝白，棱边更亮
    sl, s, t, (w, h) = atlas.region(S_XTAL)
    edge = np.exp(-((((s * 6) % 1) - 0.0) / 0.06) ** 2) + np.exp(-((((s * 6) % 1) - 1.0) / 0.06) ** 2)
    k = np.clip(t * 1.4, 0, 1)
    col = ramp(k, hexc("#c9bfae"), hexc("#ece9e3"), hexc("#e2eaf3"))
    col = col + (hexc("#ffffff") - col) * np.clip(edge * 0.6, 0, 1)[..., None]
    col = col * (0.92 + 0.12 * tile_noise(h, w, 8, 12, rng))[..., None]
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.3 * edge
    atlas.ao[sl] = np.clip(0.75 + 0.25 * k, 0, 1)
    atlas.rough[sl] = 0.28


# ───────────────────────────── 烛龙的湖心石柱 ─────────────────────────────

C8 = math.cos(math.pi / 8)  # corner radius → apothem (8 faces)


def shaft_r(z: float) -> float:
    """Corner radius of the old placeholder shaft (CylinderGeometry 2.3 × 1.08 → 2.3 × 0.92 over 12 m)."""
    return 2.484 + (2.116 - 2.484) * z / 12.0


PLINTH = [(0.0, 0.0, True), (3.45 * C8, 0.0, True), (3.45 * C8, 0.34, True), (3.32 * C8, 0.42, True), (3.02 * C8, 0.42, True),
          (3.02 * C8, 0.72, True), (2.9 * C8, 0.8, True), (0.0, 0.8, True)]
# 柱身三段（下段 0.8–5.05、上段 7.75–12），中间壁画带和两道线脚单独车
SHAFT_LO = [(0.0, 0.8, True), (shaft_r(0.8) * C8, 0.8, True), (shaft_r(5.05) * C8, 5.05, True), (0.0, 5.05, True)]
SHAFT_HI = [(0.0, 7.75, True), (shaft_r(7.75) * C8, 7.75, True), (shaft_r(12.0) * C8, 12.0, True), (0.0, 12.0, True)]
MOULD_LO = [(0.0, 5.05, True), (2.392 * C8, 5.05, True), (2.43 * C8, 5.12, True), (2.43 * C8, 5.28, True), (2.392 * C8, 5.35, True),
            (0.0, 5.35, True)]
MOULD_HI = [(0.0, 7.45, True), (2.392 * C8, 7.45, True), (2.43 * C8, 7.52, True), (2.43 * C8, 7.68, True), (2.392 * C8, 7.75, True),
            (0.0, 7.75, True)]
BAND = [(0.0, 5.35, True), (2.346 * C8, 5.35, True), (2.346 * C8, 7.45, True), (0.0, 7.45, True)]
ABACUS = [(0.0, 12.0, True), (2.18 * C8, 12.0, True), (2.62 * C8, 12.32, False), (2.68 * C8, 12.38, True), (0.0, 12.38, True)]
Z_SHAFT_LO, Z_SHAFT_HI, Z_BAND = (0.0, 0.0, 0.5, 0.52), (0.0, 0.52, 0.5, 1.0), (0.5, 0.5, 1.0, 1.0)
Z_MOULD, Z_PLINTH, Z_CAP = (0.5, 0.0, 1.0, 0.1), (0.5, 0.1, 1.0, 0.3), (0.5, 0.3, 1.0, 0.5)
SHAFT_LO_V, SHAFT_HI_V, BAND_V = arc_fractions(SHAFT_LO), arc_fractions(SHAFT_HI), arc_fractions(BAND)
PLINTH_V, ABACUS_V = arc_fractions(PLINTH), arc_fractions(ABACUS)
OFF8 = math.pi / 8


def cap_box(g: Geo, z0: float, z1: float, half: float, rect) -> None:
    """Square block (top / bottom / four sides), faces mapped to rect, flat normals."""
    u0, v0, u1, v1 = rect
    xs = (-half, half)
    corners = [(xs[0], xs[0]), (xs[1], xs[0]), (xs[1], xs[1]), (xs[0], xs[1])]
    bot = [g.v((x, y, z0)) for x, y in corners]
    top = [g.v((x, y, z1)) for x, y in corners]
    full = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    g.face((top[0], top[1], top[2], top[3]), full, [(0, 0, 1)] * 4)
    g.face((bot[3], bot[2], bot[1], bot[0]), full, [(0, 0, -1)] * 4)
    for i in range(4):
        j = (i + 1) % 4
        a, b = corners[i], corners[j]
        nrm = (b[1] - a[1], -(b[0] - a[0]), 0.0)
        g.face((bot[i], bot[j], top[j], top[i]), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], [nrm] * 4)


def zhulong_pillar(lod: int, rng) -> Geo:
    g = Geo()
    lathe(g, PLINTH, 8, Z_PLINTH, prism=True, offset=OFF8)
    lathe(g, SHAFT_LO, 8, Z_SHAFT_LO, prism=True, offset=OFF8)
    lathe(g, MOULD_LO, 8, Z_MOULD, prism=True, offset=OFF8)
    lathe(g, BAND, 8, Z_BAND, prism=True, offset=OFF8, face_tile=True)
    lathe(g, MOULD_HI, 8, Z_MOULD, prism=True, offset=OFF8)
    lathe(g, SHAFT_HI, 8, Z_SHAFT_HI, prism=True, offset=OFF8)
    lathe(g, ABACUS, 8, Z_CAP, prism=True, offset=OFF8)
    cap_box(g, 12.38, 12.95, 2.76, Z_CAP)
    cap_box(g, 12.95, 13.25, 2.2, Z_CAP)
    return g


def sandstone(h, w, z, s, faces, rng, base_hex="#cbb08a"):
    """Sandstone: soft, warped horizontal strata in close warm tones (no regular seams: those read as planks), large
    blotches, faint vertical run-off streaks, worn face edges; z in metres, s round the prism."""
    warp = tile_noise(h, w, 4, faces * 2, rng) * 0.5 + tile_noise(h, w, 14, faces * 5, rng) * 0.2
    zw = z / 0.55 + warp
    idx = np.floor(zw).astype(int)
    frac = zw - idx
    tones = np.stack([hexc(base_hex), hexc("#c6a983"), hexc("#d2b993"), hexc("#bfa07b"), hexc("#ccb18c"), hexc("#c3a57f")])
    a = tones[np.mod(idx * 7 + 3, len(tones))]
    b = tones[np.mod((idx + 1) * 7 + 3, len(tones))]
    blend = np.clip((frac - 0.82) / 0.18, 0, 1)
    band = a + (b - a) * (blend * blend * (3 - 2 * blend))[..., None]
    blot = tile_noise(h, w, 5, faces * 3, rng)
    mott = tile_noise(h, w, 24, faces * 8, rng) * 0.6 + tile_noise(h, w, 80, faces * 24, rng) * 0.4
    col = band * (0.93 + 0.1 * (blot - 0.5) * 2 * 0.6 + 0.08 * (mott - 0.5) * 2)[..., None]
    streak = np.clip((tile_noise(h, w, 3, faces * 14, rng) - 0.55) * 2.5, 0, 1)
    col = col * (1 - 0.1 * streak[..., None])
    line = np.zeros_like(z)
    edge = np.exp(-((((s * faces) % 1) - 0.0) / 0.025) ** 2) + np.exp(-((((s * faces) % 1) - 1.0) / 0.025) ** 2)
    col = col * (1 + 0.08 * edge[..., None])
    return col, mott, line, edge


def paint_zhulong_pillar(atlas: Atlas, rng) -> None:
    atlas.rough = np.full_like(atlas.ao, 0.9)
    atlas.metal = np.zeros_like(atlas.ao)
    # 柱身下段：砂岩层理；最下一米被风沙磨出横纹、发暗；1.2–1.65 m 一圈仰莲浅浮雕
    sl, s, t, (w, h) = atlas.region(Z_SHAFT_LO)
    z = z_of_v(SHAFT_LO, SHAFT_LO_V, t)
    col, mott, line, edge = sandstone(h, w, z, s, 8, rng)
    scour = np.clip((2.4 - z) / 1.6, 0, 1)
    streak = tile_noise(h, w, 60, 6, rng)
    col = col * (1 - 0.18 * scour[..., None] * (0.6 + 0.4 * streak)[..., None])
    dust = np.clip((1.2 - z) / 0.4, 0, 1)
    col = col * (1 - dust[..., None] * 0.35) + hexc("#d9c29a") * dust[..., None] * 0.35
    lotus = (z > 1.2) & (z < 1.65)
    pu = (s * 16) % 1  # 16 瓣（每面两瓣）
    pz = np.clip((z - 1.2) / 0.45, 0, 1)
    shape = (np.abs(pu - 0.5) * 2) ** 1.6
    petal = shape < (1 - pz) ** 0.7  # 仰莲：瓣底宽、往上收成尖
    rim = lotus & petal & ~(shape < (1 - pz) ** 0.7 - 0.15)
    col = np.where((lotus & petal)[..., None], col * 1.06, col * np.where(lotus[..., None], 0.82, 1.0))
    col = np.where(rim[..., None], col * 0.72, col)
    crack = np.clip((tile_noise(h, w, 6, 48, rng) - 0.84) * 9, 0, 1)
    col = col * (1 - 0.25 * crack[..., None])
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.3 * mott - 0.2 * line + 0.35 * (lotus & petal) - 0.3 * rim - 0.4 * crack + 0.2 * scour * streak
    atlas.ao[sl] = np.clip(1 - 0.25 * dust - 0.2 * rim, 0.5, 1)
    # 柱身上段：同样的砂岩，顶下一圈被柱帽挡着的阴影
    sl, s, t, (w, h) = atlas.region(Z_SHAFT_HI)
    z = z_of_v(SHAFT_HI, SHAFT_HI_V, t)
    col, mott, line, edge = sandstone(h, w, z, s, 8, rng)
    crack = np.clip((tile_noise(h, w, 6, 48, rng) - 0.85) * 9, 0, 1)
    shade = np.clip((z - 11.2) / 0.8, 0, 1)
    col = col * (1 - 0.25 * crack[..., None]) * (1 - 0.25 * shade[..., None])
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.3 * mott - 0.2 * line - 0.4 * crack
    atlas.ao[sl] = np.clip(1 - 0.3 * shade, 0.6, 1)
    # 壁画带：青绿地上一朵如意卷云（每面一朵），赭白云头、石青内圈、深褐勾线，金点；颜料剥落处露出砂岩
    sl, s, t, (w, h) = atlas.region(Z_BAND)
    W, H = 2 * shaft_r(6.4) * math.sin(math.pi / 8), 2.1  # 一面的宽、带高（米）
    x, y = (s - 0.5) * W, (t - 0.5) * H
    ground = ramp(np.clip(0.5 + (tile_noise(h, w, 8, 8, rng) - 0.5) * 0.6, 0, 1), hexc("#3f6f62"), hexc("#5f8f7c"), hexc("#7aa592"))
    # 如意云头：三个圆连成云团 + 往右下拖的云尾；每个云头里一道往里卷的螺旋（卷云），云团描深褐边
    heads = [(-0.36, -0.1, 0.3), (0.0, 0.2, 0.34), (0.36, -0.1, 0.3)]
    d = np.full(x.shape, 9.0)
    for cx, cy, r in heads:
        d = np.minimum(d, np.hypot(x - cx, y - cy) - r)
    tail = np.hypot((x - 0.55) / 1.0, (y + 0.5) / 0.28) - 0.38
    d = np.minimum(d, tail)
    fill = d < 0
    outline = np.abs(d) < 0.03
    curl = np.zeros_like(fill)
    for k, (cx, cy, r) in enumerate(heads):
        px, py = x - cx, y - cy
        rr = np.hypot(px, py)
        th = np.arctan2(py, px) * (1 if k != 2 else -1)  # 两边的云头往里卷、对称
        a = r * 0.75 / (2 * math.pi * 1.4)  # 阿基米德螺旋 r = a·θ，卷 1.4 圈
        turns = np.round((rr / a - th) / (2 * math.pi))
        dist = np.abs(rr - a * (th + 2 * math.pi * turns))
        curl |= (dist < 0.028) & (rr < r * 0.8) & ((th + 2 * math.pi * turns) > 0)
    col = ground.copy()
    col = np.where(fill[..., None], hexc("#e9d8ad"), col)
    col = np.where((fill & curl)[..., None], hexc("#3d6a96"), col)
    col = np.where(outline[..., None], hexc("#4a2e22"), col)
    # 上下两道细边：朱红底、金线
    border = (np.abs(y) > H / 2 - 0.12)
    col = np.where(border[..., None], hexc("#9e3b2c"), col)
    col = np.where((np.abs(np.abs(y) - (H / 2 - 0.06)) < 0.012)[..., None], hexc("#d9b25a"), col)
    dots = ((((x + 0.1) * 5) % 1 < 0.12) & (((y + 0.3) * 4) % 1 < 0.12) & ~fill & ~border)
    col = np.where(dots[..., None], hexc("#d9b25a"), col)
    # 岁月：整体褪色、剥落露出砂岩、下沿被风沙打毛
    flake = np.clip((tile_noise(h, w, 14, 18, rng) * 0.6 + tile_noise(h, w, 50, 60, rng) * 0.4 - 0.7) * 6, 0, 1)
    col = col * 0.92 + hexc("#cbb08a") * 0.08
    col = col * (1 - flake[..., None]) + hexc("#c4a57c") * flake[..., None]
    col = col * (0.9 + 0.12 * tile_noise(h, w, 30, 40, rng))[..., None]
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.15 * outline - 0.3 * flake + 0.1 * fill + 0.1 * curl
    atlas.ao[sl] = np.clip(1 - 0.2 * flake, 0.7, 1)
    atlas.rough[sl] = 0.8 + 0.1 * flake
    # 线脚：朱红，上下沿各一道磨旧的细金线
    sl, s, t, (w, h) = atlas.region(Z_MOULD)
    gold = (t < 0.1) | (t > 0.9)
    wear = np.clip((tile_noise(h, w, 10, 80, rng) - 0.6) * 4, 0, 1)
    red = hexc("#a33a2a") * (0.88 + 0.2 * tile_noise(h, w, 6, 40, rng))[..., None]
    red = red * (1 - 0.3 * wear[..., None]) + hexc("#b99470") * 0.3 * wear[..., None]
    col = np.where(gold[..., None], hexc("#caa04e") * (1 - 0.25 * wear)[..., None], red)
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.3 * gold
    atlas.ao[sl] = 1.0
    atlas.rough[sl] = np.where(gold, 0.55, 0.8)
    atlas.metal[sl] = 0.0
    # 台座：深一档的砂岩，脚下一圈沙
    sl, s, t, (w, h) = atlas.region(Z_PLINTH)
    z = z_of_v(PLINTH, PLINTH_V, t)
    col, mott, line, edge = sandstone(h, w, z, s, 8, rng, base_hex="#b8996f")
    nz = profile_nz(PLINTH, PLINTH_V, t)
    dust = np.clip((0.3 - z) / 0.3, 0, 1) + np.clip(nz, 0, 1) * 0.5
    col = col * (1 - np.clip(dust, 0, 1)[..., None] * 0.4) + hexc("#d6bf96") * np.clip(dust, 0, 1)[..., None] * 0.4
    col = col * (0.88 + 0.2 * np.clip(nz, 0, 1))[..., None]
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.3 * mott
    atlas.ao[sl] = np.clip(1 - 0.2 * np.clip((0.2 - z) / 0.2, 0, 1), 0.6, 1)
    # 柱帽（覆盆、方帽、顶块）：砂岩，边上一圈朱红、青绿相间的彩绘方格
    sl, s, t, (w, h) = atlas.region(Z_CAP)
    col, mott, line, edge = sandstone(h, w, t * 1.2, s, 4, rng)
    inset = np.minimum(np.minimum(s, 1 - s), np.minimum(t, 1 - t))
    paint = (inset < 0.12) & (inset > 0.03)
    block = (np.floor(s * 6 + t * 0.0) % 2 == 0)  # 一圈朱红、青绿相间的长方块，中间一道金线隔开
    col = np.where((paint & block)[..., None], hexc("#9e3b2c"), col)
    col = np.where((paint & ~block)[..., None], hexc("#4f8270"), col)
    col = np.where((paint & (np.abs(inset - 0.075) < 0.008))[..., None], hexc("#caa04e"), col)
    atlas.rgb[sl], atlas.a[sl] = np.clip(col, 0, 1), 1.0
    atlas.h[sl] = 0.25 * mott + 0.1 * paint
    atlas.ao[sl] = 1.0


RECIPES = {
    "salt_pillar": (salt_pillar, paint_salt, {"roughness": 0.55, "alpha": False, "ground": (0.82, 0.78, 0.70)}),
    "zhulong_pillar": (zhulong_pillar, paint_zhulong_pillar, {"roughness": 0.9, "alpha": False, "ground": (0.80, 0.76, 0.68)}),
}
build, painter, opts = RECIPES[P["recipe"]]
export_asset(P, build, painter, opts)
