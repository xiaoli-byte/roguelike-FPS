"""四视图投影上色（无头 Blender）：本机 Hunyuan3D 出的无贴图高模 + 同一套四视图 → 带 UV 和底色贴图的 GLB（当 Tripo 原件那样喂给 build_tripo_creature.py）。

Tripo 没额度的时候走这条（2026-12-07 起：烛龙的头颈）。步骤：
 1. 导入、合并网格、删掉零碎小块；归一（设计高、脚底 z = 0、前后左右居中；Hunyuan 出的模型本来就朝 −Y）；减面到预算。
 2. Smart UV 展开。
 3. Cycles 烘出每个贴图像素在模型上的位置、法线（自发光通道里放坐标），再烘一张覆盖遮罩。
 4. numpy 投影：四张视图各按正交相机投到每个像素上——横轴 / 竖轴按「模型在这个方向上的包围盒 ↔ 视图里不透明像素的包围盒」对齐；
    权重 = 法线朝相机的程度^k × 视图的不透明度 × 可见性（每个视图按像素位置自己拼一张深度图，被挡住的不算）。
    四张都看不到的像素按邻居扩散补色。
 5. 存贴图（8 位 sRGB），挂到材质底色上，导出 GLB。

    blender -b --python art/pipeline/blender/bl_proj_texture.py -- <高模.glb> <四视图目录 front/left/back/right.png> <输出.glb> <设计高 m> [三角面预算] [贴图边长]
视图约定（同 ch1_elites.py 的四视图）：front = 正对（相机在 −Y），left = 脸朝画面左边（相机在 +X），back = 背面（相机在 +Y），right = 脸朝画面右边（相机在 −X）。
"""
import math
import sys
import time

import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, VIEWS, OUT, HEIGHT = argv[0], argv[1], argv[2], float(argv[3])
TRIS = int(argv[4]) if len(argv) > 4 else 120000
TEX = int(argv[5]) if len(argv) > 5 else 2048
SHARP = 3.0
T0 = time.time()


def log(msg):
    print(f"[proj] {msg}（{time.time() - T0:.1f} 秒）", flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in bpy.context.scene.objects:
    o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for m in list(ob.data.materials):
    ob.data.materials.pop()

# 1. 删零碎小块（Surface Net 的浮渣），合并重复点
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.mesh.select_all(action="DESELECT")
bpy.ops.object.mode_set(mode="OBJECT")
import bmesh  # noqa: E402
bm = bmesh.new()
bm.from_mesh(ob.data)
seen = set()
islands = []
for v in bm.verts:
    if v.index in seen:
        continue
    stack, isl = [v], []
    seen.add(v.index)
    while stack:
        x = stack.pop()
        isl.append(x)
        for e in x.link_edges:
            y = e.other_vert(x)
            if y.index not in seen:
                seen.add(y.index)
                stack.append(y)
    islands.append(isl)
big = max(len(i) for i in islands)
drop = [v for isl in islands if len(isl) < big * 0.01 for v in isl]
bmesh.ops.delete(bm, geom=drop, context="VERTS")
bm.to_mesh(ob.data)
bm.free()
log(f"网格岛 {len(islands)} 个，删掉 {sum(1 for i in islands if len(i) < big * 0.01)} 个小块")

# 归一
V = np.array([v.co[:] for v in ob.data.vertices])
lo, hi = V.min(0), V.max(0)
s = HEIGHT / (hi[2] - lo[2])
ob.data.transform(__import__("mathutils").Matrix.Scale(s, 4))
V = np.array([v.co[:] for v in ob.data.vertices])
lo, hi = V.min(0), V.max(0)
ob.data.transform(__import__("mathutils").Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
ob.data.update()

# 减面
tris0 = sum(len(p.vertices) - 2 for p in ob.data.polygons)
if tris0 > TRIS:
    mod = ob.modifiers.new("dec", "DECIMATE")
    mod.ratio = TRIS / tris0
    bpy.ops.object.modifier_apply(modifier=mod.name)
for p in ob.data.polygons:
    p.use_smooth = True
log(f"三角面 {tris0} → {sum(len(p.vertices) - 2 for p in ob.data.polygons)}")

# 2. UV
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.003, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode="OBJECT")
log("UV 展开")

# 3. 烘位置 / 法线 / 覆盖
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 1
scene.cycles.use_denoising = False
try:
    scene.cycles.device = "GPU"
except Exception:  # noqa: BLE001
    pass
mat = bpy.data.materials.new("bake")
mat.use_nodes = True
ob.data.materials.append(mat)
nt = mat.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
outn = nt.nodes.new("ShaderNodeOutputMaterial")
emit = nt.nodes.new("ShaderNodeEmission")
geo = nt.nodes.new("ShaderNodeNewGeometry")
nt.links.new(emit.outputs["Emission"], outn.inputs["Surface"])
img_node = nt.nodes.new("ShaderNodeTexImage")
nt.nodes.active = img_node


def bake(what: str) -> np.ndarray:
    im = bpy.data.images.new(f"bake_{what}", TEX, TEX, alpha=True, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    im.generated_color = (0, 0, 0, 0)
    img_node.image = im
    for l in list(nt.links):
        if l.to_node == emit:
            nt.links.remove(l)
    if what == "pos":
        nt.links.new(geo.outputs["Position"], emit.inputs["Color"])
    elif what == "nor":
        nt.links.new(geo.outputs["Normal"], emit.inputs["Color"])
    else:
        emit.inputs["Color"].default_value = (1, 1, 1, 1)
    bpy.ops.object.bake(type="EMIT", margin=0, use_clear=True)
    a = np.empty(TEX * TEX * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(TEX, TEX, 4)


ob.select_set(True)
bpy.context.view_layer.objects.active = ob
cover = bake("cover")[..., 0] > 0.5
P = bake("pos")[..., :3]
N = bake("nor")[..., :3]
log(f"烘焙位置 / 法线（覆盖 {cover.mean():.3f}）")

# 4. 投影
VIEW = {  # 横轴（视图里往右）、朝相机的方向
    "front": (np.array([1, 0, 0]), np.array([0, -1, 0])),
    "left": (np.array([0, 1, 0]), np.array([1, 0, 0])),
    "back": (np.array([-1, 0, 0]), np.array([0, 1, 0])),
    "right": (np.array([0, -1, 0]), np.array([-1, 0, 0])),
}
Pc, Nc = P[cover], N[cover]
Nc = Nc / np.maximum(np.linalg.norm(Nc, axis=1, keepdims=True), 1e-6)
acc = np.zeros((len(Pc), 3), np.float64)
wsum = np.zeros(len(Pc), np.float64)
Vall = np.array([v.co[:] for v in ob.data.vertices])
for name, (hax, toward) in VIEW.items():
    im = bpy.data.images.load(f"{VIEWS}/{name}.png")
    w, h = im.size
    px = np.array(im.pixels[:], np.float32).reshape(h, w, 4)[::-1]          # 行 0 = 上
    alpha = px[..., 3]
    rows = np.where(alpha.max(1) > 0.5)[0]
    cols = np.where(alpha.max(0) > 0.5)[0]
    r0, r1, c0, c1 = rows[0], rows[-1], cols[0], cols[-1]
    hv = Vall @ hax
    hmin, hmax = hv.min(), hv.max()
    zmin, zmax = Vall[:, 2].min(), Vall[:, 2].max()
    hp = Pc @ hax
    u = c0 + (hp - hmin) / max(1e-6, hmax - hmin) * (c1 - c0)
    v = r1 - (Pc[:, 2] - zmin) / max(1e-6, zmax - zmin) * (r1 - r0)
    ui = np.clip(np.round(u).astype(int), 0, w - 1)
    vi = np.clip(np.round(v).astype(int), 0, h - 1)
    # 深度：越靠相机越大；每个图像像素取最靠前的那个
    depth = Pc @ toward
    zbuf = np.full((h, w), -1e9, np.float64)
    np.maximum.at(zbuf, (vi, ui), depth)
    # 深度图有洞（像素稀疏）：取 3×3 邻域最大值，免得背面的点从洞里漏过去
    zpad = np.pad(zbuf, 1, constant_values=-1e9)
    zmax3 = np.max(np.stack([zpad[1 + dy:1 + dy + h, 1 + dx:1 + dx + w] for dy in (-1, 0, 1) for dx in (-1, 0, 1)]), axis=0)
    visible = depth >= zmax3[vi, ui] - 0.04 * HEIGHT / 5
    facing = np.clip(Nc @ toward, 0, 1) ** SHARP
    wgt = facing * alpha[vi, ui] * visible
    col = px[vi, ui, :3]
    acc += col * wgt[:, None]
    wsum += wgt
    log(f"{name}：可见 {visible.mean():.3f}，有效 {(wgt > 0.01).mean():.3f}")
known = wsum > 1e-4
colc = np.zeros((len(Pc), 3))
colc[known] = acc[known] / wsum[known, None]
img = np.zeros((TEX, TEX, 3), np.float32)
have = np.zeros((TEX, TEX), bool)
img[cover] = colc
have[cover] = known
# 补色：四张都看不到的像素按邻居扩散（只在覆盖区里，外面也扩一圈防接缝）
mean = colc[known].mean(0) if known.any() else np.array([0.5, 0.5, 0.5])
for _ in range(64):
    if have[cover].all():
        break
    pad = np.pad(img, ((1, 1), (1, 1), (0, 0)))
    hp_ = np.pad(have, 1)
    s_ = np.zeros_like(img)
    c_ = np.zeros((TEX, TEX), np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            m = hp_[1 + dy:1 + dy + TEX, 1 + dx:1 + dx + TEX]
            s_ += pad[1 + dy:1 + dy + TEX, 1 + dx:1 + dx + TEX] * m[..., None]
            c_ += m
    grow = (~have) & (c_ > 0)
    img[grow] = s_[grow] / c_[grow, None]
    have |= grow
img[cover & ~have] = mean
# 接缝外再扩 8 像素（mip 不糊黑边）
for _ in range(8):
    pad = np.pad(img, ((1, 1), (1, 1), (0, 0)))
    hp_ = np.pad(have, 1)
    s_ = np.zeros_like(img)
    c_ = np.zeros((TEX, TEX), np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            m = hp_[1 + dy:1 + dy + TEX, 1 + dx:1 + dx + TEX]
            s_ += pad[1 + dy:1 + dy + TEX, 1 + dx:1 + dx + TEX] * m[..., None]
            c_ += m
    grow = (~have) & (c_ > 0)
    img[grow] = s_[grow] / c_[grow, None]
    have |= grow
log(f"投影：{known.mean():.3f} 的像素有视图看得到")

# 5. 贴图 → 材质 → 导出
tex = bpy.data.images.new("T_proj_BC", TEX, TEX, alpha=False)
rgba = np.ones((TEX, TEX, 4), np.float32)
rgba[..., :3] = np.clip(img, 0, 1)
tex.pixels.foreach_set(rgba.ravel())
tex.pack()
ob.data.materials.clear()
m2 = bpy.data.materials.new("M_proj")
m2.use_nodes = True
b2 = next(n for n in m2.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
t2 = m2.node_tree.nodes.new("ShaderNodeTexImage")
t2.image = tex
m2.node_tree.links.new(t2.outputs["Color"], b2.inputs["Base Color"])
b2.inputs["Roughness"].default_value = 0.7
ob.data.materials.append(m2)
for n in [x for x in bpy.data.images if x.name.startswith("bake_")]:
    bpy.data.images.remove(n)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False)
log(f"导出 {OUT}")
