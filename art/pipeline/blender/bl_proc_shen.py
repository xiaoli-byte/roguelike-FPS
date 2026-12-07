"""蜃（第一章首领，docs/ch1-elites-bosses.md「首领 · 蜃」）的蚌：Blender 程序化建模 + 程序化贴图。

为什么不走 Tripo：2026-12-07 多视图建模被套餐拒了（feature_not_entitled）；而且蚌是规整的硬壳，程序化反而更干净——
上壳、下壳、外套膜、蜃珠、铰链、盐晶各自是一块（各是一个网格岛），开合就是上壳整块绕铰链转，
骨骼配置用 islands 把每一块整块绑到一根骨头上（creature_rigs/SK_Boss_Shen.json，由 gen_shen_rig.py 按这里输出的件表生成）。
样子照四视图 docs/art/concepts/ch1-elites/蜃-四视图.jpg：壁画彩绘的扇形壳、金箍顺着壳肋、壳唇结着盐晶、铰链是一截金筒、
壳里粉色的外套膜和一颗人那么大的蜃珠。上壳张开 24° 建（游戏里合上 = 绕铰链转回 24°）。壳顶的海市不建（游戏里程序化，ShenMirage.ts）。

    blender -b --python art/pipeline/blender/bl_proc_shen.py -- <out.glb> <四视图.jpg> <件表.json>

坐标：Blender 轴，front = -Y（张口朝前），生物左侧 = +X，up = +Z；单位米，脚底 z = 0，前后左右居中。
贴图（2048²，各区按语义展开，可以重叠；建库时 repack_uv 重新展开、把贴图烘过去）：
  左上 = 上壳外面（列 = 横过扇面的角度，行 = 从铰链到壳唇），右上 = 下壳外面，左中 = 两扇壳里面（珠母），左下 = 壳唇和边，
  中下 = 蜃珠，右中 = 外套膜，中中 = 铰链，右下 = 盐晶。
"""
import json
import math
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
OUT, SHEET, PARTS_OUT = argv[0], argv[1], argv[2]

# ───────────── 尺寸（米） ─────────────
W, D = 6.4, 5.0          # 壳唇的椭圆：宽、前后深（铰链在椭圆后沿上）
A, B = W / 2, D / 2
ZL = 1.3                 # 下壳壳唇的高度
HU, HL = 1.6, 1.3        # 上壳、下壳拱起多高
T = 0.14                 # 壳厚
NR = 9                   # 壳肋（金箍）几道
PHI_M = math.radians(84)
OPEN0 = math.radians(24) # 上壳张开的角度
RIB_A = 0.16             # 壳肋鼓起多高
WAVE = 0.11              # 壳唇的波浪（跟着壳肋起伏）
NPHI, NRHO = 97, 49
TEX = 2048
rng = np.random.default_rng(7)


def lip_r(phi: float) -> float:
    """从铰链朝 phi 方向到壳唇的距离（铰链在椭圆后沿上）"""
    c, s = math.cos(phi), math.sin(phi)
    return (2 * c / B) / (s * s / (A * A) + c * c / (B * B))


def ribc(phi: float) -> float:
    """壳肋：肋顶 = 1、肋沟 = -1（九道肋的顶在扇面上均匀分布，两边各留半个沟）"""
    s = (phi + PHI_M) / (2 * PHI_M)
    return math.cos(2 * math.pi * (NR * s - 0.5))


def dome(rho: float, phi: float, h: float) -> float:
    """壳拱起的高度：铰链（壳喙）处贴着壳唇平面、往外鼓起、约三分之一处最高、到壳唇落回来
    （最高点放在铰链上的话，壳的后背是空的——从前面能透过壳缝看见铰链）"""
    # 扇面两边（靠铰链的「耳」）也落回壳唇平面：两扇壳在铰链那一圈合得上，壳后背没有洞
    side = max(0.0, 1 - abs(phi / PHI_M) ** 5) ** 0.6
    return h * math.sin(math.pi * min(1.0, rho) ** 0.65) ** 0.75 * side


# ───────────── 网格 ─────────────

class Part:
    def __init__(self, name: str, bone: str):
        self.name, self.bone = name, bone
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")

    def face(self, verts, uvs):
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None
        for loop, uv in zip(f.loops, uvs):
            loop[self.uv].uv = uv
        return f


# 贴图分区（u0, v0, u1, v1；UV 原点在左下）
R_UP = (0.0, 0.5, 0.5, 1.0)
R_LO = (0.5, 0.5, 1.0, 1.0)
R_IN = (0.0, 0.25, 0.5, 0.5)
R_EDGE = (0.0, 0.0, 0.5, 0.25)
R_PEARL = (0.5, 0.0, 0.75, 0.25)
R_HINGE = (0.5, 0.25, 0.75, 0.5)
R_MANTLE = (0.75, 0.25, 1.0, 0.5)
R_SALT = (0.75, 0.0, 1.0, 0.25)


def ruv(r, s, t):
    """分区里的 (s, t)：s 横向 0..1，t 从上往下 0..1（贴图里「上」= 铰链）"""
    return (r[0] + (r[2] - r[0]) * s, r[3] - (r[3] - r[1]) * t)


def valve(part: Part, upper: bool):
    """一扇壳：外面（带肋）、里面（光滑珠母）、壳唇和两边的厚度面。局部坐标：铰链在原点，张口朝 -Y，拱起朝 +Z（下壳最后翻过来）"""
    h = HU if upper else HL
    bm = part.bm
    phis = [-PHI_M + 2 * PHI_M * i / (NPHI - 1) for i in range(NPHI)]
    rhos = [0.03 + 0.97 * j / (NRHO - 1) for j in range(NRHO)]
    outer, inner = [], []
    for i, phi in enumerate(phis):
        ro, ri = [], []
        L = lip_r(phi)
        rc = ribc(phi)
        for j, rho in enumerate(rhos):
            x, y = L * rho * math.sin(phi), -L * rho * math.cos(phi)
            wave = WAVE * rc * rho ** 3
            zo = dome(rho, phi, h) + RIB_A * rho ** 0.6 * ((0.5 + 0.5 * rc) ** 2) + wave
            zi = dome(rho, phi, h) * 0.96 - T + wave
            ro.append(bm.verts.new((x, y, zo)))
            ri.append(bm.verts.new((x, y, zi)))
        outer.append(ro)
        inner.append(ri)
    reg = R_UP if upper else R_LO
    for i in range(NPHI - 1):
        for j in range(NRHO - 1):
            s0, s1 = i / (NPHI - 1), (i + 1) / (NPHI - 1)
            t0, t1 = rhos[j], rhos[j + 1]
            part.face([outer[i][j], outer[i + 1][j], outer[i + 1][j + 1], outer[i][j + 1]],
                      [ruv(reg, s0, t0), ruv(reg, s1, t0), ruv(reg, s1, t1), ruv(reg, s0, t1)])
            part.face([inner[i][j + 1], inner[i + 1][j + 1], inner[i + 1][j], inner[i][j]],
                      [ruv(R_IN, s0, t1), ruv(R_IN, s1, t1), ruv(R_IN, s1, t0), ruv(R_IN, s0, t0)])
    # 壳唇（rho = 1）、铰链那头（rho 最小）、两边（phi = ±PHI_M）
    for i in range(NPHI - 1):
        s0, s1 = i / (NPHI - 1), (i + 1) / (NPHI - 1)
        part.face([outer[i][-1], outer[i + 1][-1], inner[i + 1][-1], inner[i][-1]],
                  [ruv(R_EDGE, s0, 0.2), ruv(R_EDGE, s1, 0.2), ruv(R_EDGE, s1, 0.3), ruv(R_EDGE, s0, 0.3)])
        part.face([inner[i][0], inner[i + 1][0], outer[i + 1][0], outer[i][0]],
                  [ruv(R_EDGE, s0, 0.6), ruv(R_EDGE, s1, 0.6), ruv(R_EDGE, s1, 0.7), ruv(R_EDGE, s0, 0.7)])
    for i, flip in ((0, True), (NPHI - 1, False)):
        for j in range(NRHO - 1):
            q = [outer[i][j], outer[i][j + 1], inner[i][j + 1], inner[i][j]]
            if flip:
                q.reverse()
            part.face(q, [ruv(R_EDGE, 0.1 + 0.8 * j / NRHO, 0.85)] * 4)
    if not upper:
        bmesh.ops.scale(bm, vec=(1, 1, -1), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return outer


def lip_point(phi: float, rho: float, upper: bool):
    """壳外面上 (phi, rho) 那一点（局部坐标，未开合），和那儿的法线（近似朝上 / 朝下）"""
    h = HU if upper else HL
    L = lip_r(phi)
    rc = ribc(phi)
    z = dome(rho, phi, h) + RIB_A * rho ** 0.6 * ((0.5 + 0.5 * rc) ** 2) + WAVE * rc * rho ** 3
    p = Vector((L * rho * math.sin(phi), -L * rho * math.cos(phi), z if upper else -z))
    return p


def octa(part: Part, at: Vector, size: float, rot: Matrix, elong: float):
    """一颗盐晶：拉长一点的八面体"""
    bm = part.bm
    pts = [Vector((1, 0, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0)), Vector((0, -1, 0)), Vector((0, 0, elong)), Vector((0, 0, -elong))]
    vs = [bm.verts.new(at + rot @ (p * size)) for p in pts]
    tris = [(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)]
    u = rng.uniform(0.1, 0.9)
    for t in tris:
        part.face([vs[k] for k in t], [ruv(R_SALT, u, 0.3), ruv(R_SALT, u + 0.05, 0.3), ruv(R_SALT, u, 0.5)])


def tube(part: Part, path, radii, region, sides=12, cap=True):
    """沿一串点扫一根管子（外套膜的褶边、铰链）"""
    bm = part.bm
    rings = []
    n = len(path)
    for k in range(n):
        p = path[k]
        t = (path[min(n - 1, k + 1)] - path[max(0, k - 1)]).normalized()
        ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        nrm = ref.cross(t).normalized()
        bi = t.cross(nrm)
        ring = []
        for j in range(sides):
            a = 2 * math.pi * j / sides
            ring.append(bm.verts.new(p + (nrm * math.cos(a) + bi * math.sin(a)) * radii[k]))
        rings.append(ring)
    for k in range(n - 1):
        for j in range(sides):
            j1 = (j + 1) % sides
            part.face([rings[k][j], rings[k][j1], rings[k + 1][j1], rings[k + 1][j]],
                      [ruv(region, j / sides, k / n), ruv(region, (j + 1) / sides, k / n), ruv(region, (j + 1) / sides, (k + 1) / n), ruv(region, j / sides, (k + 1) / n)])
    if cap:
        for ring in (rings[0], rings[-1][::-1]):
            part.face(ring[::-1], [ruv(region, 0.5, 0.5)] * sides)


def to_mesh(part: Part, xf: Matrix):
    bmesh.ops.transform(part.bm, matrix=xf, verts=part.bm.verts)
    bmesh.ops.recalc_face_normals(part.bm, faces=part.bm.faces)
    me = bpy.data.meshes.new(part.name)
    part.bm.to_mesh(me)
    part.bm.free()
    ob = bpy.data.objects.new(part.name, me)
    bpy.context.scene.collection.objects.link(ob)
    for poly in me.polygons:
        poly.use_smooth = True
    return ob


bpy.ops.wm.read_factory_settings(use_empty=True)
X_UP = Matrix.Translation((0, 0, ZL)) @ Matrix.Rotation(-OPEN0, 4, "X")
X_LO = Matrix.Translation((0, 0, ZL))
objs = []

up = Part("shell_top", "shell_top")
valve(up, True)
objs.append((up, to_mesh(up, X_UP)))
lo = Part("shell_lo", "shell_lo")
valve(lo, False)
objs.append((lo, to_mesh(lo, X_LO)))

# 盐晶：沿两扇壳唇外沿一簇一簇（每簇三四颗挤在一起；离铰链近的两头不放：那儿两扇壳挨得近，免得绑错骨头）
for upper in (True, False):
    for k in range(16):
        phi = math.radians(-66 + 132 * (k + rng.uniform(0.2, 0.8)) / 16)
        base = lip_point(phi, rng.uniform(0.9, 0.96), upper)
        c = Part(f"salt_{'top' if upper else 'lo'}_{k}", "shell_top" if upper else "shell_lo")
        for q in range(int(rng.integers(3, 5))):
            off = Vector((rng.uniform(-0.13, 0.13), rng.uniform(-0.13, 0.13), 0))
            p = base + off
            p.z += (0.07 if upper else -0.07)
            rot = Matrix.Rotation(rng.uniform(0, 6.3), 4, "Z") @ Matrix.Rotation(rng.uniform(-0.7, 0.7), 4, "X") @ Matrix.Rotation(rng.uniform(-0.7, 0.7), 4, "Y")
            octa(c, p, rng.uniform(0.07, 0.13), rot.to_3x3(), rng.uniform(1.0, 1.35))
        objs.append((c, to_mesh(c, X_UP if upper else X_LO)))

# 外套膜：壳里一层肉（盖住下壳的碗）+ 沿壳唇里侧一圈胖褶边。
# 靠铰链的两只「耳」那儿下壳是平的（没有碗），肉不能比下壳里面还低（会从壳底下穿出来）：始终垫在下壳里面之上
def lower_inner(rho: float, phi: float) -> float:
    return -(dome(rho, phi, HL) * 0.96 - T + WAVE * ribc(phi) * rho ** 3)


PHI_MANTLE = math.radians(70)
mant = Part("mantle", "shell_lo")
bm = mant.bm
grid = []
NM = 41
for i in range(NM):
    phi = -PHI_MANTLE + 2 * PHI_MANTLE * i / (NM - 1)
    L = lip_r(phi)
    row = []
    for j in range(21):
        rho = 0.08 + 0.82 * j / 20
        z = max(-0.26 + 0.16 * (1 - rho * rho), lower_inner(rho, phi) + 0.05)
        row.append(bm.verts.new((L * rho * math.sin(phi), -L * rho * math.cos(phi), z)))
    grid.append(row)
for i in range(NM - 1):
    for j in range(20):
        mant.face([grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]],
                  [ruv(R_MANTLE, i / NM, 0.2 + 0.4 * j / 20), ruv(R_MANTLE, i / NM, 0.2 + 0.4 * (j + 1) / 20),
                   ruv(R_MANTLE, (i + 1) / NM, 0.2 + 0.4 * (j + 1) / 20), ruv(R_MANTLE, (i + 1) / NM, 0.2 + 0.4 * j / 20)])
path, radii = [], []
NF = 150
for k in range(NF):
    phi = -PHI_MANTLE + 2 * PHI_MANTLE * k / (NF - 1)
    L = lip_r(phi)
    rho = 0.88
    end = min(1.0, min(k, NF - 1 - k) / 12)         # 两头收细
    r = (0.15 + 0.06 * math.sin(k * 1.7) ** 2) * (0.35 + 0.65 * end)
    z = max(-0.1 + 0.05 * math.sin(k * 0.9), lower_inner(rho, phi) + r)
    path.append(Vector((L * rho * math.sin(phi), -L * rho * math.cos(phi), z)))
    radii.append(r)
tube(mant, path, radii, R_MANTLE, sides=10)
objs.append((mant, to_mesh(mant, X_LO)))

# 铰链：一截横着的金筒，两头各一道箍
hinge = Part("hinge", "shell_lo")
# 金筒在铰链轴后面（筒心在轴后 0.4 米）：放在轴上的话半截筒伸进壳里，从前面透过壳缝看得见
HINGE_Y = 0.4
for x0, x1, r in ((-1.2, 1.2, 0.36), (-1.32, -1.08, 0.43), (1.08, 1.32, 0.43)):
    n = 4
    tube(hinge, [Vector((x0 + (x1 - x0) * k / (n - 1), HINGE_Y, 0.02)) for k in range(n)], [r] * n, R_HINGE, sides=20)
objs.append((hinge, to_mesh(hinge, X_LO)))

# 蜃珠
pearl = Part("pearl", "pearl")
PEARL_C = Vector((0, -B * 0.95, ZL + 0.42))
PEARL_R = 0.7
bmesh.ops.create_uvsphere(pearl.bm, u_segments=32, v_segments=20, radius=PEARL_R)
for f in pearl.bm.faces:
    for loop in f.loops:
        v = loop.vert.co
        loop[pearl.uv].uv = ruv(R_PEARL, 0.5 + 0.45 * v.x / PEARL_R, 0.5 - 0.45 * v.z / PEARL_R)
objs.append((pearl, to_mesh(pearl, Matrix.Translation(PEARL_C))))

# ───────────── 居中、出件表 ─────────────
allv = np.concatenate([np.array([ob.matrix_world @ v.co for v in ob.data.vertices]) for _, ob in objs])
lo_, hi_ = allv.min(0), allv.max(0)
shift = Vector((-(lo_[0] + hi_[0]) / 2, -(lo_[1] + hi_[1]) / 2, -lo_[2]))
parts = []
for part, ob in objs:
    ob.data.transform(Matrix.Translation(shift))
    V = np.array([v.co[:] for v in ob.data.vertices])
    parts.append({"name": part.name, "bone": part.bone, "bbox": [V.min(0).round(4).tolist(), V.max(0).round(4).tolist()], "verts": len(V)})
hinge_axis = [0.0, shift.y, ZL + shift.z]      # 上壳开合绕的轴（壳喙所在的那条线，沿 X）
info = {
    "height": float(hi_[2] - lo_[2]), "shift": list(shift), "hinge": hinge_axis, "open_deg": math.degrees(OPEN0),
    "pearl": [float(PEARL_C.x + shift.x), float(PEARL_C.y + shift.y), float(PEARL_C.z + shift.z), PEARL_R],
    "lip_z": ZL + shift.z, "parts": parts,
}

# ───────────── 贴图（numpy 画，PIL 不在 Blender 里） ─────────────
H = TEX
img = np.zeros((H, H, 3), np.float32)        # 行 0 = 上
yy, xx = np.mgrid[0:H, 0:H].astype(np.float32)


def rect(r):
    """分区在图里的行列范围"""
    c0, c1 = int(r[0] * H), int(r[2] * H)
    r0, r1 = int((1 - r[3]) * H), int((1 - r[1]) * H)
    return r0, r1, c0, c1


def cells(h, w, size, seed):
    """抖动网格的 Voronoi：返回到最近点的距离、到第二近的距离差、所属格子的随机数"""
    g = np.random.default_rng(seed)
    gh, gw = h // size + 3, w // size + 3
    jit = g.uniform(0.1, 0.9, (gh, gw, 2))
    val = g.uniform(0, 1, (gh, gw))
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    cy, cx = (ys // size).astype(int), (xs // size).astype(int)
    d1 = np.full((h, w), 1e9, np.float32)
    d2 = np.full((h, w), 1e9, np.float32)
    v1 = np.zeros((h, w), np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            gy, gx = np.clip(cy + dy, 0, gh - 1), np.clip(cx + dx, 0, gw - 1)
            px = (gx + jit[gy, gx, 0]) * size
            py = (gy + jit[gy, gx, 1]) * size
            d = np.hypot(xs - px, ys - py)
            closer = d < d1
            d2 = np.where(closer, d1, np.minimum(d2, d))
            v1 = np.where(closer, val[gy, gx], v1)
            d1 = np.where(closer, d, d1)
    return d1, d2 - d1, v1


C = {k: np.array(v, np.float32) / 255 for k, v in {
    "sand": (226, 198, 166), "sand2": (238, 214, 184), "cellline": (178, 146, 116), "gold": (222, 160, 52), "goldhi": (250, 214, 120),
    "golddk": (150, 96, 30), "green": (58, 142, 112), "blue": (52, 82, 162), "red": (192, 62, 46), "cream": (240, 222, 190),
    "nacre": (246, 206, 198), "nacre2": (252, 232, 220), "pink": (232, 146, 150), "pink2": (248, 196, 190), "pearl": (255, 244, 210),
    "salt": (246, 242, 248), "salt2": (226, 218, 238)}.items()}


def paint_shell(r, upper):
    r0, r1, c0, c1 = rect(r)
    h, w = r1 - r0, c1 - c0
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    s = xs / w                                   # 横过扇面 0..1
    t = ys / h                                   # 铰链 0 → 壳唇 1
    d1, edge, val = cells(h, w, 26, 3 if upper else 5)
    col = C["sand"][None, None] * (0.92 + 0.12 * val[..., None]) + (C["sand2"] - C["sand"])[None, None] * 0.3
    col = np.where((edge < 2.2)[..., None], C["cellline"][None, None], col)
    # 下壳：肋沟里一道道竖色带（朱、绿、米），靠壳唇那半
    phase = NR * s - 0.5
    gap = np.floor(phase + 0.5)                   # 第几道肋（肋顶在整数处）
    within = np.abs(phase - np.round(phase))      # 离肋顶多远（0 = 肋顶，0.5 = 沟）
    if not upper:
        k = (np.floor(phase) % 3).astype(int)
        band = np.stack([C["red"], C["green"], C["cream"]])[k]
        m = (within > 0.16) & (t > 0.45)
        col = np.where(m[..., None], band * (0.9 + 0.1 * val[..., None]), col)
    # 卷云纹：每道沟里一朵（上壳两排，下壳靠铰链那排）
    palette = [C["green"], C["blue"], C["red"]]
    rows = (0.42, 0.75) if upper else (0.3,)
    for gi in range(NR + 1):
        sc = (gi + 0.0) / NR                       # 沟的中心（肋顶在 (k+0.5)/NR）
        if sc <= 0.02 or sc >= 0.98:
            continue
        for ri, tc in enumerate(rows):
            if upper and gi in (5,) and ri == 0:
                continue                           # 留给飞天
            cloud(col, s, t, sc, tc, 0.45 / NR, 0.075, palette[(gi + ri) % 3], w, h)
    # 金箍：肋顶一道金，壳唇一道金
    gold = within < 0.065
    shade = 1 - (within / 0.065) ** 2
    gcol = C["gold"][None, None] + (C["goldhi"] - C["gold"])[None, None] * shade[..., None] * 0.8
    col = np.where(gold[..., None], gcol, col)
    rim = t > 0.955
    col = np.where(rim[..., None], C["gold"][None, None] * 0.95 + (C["goldhi"] - C["gold"])[None, None] * 0.4, col)
    img[r0:r1, c0:c1] = col
    return r0, c0, h, w


def cloud(col, s, t, sc, tc, half_w, half_h, fill, w, h):
    """一朵卷云：三瓣圆拼的云头 + 中间一道卷，金边（坐标是分区里的 0..1，按像素比例校正）"""
    u = (s - sc) / half_w
    v = (t - tc) / half_h
    m = (np.abs(u) < 1.4) & (np.abs(v) < 1.4)
    if not m.any():
        return
    lobes = [(-0.45, 0.15, 0.48), (0.05, -0.2, 0.62), (0.52, 0.12, 0.46), (0.0, 0.45, 0.42)]
    sd = np.full(u.shape, 9.0, np.float32)
    for lx, ly, lr in lobes:
        sd = np.minimum(sd, np.hypot(u - lx, v - ly) - lr)
    inside = sd < 0
    outline = np.abs(sd) < 0.09
    # 卷：以中瓣为心的阿基米德螺线
    pr = np.hypot(u - 0.05, v + 0.2)
    th = np.arctan2(v + 0.2, u - 0.05) % (2 * np.pi)
    curl = np.full(u.shape, 9.0, np.float32)
    for kk in range(3):
        curl = np.minimum(curl, np.abs(pr - (0.06 + 0.075 * (th + 2 * np.pi * kk))))
    spiral = inside & (curl < 0.045) & (pr < 0.5)
    col[inside & m] = fill
    col[(outline | spiral) & m] = C["gold"]


up_r = paint_shell(R_UP, True)
paint_shell(R_LO, False)

# 飞天：从四视图上壳那块剪下来，贴在上壳正中偏右那道沟里
try:
    sh = bpy.data.images.load(SHEET)
    sw, shh = sh.size
    px = np.array(sh.pixels[:], np.float32).reshape(shh, sw, 4)[::-1, :, :3]
    crop = px[64:178, 352:434]
    r0, c0, h, w = up_r
    ph, pw = int(h * 0.33), int(w * (1.0 / NR) * 1.02)
    ys_ = (np.arange(ph) * crop.shape[0] / ph).astype(int)
    xs_ = (np.arange(pw) * crop.shape[1] / pw).astype(int)
    patch = crop[ys_][:, xs_]
    cy0 = r0 + int(h * 0.3)
    cx0 = c0 + int(w * (5.0 / NR)) - pw // 2
    yy_, xx_ = np.mgrid[0:ph, 0:pw]
    a = np.clip(1.6 - 2.2 * np.hypot((xx_ - pw / 2) / (pw / 2), (yy_ - ph / 2) / (ph / 2)), 0, 1)[..., None]
    img[cy0:cy0 + ph, cx0:cx0 + pw] = img[cy0:cy0 + ph, cx0:cx0 + pw] * (1 - a) + patch * a
except Exception as e:  # noqa: BLE001
    print("[shen] 飞天没贴上", e)

# 珠母（两扇壳里面）：粉到米白的渐变、一点肋影、隐约的虹彩
r0, r1, c0, c1 = rect(R_IN)
hh, ww = r1 - r0, c1 - c0
ys, xs = np.mgrid[0:hh, 0:ww].astype(np.float32)
s, t = xs / ww, ys / hh
rib = np.cos(2 * np.pi * (NR * s - 0.5))
irid = 0.5 + 0.5 * np.sin(s * 9 + t * 5)
col = C["nacre"][None, None] * (1 - t[..., None] * 0.6) + C["nacre2"][None, None] * (t[..., None] * 0.6)
col = col * (0.95 + 0.04 * rib[..., None]) + np.array([0.02, -0.01, 0.03], np.float32)[None, None] * irid[..., None]
img[r0:r1, c0:c1] = col
# 壳唇和边：金
r0, r1, c0, c1 = rect(R_EDGE)
img[r0:r1, c0:c1] = C["gold"] * 0.92
# 铰链：金，几道暗槽
r0, r1, c0, c1 = rect(R_HINGE)
ys, xs = np.mgrid[0:r1 - r0, 0:c1 - c0].astype(np.float32)
groove = (np.sin(xs / (c1 - c0) * 2 * np.pi * 2) > 0.92)
img[r0:r1, c0:c1] = np.where(groove[..., None], C["golddk"], C["gold"] + (C["goldhi"] - C["gold"]) * 0.3 * np.cos(xs / (c1 - c0) * 2 * np.pi)[..., None] ** 2)
# 外套膜：粉，褶边亮一点
r0, r1, c0, c1 = rect(R_MANTLE)
ys, xs = np.mgrid[0:r1 - r0, 0:c1 - c0].astype(np.float32)
k = 0.5 + 0.5 * np.sin(xs / (c1 - c0) * 2 * np.pi * 3)
img[r0:r1, c0:c1] = C["pink"] * (1 - 0.4 * k[..., None]) + C["pink2"] * (0.4 * k[..., None])
# 蜃珠：金白，中间亮
r0, r1, c0, c1 = rect(R_PEARL)
ys, xs = np.mgrid[0:r1 - r0, 0:c1 - c0].astype(np.float32)
rr = np.hypot(xs / (c1 - c0) - 0.5, ys / (r1 - r0) - 0.5) * 2
img[r0:r1, c0:c1] = C["pearl"] * (1.0 - 0.12 * rr[..., None])
# 盐晶：白里一点淡紫
r0, r1, c0, c1 = rect(R_SALT)
ys, xs = np.mgrid[0:r1 - r0, 0:c1 - c0].astype(np.float32)
img[r0:r1, c0:c1] = C["salt"] * (1 - 0.5 * (xs / (c1 - c0))[..., None]) + C["salt2"] * (0.5 * (xs / (c1 - c0))[..., None])

tex = bpy.data.images.new("T_Boss_Shen_BC", H, H, alpha=False)
rgba = np.ones((H, H, 4), np.float32)
rgba[..., :3] = np.clip(img, 0, 1)               # 8 位 sRGB 图：像素就是显示值，不转线性
tex.pixels.foreach_set(rgba[::-1].ravel())
tex.pack()

mat = bpy.data.materials.new("M_Boss_Shen")
mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
tn = nt.nodes.new("ShaderNodeTexImage")
tn.image = tex
nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.65

# 合成一个网格（建库脚本只认一个网格），导出
for _, ob in objs:
    ob.data.materials.append(mat)
bpy.ops.object.select_all(action="DESELECT")
for _, ob in objs:
    ob.select_set(True)
bpy.context.view_layer.objects.active = objs[0][1]
bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
ob.name = "SK_Boss_Shen"
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_apply=True)
info["tris"] = sum(len(p.vertices) - 2 for p in ob.data.polygons)
with open(PARTS_OUT, "w", encoding="utf-8") as f:
    json.dump(info, f, ensure_ascii=False, indent=1)
print("[shen]", OUT, "tris", info["tris"], "height", round(info["height"], 3))
