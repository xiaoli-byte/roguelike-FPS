"""朱雀火鸟（朱雀吐息的弹体，2026-11-29）：Tripo 模型 → 游戏用 GLB。

    blender -b -P art/pipeline/tripo_studio/build_zhuque_firebird.py -- <tripo.glb> <out.glb> [preview_prefix]

11-29 用户：「子弹不要用火球，而是改为飞出去的火鸟，火鸟进行建模，附加高亮的火光色特效」。
输入是 Tripo MCP text_to_model（智能网格 Nexus v2、三角面约 3400、对称、去光贴图；任务 01a225af-a839）出的整块模型：
一只展翅「向上飞」的卡通火鸟——头朝上偏前（胸口朝 +X）、双翅沿 ±Y 展开、长火焰尾羽往下拖。这里做三件事：

1. 摆成水平飞行：用身体中线一带（|y| 小）的顶点做主成分分析得到尾 → 头的机身轴，转到 头朝前、背朝上、双翅左右展开；
   导出后（glTF Y 向上）是 鸟喙朝 +Z（投射物外观根节点的 +Z 就是飞行方向）、背朝 +Y、翼展沿 ±X。
2. 原点放在翅根（翅膀顶点的形心落到机身轴上），翼展缩放成 2 个单位（±1，游戏里乘投射物大小；扇翅着色器按 |x| 0–1 弯）。
3. 贴图缩到 512（弹体在屏幕上很小），材质改成不反光；游戏里换成自发光的卡通材质，另加光晕、飘带和火舌。
"""
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

WINGSPAN = 2.0
TEX_SIZE = 512

args = sys.argv[sys.argv.index("--") + 1:]
src, dst = args[:2]
preview = args[2] if len(args) > 2 else None
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
obj = next(o for o in bpy.context.scene.objects if o.type == "MESH")
for o in list(bpy.context.scene.objects):
    if o is not obj:
        bpy.data.objects.remove(o, do_unlink=True)
me = obj.data
me.transform(obj.matrix_world)
obj.matrix_world = Matrix.Identity(4)
co = np.array([v.co[:] for v in me.vertices])

# 1. 机身轴：中线一带的顶点（翼展沿 Y）做主成分分析，在 XZ 平面里取主方向；鸟喙朝 +X，所以 X 大的一端是头
span = co[:, 1].max() - co[:, 1].min()
mid = co[np.abs(co[:, 1] - (co[:, 1].max() + co[:, 1].min()) / 2) < span * 0.08]
c = mid.mean(0)
xz = mid[:, [0, 2]] - c[[0, 2]]
w, v = np.linalg.eigh(xz.T @ xz)
d = v[:, np.argmax(w)]
F = Vector((d[0], 0.0, d[1])).normalized()
proj = (mid - c) @ np.array(F[:])
head = mid[proj > np.percentile(proj, 80)].mean(0)
tail = mid[proj < np.percentile(proj, 20)].mean(0)
if head[0] < tail[0]:
    F = -F
U = Vector((0.0, 1.0, 0.0)).cross(F).normalized()   # 与机身轴垂直、在 XZ 平面里：背 / 胸方向之一
if U.x > 0:          # 胸口朝 +X：背是 −X 那一侧
    U = -U
W = F.cross(U)
# 目标（Blender 帧，导出 Y 向上后 = glTF）：头 → −Y（glTF +Z）、背 → +Z（glTF +Y）、W → F'×U'
Ft, Ut = Vector((0, -1, 0)), Vector((0, 0, 1))
Wt = Ft.cross(Ut)
Rsrc = Matrix((F, U, W)).transposed()
Rdst = Matrix((Ft, Ut, Wt)).transposed()
R = (Rdst @ Rsrc.transposed()).to_4x4()
me.transform(R)
co = np.array([v.co[:] for v in me.vertices])

# 2. 原点放到翅根、翼展缩成 WINGSPAN
xs = co[:, 0]
wing = co[np.abs(xs) > (xs.max() - xs.min()) * 0.2]
root = Vector((0.0, float(wing[:, 1].mean()), float(wing[:, 2].mean())))
s = WINGSPAN / (xs.max() - xs.min())
me.transform(Matrix.Scale(s, 4) @ Matrix.Translation(-root))
co = np.array([v.co[:] for v in me.vertices])
print("bird bbox", co.min(0).round(3), co.max(0).round(3), "faces", len(me.polygons))
obj.name = "firebird"

# 3. 贴图缩小、材质不反光
for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            n.inputs["Metallic"].default_value = 0.0
            n.inputs["Roughness"].default_value = 0.9
        if n.type == "TEX_IMAGE" and n.image and n.image.size[0] > TEX_SIZE:
            n.image.scale(TEX_SIZE, TEX_SIZE)

if preview:
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.light = "FLAT"; sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x = sc.render.resolution_y = 500
    sc.world = bpy.data.worlds.new("w"); sc.world.color = (0.2, 0.22, 0.26)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = 3.2
    for name, loc, rot in (("top", (0, 0, 5), (0, 0, 0)), ("side", (5, 0, 0), (math.radians(90), 0, math.radians(90))),
                           ("behind", (0, 5, 0), (math.radians(90), 0, math.radians(180)))):
        cam.location = loc; cam.rotation_euler = rot
        sc.render.filepath = f"{preview}_{name}.png"; bpy.ops.render.render(write_still=True)

obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_image_format="JPEG",
                          export_jpeg_quality=88, export_yup=True)
print("exported", dst)
