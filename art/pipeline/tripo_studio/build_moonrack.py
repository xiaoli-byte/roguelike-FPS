"""月轮法器（回雪环刃 glaive 的枪模，2026-12-01）：Tripo 单图模型两件（本体、月轮 + 冰晶）→ 游戏用分件 GLB。

    blender -b -P art/pipeline/tripo_studio/build_moonrack.py -- <body.glb> <ring.glb> <out.glb> <concept_body.png> [tone_preview.png]

为什么是两件（前三次建模的教训，记在 arsenal_guns_design.py 的 SINGLE 上面）：把月轮、冰晶画进同一张图里建，
Tripo 会在月轮外面多建一圈细线，5.7 万面里它占 4.5 万，本体只剩三千来面。所以本体一张图（任务 01a22d89-b63d，模型 01a22d8b，
6.3 万面），月轮 + 冰晶一张图（任务 01a22d89-ba84，模型 01a22d8a，2.2 万面），都是智能网格 Nexus v2、4K 贴图、不去光
（去光会把画出来的银色压成黑紫，玉面的手绘块面也没了）。月轮和冰晶在各自的模型里本来就不连着，按连通块分开就行，不用拆件。

Blender 导入后：本体 出口朝 −Y、上 +Z、左 +X（和特斯拉那把一样）；月轮平躺在 XY 平面、冰晶沿 +Z。这里做的事：
1. 本体转到游戏坐标（出口 +Y、上 +Z、左 −X），整件长 LENGTH 米，原点放在握把顶端（虎口位置）。
2. 银件提亮：Tripo 的贴图把银色画得比设计稿暗一截（偏黑紫）。按颜色分三类——蓝（宝石、符文、流苏）、玉（偏绿的灰）、银（其余）——
   各自把亮度中位数对到设计稿同类颜色的中位数（只乘一个系数，不动细节）。设计稿 = 建模用的那张抠底图。
3. 月轮、冰晶：按连通块从月轮模型里分出来（最大的是环、其次是冰晶，更小的碎块删掉），缩到两角之间放得下，
   悬在两只角尖之间。节点：ring_pivot（环心，空节点）→ ring（绕竖轴转）、crystal。
4. 空节点 muzzle：环心前方、两角之间。
5. 贴图缩到 2048、材质不反光；自发光遮罩：符文、雪花、宝石、环上的蓝带。
"""
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

LENGTH = 0.30           # 本体从月牙前缘到握把 / 浪头后缘的长度（米）
RING_FILL = 0.72        # 月轮外径占两角尖间距的比例
RING_DROP = 0.022       # 环心比角尖低多少（米）：悬在月牙的弧里，不是架在角尖上
GAIN_MAX = 1.22         # 提亮的上限：对满到设计稿的亮度（1.45 倍）进游戏会过曝发白——卡通光照、补主光、亮边都还要往上加
TEX_SIZE = 2048
# 网格用 Draco 压（2026-12-09：月轮法器 5.8 MB 里 3.8 MB 是没压的网格，网页打开后要在后台全读下来）。
# 第一人称离相机近、贴图 2048：UV 给 14 位（全图 1/16384，约 1/8 个像素）、法线 12 位，比场景件的 12 / 10 位细一档，
# 压完看不出差别；位置 14 位（0.95 米的枪约 0.06 毫米一档）。游戏里 StyledWeapons 的加载器挂了 DRACOLoader。
DRACO = dict(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
             export_draco_position_quantization=14, export_draco_normal_quantization=12,
             export_draco_texcoord_quantization=14, export_draco_generic_quantization=12)

ARGS = sys.argv[sys.argv.index("--") + 1:]
body_src, ring_src, dst, concept = ARGS[:4]
PREVIEW = ARGS[4] if len(ARGS) > 4 else None

bpy.ops.wm.read_factory_settings(use_empty=True)


def import_one(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    new = [o for o in bpy.context.scene.objects if o not in before]
    mesh = next(o for o in new if o.type == "MESH")
    for o in new:
        if o is not mesh:
            bpy.data.objects.remove(o, do_unlink=True)
    return mesh


def verts(o):
    return np.array([v.co[:] for v in o.data.vertices])


# 1. 本体 → 游戏帧
body = import_one(body_src)
R = Matrix(((-1, 0, 0, 0), (0, -1, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
body.data.transform(R @ body.matrix_world)
body.matrix_world = Matrix.Identity(4)
co = verts(body)
lo, hi = co.min(0), co.max(0)
s = LENGTH / (hi[1] - lo[1])
body.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2 * s, -lo[1] * s, 0)) @ Matrix.Scale(s, 4))
body.name = "body"
co = verts(body)
lo, hi = co.min(0), co.max(0)
print(f"body scale {s:.4f}; size {[round(float(v), 3) for v in hi - lo]}")

# 量几个关键点（游戏帧：x 横向、y 向前、z 向上；后缘 y = 0）
tipL = co[co[:, 0] < -0.25 * (hi[0] - lo[0])]
tipR = co[co[:, 0] > 0.25 * (hi[0] - lo[0])]
tl, tr = tipL[tipL[:, 2].argmax()], tipR[tipR[:, 2].argmax()]            # 两只角尖
tip_y, tip_z = float((tl[1] + tr[1]) / 2), float(min(tl[2], tr[2]))
gap = float(tr[0] - tl[0])
# 颈杆：中线上、长度中段的那一截；它的顶面 / 底面高度
mid = co[(np.abs(co[:, 0]) < 0.012) & (co[:, 1] > 0.45 * LENGTH) & (co[:, 1] < 0.7 * LENGTH)]
neck_top, neck_bot = float(np.percentile(mid[:, 2], 98)), float(np.percentile(mid[:, 2], 2))
# 握把：颈杆底面以下、靠后的部分。握把顶端（虎口）= 紧贴颈杆下面那一层的后半截
under = co[(co[:, 2] < neck_bot - 0.004) & (co[:, 2] > neck_bot - 0.03) & (co[:, 1] < 0.42 * LENGTH)]
GRIP_TOP = Vector((0.0, float(np.median(under[:, 1])), neck_bot - 0.012))
print("horn tips", [round(float(v), 4) for v in tl], [round(float(v), 4) for v in tr], "gap", round(gap, 4),
      "neck top / bottom", round(neck_top, 4), round(neck_bot, 4), "GRIP_TOP", [round(v, 4) for v in GRIP_TOP])

# 2. 月轮 + 冰晶：按连通块分开
ringo = import_one(ring_src)
ringo.data.transform(ringo.matrix_world)
ringo.matrix_world = Matrix.Identity(4)
bpy.context.view_layer.objects.active = ringo
for o in bpy.context.scene.objects:
    o.select_set(o is ringo)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=1e-5)       # glTF 在 UV 接缝处拆了顶点：先按位置焊上，连通块才分得对（UV 在面角上，不受影响）
bpy.ops.mesh.separate(type="LOOSE")
bpy.ops.object.mode_set(mode="OBJECT")
islands = [o for o in bpy.context.scene.objects if o.type == "MESH" and o is not body]
islands.sort(key=lambda o: -float(np.prod(np.ptp(verts(o), axis=0) + 1e-6)))
ring, crystal = islands[0], islands[1]
for o in islands[2:]:
    print("drop stray island", len(o.data.polygons), "faces")
    bpy.data.objects.remove(o, do_unlink=True)
ring.name, crystal.name = "ring", "crystal"
rv = verts(ring)
rlo, rhi = rv.min(0), rv.max(0)
rc = (rlo + rhi) / 2
k = RING_FILL * gap / float(max(rhi[0] - rlo[0], rhi[1] - rlo[1]))
RING_AT = Vector((0.0, tip_y, tip_z - RING_DROP))                                # 环心：两角尖之间、比角尖略低
for o in (ring, crystal):
    o.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(-Vector(rc)))    # 以环心为原点
print(f"ring scale {k:.4f}; outer diameter {RING_FILL * gap:.4f}; faces ring {len(ring.data.polygons)} crystal {len(crystal.data.polygons)}")
MUZZLE = Vector((0.0, tip_y + 0.02, tip_z - RING_DROP))

# 3. 根节点、层级、原点
root = bpy.data.objects.new("SM_Weapon_MoonRack", None)
bpy.context.scene.collection.objects.link(root)
body.location = -GRIP_TOP
body.parent = root
pivot = bpy.data.objects.new("ring_pivot", None)
bpy.context.scene.collection.objects.link(pivot)
pivot.location = RING_AT - GRIP_TOP
pivot.parent = root
for o in (ring, crystal):
    o.location = Vector((0, 0, 0))
    o.parent = pivot
muzzle = bpy.data.objects.new("muzzle", None)
bpy.context.scene.collection.objects.link(muzzle)
muzzle.location = MUZZLE - GRIP_TOP
muzzle.parent = root

# 4. 银件提亮（按设计稿对色）+ 贴图缩小 + 材质不反光 + 自发光遮罩
ref = bpy.data.images.load(concept)
rw, rh = ref.size
rp = np.array(ref.pixels[:], dtype=np.float32).reshape(rh, rw, 4)
ref_rgb = rp[rp[..., 3] > 0.9][:, :3]


def classes(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    blue = (b - r > 0.16) & (b > g)
    jade = ~blue & (g >= r) & (g >= b - 0.02)
    return blue, jade, ~blue & ~jade


def lum(rgb):
    return rgb[..., 0] * 0.3 + rgb[..., 1] * 0.59 + rgb[..., 2] * 0.11


ref_cls = classes(ref_rgb)
ref_med = [float(np.median(lum(ref_rgb[m]))) if m.any() else 0.0 for m in ref_cls]
done = set()
for o in (body, ring, crystal):
    for mat in o.data.materials:
        if mat is None or mat.name in done or not mat.use_nodes:
            continue
        done.add(mat.name)
        nt = mat.node_tree
        bsdf = next((x for x in nt.nodes if x.type == "BSDF_PRINCIPLED"), None)
        tex = next((x for x in nt.nodes if x.type == "TEX_IMAGE" and x.image), None)
        if not bsdf or not tex:
            continue
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.85
        img = tex.image
        if img.size[0] > TEX_SIZE:
            img.scale(TEX_SIZE, TEX_SIZE)
        w, h = img.size
        px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
        rgb = px[..., :3]
        cls = classes(rgb)
        for name, m, target in zip(("blue", "jade", "silver"), cls, ref_med):
            cur = float(np.median(lum(rgb[m]))) if m.any() else 0.0
            # 只提亮、不压暗；蓝色不动（宝石和流苏本来就该浓）
            g_ = 1.0 if name == "blue" or cur <= 0 or target <= 0 else float(np.clip(target / cur, 1.0, GAIN_MAX))
            rgb[m] = np.clip(rgb[m] * g_, 0, 1)
            print(f"  {mat.name[:24]} {name}: {m.mean() * 100:.1f}% of texels, median lum {cur:.3f} -> target {target:.3f}, gain {g_:.2f}")
        px[..., :3] = rgb
        img.pixels[:] = px.ravel()
        img.update()
        # 自发光遮罩：亮的青蓝（符文、雪花、宝石高光、环上的蓝带）
        r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
        glow = (b > 0.62) & (g > 0.5) & (r < 0.62 * b)
        if o is not body:        # 月轮、冰晶：整条蓝带和整颗冰晶都发光（本体上的宝石和流苏不发光，所以本体用上面那条窄的）
            glow = (b > 0.5) & (b - r > 0.22)
        em = np.zeros_like(px)
        em[..., 3] = 1.0
        em[glow, :3] = px[glow, :3]
        print(f"  {mat.name[:24]} glow mask {glow.mean() * 100:.2f}% of texels")
        e_img = bpy.data.images.new(f"T_Weapon_MoonRack_E_{len(done)}", w, h)
        e_img.pixels[:] = em.ravel()
        e_img.file_format = "JPEG"
        e_node = nt.nodes.new("ShaderNodeTexImage")
        e_node.image = e_img
        uv_src = tex.inputs["Vector"].links[0].from_socket if tex.inputs["Vector"].links else None
        if uv_src:
            nt.links.new(uv_src, e_node.inputs["Vector"])
        nt.links.new(e_node.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 1.0
        if PREVIEW and o is body:
            prev = bpy.data.images.new("tone_preview", w, h)
            prev.pixels[:] = px.ravel()
            prev.filepath_raw = PREVIEW
            prev.file_format = "PNG"
            prev.save()
bpy.data.images.remove(ref)

# 5. 导出
for o in bpy.context.scene.objects:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_apply=False,
                          export_image_format="JPEG", export_jpeg_quality=90, export_yup=True, **DRACO)
tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH"}
print("exported", dst, tris, "total", sum(tris.values()))
