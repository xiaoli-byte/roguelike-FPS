"""把一只石傀的整块网格在关节处切成一节一节的刚性石块（无头 Blender 脚本）。

    blender -b --factory-startup --python art/pipeline/tripo_studio/bl_golem_segments.py -- <源.glb> <出.glb> <切法.json>

为什么：石头身体不该靠拉伸皮肤转动。负岳（SK_Elite_Fuyue）第一版是一整张皮按权重蒙骨，举臂时肩部被拉成一片片的
（负岳 2026-12-05 删了，它的审查图和切法在 git 历史里：git show 2edfd5f5:art/pipeline/creature_rigs/segments/SK_Elite_Fuyue.json）。
切开以后每一节整块刚性跟着一根骨头转，关节弯起来时两节之间
张开一道缝，缝里露出封口面——封口面的贴图取背上沙心那一块琥珀色，像是沙心的光把石块连在一起。

切法.json（入库的放在 art/pipeline/creature_rigs/segments/<资产>.json）：
    { "height": 2.72, "turn": -90, "cap_uv_at": [0, 0.45, 2.04],
      "cuts": [ { "name": "shoulder_L", "co": [x, y, z], "no": [x, y, z], "centre": [x, y, z], "radius": 0.45, "min": [x, y, z], "max": [x, y, z] }, … ] }
坐标是归一以后的（脚底 z = 0、身高 = height 米、正面朝 -Y、生物左侧 = +X）；turn = 导入后先绕竖轴转多少度（Tripo MCP 的模型正面朝 +X）。
每一刀只切 centre / radius 这个球里（再夹在 min / max 盒子里）的面：一个平面不会把旁边的躯干也削了。
切完沿切口断开，法线正方向那一侧挪开 3 毫米（管线按位置焊点找孤岛，贴在一起的两节会被当成一块），两侧各自封口。
"""
import json
import math
import sys

import bmesh
import bpy
from mathutils import Vector

src, dst, plan_path = sys.argv[sys.argv.index("--") + 1:][:3]
PLAN = json.loads(open(plan_path, encoding="utf-8").read())
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
obj.rotation_mode = "XYZ"
obj.rotation_euler.z += math.radians(PLAN.get("turn", 0))
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = obj.data
zs = [v.co.z for v in me.vertices]
xs = [v.co.x for v in me.vertices]
ys = [v.co.y for v in me.vertices]
k = PLAN["height"] / (max(zs) - min(zs))
cx, cy, z0 = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)
for v in me.vertices:
    v.co = Vector(((v.co.x - cx) * k, (v.co.y - cy) * k, (v.co.z - z0) * k))

bm = bmesh.new()
bm.from_mesh(me)
uv = bm.loops.layers.uv.active
# 封口面用的贴图坐标：离 cap_uv_at 最近的那个面（背上的沙心）的 UV 中心
at = Vector(PLAN["cap_uv_at"])
face = min(bm.faces, key=lambda f: (f.calc_center_median() - at).length)
cap_uv = sum((l[uv].uv for l in face.loops), Vector((0, 0))) / len(face.loops)
print("[segments] cap uv", [round(c, 4) for c in cap_uv], "from face at", [round(c, 3) for c in face.calc_center_median()])

GAP = 0.003
for cut in PLAN["cuts"]:
    co, no = Vector(cut["co"]), Vector(cut["no"]).normalized()
    centre, radius = Vector(cut.get("centre", cut["co"])), cut["radius"]
    lo, hi = Vector(cut.get("min", [-99, -99, -99])), Vector(cut.get("max", [99, 99, 99]))
    inside = lambda p: (p - centre).length < radius and all(lo[i] <= p[i] <= hi[i] for i in range(3))
    faces = [f for f in bm.faces if all(inside(v.co) for v in f.verts)]
    geom = set(faces)
    for f in faces:
        geom.update(f.edges)
        geom.update(f.verts)
    res = bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-6, plane_co=co, plane_no=no, clear_inner=False, clear_outer=False)
    edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
    bmesh.ops.split_edges(bm, edges=edges)
    bm.verts.ensure_lookup_table()
    # 切口上的点：法线正方向那一侧挪开一条缝
    on_plane = [v for v in bm.verts if abs((v.co - co).dot(no)) < 1e-4 and inside(v.co)]
    moved = 0
    for v in on_plane:
        side = sum((f.calc_center_median() - co).dot(no) for f in v.link_faces)
        if side > 0:
            v.co += no * GAP
            moved += 1
    # 两侧各自封口。Tripo 的智能网格在硬边处顶点都是断开的（一只怪几百个小碎片），切口不是一圈连着的边，按拓扑补洞补不了：
    # 把这一侧落在切口上的点按绕中心的角度排一圈，自己造一个扇形面。封口面朝这一节的外面（父侧朝 +法线，子侧朝 -法线）
    ref = no.orthogonal().normalized()
    ref2 = no.cross(ref)
    caps = 0
    for sign in (-1, 1):
        plane_at = co + no * (GAP if sign > 0 else 0)
        ring = {}
        for v in bm.verts:
            if abs((v.co - plane_at).dot(no)) < 2e-4 and inside(v.co):
                side = sum((f.calc_center_median() - co).dot(no) for f in v.link_faces)
                if (side > 0) == (sign > 0):
                    ring[(round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4))] = v.co.copy()
        pts = list(ring.values())
        if len(pts) < 3:
            continue
        mid = sum(pts, Vector((0, 0, 0))) / len(pts)
        pts.sort(key=lambda p: math.atan2((p - mid).dot(ref2), (p - mid).dot(ref)))
        centre_v = bm.verts.new(mid)
        vs = [bm.verts.new(p) for p in pts]
        for i in range(len(vs)):
            a_, b_ = vs[i], vs[(i + 1) % len(vs)]
            tri = (centre_v, a_, b_) if sign < 0 else (centre_v, b_, a_)
            f = bm.faces.new(tri)
            # 排的方向是绕 +法线逆时针：父侧的封口要朝 +法线，子侧朝 -法线
            for l in f.loops:
                l[uv].uv = cap_uv
            caps += 1
    bm.verts.ensure_lookup_table()
    print(f"[segments] {cut['name']}: 切 {len(edges)} 条边、挪 {moved} 点、封口 {caps} 面")

bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
bm.to_mesh(me)
# 数孤岛：按位置焊点以后的连通（管线 bl_build_tripo_creature.py 也是这么找的；碎片在硬边处位置重合，焊起来才是一节）
bm.verts.ensure_lookup_table()
key = lambda v: (round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4))
ids = {}
for v in bm.verts:
    ids.setdefault(key(v), len(ids))
parent = list(range(len(ids)))
def find(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i
for e in bm.edges:
    a_, b_ = find(ids[key(e.verts[0])]), find(ids[key(e.verts[1])])
    if a_ != b_:
        parent[a_] = b_
groups = {}
for v in bm.verts:
    groups.setdefault(find(ids[key(v)]), []).append(v)
islands = sorted(groups.values(), key=len, reverse=True)
for comp in islands:
    if len(comp) < 60:
        continue
    lo = [round(min(v.co[i] for v in comp), 2) for i in range(3)]
    hi = [round(max(v.co[i] for v in comp), 2) for i in range(3)]
    print(f"[segments] 一节 {len(comp)} 点 {lo} .. {hi}")
print(f"[segments] 焊点后共 {len(islands)} 节（其中 {sum(1 for c in islands if len(c) < 60)} 节不到 60 点），{len(bm.faces)} 面")
bm.free()
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=False, export_image_format="AUTO")
print("[segments] done", dst)
