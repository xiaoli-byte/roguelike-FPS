"""特斯拉连弧铳（连珠雷铳 arcchain 的枪模，2026-12-01）：Tripo 多视图模型 → 游戏用分件 GLB。

    blender -b -P art/pipeline/tripo_studio/build_thunderfork.py -- <tripo.glb> <out.glb> --seg <seg.glb> [glow_preview.png]

输入：Tripo MCP multiview_to_model 出的整块模型（任务 01a22d69-e932，模型 01a22d6b；智能网格 Nexus v2、三角面 4.7 万、4K 去光贴图），
四视图是「左侧 / 右侧 / 后视 / 前视」横放的那组（arsenal_guns_kit.py turnaround --ends，第八轮）。Blender 导入后：
出口朝 −Y、枪背朝 +Z、枪的左侧朝 +X，最长边约 1。
拆件来源：Tripo MCP segment_model（detailed，任务 01a22d71-f039，模型 01a22d73，约 90 件）。用户 2026-12-01：
「需要做结构拆分的就使用tripo进行结构拆分啊」——活动件一律按 Tripo 的拆件切，不手工框选。
拆件版每件重新展了 UV，所以只拿它给原模型的面贴标签（面心最近邻），再按标签切原模型，原 UV 和贴图不变（同 build_zhuque_rifle.py）。

这里做的事：
1. 转到游戏坐标：出口 → +Y（导出成 glTF 后是 −Z）、枪背 → +Z、枪的左侧 → −X；整枪长 LENGTH 米；原点放在右手握把顶端
   （src/weapons/WeaponModels.ts 的约定：原点 = 持枪手位置，枪管沿 −Z）。
2. 拆出会动的件，原点放在各自的转轴 / 插座上：
     cell_a / cell_b / cell_c   三只电容（从后往前；换弹时向上拔出、插回，开火时按余弹逐只暗下去），原点 = 罐底中心
     coil                       铜线圈（开火时绕枪轴转、发亮），原点 = 圈心
     needle                     后端面仪表的指针（跟余弹摆），原点 = 指针轴
   其余是 body。
3. 空节点：muzzle（两根导轨尖之间）、left_grip（前下方 D 形支架的下横杆中点，左手握这里）。
4. 贴图缩到 2048，材质改成不反光（游戏里另套卡通光照）。
5. 自发光遮罩：贴图里的青色（电容、鼓上的光带、仪表盘、小灯）和机身下那排黄灯。
"""
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

LENGTH = 0.80          # 整枪长（米）：出口尖到后端面
TEX_SIZE = 2048
# 网格用 Draco 压（2026-12-09：月轮法器 5.8 MB 里 3.8 MB 是没压的网格，网页打开后要在后台全读下来）。
# 第一人称离相机近、贴图 2048：UV 给 14 位（全图 1/16384，约 1/8 个像素）、法线 12 位，比场景件的 12 / 10 位细一档，
# 压完看不出差别；位置 14 位（0.95 米的枪约 0.06 毫米一档）。游戏里 StyledWeapons 的加载器挂了 DRACOLoader。
DRACO = dict(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
             export_draco_position_quantization=14, export_draco_normal_quantization=12,
             export_draco_texcoord_quantization=14, export_draco_generic_quantization=12)

ARGS = sys.argv[sys.argv.index("--") + 1:]
if "--seg" not in ARGS:
    sys.exit("build_thunderfork: 需要 --seg <拆件版 glb>")
SEG = ARGS[ARGS.index("--seg") + 1]
POS = [a for i, a in enumerate(ARGS) if a != "--seg" and (i == 0 or ARGS[i - 1] != "--seg")]
src, dst = POS[:2]
PREVIEW = POS[2] if len(POS) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
bpy.context.view_layer.update()
obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
for o in list(bpy.context.scene.objects):
    if o is not obj:
        bpy.data.objects.remove(o, do_unlink=True)
me = obj.data

# 1. Tripo 坐标（出口 −Y、背 +Z、左 +X）→ Blender 游戏帧（出口 +Y、背 +Z、左 −X）：绕 Z 转 180°；缩放；后端面放到 y = 0、左右居中
R = Matrix(((-1, 0, 0, 0), (0, -1, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
me.transform(R @ obj.matrix_world)
obj.matrix_world = Matrix.Identity(4)
co = np.array([v.co[:] for v in me.vertices])
lo, hi = co.min(0), co.max(0)
s = LENGTH / (hi[1] - lo[1])
TO_GAME = Matrix.Translation((-(lo[0] + hi[0]) / 2 * s, -lo[1] * s, 0)) @ Matrix.Scale(s, 4)
me.transform(TO_GAME)
print(f"scale {s:.4f}; size after = {[round(float(v) * s, 3) for v in (hi - lo)]}")

ROLE_BODY, ROLE_CELL_A, ROLE_CELL_B, ROLE_CELL_C, ROLE_COIL, ROLE_NEEDLE = range(6)
ROLE_NAMES = ["body", "cell_a", "cell_b", "cell_c", "coil", "needle"]


def n(v):
    """米 → 以枪长为 1 的比例（规则都按比例写，改 LENGTH 不用改规则）"""
    return v / LENGTH


def classify(parts):
    """parts = [(lo, hi, centre, tris)]（游戏帧，米）→ 每件的角色。先找三只电容罐，再把罐帽、帽上的小灯归到最近的罐。"""
    roles = [ROLE_BODY] * len(parts)
    cells = []
    for i, (lo, hi, c, tris) in enumerate(parts):
        size = hi - lo
        # 电容罐：机身顶上居中的粗短圆柱（宽 ≈ 深 ≈ 0.136、高 ≈ 0.157，罐心高 0.197）
        if abs(n(c[0])) < 0.03 and n(c[2]) > 0.15 and 0.10 < n(size[0]) < 0.17 and 0.10 < n(size[1]) < 0.17 and 0.12 < n(size[2]) < 0.19:
            cells.append(i)
        # 铜线圈：套在导轨根上的一整圈（横、竖都大，前后薄，面数最多）
        elif n(size[0]) > 0.27 and n(size[2]) > 0.27 and n(size[1]) < 0.13 and tris > 5000:
            roles[i] = ROLE_COIL
        # 仪表指针：后端面上的小斜片
        elif n(c[1]) < 0.07 and 0.05 < n(size[0]) < 0.10 and 0.06 < n(size[2]) < 0.11 and n(size[1]) < 0.05 and abs(n(c[0])) < 0.04:
            roles[i] = ROLE_NEEDLE
    if len(cells) != 3:
        sys.exit(f"build_thunderfork: 找到 {len(cells)} 只电容罐，应该是 3 只")
    cells.sort(key=lambda i: parts[i][2][1])           # 从后往前：a、b、c
    for k, i in enumerate(cells):
        roles[i] = ROLE_CELL_A + k
    for i, (lo, hi, c, tris) in enumerate(parts):
        if roles[i] != ROLE_BODY or n(c[2]) < 0.17 or abs(n(c[0])) > 0.08:
            continue
        # 罐帽、帽上的小灯：在罐的上半截高度、离某只罐的轴线不到 0.075
        k = min(range(3), key=lambda k: abs(c[1] - parts[cells[k]][2][1]))
        if abs(n(c[1] - parts[cells[k]][2][1])) < 0.075:
            roles[i] = ROLE_CELL_A + k
    return roles


def label_faces_from_segmentation(path):
    from mathutils.kdtree import KDTree
    before = set(bpy.context.scene.objects)
    mats_before, imgs_before = set(bpy.data.materials), set(bpy.data.images)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    objs = [o for o in bpy.context.scene.objects if o not in before and o.type == "MESH"]
    parts, cents, owner, clouds = [], [], [], []
    for pi, o in enumerate(objs):
        pm = o.data
        pm.transform(TO_GAME @ R @ o.matrix_world)
        pco = np.array([v.co[:] for v in pm.vertices])
        clouds.append(pco)
        parts.append((pco.min(0), pco.max(0), pco.mean(0), sum(len(p.vertices) - 2 for p in pm.polygons)))
        for f in pm.polygons:
            cents.append(f.center[:])
            owner.append(pi)
    roles = classify(parts)
    for o in [o for o in bpy.context.scene.objects if o not in before]:
        bpy.data.objects.remove(o, do_unlink=True)
    for m in set(bpy.data.materials) - mats_before:
        bpy.data.materials.remove(m)
    for im in set(bpy.data.images) - imgs_before:
        bpy.data.images.remove(im)
    kd = KDTree(len(cents))
    for i, c in enumerate(cents):
        kd.insert(c, i)
    kd.balance()
    attr = me.attributes.new("tf_role", "INT", "FACE")
    far = 0
    for f in me.polygons:
        _, i, d = kd.find(f.center)
        attr.data[f.index].value = roles[owner[i]]
        far += d > 1e-3
    counts = np.bincount([a.value for a in attr.data], minlength=len(ROLE_NAMES))
    print(f"segmentation: {len(objs)} parts; faces {dict(zip(ROLE_NAMES, counts.tolist()))}; unmatched {far}")
    print("part roles:", {ROLE_NAMES[r]: sum(1 for x in roles if x == r) for r in range(len(ROLE_NAMES))})

    def biggest(keep):
        """满足条件的件里包围盒体积最大的那件的顶点"""
        ids = [i for i, (lo, hi, c, _) in enumerate(parts) if keep(lo, hi, c)]
        if not ids:
            sys.exit("build_thunderfork: 没找到握把 / 支架")
        return clouds[max(ids, key=lambda i: float(np.prod(parts[i][1] - parts[i][0])))]

    # 后握把：机身下方靠后、居中的那一大件。握把顶（虎口）= 它最上面一截的中心
    grip = biggest(lambda lo, hi, c: n(c[2]) < -0.15 and n(c[1]) < 0.45 and abs(n(c[0])) < 0.03 and n(hi[2] - lo[2]) > 0.15)
    top = grip[grip[:, 2] > grip[:, 2].max() - 0.15 * (grip[:, 2].max() - grip[:, 2].min())]
    grip_top = Vector((0.0, float(top[:, 1].mean()), float(grip[:, 2].max() - 0.01)))
    # D 形支架：机身下方靠前、居中的那个环。左手握它的下横杆：最低一层的中段
    loop = biggest(lambda lo, hi, c: n(c[2]) < -0.15 and n(c[1]) > 0.55 and abs(n(c[0])) < 0.03 and n(hi[1] - lo[1]) > 0.18)
    bar = loop[loop[:, 2] < loop[:, 2].min() + 0.25 * (loop[:, 2].max() - loop[:, 2].min())]
    left_grip = Vector((0.0, float((bar[:, 1].min() + bar[:, 1].max()) / 2), float((bar[:, 2].min() + bar[:, 2].max()) / 2)))
    return grip_top, left_grip


GRIP_TOP, LEFT_GRIP = label_faces_from_segmentation(SEG)


def split(name, role):
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.scene.objects:
        o.select_set(o is obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.faces.layers.int.get("tf_role")
    for f in bm.faces:
        f.select = f[layer] == role
    cnt = sum(1 for f in bm.faces if f.select)
    bm.to_mesh(obj.data)
    bm.free()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    new = next(o for o in bpy.context.selected_objects if o is not obj)
    new.name = name
    print(f"split {name}: {cnt} faces")
    return new


def bounds(o):
    pts = np.array([v.co[:] for v in o.data.vertices])
    return pts.min(0), pts.max(0), pts


def set_origin(o, p):
    p = Vector(p)
    o.data.transform(Matrix.Translation(-p))
    o.location = p


# 2. 拆件，原点放到转轴 / 插座
movers = {}
for role in (ROLE_CELL_A, ROLE_CELL_B, ROLE_CELL_C, ROLE_COIL, ROLE_NEEDLE):
    movers[ROLE_NAMES[role]] = split(ROLE_NAMES[role], role)
obj.name = "body"
for k in ("cell_a", "cell_b", "cell_c"):
    lo_, hi_, _ = bounds(movers[k])
    set_origin(movers[k], ((lo_[0] + hi_[0]) / 2, (lo_[1] + hi_[1]) / 2, lo_[2]))       # 罐底中心
lo_, hi_, _ = bounds(movers["coil"])
set_origin(movers["coil"], (lo_ + hi_) / 2)                                              # 圈心（绕 Y 轴转）
lo_, hi_, pts = bounds(movers["needle"])
hub = pts[pts[:, 2] < lo_[2] + (hi_[2] - lo_[2]) * 0.35].mean(0)                         # 指针轴：指针下端那团
set_origin(movers["needle"], hub)
print("needle hub", [round(float(v), 4) for v in hub], "needle box", [round(float(v), 4) for v in lo_], [round(float(v), 4) for v in hi_])

# 出口：两根导轨尖之间（握把顶端、左手握点在拆件时已经按握把件、支架件量好）
blo, bhi, bpts = bounds(obj)
tip = bpts[bpts[:, 1] > bhi[1] - 0.01]
MUZZLE = Vector((0.0, float(bhi[1]), float((tip[:, 2].min() + tip[:, 2].max()) / 2)))
print("GRIP_TOP", [round(v, 4) for v in GRIP_TOP], "LEFT_GRIP", [round(v, 4) for v in LEFT_GRIP], "MUZZLE", [round(v, 4) for v in MUZZLE])

# 3. 原点移到握把顶端；根节点 + 空节点
root = bpy.data.objects.new("SM_Weapon_ThunderFork", None)
bpy.context.scene.collection.objects.link(root)
for o in [obj, *movers.values()]:
    o.location -= GRIP_TOP
    o.parent = root
for name, p in (("muzzle", MUZZLE), ("left_grip", LEFT_GRIP)):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.location = p - GRIP_TOP
    e.parent = root

# 4. 贴图缩小、材质不反光
for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    for nd in mat.node_tree.nodes:
        if nd.type == "BSDF_PRINCIPLED":
            nd.inputs["Metallic"].default_value = 0.0
            nd.inputs["Roughness"].default_value = 0.85
        if nd.type == "TEX_IMAGE" and nd.image and nd.image.size[0] > TEX_SIZE:
            nd.image.scale(TEX_SIZE, TEX_SIZE)

# 5. 自发光遮罩：青色（电容、光带、仪表盘、小灯）和机身下那排黄灯
for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    nt = mat.node_tree
    bsdf = next((x for x in nt.nodes if x.type == "BSDF_PRINCIPLED"), None)
    tex = next((x for x in nt.nodes if x.type == "TEX_IMAGE" and x.image), None)
    if not bsdf or not tex:
        continue
    img = tex.image
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    r, g, b = px[..., 0], px[..., 1], px[..., 2]
    cyan = (np.minimum(g, b) - r > 0.22) & (np.maximum(g, b) > 0.5)
    lamp = (r > 0.85) & (g > 0.62) & (b < 0.38) & (g - b > 0.3)
    glow = cyan | lamp
    em = np.zeros_like(px)
    em[..., 3] = 1.0
    em[glow, :3] = px[glow, :3]
    print(f"glow mask: cyan {cyan.mean() * 100:.2f}% + lamp {lamp.mean() * 100:.3f}% of texels")
    e_img = bpy.data.images.new("T_Weapon_ThunderFork_E", w, h)
    e_img.pixels[:] = em.ravel()
    e_img.file_format = "JPEG"
    e_node = nt.nodes.new("ShaderNodeTexImage")
    e_node.image = e_img
    uv_src = tex.inputs["Vector"].links[0].from_socket if tex.inputs["Vector"].links else None
    if uv_src:
        nt.links.new(uv_src, e_node.inputs["Vector"])
    nt.links.new(e_node.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 1.0
    if PREVIEW:
        prev = bpy.data.images.new("glow_preview", w, h)
        prev.pixels[:] = em.ravel()
        prev.filepath_raw = PREVIEW
        prev.file_format = "PNG"
        prev.save()

# 6. 导出（拆件标签只在切分时用，不进 GLB）
for o in bpy.context.scene.objects:
    if o.type == "MESH" and "tf_role" in o.data.attributes:
        o.data.attributes.remove(o.data.attributes["tf_role"])
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_apply=False,
                          export_image_format="JPEG", export_jpeg_quality=90, export_yup=True, **DRACO)
tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH"}
print("exported", dst, tris, "total", sum(tris.values()))
